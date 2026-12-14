// Zgłoszenia (#224): zapis, walidacja, limit 10/h, liczniki, historia, usunięcie autora i zgłoszenia.
//   npx tsx tests/support.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym, migracje uruchamia db/index.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-support-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const s = await import('../src/lib/server/support.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

const user = (id: string, role: 'admin' | 'author' = 'author') =>
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name: `Osoba ${id}`, role, passwordHash: 'x' }).run();
user('u_autor');
user('u_admin', 'admin');
user('u_usuwany');
user('u_limit');
user('u_inny');
db.insert(schema.quizzes).values({ id: 'quiz_testowy', ownerId: 'u_admin', title: 'Quiz o kosmosie', settings: schema.DEFAULT_QUIZ_SETTINGS }).run();
db.insert(schema.quizzes).values({ id: 'quiz_do_usuniecia', ownerId: 'u_admin', title: 'Quiz próbny', settings: schema.DEFAULT_QUIZ_SETTINGS }).run();

const valid = { kind: 'bug', title: 'Nie słychać pytania audio', body: 'Na telefonie nic nie gra.\nPróbowałam dwa razy.' };
const err = (r: ReturnType<typeof s.createTicket>) => (r.ok ? 'ok' : r.error);

// ── Zapis ────────────────────────────────────────────────────────────────
const tech = {
	userAgent: 'Mozilla/5.0 (iPhone)',
	path: '/panel/quizzes',
	width: 390,
	online: true,
	extra: null,
	nested: { a: 1 },
	list: [1, 2],
	bad: Number.NaN,
	'zła nazwa': 'x',
	long: 'x'.repeat(1000),
	ctrl: 'a\u0000b\nc',
	fn: () => 1
};
const r1 = s.createTicket('u_autor', { ...valid, title: '  Nie słychać\npytania audio  ', onBehalfOfPlayer: true, pin: ' 123456 ', quizId: 'quiz_testowy', tech });
ok(r1.ok, `poprawne zgłoszenie zapisane (${err(r1)})`);
const id1 = r1.ok ? r1.id : 0;
const t1 = s.getTicket(id1);
ok(t1?.title === 'Nie słychać pytania audio', 'tytuł: jedna linia, bez spacji na brzegach');
ok(t1?.body === valid.body, 'opis: nowe linie zostają');
ok(t1?.kind === 'bug' && t1?.status === 'new' && t1?.adminReply === null && t1?.closedAt === null, 'rodzaj, status „new”, bez odpowiedzi');
ok(t1?.onBehalfOfPlayer === true && t1?.pin === '123456' && t1?.quizId === 'quiz_testowy', 'w imieniu gracza, PIN i quiz zapisane');
ok(t1?.authorId === 'u_autor' && t1?.authorName === 'Osoba u_autor', 'autor zapisany');
const tk = t1?.tech ?? {};
ok(tk.userAgent === 'Mozilla/5.0 (iPhone)' && tk.width === 390 && tk.online === true && tk.extra === null, 'dane techniczne: proste wartości zostają');
ok(!('nested' in tk) && !('list' in tk) && !('bad' in tk) && !('zła nazwa' in tk) && !('fn' in tk), 'dane techniczne: obiekty, tablice, NaN, funkcje i dziwne klucze pominięte');
ok(typeof tk.long === 'string' && tk.long.length === s.SUPPORT_LIMITS.techValue, 'dane techniczne: długi napis przycięty');
ok(tk.ctrl === 'a b c', 'dane techniczne: bez znaków sterujących');
ok(t1?.history.length === 1 && t1.history[0].action === 'created' && t1.history[0].actorId === 'u_autor', 'historia: wpis o utworzeniu');

const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]));
ok(Object.keys(s.sanitizeTech(many) ?? {}).length === s.SUPPORT_LIMITS.techKeys, 'dane techniczne: najwyżej 20 kluczy');
ok(s.sanitizeTech('{"a":1}') === null && s.sanitizeTech([1]) === null && s.sanitizeTech(null) === null && s.sanitizeTech(new Date()) === null, 'dane techniczne: tylko zwykły obiekt');
ok(s.sanitizeTech(JSON.parse('{"__proto__":{"admin":true}}')) === null && ({} as Record<string, unknown>).admin === undefined, 'dane techniczne: __proto__ pominięte');

const r2 = s.createTicket('u_autor', { kind: 'idea', title: 'Tryb nocny', body: 'Ciemne tło w panelu.' });
ok(r2.ok && r2.id > id1, 'numery zgłoszeń rosną');
const t2 = s.getTicket(r2.ok ? String(r2.id) : '0');
ok(t2?.pin === null && t2?.quizId === null && t2?.tech === null && t2?.onBehalfOfPlayer === false, 'pola opcjonalne puste, numer jako napis też działa');

// ── Walidacja ────────────────────────────────────────────────────────────
const bad: [string, Parameters<typeof s.createTicket>[1], string][] = [
	['nieznany rodzaj', { ...valid, kind: 'spam' }, 'kind'],
	['rodzaj jako obiekt', { ...valid, kind: { toString: () => 'bug' } }, 'kind'],
	['brak tytułu', { ...valid, title: undefined }, 'title'],
	['pusty tytuł', { ...valid, title: '   \n ' }, 'title'],
	['tytuł 121 znaków', { ...valid, title: 'a'.repeat(121) }, 'title'],
	['tytuł jako obiekt', { ...valid, title: { toString: () => 'x' } }, 'title'],
	['tytuł jako tablica', { ...valid, title: ['x'] }, 'title'],
	['pusty opis', { ...valid, body: '' }, 'body'],
	['opis 5001 znaków', { ...valid, body: 'b'.repeat(5001) }, 'body'],
	['opis jako liczba', { ...valid, body: 5 }, 'body'],
	['„w imieniu gracza” jako napis', { ...valid, onBehalfOfPlayer: 'on' }, 'onBehalfOfPlayer'],
	['PIN 5 cyfr', { ...valid, pin: '12345' }, 'pin'],
	['PIN z literą', { ...valid, pin: '12345a' }, 'pin'],
	['PIN jako liczba', { ...valid, pin: 123456 }, 'pin'],
	['nieistniejący quiz', { ...valid, quizId: 'quiz_nie_ma' }, 'quiz'],
	['quiz z dziwnymi znakami', { ...valid, quizId: "x' OR 1=1" }, 'quiz'],
	['quiz jako obiekt', { ...valid, quizId: { id: 'quiz_testowy' } }, 'quiz'],
	['zrzut: nieistniejący plik', { ...valid, screenshotMediaId: 'med_nie_ma_takiego' }, 'screenshot'],
	['zrzut: plik innej osoby', { ...valid, screenshotMediaId: 'med_cudzy_obraz1' }, 'screenshot'],
	['zrzut: audio zamiast obrazu', { ...valid, screenshotMediaId: 'med_moje_audio01' }, 'screenshot'],
	['zrzut jako obiekt', { ...valid, screenshotMediaId: { id: 'med_moj_obraz001' } }, 'screenshot']
];
const media = (id: string, ownerId: string, kind: 'audio' | 'image') =>
	db.insert(schema.media).values({ id, ownerId, kind, originalName: id, file: `${id}.${kind === 'audio' ? 'mp3' : 'png'}`, sizeBytes: 1 }).run();
media('med_cudzy_obraz1', 'u_inny', 'image');
media('med_moje_audio01', 'u_autor', 'audio');
media('med_moj_obraz001', 'u_autor', 'image');
for (const [name, input, expected] of bad) ok(err(s.createTicket('u_autor', input)) === expected, `odrzucone: ${name} → ${expected}`);
ok(err(s.createTicket('', valid)) === 'author', 'odrzucone: brak autora');
ok(err(s.createTicket('u_autor', null as never)) === 'kind', 'odrzucone: dane wejściowe null');
ok(s.createTicket('u_autor', { ...valid, title: 'a'.repeat(120), body: 'b'.repeat(5000) }).ok, 'tytuł 120 i opis 5000 znaków przechodzą');
ok(s.createTicket('u_autor', { ...valid, kind: 'question', pin: '', quizId: '' }).ok, 'puste PIN i quiz = brak');

// ── Limit 10/h ───────────────────────────────────────────────────────────
for (let i = 0; i < 25; i++) s.createTicket('u_limit', { ...valid, title: '' }); // błędne dane nie zużywają limitu
let passed = 0;
let last: ReturnType<typeof s.createTicket> | null = null;
for (let i = 0; i < 15; i++) {
	last = s.createTicket('u_limit', { ...valid, title: `Zgłoszenie ${i + 1}` });
	if (last.ok) passed++;
}
ok(passed === s.SUPPORT_RATE.max, `limit: przeszło dokładnie 10 z 15 (${passed})`);
ok(!!last && !last.ok && last.error === 'rate' && 'retryAfter' in last && last.retryAfter > 0 && last.retryAfter <= 3600, 'limit: 11. zgłoszenie odrzucone z czasem oczekiwania');
ok(s.listTickets({ authorId: 'u_limit' }).counts.all === 10, 'limit: w bazie 10 zgłoszeń tej osoby');
ok(s.createTicket('u_inny', valid).ok, 'limit dotyczy jednej osoby – inna może wysłać');

// ── Status, odpowiedź, historia ──────────────────────────────────────────
ok(s.updateTicket(id1, 'u_admin', { status: 'done' }).ok === false, 'nieznany status odrzucony');
ok(JSON.stringify(s.updateTicket(id1, 'u_admin', { reply: 'r'.repeat(5001) })) === '{"ok":false,"error":"reply"}', 'za długa odpowiedź odrzucona');
ok(JSON.stringify(s.updateTicket(id1, 'u_admin', { reply: { toString: () => 'x' } })) === '{"ok":false,"error":"reply"}', 'odpowiedź jako obiekt odrzucona');
ok(JSON.stringify(s.updateTicket(id1, 'u_admin', {})) === '{"ok":false,"error":"empty"}', 'pusta zmiana odrzucona');
ok(JSON.stringify(s.updateTicket(999999, 'u_admin', { status: 'closed' })) === '{"ok":false,"error":"not_found"}', 'brak zgłoszenia');
ok(JSON.stringify(s.updateTicket('1 OR 1=1', 'u_admin', { status: 'closed' })) === '{"ok":false,"error":"not_found"}', 'błędny numer');

const u1 = s.updateTicket(id1, 'u_admin', { status: 'in_progress', reply: '  Sprawdzamy, dziękujemy!  ' });
let t = s.getTicket(id1);
ok(u1.ok && u1.changed && t?.status === 'in_progress' && t?.adminReply === 'Sprawdzamy, dziękujemy!' && t?.closedAt === null, 'status „w toku” i odpowiedź zapisane');
ok(JSON.stringify(s.updateTicket(id1, 'u_admin', { status: 'in_progress' })) === '{"ok":true,"changed":false}', 'ten sam status: bez zmian i bez wpisu w historii');
s.updateTicket(id1, 'u_admin', { status: 'closed' });
t = s.getTicket(id1);
ok(t?.status === 'closed' && t?.closedAt instanceof Date, 'zamknięcie ustawia datę zamknięcia');
ok((t?.updatedAt.getTime() ?? 0) >= (t?.createdAt.getTime() ?? Infinity), 'data zmiany ustawiona');
s.updateTicket(id1, 'u_admin', { status: 'new', reply: '' });
t = s.getTicket(id1);
ok(t?.status === 'new' && t?.closedAt === null && t?.adminReply === null, 'ponowne otwarcie czyści datę zamknięcia, pusta odpowiedź ją usuwa');

ok(s.logTicketMail(id1, 'u_admin', 'autor@example.test'), 'wpis o wysłanym e-mailu');
ok(!s.logTicketMail(id1, 'u_admin', 'bez-malpy') && !s.logTicketMail(id1, 'u_admin', 'a@b\nBcc: c@d') && !s.logTicketMail(id1, 'u_admin', { to: 'a@b' }), 'błędny adres nie trafia do historii');
ok(!s.logTicketMail(999999, 'u_admin', 'autor@example.test'), 'e-mail do nieistniejącego zgłoszenia odrzucony');
const actions = s.getTicket(id1)?.history.map((h) => `${h.action}:${h.detail ?? ''}`).join(',');
ok(actions === 'created:,status:in_progress,reply:,status:closed,status:new,reply:,mail:autor@example.test', `historia w kolejności (${actions})`);
ok(s.getTicket(id1)?.history.every((h) => h.createdAt instanceof Date), 'historia ma daty');

// ── Liczniki i filtr ─────────────────────────────────────────────────────
const before = s.listTickets();
s.updateTicket(r2.ok ? r2.id : 0, 'u_admin', { status: 'closed' });
const all = s.listTickets();
ok(all.counts.all === before.counts.all && all.counts.new === before.counts.new - 1 && all.counts.closed === before.counts.closed + 1, 'liczniki po zamknięciu');
ok(all.counts.all === all.counts.new + all.counts.in_progress + all.counts.closed, 'suma liczników = wszystkie');
ok(all.items.length === all.counts.all && all.items[0].id > all.items[all.items.length - 1].id, 'lista: wszystkie, najnowsze na górze');
ok(s.listTickets({ status: 'closed' }).items.every((i) => i.status === 'closed') && s.listTickets({ status: 'closed' }).items.length === all.counts.closed, 'filtr statusu');
ok(s.listTickets({ status: 'bogus' }).items.length === all.counts.all && s.listTickets({ status: ['new'] }).items.length === all.counts.all, 'nieznany filtr = wszystkie');
ok(s.countNewTickets() === all.counts.new, `liczba nowych do menu (${s.countNewTickets()})`);
const mine = s.listTickets({ authorId: 'u_autor' });
ok(mine.items.every((i) => i.authorId === 'u_autor') && mine.counts.all === mine.items.length && mine.counts.all < all.counts.all, 'lista jednej osoby z jej licznikami');
ok(s.listTickets({ authorId: '' }).counts.all === 0, 'pusty autor nie pokazuje cudzych zgłoszeń');

// ── Usunięcie autora i quizu ─────────────────────────────────────────────
const rd = s.createTicket('u_usuwany', { ...valid, quizId: 'quiz_do_usuniecia' });
const idd = rd.ok ? rd.id : 0;
s.updateTicket(id1, 'u_usuwany', { status: 'in_progress' });
db.delete(schema.users).where(eq(schema.users.id, 'u_usuwany')).run();
const td = s.getTicket(idd);
ok(!!td && td.authorId === null && td.authorName === null && td.title === valid.title, 'po usunięciu konta zgłoszenie zostaje bez autora („usunięty użytkownik”)');
ok(td?.history[0].actorId === null, 'historia: wpis usuniętej osoby zostaje bez autora');
ok(s.getTicket(id1)?.history.some((h) => h.action === 'status' && h.detail === 'in_progress' && h.actorId === null && h.actorName === null), 'historia cudzego zgłoszenia: zmiana usuniętej osoby zostaje');
ok(s.listTickets().items.some((i) => i.id === idd && i.authorName === null), 'lista pokazuje zgłoszenie bez autora');
db.delete(schema.quizzes).where(eq(schema.quizzes.id, 'quiz_do_usuniecia')).run();
ok(s.getTicket(idd)?.quizId === null, 'po usunięciu quizu zgłoszenie zostaje bez quizu');

// ── Usunięcie zgłoszenia ─────────────────────────────────────────────────
ok(s.deleteTicket(String(id1)), 'zgłoszenie usunięte');
ok(s.getTicket(id1) === null, 'usuniętego zgłoszenia nie ma');
ok(db.select().from(schema.supportTicketEvents).where(eq(schema.supportTicketEvents.ticketId, id1)).all().length === 0, 'historia usunięta razem ze zgłoszeniem');
ok(!s.deleteTicket(id1) && !s.deleteTicket('abc') && !s.deleteTicket(-1) && !s.deleteTicket(1.5) && !s.deleteTicket({}), 'ponowne lub błędne usunięcie: false');
ok(s.getTicket('1e3') === null && s.getTicket('01') === null && s.parseTicketId('42') === 42 && s.parseTicketId(Number.MAX_SAFE_INTEGER + 1) === null, 'numer zgłoszenia sprawdzany');

// Zrzut ekranu (#227): własny obraz zapisany przy zgłoszeniu; usunięcie zgłoszenia usuwa wiersz media od razu.
const rs = s.createTicket('u_autor', { ...valid, title: 'Ze zrzutem', screenshotMediaId: 'med_moj_obraz001' });
ok(rs.ok && s.getTicket(rs.id)?.screenshotMediaId === 'med_moj_obraz001', 'zrzut: własny obraz zapisany przy zgłoszeniu');
ok(rs.ok && s.deleteTicket(rs.id) && !db.select().from(schema.media).where(eq(schema.media.id, 'med_moj_obraz001')).get(), 'zrzut: usunięcie zgłoszenia usuwa plik');

// ── Rozmowa (#250): statusy przy wiadomościach ───────────────────────────
const rm = s.createTicket('u_autor', { ...valid, title: 'Rozmowa' }, { reserved: true });
if (rm.ok) {
	const st = () => s.getTicket(rm.id)?.status;
	ok(s.addMessage(rm.id, 'u_autor', 'reporter', 'Dopisek') .ok && st() === 'new', 'dopisek zgłaszającego przy „Nowe” – status bez zmian');
	ok(s.addMessage(rm.id, null, 'admin', 'Odpowiedź').ok && st() === 'in_progress', 'pierwsza wiadomość admina: „Nowe” → „W toku”');
	s.updateTicket(rm.id, null, { status: 'closed' });
	ok(s.addMessage(rm.id, null, 'admin', 'Po zamknięciu').ok && st() === 'closed', 'wiadomość admina przy „Zamknięte” – zostaje zamknięte');
	ok(s.addMessage(rm.id, 'u_autor', 'reporter', 'Wracam').ok && st() === 'in_progress' && !s.getTicket(rm.id)?.closedAt, 'dopisek zgłaszającego przy „Zamknięte” → „W toku”');
	const msgs = s.getTicket(rm.id)?.messages ?? [];
	ok(msgs.map((m) => m.role).join() === 'reporter,admin,admin,reporter', 'rozmowa od najstarszej, role zapisane');
	ok(!s.addMessage(rm.id, null, 'admin', '   ').ok && !s.addMessage(rm.id, null, 'admin', 'a'.repeat(5001)).ok && !s.addMessage(rm.id, null, 'admin', { t: 1 }).ok, 'pusta, za długa albo nie-tekst → odrzucona');
	ok(!s.addMessage(99999, null, 'admin', 'x').ok, 'brak zgłoszenia → odrzucona');
	const n = s.listTickets({ authorId: 'u_autor' }).items.find((i) => i.id === rm.id)?.lastMessage;
	ok(n?.role === 'reporter' && n.body === 'Wracam', 'lista: ostatnia wiadomość');
	s.deleteTicket(rm.id);
	ok(!db.select().from(schema.supportMessages).all().some((m) => m.ticketId === rm.id), 'usunięcie zgłoszenia usuwa rozmowę');
}

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

// Mail o nowym zgłoszeniu (#225): tylko aktywni admini, język panelu odbiorcy, escapowanie, wpis w historii.
//   npx tsx tests/support-mail.test.ts
// Dane fikcyjne. Baza i skrzynka testowa (outbox.jsonl) w katalogu tymczasowym.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-support-mail-'));
process.env.DATA_DIR = dir;
process.env.MAIL_TEST_OUTBOX = '1';
const { db, schema } = await import('../src/lib/server/db/index.ts');
const s = await import('../src/lib/server/support.ts');
const { newTicketMail } = await import('../src/lib/server/mail.ts');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

type Locale = 'pl' | 'en' | 'uk';
const user = (id: string, role: 'admin' | 'author', locale: Locale, extra: { disabled?: boolean; passwordHash?: string | null } = {}) =>
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name: `Osoba ${id}`, role, locale, passwordHash: 'x', ...extra }).run();
user('u_autor', 'author', 'pl');
user('a_pl', 'admin', 'pl');
user('a_en', 'admin', 'en');
user('a_uk', 'admin', 'uk');
user('a_blocked', 'admin', 'pl', { disabled: true });
user('a_invited', 'admin', 'pl', { passwordHash: null });
db.insert(schema.quizzes).values({ id: 'quiz_mail', ownerId: 'u_autor', title: 'Quiz <i>o rzekach</i>', settings: schema.DEFAULT_QUIZ_SETTINGS }).run();

const outbox = () => {
	const f = path.join(dir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

ok(s.activeAdmins().map((a) => a.id).sort().join(',') === 'a_en,a_pl,a_uk', 'aktywni admini: bez zablokowanych i bez nieprzyjętych zaproszeń');

const r = s.createTicket('u_autor', { kind: 'idea', title: 'Więcej <b>kolorów</b>', body: 'Linia 1\n<script>alert(1)</script>', pin: '111222', quizId: 'quiz_mail', onBehalfOfPlayer: true });
ok(r.ok, 'zgłoszenie zapisane');
const id = r.ok ? r.id : 0;
const n = await s.notifyAdminsAboutTicket(id);
ok(n === 3, `wysłano 3 maile (${n})`);
const mails = outbox();
const to = (who: string) => mails.find((m) => m.to === `${who}@example.test`);
ok(mails.length === 3 && !to('a_blocked') && !to('a_invited') && !to('u_autor'), 'maile tylko do aktywnych adminów');
ok(to('a_pl')?.subject === `Zgłoszenie #${id}: Więcej <b>kolorów</b>`, 'PL: temat');
ok(to('a_en')?.subject === `Report #${id}: Więcej <b>kolorów</b>` && to('a_en')?.text.includes('Type: Idea'), 'EN: temat i rodzaj po angielsku');
ok(to('a_uk')?.subject === `Повідомлення #${id}: Więcej <b>kolorów</b>` && to('a_uk')?.text.includes('Тип: Ідея'), 'UK: temat i rodzaj po ukraińsku');
const html = to('a_pl')?.html ?? '';
ok(!html.includes('<script>') && !html.includes('<b>kol') && !html.includes('<i>o rzekach') && html.includes('&lt;script&gt;'), 'HTML: tytuł, opis i nazwa quizu escapowane');
ok(to('a_pl')?.text.includes('Quiz: Quiz <i>o rzekach</i>') && to('a_pl')?.text.includes('PIN gry: 111222') && to('a_pl')?.text.includes('W imieniu gracza: tak'), 'tekst: quiz, PIN, w imieniu gracza');

const hist = s.getTicket(id)?.history ?? [];
const mailEv = hist.filter((h) => h.action === 'mail').map((h) => h.detail).sort();
ok(mailEv.join(',') === 'a_en@example.test,a_pl@example.test,a_uk@example.test', `historia: wpis o każdym wysłanym mailu (${mailEv.join(', ')})`);

ok((await s.notifyAdminsAboutTicket(999999)) === 0, 'nieistniejące zgłoszenie: brak maili, bez wyjątku');
ok((await s.notifyAdminsAboutTicket({ x: 1 })) === 0, 'dziwny numer: brak maili, bez wyjątku');

// Błąd wysyłki nie rzuca i nie cofa zgłoszenia (brak konfiguracji SendGrid = mail niewysłany).
process.env.MAIL_TEST_OUTBOX = '0';
delete process.env.SENDGRID_API_KEY;
const r2 = s.createTicket('u_autor', { kind: 'bug', title: 'Bez maila', body: 'Opis' });
const n2 = r2.ok ? await s.notifyAdminsAboutTicket(r2.id) : -1;
ok(r2.ok && n2 === 0 && !!s.getTicket(r2.ok ? r2.id : 0), 'mail niewysłany: zgłoszenie zostaje, wynik 0');
ok((s.getTicket(r2.ok ? r2.id : 0)?.history ?? []).every((h) => h.action !== 'mail'), 'mail niewysłany: bez wpisu „mail” w historii');

// ── Odbiorcy z Ustawień (#228) ────────────────────────────────────────────
process.env.MAIL_TEST_OUTBOX = '1';
const { eq } = await import('drizzle-orm');
const sentTo = async () => {
	const before = outbox().length;
	const t = s.createTicket('u_autor', { kind: 'bug', title: 'Odbiorcy', body: 'Opis' }, { reserved: true });
	if (t.ok) await s.notifyAdminsAboutTicket(t.id);
	return outbox().slice(before).map((m) => m.to.split('@')[0]).sort().join(',');
};
ok(s.ticketRecipients().length === 3, 'nikt nie wybrany: odbiorcami są wszyscy aktywni admini');
ok(s.setTicketRecipients(['a_en', 'a_blocked', 'u_autor', 'nie_ma']) === 1, 'zapis wyboru: liczą się tylko aktywni admini');
ok((await sentTo()) === 'a_en', 'mail tylko do wybranego admina');
ok(!db.select().from(schema.users).where(eq(schema.users.id, 'u_autor')).get()?.supportMail, 'autor nie zostaje odbiorcą');
ok(s.setTicketRecipients(['a_pl', 'a_uk']) === 2 && (await sentTo()) === 'a_pl,a_uk', 'zmiana wyboru: poprzedni wybór zastąpiony');
db.update(schema.users).set({ disabled: true }).where(eq(schema.users.id, 'a_pl')).run();
ok((await sentTo()) === 'a_uk', 'zablokowany wybrany admin przestaje dostawać maile');
db.update(schema.users).set({ role: 'author' }).where(eq(schema.users.id, 'a_uk')).run();
ok((await sentTo()) === 'a_en', 'zdegradowany wybrany admin wypada; gdy nikt wybrany nie zostaje – mail do wszystkich aktywnych');
ok(s.setTicketRecipients([]) === 0 && s.ticketRecipients().map((a) => a.id).join(',') === 'a_en', 'pusty wybór: wszyscy aktywni admini');
ok(s.setTicketRecipients('a_en') === null && s.setTicketRecipients([{}]) === null, 'błędne dane wyboru odrzucone');

const plain = newTicketMail('x@example.test', { id: 5, kind: 'question', title: 'T', body: 'B', from: 'Ala', pin: null, quiz: null, onBehalfOfPlayer: false }, 'xx');
ok(plain.subject === 'Zgłoszenie #5: T' && !plain.text.includes('PIN') && !plain.text.includes('Quiz:'), 'nieznany język = polski; bez PIN-u i quizu, gdy ich brak');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

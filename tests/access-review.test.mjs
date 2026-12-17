// Prośby o dostęp w Użytkownikach (#264): zatwierdzanie i odrzucanie (osobny proces serwera).
//   node tests/access-review.test.mjs   (wymaga npm run build)
// Tylko administrator; zatwierdzenie = nieaktywne konto z zaproszeniem w języku z prośby, odrzucenie = uprzejmy mail.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const dbFile = path.join(srv.dataDir, 'quiz.db');
const withDb = (fn) => {
	const d = new Database(dbFile);
	try { return fn(d); } finally { d.close(); }
};
let n = 0;
// Prośby wstawiamy wprost do bazy – formularz /access ma własny test (access-form.test.mjs).
const addRequest = (email, name, locale = 'pl') =>
	withDb((d) => {
		const id = `ar_test${++n}`;
		d.prepare('INSERT INTO access_requests (id, email, name, locale, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, email, name, locale, '198.51.100.77', Date.now());
		return id;
	});
const hasRequest = (id) => withDb((d) => !!d.prepare('SELECT 1 FROM access_requests WHERE id = ?').get(id));
const accounts = (email) => withDb((d) => d.prepare('SELECT id, name, role, locale, password_hash FROM users WHERE email = ?').all(email));
const openInvites = (userId) => withDb((d) => d.prepare('SELECT count(*) n FROM invites WHERE user_id = ? AND used_at IS NULL').get(userId).n);
const outbox = () => {
	const f = path.join(srv.dataDir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const mailsTo = (to) => outbox().filter((m) => m.to === to);

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-prosby@example.test');
	const author = await makeAuthor(srv, admin, 'autor-prosby@example.test');
	const approve = (who, id, role = 'author') => who.req('/panel/users?/approveRequest', { method: 'POST', form: { id, role } });
	const reject = (who, id) => who.req('/panel/users?/rejectRequest', { method: 'POST', form: { id } });

	// ── Lista i licznik ────────────────────────────────────────────────────
	const ola = addRequest('ola.prosba@example.test', 'Ola Prośba', 'en');
	const list = (await admin.req('/panel/users')).text;
	ok(list.includes('Prośby o dostęp') && list.includes('ola.prosba@example.test') && list.includes('Ola Prośba'), 'admin widzi prośbę nad listą kont');
	ok(list.includes('aria-label="Użytkownicy, prośby o dostęp: 1"'), 'licznik próśb przy „Użytkownicy” w menu');
	ok(!list.includes('198.51.100.'), 'panel nie pokazuje adresu IP z prośby');

	// ── Autor: nie widzi i nie może nic zrobić ─────────────────────────────
	const authorList = await author.req('/panel/users');
	ok(authorList.status === 403 && !authorList.text.includes('ola.prosba@example.test'), `autor: 403 na Użytkownikach (${authorList.status})`);
	ok(!(await author.req('/panel')).text.includes('Użytkownicy, prośby o dostęp'), 'autor: bez licznika próśb w menu');
	const aa = await approve(author, ola);
	ok(aa.status === 403 && hasRequest(ola) && accounts('ola.prosba@example.test').length === 0, `autor nie zatwierdzi prośby (${aa.status})`);
	const ar = await reject(author, ola);
	ok(ar.status === 403 && hasRequest(ola) && mailsTo('ola.prosba@example.test').length === 0, `autor nie odrzuci prośby (${ar.status})`);

	// ── Złe id ─────────────────────────────────────────────────────────────
	ok((await approve(admin, 'ar_nie-ma-takiej')).status === 404, 'nieistniejąca prośba: 404');
	ok((await approve(admin, 'x'.repeat(5000))).status === 404, 'za długie id: 404 bez błędu serwera');
	ok((await admin.req('/panel/users?/rejectRequest', { method: 'POST', form: {} })).status === 404, 'brak id: 404 bez błędu serwera');

	// ── Zatwierdzenie ──────────────────────────────────────────────────────
	const ok1 = await approve(admin, ola);
	const acc = accounts('ola.prosba@example.test');
	ok(ok1.status === 200 && /\/invite\/[A-Za-z0-9_-]+/.test(ok1.text), `zatwierdzenie: link zaproszenia w odpowiedzi (${ok1.status})`);
	ok(acc.length === 1 && acc[0].password_hash === null && acc[0].role === 'author' && acc[0].locale === 'en' && acc[0].name === 'Ola Prośba', 'zatwierdzenie: nieaktywne konto autora w języku z prośby');
	ok(openInvites(acc[0].id) === 1, 'zatwierdzenie: zaproszenie w bazie');
	ok(!hasRequest(ola), 'zatwierdzenie: prośba znika');
	const inv = mailsTo('ola.prosba@example.test');
	ok(inv.length === 1 && /\/invite\/[A-Za-z0-9_-]+/.test(inv[0].text) && inv[0].html.includes('lang="en"'), 'zatwierdzenie: mail z zaproszeniem w języku z prośby');

	// Rola administratora z formularza.
	const ewa = addRequest('ewa.admin@example.test', 'Ewa Admin');
	await approve(admin, ewa, 'admin');
	ok(accounts('ewa.admin@example.test')[0]?.role === 'admin', 'zatwierdzenie z rolą administratora');

	// ── Podwójne zatwierdzenie ─────────────────────────────────────────────
	const dbl = addRequest('podwojnie@example.test', 'Jan Podwójny');
	const [d1, d2] = await Promise.all([approve(admin, dbl), approve(admin, dbl)]);
	ok([d1.status, d2.status].sort().join() === '200,404', `dwa kliknięcia naraz: 200 i 404 (${d1.status}, ${d2.status})`);
	ok(accounts('podwojnie@example.test').length === 1, 'dwa kliknięcia naraz: jedno konto');
	const again = await approve(admin, dbl);
	ok(again.status === 404 && accounts('podwojnie@example.test').length === 1, 'ponowne zatwierdzenie: 404, nadal jedno konto');

	// ── Konto powstało w międzyczasie ──────────────────────────────────────
	await admin.req('/panel/users?/invite', { method: 'POST', form: { name: 'Konto Wcześniej', email: 'wczesniej@example.test', role: 'author' } });
	const early = addRequest('wczesniej@example.test', 'Konto Wcześniej');
	const e = await approve(admin, early);
	ok(e.status === 200 && e.text.includes('już istnieje') && !hasRequest(early), 'konto już istnieje: komunikat i prośba usunięta');
	ok(accounts('wczesniej@example.test').length === 1, 'konto już istnieje: bez drugiego konta');

	// ── Odrzucenie ─────────────────────────────────────────────────────────
	const kasia = addRequest('kasia.odmowa@example.test', 'Kasia <b>Odmowa</b>', 'uk');
	const rj = await reject(admin, kasia);
	ok(rj.status === 200 && rj.text.includes('prośba odrzucona'), `odrzucenie: komunikat (${rj.status})`);
	ok(!hasRequest(kasia) && accounts('kasia.odmowa@example.test').length === 0, 'odrzucenie: prośba znika, konta nie ma');
	const rm = mailsTo('kasia.odmowa@example.test');
	ok(rm.length === 1 && rm[0].subject === 'Запит на доступ до Proem Quiz', 'odrzucenie: jeden mail w języku z prośby (UK)');
	ok(!rm[0].html.includes('<b>Odmowa</b>') && rm[0].html.includes('&lt;b&gt;'), 'odrzucenie: imię w mailu escapowane');
	ok(!/\/invite\//.test(rm[0].text), 'odrzucenie: mail bez linku');
	const rj2 = await reject(admin, kasia);
	ok(rj2.status === 404 && mailsTo('kasia.odmowa@example.test').length === 1, 'drugie odrzucenie: 404 i bez drugiego maila');

	// Po rozpatrzeniu wszystkich próśb sekcji i licznika nie ma.
	const after = (await admin.req('/panel/users')).text;
	ok(!after.includes('requests-title') && !after.includes('prośby o dostęp:'), 'bez próśb: bez sekcji i licznika');
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

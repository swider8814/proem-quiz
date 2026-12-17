// Prośby o dostęp 2/3 (#263): publiczny formularz /access – domeny, ta sama odpowiedź dla nowego adresu,
// istniejącego konta i czekającej prośby, limity, pułapka na boty, włącznik, mail do odbiorców.
//   node tests/run-e2e.mjs access-form.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { Browser, finish, makeAdmin, makeAuthor, ok, sleep, startServer } from './_helpers.mjs';

// TRUSTED_PROXIES: test podaje adres klienta w X-Forwarded-For, żeby limity na IP nie mieszały się między scenariuszami.
const srv = await startServer({ MAIL_TEST_OUTBOX: '1', TRUSTED_PROXIES: '127.0.0.1' });
const dbFile = path.join(srv.dataDir, 'quiz.db');
const withDb = (fn) => {
	const d = new Database(dbFile);
	try { return fn(d); } finally { d.close(); }
};
const rows = () => withDb((d) => d.prepare('SELECT email, name, locale FROM access_requests ORDER BY email').all());
const hasRow = (email) => rows().some((r) => r.email === email);
const dropRow = (email) => withDb((d) => d.prepare('DELETE FROM access_requests WHERE email = ?').run(email));
const outbox = () => {
	const f = path.join(srv.dataDir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const ADMIN = 'admin-dostep@example.test';
const accessMails = () => outbox().filter((m) => m.to === ADMIN && /^Prośba o dostęp: /.test(m.subject));

let ipN = 0;
const freshIp = () => `198.51.100.${++ipN}`;
const post = (form, ip = freshIp()) => new Browser(srv.base).req('/access', { method: 'POST', form: { locale: 'pl', ...form }, headers: { 'x-forwarded-for': ip } });
const main = (html) => html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
const SENT = 'Prośba wysłana. Odezwiemy się mailem.';
// Zapis odbywa się po odpowiedzi, z opóźnieniem 200–600 ms.
const settle = () => sleep(900);

try {
	const { browser: admin } = await makeAdmin(srv, ADMIN);
	const AUTHOR = 'autor.dostep@szkola.example';
	await makeAuthor(srv, admin, AUTHOR);
	const anon = new Browser(srv.base);

	// ── Wyłączony włącznik (domyślnie) ──────────────────────────────────────
	const off = await anon.req('/access');
	ok(off.status === 200 && off.text.includes('Prośby o dostęp są teraz wyłączone.') && !off.text.includes('name="email"'), 'wyłączone: komunikat zamiast formularza');
	ok(!(await anon.req('/login')).text.includes('href="/access"'), 'wyłączone: brak linku na stronie logowania');
	const offPost = await post({ name: 'Ola Testowa', email: 'ola.testowa@proem.pl' });
	await settle();
	ok(offPost.status === 403 && rows().length === 0, 'wyłączone: POST nic nie zapisuje');

	// ── Włączenie ───────────────────────────────────────────────────────────
	await admin.req('/panel/settings', { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'szkola.example' } });
	const login = (await anon.req('/login')).text;
	ok(login.includes('href="/access"') && login.includes('Nie masz konta? Poproś o dostęp'), 'włączone: link „Nie masz konta? Poproś o dostęp” na stronie logowania');
	const page = await anon.req('/access');
	ok(page.text.includes('name="name"') && page.text.includes('name="email"') && page.text.includes('name="locale"') && page.text.includes('name="website"'), 'włączone: formularz z polami i pułapką');
	ok(page.text.includes('po 30 dniach') && page.headers.get('cache-control') === 'no-store', 'informacja o danych (30 dni), strona bez cache');
	ok(page.text.includes('Wpisz służbowy adres e-mail w jednej z domen: szkola.example.'), 'wstęp z listą domen z Ustawień');
	await admin.req('/panel/settings', { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'szkola.example, druga.example' } });
	ok((await anon.req('/access')).text.includes('w jednej z domen: szkola.example, druga.example.'), 'wstęp pokazuje aktualną listę domen');
	await admin.req('/panel/settings', { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'szkola.example' } });
	ok(!(await anon.req('/access')).text.includes('fundacji'), 'bez „domeny fundacji” na stronie');

	// ── Domena spoza listy ──────────────────────────────────────────────────
	const bad = await post({ name: 'Ola Testowa', email: 'ola@inna.example' });
	ok(bad.status === 400 && bad.text.includes('Tego adresu nie przyjmujemy. Wpisz adres w jednej z domen: szkola.example.'), 'domena spoza listy → komunikat z listą domen');
	ok(bad.text.includes('value="Ola Testowa"'), 'po błędzie imię zostaje w polu');
	const sub = await post({ name: 'Ola Testowa', email: 'ola@sub.szkola.example' });
	ok(sub.status === 400 && sub.text.includes('Tego adresu nie przyjmujemy.'), 'subdomena → odrzucona');
	ok((await post({ name: ' ', email: 'ola@szkola.example' })).status === 400, 'puste imię → 400');
	ok((await post({ name: 'Ola', email: 'ola@szkola.example', locale: 'de' })).status === 400, 'nieznany język → 400');

	// ── Pułapka na boty ─────────────────────────────────────────────────────
	const trap = await post({ name: 'Bot', email: 'bot@szkola.example', website: 'http://spam.example' });
	await settle();
	ok(trap.status === 200 && trap.text.includes(SENT) && !hasRow('bot@szkola.example'), 'pułapka wypełniona → udany komunikat, nic nie zapisane');

	// ── Nowy adres, czekająca prośba, istniejące konto: ta sama odpowiedź ──
	const NEW = 'ola.testowa@szkola.example';
	const r1 = await post({ name: 'Ola <b>Testowa</b>', email: ' Ola.Testowa@Szkola.example ', locale: 'uk' });
	await settle();
	const r2 = await post({ name: 'Ktoś Inny', email: NEW });
	const r3 = await post({ name: 'Autor Dostęp', email: AUTHOR });
	await settle();
	ok([r1, r2, r3].every((r) => r.status === 200 && r.text.includes(SENT)), 'nowy adres, czekająca prośba i konto → komunikat „Prośba wysłana”');
	ok(main(r1.text) === main(r2.text) && main(r2.text) === main(r3.text), 'odpowiedź identyczna we wszystkich trzech przypadkach');
	const saved = rows();
	ok(saved.length === 1 && saved[0].email === NEW && saved[0].name === 'Ola <b>Testowa</b>' && saved[0].locale === 'uk', `zapisana tylko nowa prośba (${JSON.stringify(saved)})`);
	ok(!hasRow(AUTHOR), 'istniejące konto: prośba nie zapisana');

	// ── Mail do odbiorców ───────────────────────────────────────────────────
	const mails = accessMails();
	const m = mails[0];
	ok(mails.length === 1 && m.subject === 'Prośba o dostęp: Ola <b>Testowa</b>', `jeden mail do admina (${mails.length})`);
	ok(m && m.text.includes(NEW) && m.text.includes('Українська') && m.text.includes(`${srv.base}/panel/users`), 'mail: e-mail, język i link do /panel/users');
	ok(m && !m.html.includes('<b>Testowa') && m.html.includes('Ola &lt;b&gt;Testowa&lt;/b&gt;'), 'mail: imię escapowane w HTML');

	// ── Limit: 3 prośby na adres na godzinę ─────────────────────────────────
	const LIM = 'limit.adres@szkola.example';
	for (let i = 1; i <= 3; i++) {
		await post({ name: 'Limit Adres', email: LIM });
		await settle();
		ok(hasRow(LIM), `adres: prośba ${i} z 3 zapisana`);
		dropRow(LIM);
	}
	const over = await post({ name: 'Limit Adres', email: LIM });
	await settle();
	ok(over.status === 200 && over.text.includes(SENT) && !hasRow(LIM), 'adres: czwarta prośba w godzinie → ta sama odpowiedź, nic nie zapisane');

	// ── Szkolne Wi-Fi: 30 osób z jednego IP w ciągu godziny ─────────────────
	const IP = '203.0.113.9';
	const ipMail = (i) => `ip${i}@szkola.example`;
	for (let i = 1; i <= 30; i++) await post({ name: `Osoba ${i}`, email: ipMail(i) }, IP);
	await settle();
	const school = Array.from({ length: 30 }, (_, i) => ipMail(i + 1));
	ok(school.every(hasRow), `IP: 30 różnych adresów z jednego IP → wszystkie 30 próśb zapisanych (${school.filter(hasRow).length})`);
	for (const e of school) dropRow(e);

	// ── Limit: 100 próśb z jednego IP na godzinę ────────────────────────────
	for (let i = 31; i <= 100; i++) await post({ name: `Osoba ${i}`, email: ipMail(i) }, IP);
	await settle();
	ok(hasRow(ipMail(100)), 'IP: setna prośba zapisana');
	const ipOver = await post({ name: 'Osoba 101', email: ipMail(101) }, IP);
	await settle();
	ok(ipOver.text.includes(SENT) && !hasRow(ipMail(101)), 'IP: sto pierwsza prośba → ta sama odpowiedź, nic nie zapisane');

	// ── Najwyżej 100 oczekujących próśb ─────────────────────────────────────
	withDb((d) => {
		const ins = d.prepare("INSERT INTO access_requests (id, email, name, locale) VALUES (?, ?, ?, 'pl')");
		for (let i = rows().length; i < 100; i++) ins.run(`ar_zapas${i}`, `zapas${i}@szkola.example`, `Zapas ${i}`);
	});
	ok(rows().length === 100, '100 oczekujących próśb');
	const full = await post({ name: 'Za Dużo', email: 'za.duzo@szkola.example' });
	await settle();
	ok(full.text.includes(SENT) && !hasRow('za.duzo@szkola.example') && rows().length === 100, 'ponad 100 → ta sama odpowiedź, nic nie zapisane');
	ok(srv.log().includes('limit 100 oczekujących próśb'), 'ostrzeżenie w logu serwera');

	// ── Ponowne wyłączenie ──────────────────────────────────────────────────
	withDb((d) => d.prepare("DELETE FROM access_requests WHERE email LIKE 'zapas%'").run());
	await admin.req('/panel/settings', { method: 'POST', form: { section: 'access', domains: 'szkola.example' } });
	const offAgain = await post({ name: 'Po Wyłączeniu', email: 'po.wylaczeniu@szkola.example' });
	await settle();
	ok(offAgain.status === 403 && offAgain.text.includes('Prośby o dostęp są teraz wyłączone.') && !hasRow('po.wylaczeniu@szkola.example'), 'po wyłączeniu: POST nic nie zapisuje');
	ok(srv.alive(), 'serwer działa');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

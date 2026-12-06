// Użytkownicy: „ostatnio aktywny” (lastSeenAt) i ostatnie logowanie (lastLoginAt) – tylko dla admina.
// Zapis aktywności najwyżej raz na 15 min, logowanie dopiero po kodzie TOTP, brak danych dla autora,
// tekst „aktywny …” na liście, dymek z datami i sortowanie „Ostatnio aktywni”.
//   node tests/users-last-seen.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { Browser, finish, makeAdmin, makeAuthor, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const snap = async (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
const srv = await startServer();
const dbFile = path.join(srv.dataDir, 'quiz.db');
const row = (email) => {
	const d = new Database(dbFile, { readonly: true });
	try { return d.prepare('SELECT id, last_seen_at AS seen, last_login_at AS login FROM users WHERE email = ?').get(email); } finally { d.close(); }
};
const exec = (sql, ...args) => {
	const d = new Database(dbFile);
	try { d.prepare(sql).run(...args); } finally { d.close(); }
};
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const MIN = 60 * 1000;

try {
	const adm = await makeAdmin(srv, 'aktywnosc-admin@proem.pl');
	const admin = adm.browser;
	const ADMIN = adm.email;
	ok(!!row(ADMIN).login, 'konfiguracja 2FA (pełne logowanie) ustawia lastLoginAt');

	// ── lastSeenAt: tylko trasy panelu przy pełnej sesji, najwyżej jeden zapis na 15 min ──
	exec('UPDATE users SET last_seen_at = NULL WHERE email = ?', ADMIN);
	await admin.req('/health');
	await admin.req('/login');
	ok(row(ADMIN).seen === null, '/health i strony poza panelem nie zapisują aktywności');
	const p1 = await admin.req('/panel');
	const seen1 = row(ADMIN).seen;
	ok(p1.status === 200 && typeof seen1 === 'number' && Math.abs(Date.now() - seen1) < MIN, `wejście do panelu ustawia lastSeenAt (${seen1})`);
	await sleep(30);
	await admin.req('/panel');
	await admin.req('/panel/users');
	ok(row(ADMIN).seen === seen1, 'kolejne wejścia w ciągu 15 min nie zmieniają lastSeenAt (jeden zapis)');
	exec('UPDATE users SET last_seen_at = ? WHERE email = ?', Date.now() - 16 * MIN, ADMIN);
	await admin.req('/panel');
	ok(Math.abs(Date.now() - row(ADMIN).seen) < MIN, 'po 15 min kolejne wejście zapisuje nową aktywność');

	// ── lastLoginAt: dopiero po kodzie TOTP, nie po samym haśle ──
	const { generate } = await import('otplib');
	exec('UPDATE users SET last_login_at = NULL, last_seen_at = NULL, totp_last_step = NULL WHERE email = ?', ADMIN);
	const fresh = new Browser(srv.base);
	const pw = await fresh.req('/login', { method: 'POST', form: { email: ADMIN, password: adm.password } });
	ok(pw.status === 303 && pw.loc === '/login/2fa', `hasło → krok 2FA (${pw.status} ${pw.loc})`);
	ok(row(ADMIN).login === null, 'samo hasło nie ustawia lastLoginAt');
	const pending = await fresh.req('/panel');
	ok(pending.status === 303 && row(ADMIN).seen === null, 'sesja pośrednia (bez kodu) nie zapisuje aktywności');
	const bad = await fresh.req('/login/2fa', { method: 'POST', form: { code: '000000' } });
	ok(bad.status === 400 && row(ADMIN).login === null, 'zły kod TOTP nie ustawia lastLoginAt');
	const good = await fresh.req('/login/2fa', { method: 'POST', form: { code: await generate({ secret: adm.secret }) } });
	const login = row(ADMIN).login;
	ok(good.status === 303 && typeof login === 'number' && Math.abs(Date.now() - login) < MIN, `kod TOTP ustawia lastLoginAt (${good.status}, ${login})`);

	// ── Autor (nie admin) nie dostaje tych danych ──
	const author = await makeAuthor(srv, admin, 'zofia-aktywna@proem.pl');
	await author.req('/panel');
	ok(typeof row('zofia-aktywna@proem.pl').seen === 'number', 'aktywność autora też jest zapisywana');
	for (const p of ['/panel', '/panel/__data.json', '/panel/users', '/panel/users/__data.json']) {
		const r = await author.req(p);
		ok(!/lastSeenAt|lastLoginAt/.test(r.text), `autor: ${p} bez lastSeenAt/lastLoginAt (${r.status})`);
	}
	ok((await author.req('/panel/users')).status === 403, 'autor: lista użytkowników – 403');
	const adminData = (await admin.req('/panel/users/__data.json')).text;
	ok(/lastSeenAt/.test(adminData) && /lastLoginAt/.test(adminData), 'admin: dane listy zawierają lastSeenAt i lastLoginAt');

	// ── Lista w przeglądarce: „aktywny …”, dymek i sortowanie ──
	await makeAuthor(srv, admin, 'olek-wczoraj@proem.pl');
	await admin.req('/panel/users?/invite', { method: 'POST', form: { name: 'Ewa Zaproszona', email: 'ewa-czeka@proem.pl', role: 'author', locale: 'pl' } });
	exec('UPDATE users SET last_seen_at = ? WHERE email = ?', Date.now() - 3 * 1440 * MIN - 5 * MIN, 'zofia-aktywna@proem.pl');
	exec('UPDATE users SET last_seen_at = ? WHERE email = ?', Date.now() - 26 * 60 * MIN, 'olek-wczoraj@proem.pl');

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());
	await p.goto(`${srv.base}/panel/users`);
	const seenOf = (email) => p.locator('tr', { hasText: email }).locator('.seen');
	ok((await seenOf('zofia-aktywna@proem.pl').textContent()).trim() === 'aktywny 3 dni temu', 'zofia: „aktywny 3 dni temu”');
	ok((await seenOf('olek-wczoraj@proem.pl').textContent()).trim() === 'aktywny wczoraj', 'olek: „aktywny wczoraj”');
	ok((await seenOf('ewa-czeka@proem.pl').textContent()).trim() === 'nie logował(a) się', 'zaproszenie nieprzyjęte: „nie logował(a) się”');
	ok(/^aktywny (przed chwilą|\d+ min temu)$/.test((await seenOf(ADMIN).textContent()).trim()), 'admin: aktywny przed chwilą / kilka min temu');
	const title = await seenOf('zofia-aktywna@proem.pl').getAttribute('title');
	ok(/Ostatnia aktywność: /.test(title) && /Ostatnie logowanie: /.test(title), `dymek z dokładną datą i ostatnim logowaniem (${JSON.stringify(title)})`);
	ok(/Ostatnie logowanie: brak/.test(await seenOf('ewa-czeka@proem.pl').getAttribute('title')), 'zaproszenie: „Ostatnie logowanie: brak”');
	await seenOf('zofia-aktywna@proem.pl').click();
	const detail = p.locator('tr', { hasText: 'zofia-aktywna@proem.pl' }).locator('.seen-detail');
	ok(/Ostatnie logowanie: /.test(await detail.textContent()), 'dotknięcie pokazuje daty pod e-mailem (telefon bez dymków)');

	const emails = () => p.locator('.list tbody tr td.person .muted').allTextContents();
	ok((await emails())[0] === 'ewa-czeka@proem.pl', 'domyślnie: najpierw czekające na aktywację');
	await p.selectOption('.frow select[aria-label="Kolejność"]', 'seen');
	await p.waitForFunction(() => location.search.includes('sort=seen'));
	const order = await emails();
	ok(order.join() === [ADMIN, 'olek-wczoraj@proem.pl', 'zofia-aktywna@proem.pl', 'ewa-czeka@proem.pl'].join(), `„Ostatnio aktywni”: najnowsi pierwsi, bez aktywności na końcu (${order})`);
	ok(!(await p.locator('.count .link').count()), 'sortowanie nie jest filtrem (bez „Wyczyść filtry”)');
	await snap(p, 'ostatnio-aktywni-desktop');
	await p.goto(`${srv.base}/panel/users?sort=seen`);
	ok((await emails()).join() === order.join(), 'link z ?sort=seen: ta sama kolejność');
	await ctx.close();

	// Telefon: bez poziomego przewijania z nowym polem kolejności.
	const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
	await phone.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const m = waitForHydration(await phone.newPage());
	await m.goto(`${srv.base}/panel/users`);
	const w = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
	ok(w <= 1, `telefon: bez poziomego przewijania (${w} px)`);
	await m.locator('tr', { hasText: 'olek-wczoraj@proem.pl' }).locator('.seen').tap();
	ok(/Ostatnie logowanie: /.test(await m.locator('tr', { hasText: 'olek-wczoraj@proem.pl' }).locator('.seen-detail').textContent()), 'telefon: dotknięcie pokazuje daty');
	await snap(m, 'ostatnio-aktywni-telefon');
	await phone.close();
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

// Prośby o dostęp w Użytkownikach (#264) w przeglądarce: admin widzi prośbę i licznik w menu,
// zatwierdza jedną (link zaproszenia, konto na liście), drugą odrzuca przez okno z pytaniem.
//   node tests/access-review-ui.e2e.mjs   (wymaga npm run build)
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { appDialogs, finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const addRequest = (id, email, name, locale) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try { d.prepare('INSERT INTO access_requests (id, email, name, locale, created_at) VALUES (?, ?, ?, ?, ?)').run(id, email, name, locale, Date.now()); } finally { d.close(); }
};

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-prosby-ui@example.test');
	addRequest('ar_ui1', 'marta.ui@example.test', 'Marta Interfejs', 'pl');
	addRequest('ar_ui2', 'piotr.ui@example.test', 'Piotr Odmowa', 'en');

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());
	const dlg = await appDialogs(p);
	await p.goto(`${srv.base}/panel/users`);

	const badge = p.locator('nav a[href="/panel/users"] .badge');
	ok((await badge.textContent())?.trim() === '2', 'licznik próśb przy „Użytkownicy” w menu: 2');
	const section = p.locator('section.requests');
	ok(await section.isVisible(), 'sekcja „Prośby o dostęp” widoczna');
	const marta = section.locator('li', { hasText: 'marta.ui@example.test' });
	ok((await marta.textContent()).includes('Marta Interfejs') && (await marta.textContent()).includes('Polski'), 'przy prośbie imię, e-mail i język');
	ok((await marta.locator('select[name="role"]').inputValue()) === 'author', 'domyślna rola: autor');

	// Zatwierdzenie: link zaproszenia, konto na liście, prośba znika, licznik spada.
	await Promise.all([p.waitForSelector('.success code.copy'), marta.getByRole('button', { name: 'Zatwierdź' }).click()]);
	ok((await p.textContent('.success')).includes('Marta Interfejs'), 'po zatwierdzeniu: link zaproszenia dla tej osoby');
	await marta.waitFor({ state: 'detached' });
	ok((await marta.count()) === 0, 'zatwierdzona prośba znika z sekcji');
	ok((await p.locator('tr', { hasText: 'marta.ui@example.test' }).count()) === 1, 'nowe konto na liście');
	ok((await badge.textContent())?.trim() === '1', 'licznik spada do 1');

	// Odrzucenie: okno z pytaniem, „Anuluj” nic nie robi, „Odrzuć” usuwa prośbę.
	const piotr = p.locator('section.requests li', { hasText: 'piotr.ui@example.test' });
	let asked = '';
	dlg.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
	await piotr.getByRole('button', { name: 'Odrzuć' }).click();
	await p.waitForTimeout(300);
	ok(asked.includes('Piotr Odmowa') && (await piotr.count()) === 1, 'odrzucenie pyta, „Anuluj” zostawia prośbę');
	dlg.once('dialog', (d) => d.accept());
	await Promise.all([p.waitForSelector('p.success'), piotr.getByRole('button', { name: 'Odrzuć' }).click()]);
	await p.waitForSelector('section.requests', { state: 'detached' });
	ok((await p.locator('nav a[href="/panel/users"] .badge').count()) === 0, 'bez próśb: sekcja i licznik znikają');
	await ctx.close();
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

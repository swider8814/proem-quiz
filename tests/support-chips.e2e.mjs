// Pastylki filtrów na liście zgłoszeń (#255) w Chrome, telefon 390 px: ta sama wysokość co pastylki folderów
// na liście quizów, drugi rząd (rodzaj) i brak przewijania w bok.
//   node tests/support-chips.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-pastylki@example.test');
	// Lista quizów pokazuje pastylki dopiero, gdy jest jakiś quiz.
	await admin.req('/panel?/create', { method: 'POST', form: { title: 'Pastylki' } });
	await admin.req('/panel/support/new', { method: 'POST', form: { kind: 'idea', title: 'Ciemny motyw', body: 'Opis.' } });

	const ctx = await browser.newContext({ ...devices['iPhone 12'], viewport: { width: 390, height: 844 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());
	const heights = (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().height * 10) / 10), sel);

	await p.goto(srv.base + '/panel');
	const quiz = await heights('.folders a.chip');
	ok(quiz.length > 0, `lista quizów: pastylki folderów (${quiz})`);

	await p.goto(srv.base + '/panel/support?kind=idea');
	const navs = await p.locator('nav.chips').count();
	ok(navs === 2, `zgłoszenia: dwa rzędy pastylek (${navs})`);
	const sup = await heights('nav.chips a.chip');
	ok(sup.length === 10 && sup.every((h) => h === quiz[0]), `wysokość pastylek zgłoszeń = lista quizów (${quiz[0]}): ${sup}`);
	const on = await p.locator('nav.chips a.chip.on').allTextContents();
	ok(on.length === 2 && on[0].startsWith('Otwarte') && on[1].startsWith('Pomysł'), `zaznaczone: status i rodzaj (${on})`);
	ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'telefon: bez przewijania w bok');

	// Kliknięcie statusu zachowuje rodzaj.
	await p.click('nav.chips a.chip:has-text("Wszystkie"):not(:has-text("rodzaje"))');
	await p.waitForURL((u) => u.searchParams.get('status') === 'all');
	ok(new URL(p.url()).searchParams.get('kind') === 'idea', `po kliknięciu „Wszystkie” rodzaj zostaje (${p.url()})`);
	await ctx.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

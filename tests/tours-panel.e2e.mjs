// Przewodnik po panelu (#234) w Chrome: pojawia się sam raz, po „Pomiń” nie wraca po odświeżeniu,
// każdy krok wskazuje widoczny element (telefon 390 px: przycisk menu zamiast menu bocznego), dymek od dołu
// z dużymi Wstecz / Dalej, pusta lista z „Pokaż przewodnik po panelu”, przycisk w Pomocy.
//   node tests/tours-panel.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer({ TOURS_DISABLED: '' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const POP = '.driver-popover.pq-tour';
const isSaved = (r) => r.url().endsWith('/panel/api/tours') && r.request().method() === 'POST';
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-przewodnik-ui@example.test');
	const author = await makeAuthor(srv, admin, 'autor.przewodnik.ui@example.test');

	// ── Telefon 390 px, pusta lista ───────────────────────────────────────
	const phone = await browser.newContext({ ...devices['iPhone 12'], viewport: { width: 390, height: 844 }, locale: 'pl-PL' });
	await phone.addCookies([{ name: 'pq_session', value: author.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await phone.newPage());
	await p.goto(`${srv.base}/panel`);
	await p.waitForSelector(POP, { timeout: 5000 });
	ok(true, 'pierwsze wejście: przewodnik startuje sam');
	const count = () => p.locator(`${POP} .pq-tour-count`).textContent();
	const activeIs = (sel) => p.evaluate((s) => !!document.querySelector('.driver-active-element')?.matches(s), sel);
	ok((await count()) === 'Krok 1 z 3', `licznik „Krok 1 z 3” (${await count()})`);
	ok(await activeIs('.card.empty'), 'krok 1: pusta lista quizów');
	ok((await p.locator(`${POP} .pq-tour-close`).getAttribute('aria-label')) === 'Zamknij przewodnik', 'zamknięcie: aria-label');

	const pop = await p.locator(POP).evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom) }; });
	ok(pop.left === 0 && pop.right === 390 && Math.abs(pop.bottom - 844) <= 1, `telefon: dymek jako panel od dołu (${JSON.stringify(pop)})`);
	const btn = (sel) => p.locator(`${POP} ${sel}`).evaluate((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) }; });
	const [back, next, skip, close] = [await btn('.pq-tour-back'), await btn('.pq-tour-next'), await btn('.pq-tour-skip'), await btn('.pq-tour-close')];
	ok(back.top === next.top && back.h >= 44 && next.h >= 44, `Wstecz i Dalej obok siebie, ≥ 44 px (${back.h} / ${next.h})`);
	ok(skip.top > next.top && skip.h >= 44, `„Pomiń przewodnik” pod przyciskami, ≥ 44 px (${skip.h})`);
	ok(close.h >= 44 && close.w >= 44, `zamknięcie ≥ 44 px (${close.w}×${close.h})`);
	ok(await p.locator(`${POP} .pq-tour-narrow`).isVisible(), 'na telefonie napis „Pomiń przewodnik”');
	ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'bez przewijania w poziomie na 390 px');

	await p.click(`${POP} .pq-tour-next`);
	await p.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 2 z 3');
	ok(await activeIs('[data-tour="create"]'), 'krok 2: przycisk „Utwórz quiz”');
	await p.click(`${POP} .pq-tour-next`);
	await p.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 3 z 3');
	ok(await activeIs('button.burger'), 'krok 3 na telefonie: przycisk menu (Pomoc jest w menu)');
	ok((await p.locator(`${POP} .pq-tour-next`).textContent()) === 'Gotowe', 'ostatni krok: „Gotowe”');

	// „Pomiń” zapisuje „widziane” – po odświeżeniu przewodnik nie wraca.
	await Promise.all([p.waitForResponse(isSaved), p.click(`${POP} .pq-tour-skip`)]);
	ok((await p.locator(POP).count()) === 0, 'po „Pomiń” dymek znika');
	await p.reload();
	await p.waitForTimeout(1500);
	ok((await p.locator(POP).count()) === 0, 'po odświeżeniu przewodnik nie wraca');

	// Pusta lista: przycisk i link do przewodnika.
	const first = p.getByRole('button', { name: 'Utwórz pierwszy quiz' });
	ok((await first.evaluate((el) => el.getBoundingClientRect().height)) >= 44, '„Utwórz pierwszy quiz” ≥ 44 px');
	await first.click();
	ok((await p.evaluate(() => document.activeElement?.getAttribute('name'))) === 'title', '„Utwórz pierwszy quiz” stawia kursor w polu tytułu');
	await p.getByRole('button', { name: 'Pokaż przewodnik po panelu' }).click();
	await p.waitForSelector(POP, { timeout: 5000 });
	ok((await count()) === 'Krok 1 z 3', 'link na pustej liście uruchamia przewodnik od początku');
	await Promise.all([p.waitForResponse(isSaved), p.keyboard.press('Escape')]);
	ok((await p.locator(POP).count()) === 0, 'Esc zamyka przewodnik');
	await phone.close();

	// ── Komputer: Pomoc → „Przewodniki” → „Panel” ──────────────────
	const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pl-PL' });
	await desk.addCookies([{ name: 'pq_session', value: author.jar.pq_session, url: srv.base }]);
	const d = waitForHydration(await desk.newPage());
	await d.goto(`${srv.base}/panel/help`);
	await d.waitForTimeout(800);
	ok((await d.locator(POP).count()) === 0, 'Pomoc: przewodnik po panelu sam się nie pokazuje');
	await Promise.all([d.waitForURL('**/panel?tour=panel'), (async () => { await d.getByRole('button', { name: 'Przewodniki' }).click(); await d.getByRole('link', { name: /^Panel/ }).click(); })()]);
	await d.waitForSelector(POP, { timeout: 5000 });
	ok(true, 'Pomoc → przewodnik startuje na liście quizów');
	ok(!new URL(d.url()).searchParams.has('tour'), `adres bez ?tour po starcie (${d.url()})`);
	for (let i = 0; i < 2; i++) await d.click(`${POP} .pq-tour-next`);
	await d.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 3 z 3');
	ok(await d.evaluate(() => !!document.querySelector('.driver-active-element')?.matches('nav a[href="/panel/help"]')), 'krok 3 na komputerze: Pomoc w menu bocznym');
	await Promise.all([d.waitForResponse(isSaved), d.click(`${POP} .pq-tour-next`)]);
	ok((await d.locator(POP).count()) === 0, '„Gotowe” zamyka przewodnik');
	await d.reload();
	await d.waitForTimeout(1500);
	ok((await d.locator(POP).count()) === 0, 'po odświeżeniu przewodnik nie wraca');

	// Wstecz w przeglądarce w trakcie przewodnika: dymek i nakładka nie zostają na stronie Pomocy.
	await d.goto(`${srv.base}/panel/help`);
	await Promise.all([d.waitForURL('**/panel?tour=panel'), (async () => { await d.getByRole('button', { name: 'Przewodniki' }).click(); await d.getByRole('link', { name: /^Panel/ }).click(); })()]);
	await d.waitForSelector(POP, { timeout: 5000 });
	await d.goBack();
	await d.waitForURL('**/panel/help');
	await d.waitForTimeout(800);
	ok((await d.locator(POP).count()) === 0, 'Wstecz z aktywnym przewodnikiem: dymek znika');
	ok(await d.evaluate(() => !document.body.classList.contains('driver-active') && !document.querySelector('.driver-overlay')), 'Wstecz: bez nakładki przewodnika na Pomocy');
	await desk.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

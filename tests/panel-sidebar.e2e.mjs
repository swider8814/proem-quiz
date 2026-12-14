// Menu boczne panelu na tablecie: karta konta (imię, język, Wyloguj) mieści się w ekranie bez przewijania strony.
// Chrome na Androidzie liczy 100vh jak przy schowanym pasku adresu – dlatego menu ma wysokość 100dvh. Headless Chrome
// nie ma chowanego paska, więc test sprawdza też, że reguła z dvh faktycznie obowiązuje.
//   node tests/panel-sidebar.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'menu-tablet@example.test');
	for (const [w, h] of [[1280, 800], [1024, 600], [1340, 720]]) {
		const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/panel/support/new`);
		const m = await p.evaluate(() => {
			const side = document.querySelector('.sidebar');
			const who = document.querySelector('.sidebar .who');
			// Wysokość z 50dvh ↔ 100dvh: jeśli reguła dvh by zniknęła, zmiana nie zmieni wysokości menu w ten sam sposób.
			return { scrollY, bottom: who.getBoundingClientRect().bottom, inner: innerHeight, sideH: side.getBoundingClientRect().height, dvh: getComputedStyle(side).height };
		});
		ok(m.scrollY === 0 && m.bottom <= m.inner + 0.5 && Math.round(m.sideH) === m.inner, `${w}×${h}: konto w menu widoczne bez przewijania (dół ${Math.round(m.bottom)} / ekran ${m.inner})`);
		await ctx.close();
	}
	const css = await (async () => {
		const ctx = await browser.newContext();
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/panel`);
		await p.waitForSelector('.sidebar');
		const r = await p.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).flatMap(function all(r) { return r.cssRules && !r.style ? [...r.cssRules].flatMap(all) : [r]; }).filter((r) => r.selectorText?.startsWith('.sidebar') && r.style?.height).map((r) => r.style.height));
		await ctx.close();
		return r;
	})();
	ok(css.includes('100dvh'), `menu boczne ma wysokość 100dvh (${css.join(', ')})`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

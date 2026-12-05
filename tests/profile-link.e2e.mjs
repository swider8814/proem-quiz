// Panel: blok profilu (awatar + imię + rola) to jeden link do „Moje konto” – na komputerze i w menu telefonu.
//   node tests/profile-link.e2e.mjs   (wymaga npm run build)
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'profil@example.test');
	const cases = [
		['komputer', { viewport: { width: 1280, height: 800 } }, false],
		['telefon', { ...devices['iPhone SE'] }, true]
	];
	for (const [name, opts, burger] of cases) {
		const ctx = await browser.newContext({ ...opts, locale: 'pl-PL' });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		for (const target of ['.avatar', '.id strong']) {
			await p.goto(`${srv.base}/panel`);
			if (burger) await p.click('button.burger');
			const link = p.locator('a.profile');
			const r = await link.evaluate((a) => ({
				href: a.getAttribute('href'),
				label: a.getAttribute('aria-label'),
				single: a.parentElement.querySelectorAll('a').length === 1,
				h: Math.round(a.getBoundingClientRect().height),
				current: a.getAttribute('aria-current')
			}));
			ok(r.href === '/panel/security' && r.label === 'Moje konto' && r.single && !r.current, `${name}: blok profilu to jeden link „${r.label}” do ${r.href}`);
			ok(r.h >= 44, `${name}: wysokość linku profilu ${r.h} px (≥ 44)`);
			const named = await p.getByRole('link', { name: 'Moje konto', exact: true }).count();
			ok(named === 2, `${name}: dwa linki o nazwie „Moje konto” (menu + profil): ${named}`);
			await p.click(`a.profile ${target}`);
			await p.waitForURL('**/panel/security');
			ok(new URL(p.url()).pathname === '/panel/security', `${name}: klik w ${target} → /panel/security`);
			if (burger) await p.click('button.burger');
			ok((await p.locator('a.profile').getAttribute('aria-current')) === 'page', `${name}: aria-current="page" na stronie konta`);
		}
		// Klawiatura: link profilu dostaje widoczny focus.
		if (!burger) {
			await p.goto(`${srv.base}/panel`);
			await p.locator('a.profile').focus();
			await p.keyboard.press('Shift+Tab');
			await p.keyboard.press('Tab');
			const outline = await p.locator('a.profile').evaluate((a) => a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none');
			ok(outline, `${name}: widoczny focus z klawiatury`);
		}
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

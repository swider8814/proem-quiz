// Podgląd belki podsumowania roku dla admina (#310) w Chrome, telefon 390×844 i komputer: belka bez publikacji,
// znacznik „Podgląd” w jednej linii i bez nachodzenia na krzyżyk, przełącznik „Przed obejrzeniem / Po obejrzeniu”
// zmienia przycisk, krzyżyk chowa belkę tylko na ekranie (bez wpisu w summary_views), po odświeżeniu belka wraca.
//   node tests/summary-banner-preview-ui.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne. Podsumowanie nieopublikowane, przełącznik „Udostępnij autorom” wyłączony.
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const views = () => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		return d.prepare('SELECT COUNT(*) AS n FROM summary_views').get().n;
	} finally {
		d.close();
	}
};
const overlap = (a, b) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-podglad-ui@example.test');
	for (const [label, viewport] of [['telefon', { width: 390, height: 844 }], ['komputer', { width: 1280, height: 900 }]]) {
		const ctx = await browser.newContext({ viewport, isMobile: label === 'telefon', hasTouch: label === 'telefon', reducedMotion: 'reduce' });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const page = waitForHydration(await ctx.newPage());

		// Wejście z Ustawień.
		await page.goto(`${srv.base}/panel/settings`);
		await page.locator('a[href="/panel?podglad-belki=1"]').click();
		await page.waitForURL(/podglad-belki=1/);
		const banner = page.locator('section.sb');
		ok(await banner.isVisible(), `${label}: belka podglądu widoczna bez publikacji`);
		const tag = page.locator('#sb-title .sb-tag');
		ok((await tag.textContent())?.trim() === 'Podgląd', `${label}: znacznik „Podgląd” w nagłówku (czytnik ekranu czyta go z tytułem)`);

		const tagBox = await tag.boundingBox();
		const close = await page.locator('.sb-close button').boundingBox();
		const title = await page.locator('#sb-title').boundingBox();
		const box = await banner.boundingBox();
		const tagFont = await tag.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		ok(!!tagBox && !!close && !!title && !!box, `${label}: elementy belki mają wymiary`);
		if (tagBox && close && title && box) {
			ok(tagBox.height < tagFont * 2.2, `${label}: znacznik w jednej linii (${tagBox.height}px przy ${tagFont}px)`);
			ok(tagBox.x >= box.x && tagBox.x + tagBox.width <= box.x + box.width + 0.5, `${label}: znacznik mieści się w belce`);
			ok(!overlap(tagBox, close) && !overlap(title, close), `${label}: znacznik i nagłówek nie nachodzą na krzyżyk`);
			ok(close.width >= 44 && close.height >= 44, `${label}: krzyżyk ≥ 44 px`);
		}

		// Wariant „Przed obejrzeniem”.
		const watch = page.locator('.sb-btn').first();
		ok((await watch.textContent())?.trim() === 'Obejrzyj', `${label}: „Przed obejrzeniem” → „Obejrzyj”`);
		ok((await page.locator('.sb-variant a[aria-current="page"]').textContent())?.trim() === 'Przed obejrzeniem', `${label}: zaznaczony wariant „Przed obejrzeniem”`);
		for (const a of await page.locator('.sb-variant a').all()) {
			const r = await a.boundingBox();
			ok(!!r && r.height >= 44 && r.x + r.width <= (box?.x ?? 0) + (box?.width ?? 0) + 0.5, `${label}: przełącznik wariantu ≥ 44 px i w belce`);
		}

		// Wariant „Po obejrzeniu”.
		await page.locator('.sb-variant a', { hasText: 'Po obejrzeniu' }).click();
		await page.waitForURL(/podglad-belki=obejrzane/);
		await page.waitForFunction(() => document.querySelector('.sb-btn')?.textContent?.includes('Obejrzyj ponownie'), null, { timeout: 5000 }).catch(() => {});
		ok((await watch.textContent())?.trim() === 'Obejrzyj ponownie', `${label}: „Po obejrzeniu” → „Obejrzyj ponownie”`);
		ok((await page.locator('.sb-variant a[aria-current="page"]').textContent())?.trim() === 'Po obejrzeniu', `${label}: zaznaczony wariant „Po obejrzeniu”`);

		// Krzyżyk: belka znika tylko na ekranie.
		await page.locator('.sb-close button').click();
		await page.waitForSelector('section.sb', { state: 'detached', timeout: 5000 }).catch(() => {});
		ok((await page.locator('section.sb').count()) === 0, `${label}: krzyżyk chowa podgląd`);
		ok(views() === 0, `${label}: krzyżyk nie zapisuje nic w summary_views`);
		await page.reload();
		await waitForHydration(page);
		ok(await page.locator('section.sb').isVisible(), `${label}: po odświeżeniu podgląd wraca`);
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

// Powiększenie zrzutu ekranu w zgłoszeniu (lightbox): otwiera się w tej samej karcie, Esc / krzyżyk / tło
// zamykają, fokus wraca na miniaturę, „Otwórz w nowej karcie” działa; telefon i komputer.
//   node tests/support-lightbox.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
// Dane fikcyjne.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-lightbox@example.test');
	const author = await makeAuthor(srv, admin, 'autor.lightbox@example.test');
	const f = path.join(os.tmpdir(), `pq-lb-${Date.now()}.png`);
	execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=1280x800', '-frames:v', '1', f]);
	const fd = new FormData();
	for (const [k, v] of Object.entries({ kind: 'bug', title: 'Zrzut', body: 'Opis.', pin: '', quiz: '', tech: '' })) fd.append(k, v);
	fd.append('screenshot', new Blob([fs.readFileSync(f)], { type: 'image/png' }), 'zrzut.png');
	fs.rmSync(f);
	await author.req('/panel/support/new', { method: 'POST', body: fd });

	for (const [tag, who, url, opts] of [
		['komputer, admin', admin, '/panel/support/1', { viewport: { width: 1280, height: 800 } }],
		['telefon, zgłaszający', author, '/panel/support/mine/1', { ...devices['iPhone 12'], viewport: { width: 390, height: 844 } }]
	]) {
		const ctx = await browser.newContext(opts);
		await ctx.addCookies([{ name: 'pq_session', value: who.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(srv.base + url);
		const thumb = p.locator('a.thumb');
		const before = ctx.pages().length;
		await thumb.click();
		await p.waitForSelector('dialog.lb[open]');
		ok(ctx.pages().length === before && p.url().endsWith(url), `${tag}: powiększenie w tej samej karcie`);
		const r = await p.evaluate(() => { const i = document.querySelector('dialog.lb > img').getBoundingClientRect(); return { w: i.width, h: i.height, vw: innerWidth, vh: innerHeight }; });
		ok(r.w <= r.vw && r.h <= r.vh && r.w > r.vw * 0.5, `${tag}: obraz mieści się na ekranie (${Math.round(r.w)}×${Math.round(r.h)})`);
		const btn = await p.evaluate(() => [...document.querySelectorAll('dialog.lb .bar a, dialog.lb .bar button')].map((e) => Math.round(e.getBoundingClientRect().height)));
		ok(btn.every((h) => h >= 44), `${tag}: przyciski ≥ 44 px (${btn})`);
		ok((await p.locator('dialog.lb a.tab').getAttribute('target')) === '_blank', `${tag}: „Otwórz w nowej karcie”`);
		if (shots) await p.screenshot({ path: `${shots}/lightbox-${tag.split(',')[0]}.png` });
		await p.keyboard.press('Escape');
		await p.waitForSelector('dialog.lb:not([open])', { state: 'attached' });
		ok(await thumb.evaluate((el) => el === document.activeElement), `${tag}: Esc zamyka, fokus wraca na miniaturę`);
		await thumb.click();
		await p.click('dialog.lb .x');
		ok(!(await p.locator('dialog.lb[open]').count()), `${tag}: krzyżyk zamyka`);
		await thumb.click();
		await p.mouse.click(5, r.vh - 5);
		ok(!(await p.locator('dialog.lb[open]').count()), `${tag}: kliknięcie w tło zamyka`);
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

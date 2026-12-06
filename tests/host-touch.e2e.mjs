// Prowadzący na tablecie (dotyk): „×”, losowanie nicku i przyciski paska co najmniej 44 × 44 px.
// Pomiar dopiero po animacji wejścia gracza (in:scale startuje od 0.6 – wcześniej przycisk jest mniejszy).
//   node tests/host-touch.e2e.mjs   (wymaga npm run build)
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'dotyk@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Dotyk' } });
	const id = c.loc.split('/').pop();
	const quiz = { title: 'Dotyk', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'P?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
	await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });

	const sizes = async (page, sel) => page.$$eval(sel, (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.getAttribute('aria-label') ?? e.textContent.trim(), w: r.width, h: r.height }; }));

	for (const [name, dev] of [['tablet (dotyk)', { viewport: { width: 1080, height: 810 }, hasTouch: true, isMobile: true }], ['komputer (mysz)', { viewport: { width: 1600, height: 900 } }]]) {
		const ctx = await browser.newContext(dev);
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const phones = [];
		for (let i = 0; i < 2; i++) {
			const pc = await browser.newContext({ ...devices['iPhone 14'] });
			const ph = waitForHydration(await pc.newPage());
			await ph.goto(`${srv.base}/play?pin=${pin}`);
			await ph.click('button:has-text("Dołącz do gry")');
			await ph.waitForSelector('text=Jesteś w grze!');
			phones.push(pc);
		}
		await host.waitForFunction(() => document.querySelectorAll('.players .mini').length >= 4);
		await sleep(700); // koniec animacji wejścia (300 ms) z zapasem
		if (process.argv[2]) await host.screenshot({ path: `${process.argv[2]}/host-${name.split(" ")[0]}.png` });
		const coarse = await host.evaluate(() => matchMedia('(pointer: coarse)').matches);
		const mini = await sizes(host, '.players .mini');
		const tools = await sizes(host, '.controls .g-btn.tool');
		if (coarse) {
			const small = [...mini, ...tools].filter((s) => s.w < 43.5 || s.h < 43.5);
			ok(mini.length >= 4 && small.length === 0, `${name}: każdy „×”, losowanie nicku i przycisk paska ≥ 44 × 44 px ${JSON.stringify(small)}`);
		} else {
			ok(mini.every((s) => s.w < 44), `${name}: na komputerze przyciski bez zmian (mniejsze niż 44 px)`);
		}
		ok(name.startsWith('tablet') ? coarse : !coarse, `${name}: pointer ${coarse ? 'coarse' : 'fine'}`);
		for (const pc of phones) await pc.close();
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

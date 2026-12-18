// „Zgłoś problem” z okna prowadzącego (#231): menu „Więcej” w pasku, link z PIN-em i quizem w nowej karcie,
// gra w tle trwa; ekran dla widzów nie ma menu. Napis w języku quizu.
//   node tests/support-host.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'zgloszenia-gra@proem.pl');
	const quizFor = async (title, locale, themeId = 'theme_proem') => {
		const c = await admin.req('/panel?/create', { method: 'POST', form: { title } });
		const id = c.loc.split('/').pop();
		const quiz = { title, description: null, themeId, locale,
			settings: { defaultTimeLimit: 60, countdown: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, teamTalk: 0, lateJoin: false, phoneAnswerText: true },
			questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 60, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
		await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		return id;
	};
	const id = await quizFor('Zimowy quiz', 'pl');
	// „Więcej” ma wysokość przycisków-narzędzi (np. „Ustawienia”) i jest kwadratem – nie rozciąga się do większego „Start”.
	const moreMatchesTools = (page) => page.evaluate(() => {
		const m = document.querySelector('.controls .trigger')?.getBoundingClientRect();
		const t = document.querySelector('.controls .g-btn.tool:not(.lock)')?.getBoundingClientRect();
		return !!m && !!t && Math.abs(m.height - t.height) <= 1 && Math.abs(m.width - m.height) <= 1;
	});

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await ctx.newPage());
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');

	// Laptop bez dotyku, poczekalnia (wszystkie narzędzia naraz): pasek się zawija, nic nie wychodzi poza ekran.
	for (const [w, h] of [[1280, 800], [1024, 768], [1920, 1080]]) {
		await host.setViewportSize({ width: w, height: h });
		await host.waitForTimeout(200);
		const out = await host.evaluate(() => [...document.querySelectorAll('.controls .g-btn, .controls .trigger')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.textContent.trim() || b.getAttribute('aria-label')));
		ok(out.length === 0, `${w}×${h}: przyciski paska mieszczą się na ekranie (${out.join(', ')})`);
		ok(await moreMatchesTools(host), `${w}×${h}: „Więcej” tej samej wysokości co narzędzia obok, nie jak „Start”`);
	}
	await host.setViewportSize({ width: 1280, height: 800 });

	const more = host.locator('.controls button[aria-label="Więcej"]');
	ok(await more.isVisible(), 'pasek prowadzącego: przycisk „Więcej”');
	await more.click();
	const link = host.locator('a[data-report-problem]');
	await link.waitFor();
	ok((await link.textContent()).trim() === 'Zgłoś problem', 'menu „Więcej”: pozycja „Zgłoś problem”');
	const href = await link.getAttribute('href');
	ok(href === `/panel/support/new?pin=${pin}&quiz=${encodeURIComponent(id)}`, `link z PIN-em i quizem (${href})`);
	ok((await link.getAttribute('target')) === '_blank' && (await link.getAttribute('rel'))?.includes('noopener'), 'link otwiera nową kartę');
	if (shots) await host.screenshot({ path: `${shots}/host-menu.png` });

	const [tab] = await Promise.all([ctx.waitForEvent('page'), link.click()]);
	await tab.waitForLoadState();
	await waitForHydration(tab).locator('#sp-pin').waitFor();
	ok((await tab.inputValue('#sp-pin')) === pin && (await tab.inputValue('#sp-quiz')) === id, 'nowa karta: formularz z PIN-em i wybranym quizem');
	ok((await host.textContent('.pin')).replace(/\s/g, '') === pin && host.url().endsWith('/host'), 'gra w pierwszej karcie trwa');
	await tab.close();

	// Ekran dla widzów: bez paska i bez menu.
	const screen = waitForHydration(await ctx.newPage());
	await screen.goto(`${srv.base}/panel/quizzes/${id}/screen?pin=${pin}`);
	await screen.waitForSelector('.pin', { timeout: 10_000 }).catch(() => {});
	ok((await screen.locator('a[data-report-problem], button[aria-label="Więcej"]').count()) === 0, 'ekran dla widzów: bez „Zgłoś problem”');
	await screen.close();
	await ctx.close();

	// Napis w języku quizu (jak reszta widoku prowadzącego).
	const idEn = await quizFor('Winter quiz', 'en');
	const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await ctx2.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const h2 = waitForHydration(await ctx2.newPage());
	await h2.goto(`${srv.base}/panel/quizzes/${idEn}/host`);
	await h2.click('form[action="?/start"] button');
	await h2.waitForSelector('.pin');
	await h2.locator('.controls button[aria-label="More"]').click();
	ok((await h2.locator('a[data-report-problem]').textContent()).trim() === 'Report a problem', 'quiz po angielsku: „More” → „Report a problem”');
	await ctx2.close();

	// Telefon (dotyk), każdy styl motywu: kropki „Więcej” mają kolor tekstu sąsiednich przycisków (nie biały na jasnym tle)
	// i tę samą wysokość co one.
	for (const theme of ['theme_proem', 'theme_proem_vivid', 'theme_proem_calm', 'theme_proem_christmas']) {
		const qid = await quizFor(`Quiz ${theme}`, 'pl', theme);
		const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
		await c.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const h = waitForHydration(await c.newPage());
		await h.goto(`${srv.base}/panel/quizzes/${qid}/host`);
		await h.click('form[action="?/start"] button');
		await h.waitForSelector('.pin');
		const m = await h.evaluate(() => {
			const t = document.querySelector('.controls .trigger');
			const tt = t.getBoundingClientRect().top;
			const g = [...document.querySelectorAll('.controls .g-btn')].find((b) => Math.abs(b.getBoundingClientRect().top - tt) < 2 && b.classList.contains('ghost'));
			const st = (e) => getComputedStyle(e);
			return { style: document.querySelector('.game')?.dataset.style, tc: st(t).color, gc: st(g).color, th: Math.round(t.getBoundingClientRect().height), gh: Math.round(g.getBoundingClientRect().height) };
		});
		ok(m.tc === m.gc && m.th === m.gh, `${theme} (${m.style}): „Więcej” jak sąsiednie przyciski (kolor ${m.tc} vs ${m.gc}, wysokość ${m.th} vs ${m.gh})`);
		if (process.argv[2]) await h.screenshot({ path: `${process.argv[2]}/more-${theme}.png` });
		await c.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

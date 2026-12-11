// Ekran końcowy w trybie drużynowym (#174): 10 drużyn (miejsca 4–10 = 7, nieparzyście), część bez członków,
// długie listy członków. Na ekranie prowadzącego (z paskiem przycisków) i dla widzów, w kilku rozmiarach i stylach:
// brak kafelka podsumowania w liście, równe wiersze, członkowie mieszczą się w karcie, wszystko mieści się na ekranie,
// a podsumowanie (jeśli widoczne) jest czytelne.
//   node tests/podium-teams-ui.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { mkdirSync } from 'node:fs';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));

const MEMBERS = [[], ['Ola', 'Jaś', 'Staś'], ['Staś'], [], ['Ala', 'Jaś', 'Staś', 'Zosia', 'Kuba', 'Ola'], ['Ola', 'Zosia'], ['Kuba'], [], ['Zosia', 'Kuba', 'Ala'], ['Jaś'], ['Ala', 'Ola']];
const SIZES = {
	prowadzacy: [[1920, 1080], [1280, 720], [1222, 912]],
	widzowie: [[1920, 1080], [1366, 768], [1222, 912], [768, 1024], [1024, 768], [1180, 820]]
};

// Kontrast WCAG z kolorów rgb(a) (tło karty jest kryjące).
const contrast = (a, b) => {
	const lum = (c) => { const [r, g, bl] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
	const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
};

try {
	const { browser: admin } = await makeAdmin(srv, 'podium-teams@proem.pl');
	let ipSeq = 0;
	for (const [style, themeId] of [['jasny', 'theme_proem_calm'], ['plakatowy', 'theme_proem'], ['kolorowy', 'theme_proem_vivid']]) {
		const c = await admin.req('/panel?/create', { method: 'POST', form: { title: `Drużyny ${style}` } });
		const id = c.loc.split('/').pop();
		const quiz = {
			title: `Drużyny ${style}`, description: null, themeId, locale: 'pl',
			settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: true, lateJoin: true, phoneAnswerText: true, countdown: 0 },
			questions: [{ type: 'choice', prompt: 'Stolica Francji?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'choice', answers: ['Paryż', 'Lyon', 'Marsylia', 'Nicea'], correct: [0] } }]
		};
		const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		ok(save.status === 200, `${style}: quiz zapisany`);

		const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);

		const bots = [];
		for (let i = 0; i < 10; i++) {
			const ip = ++ipSeq;
			const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.${(ip >> 8) & 255}.${ip & 255}.7` } });
			await new Promise((r) => s.on('connect', r));
			await emit(s, 'check', { pin });
			const res = await emit(s, 'join', { pin, random: true, deviceId: `teams-${style}-${i}`, avatar: i % 20, members: MEMBERS[i] });
			if (res?.error) throw new Error(`join ${res.error}`);
			bots.push(s);
		}
		await host.waitForFunction(() => document.body.textContent.includes('10'));
		await host.keyboard.press('Space');
		await sleep(1500);
		for (const [i, s] of bots.entries()) { await emit(s, 'answer', { index: 0, choice: i % 3 === 2 ? 1 : 0 }); await sleep(60); }
		for (let k = 0; k < 6 && !(await host.locator('.podium').count()); k++) {
			await host.keyboard.press('Space');
			await host.waitForSelector('.podium', { timeout: 3000 }).catch(() => {});
		}
		ok((await host.locator('.podium').count()) === 1 && (await screen.locator('.podium').count()) === 1, `${style}: ekran podium u prowadzącego i widzów`);
		await sleep(12_000); // animacje stopni, liczników, medali i listy

		for (const [who, page] of [['prowadzacy', host], ['widzowie', screen]]) {
			for (const [w, h] of SIZES[who]) {
				await page.setViewportSize({ width: w, height: h });
				await sleep(800);
				const tag = `${style}, ${who}, ${w}×${h}:`;
				const r = await page.evaluate(() => {
					const g = (el) => el?.getBoundingClientRect();
					const board = g(document.querySelector('.board'));
					const podium = g(document.querySelector('.podium'));
					const list = g(document.querySelector('.rank.rest'));
					const sumEl = document.querySelector('.board .summary:not(.gone)');
					const rows = [...document.querySelectorAll('.rank.rest li')];
					const heights = rows.map((li) => g(li).height);
					const inside = rows.every((li) => {
						const lr = g(li);
						return [...li.querySelectorAll('.nm-main, .members')].every((t) => { const tr = g(t); return tr.top >= lr.top - 1 && tr.bottom <= lr.bottom + 1; });
					});
					const memFits = [...document.querySelectorAll('.rank.rest .mem-list')].every((m) => g(m).right <= g(m.closest('li')).right + 1);
					// Ostatnie miejsce przy nieparzystej liczbie stoi na środku (#197) – sprawdzane osobno, nie w kolumnach.
					const oddLast = rows.length % 2 === 1 && getComputedStyle(document.querySelector('.rank.rest')).gridTemplateColumns.split(' ').length === 4 ? rows[rows.length - 1] : null;
					const odd = oddLast ? { off: Math.abs((g(oddLast).left + g(oddLast).right) / 2 - (list.left + list.right) / 2), dw: Math.abs(g(oddLast).width - g(rows[0]).width) } : null;
					const left = rows.filter((li) => li !== oddLast).map((li) => g(li.querySelector('.nm-main')).left);
					const col = (x) => left.filter((l) => Math.abs(l - x) < 200);
					const cs = sumEl && getComputedStyle(sumEl);
					const rgb = (v) => (v.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
					return {
						cell: !!document.querySelector('.rank.rest li.sum-cell'),
						rows: rows.length, heights, inside, memFits, odd,
						leftSpread: Math.max(...[left[0], left[left.length - 1]].map((x) => Math.max(...col(x)) - Math.min(...col(x)))),
						bottom: Math.max(podium.bottom, list.bottom, sumEl ? g(sumEl).bottom : 0),
						boardBottom: board.bottom,
						overlap: podium.bottom > list.top + 1 || (sumEl && list.bottom > g(sumEl).top + 1),
						scroll: document.scrollingElement.scrollHeight > innerHeight + 1,
						sum: cs ? { fg: rgb(cs.color), bg: rgb(cs.backgroundColor) } : null
					};
				});
				ok(!r.cell, `${tag} brak kafelka podsumowania w liście`);
				ok(r.rows === 7, `${tag} 7 wierszy (miejsca 4–10)`);
				ok(Math.max(...r.heights) - Math.min(...r.heights) <= 1, `${tag} wiersze tej samej wysokości (${Math.min(...r.heights).toFixed(1)}–${Math.max(...r.heights).toFixed(1)} px)`);
				ok(r.inside && r.memFits, `${tag} nazwa i członkowie mieszczą się w karcie`);
				if (r.odd) ok(r.odd.off <= 2 && r.odd.dw <= 2, `${tag} ostatnie miejsce wyśrodkowane, w szerokości kolumny (odchylenie ${r.odd.off.toFixed(1)} px, różnica szerokości ${r.odd.dw.toFixed(1)} px)`);
				ok(r.leftSpread <= 1, `${tag} nazwy w kolumnie zaczynają się w jednej linii (${r.leftSpread.toFixed(1)} px)`);
				ok(!r.overlap && r.bottom <= r.boardBottom + 1 && !r.scroll, `${tag} podium, lista i podsumowanie mieszczą się w ekranie (${r.bottom.toFixed(0)} ≤ ${r.boardBottom.toFixed(0)})`);
				if (r.sum) ok(contrast(r.sum.fg, r.sum.bg) >= 4.5, `${tag} podsumowanie czytelne (kontrast ${contrast(r.sum.fg, r.sum.bg).toFixed(1)}:1)`);
				if (shots) await page.screenshot({ path: `${shots}/${style}-${who}-${w}x${h}.png` });
			}
		}
		for (const s of bots) s.close();
		await ctx.close();
	}
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

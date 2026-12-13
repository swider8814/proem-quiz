// Układ ekranu podium (ekran dla widzów) przy różnej liczbie graczy:
// podium, miejsca 4–10 i podsumowanie nie nachodzą na siebie i mieszczą się na ekranie 1920×1080 i 1366×768;
// podsumowanie gry nigdy nie jest kafelkiem w liście (#174) – zawsze pasek pod listą;
// punkty mieszczą się w stopniu podium, a medal wisi pod awatarem, poza stopniem (#197);
// miejsca 4–10 wierszami, ostatnie przy nieparzystej liczbie wyśrodkowane i w szerokości kolumny;
// „Tylko podium” (podiumPlaces: 3): bez listy, podium większe i wyśrodkowane w pionie.
//   node tests/podium-ui.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { mkdirSync } from 'node:fs';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });

// Boty łączą się z różnych „adresów” (x-forwarded-for), żeby nie trafić w limit połączeń z jednego IP.
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));

try {
	const { browser: admin } = await makeAdmin(srv, 'podium@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Podium' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Podium', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true, countdown: 0 },
		questions: [{ type: 'choice', prompt: 'Stolica Francji?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'choice', answers: ['Paryż', 'Lyon', 'Marsylia', 'Nicea'], correct: [0] } }]
	};
	const saveQuiz = async (podiumPlaces) => {
		const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify({ ...quiz, settings: { ...quiz.settings, podiumPlaces } }), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		ok(save.status === 200, `quiz zapisany (plansza: ${podiumPlaces})`);
	};

	let ipSeq = 0;
	// 4 → 1 miejsce poza podium, 8 → 5 (nieparzyste), 9 → 6 (parzyste), 40 → 7 (nieparzyste, pełna dziesiątka);
	// na końcu 40 graczy w trybie „Tylko podium”.
	for (const [N, places] of [[4, 10], [8, 10], [9, 10], [40, 10], [40, 3]]) {
		await saveQuiz(places);
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		await ctx.addInitScript(() => {
			const play = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function () {
				if (this.src.includes('/sounds/music-')) window.__music = this;
				return play.call(this).catch(() => {});
			};
		});
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
		await screen.setViewportSize({ width: 1920, height: 1080 });

		const bots = [];
		for (let i = 0; i < N; i++) {
			const ip = ++ipSeq;
			const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.${(ip >> 8) & 255}.${ip & 255}.9` } });
			await new Promise((r) => s.on('connect', r));
			await emit(s, 'check', { pin });
			// Długie nicki ze spacją (Codex, #176): nie mogą nachodzić na punkty w miejscach 4–10.
			const res = await emit(s, 'join', { pin, ...(i % 2 ? { nick: `Aleksandra Kowal ${i}` } : { random: true }), deviceId: `podium-${N}-${i}`, avatar: i % 20 });
			if (res?.error) throw new Error(`join ${res.error}`);
			bots.push(s);
		}
		await host.waitForFunction((n) => document.body.textContent.includes(String(n)), N);

		await host.keyboard.press('Space'); // pytanie
		await sleep(1500);
		// Różne czasy odpowiedzi = różne wyniki; co trzeci odpowiada źle.
		for (const [i, s] of bots.entries()) { await emit(s, 'answer', { index: 0, choice: i % 3 === 2 ? 1 : 0 }); await sleep(40); }
		for (let k = 0; k < 6 && !(await screen.locator('.podium').count()); k++) {
			await host.keyboard.press('Space');
			await screen.waitForSelector('.podium', { timeout: 3000 }).catch(() => {});
		}
		ok((await screen.locator('.podium').count()) === 1, `${N} graczy: ekran podium`);
		// Kolejność wejścia: najpierw miejsca 4–10 (od ostatniego), potem podium 3 → 2 → 1.
		if (places === 10 && N >= 8) {
			const op = (sel) => screen.evaluate((q) => { const el = document.querySelector(q); return el ? Number(getComputedStyle(el).opacity) : -1; }, sel);
			await sleep(1500);
			const lastRow = await op('.rank.rest li:last-child'), firstRow = await op('.rank.rest li:first-child'), third = await op('.step.s3');
			ok(lastRow > 0.5 && firstRow < 0.5 && third < 0.5, `${N} graczy: najpierw ostatnie miejsca z listy (${lastRow.toFixed(2)}), 4. miejsce jeszcze nie (${firstRow.toFixed(2)}), podium jeszcze nie (${third.toFixed(2)})`);
			await sleep(2500);
			const firstRow2 = await op('.rank.rest li:first-child'), first = await op('.step.s1');
			ok(firstRow2 > 0.9 && first < 0.5, `${N} graczy: cała lista widoczna (${firstRow2.toFixed(2)}), zanim wjedzie 1. miejsce (${first.toFixed(2)})`);
		}
		// „Wycisz muzykę” przed wejściem 1. miejsca (czeka jeszcze zaplanowane wyciszenie) działa od razu.
		if (places === 10 && N === 40) {
			const playing = await host.evaluate(() => window.__music && !window.__music.paused);
			await host.click('button:has-text("Wycisz muzykę")');
			const muted = await host.waitForFunction(() => window.__music?.paused === true, null, { timeout: 2000 }).then(() => true).catch(() => false);
			ok(playing && muted, `${N} graczy: „Wycisz muzykę” przed 1. miejscem wycisza od razu (grała: ${playing}, wyciszona: ${muted})`);
		}
		await sleep(12_000); // animacje wjazdu stopni, liczników, medali i listy

		const rest = places === 3 ? 0 : Math.min(N, 10) - 3;
		for (const [w, h] of [[1920, 1080], [1366, 768]]) {
			await screen.setViewportSize({ width: w, height: h });
			await sleep(600);
			const r = await screen.evaluate(() => {
				const g = (q) => document.querySelector(q)?.getBoundingClientRect();
				const p = g('.podium'), list = g('.rank.rest'), sum = g('.board .summary:not(.gone)'), b = g('.board');
				const cell = document.querySelector('.rank.rest li.sum-cell');
				const blocks = [...document.querySelectorAll('.podium .block')].map((el) => {
					const br = el.getBoundingClientRect();
					return [...el.children].every((ch) => { const cr = ch.getBoundingClientRect(); return cr.top >= br.top - 1 && cr.bottom <= br.bottom + 1; });
				});
				const medals = document.querySelectorAll('.podium .pod-top .medal').length;
				const medalsOnBlock = document.querySelectorAll('.podium .block .medal').length;
				const lis = [...document.querySelectorAll('.rank.rest li')];
				const listBox = list;
				let odd = null;
				if (lis.length >= 4 && lis.length % 2 === 1) {
					const last = lis[lis.length - 1].getBoundingClientRect(), first = lis[0].getBoundingClientRect();
					odd = { off: Math.abs((last.left + last.right) / 2 - (listBox.left + listBox.right) / 2), dw: Math.abs(last.width - first.width) };
				}
				const rowsOrder = lis.length >= 4 ? lis[0].getBoundingClientRect().top === lis[1].getBoundingClientRect().top : true;
				// #215: na ekranie widzów tytuł „Zwycięzcy” w rzędzie z PIN-em (na środku), bez osobnego rzędu nad planszą.
				const h1 = g('.bar.titled > .bar-title');
				// Obszar bezpieczeństwa ekranu widzów: 4,5vh od góry i dołu, 4vw od boków.
				const chip = g('.pinchip');
				const title = h1 ? {
					inBoard: !!document.querySelector('.board > h1'),
					sameRow: h1.top < chip.bottom && chip.top < h1.bottom,
					beforePin: h1.right <= chip.left + 0.5,
					offCenter: Math.abs((h1.left + h1.right) / 2 - innerWidth / 2),
					boardTop: b.top - h1.bottom
				} : null;
				const content = [p, list, sum].filter(Boolean);
				const safe = { top: Math.min(chip.top, h1.top) >= innerHeight * 0.045 - 1, bottom: Math.max(...content.map((x) => x.bottom)) <= innerHeight * 0.955 + 1, right: chip.right <= innerWidth * 0.96 + 1, left: Math.min(...content.map((x) => x.left)) >= innerWidth * 0.04 - 1 };
				const only = document.querySelector('.board.only') ? { ratio: p.height / b.height, above: p.top - b.top, below: (sum ? sum.top : b.bottom) - p.bottom } : null;
				const textFits = [cell, document.querySelector('.board .summary:not(.gone)')].filter(Boolean).every((el) => el.scrollWidth <= el.clientWidth + 1);
				const namesFit = [...document.querySelectorAll('.rank.rest li')].every((li) => { const n = li.querySelector('.nm')?.getBoundingClientRect(), sc = li.querySelector('.sc')?.getBoundingClientRect(); return !n || !sc || n.right <= sc.left + 1; });
				return {
					namesFit,
					fits: (!list || p.bottom <= list.top + 1) && (!sum || !list || list.bottom <= sum.top + 1) && (!sum || p.bottom <= sum.top + 1) && Math.max(p.bottom, list?.bottom ?? 0, sum?.bottom ?? 0) <= b.bottom + 1,
					rows: document.querySelectorAll('.rank.rest li:not(.sum-cell)').length,
					cell: !!cell, bar: !!sum, blocks, medals, medalsOnBlock, textFits, odd, rowsOrder, only, safe, title
				};
			});
			const tag = `${N} graczy, ${w}×${h}:`;
			const t = r.title;
			ok(t && !t.inBoard && t.sameRow && t.beforePin && t.offCenter <= 2 && t.boardTop <= 0.03 * h,
				`${tag} tytuł w rzędzie z PIN-em, na środku, nie nachodzi na PIN; plansza zaraz pod nim (${JSON.stringify(t)})`);
			ok(r.fits, `${tag} podium, lista i podsumowanie nie nachodzą na siebie i mieszczą się na ekranie`);
			ok(Object.values(r.safe).every(Boolean), `${tag} obszar bezpieczeństwa: PIN i treść z dala od krawędzi (${JSON.stringify(r.safe)})`);
			ok(r.rows === rest, `${tag} lista miejsc 4–${3 + rest} (${r.rows})`);
			ok(!r.cell && r.bar, `${tag} podsumowanie jako pasek pod listą, bez kafelka w liście`);
			ok(r.namesFit, `${tag} długie nicki nie nachodzą na punkty`);
			ok(r.textFits, `${tag} tekst podsumowania się mieści`);
			ok(r.medals === 3 && r.medalsOnBlock === 0 && r.blocks.length === 3 && r.blocks.every(Boolean), `${tag} medale pod awatarami (nie na stopniach), punkty mieszczą się w stopniach`);
			if (rest >= 4) ok(r.rowsOrder, `${tag} miejsca 4 i 5 obok siebie (układ wierszami)`);
			if (r.odd) ok(r.odd.off <= 2 && r.odd.dw <= 2, `${tag} ostatnie miejsce wyśrodkowane i w szerokości kolumny (odchylenie ${r.odd.off.toFixed(1)} px, różnica szerokości ${r.odd.dw.toFixed(1)} px)`);
			if (shots) await screen.screenshot({ path: `${shots}/podium-${N}-${places}-${w}x${h}.png` });
			if (places === 3) {
				ok(!!r.only, `${tag} tryb „Tylko podium”`);
				ok(r.only && r.only.ratio >= 0.5, `${tag} podium zajmuje co najmniej połowę wysokości planszy (${((r.only?.ratio ?? 0) * 100).toFixed(0)}%)`);
				ok(r.only && Math.abs(r.only.above - r.only.below) <= 60, `${tag} podium wyśrodkowane w pionie (nad: ${r.only?.above.toFixed(0)} px, pod: ${r.only?.below.toFixed(0)} px)`);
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

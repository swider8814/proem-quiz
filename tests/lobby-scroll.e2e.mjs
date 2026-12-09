// Poczekalnia (#164): lista graczy przewija się do ostatnio dołączonego – w oknie prowadzącego i na ekranie
// dla widzów. Gdy prowadzący przewinie listę w górę, kolejne dołączenie jej nie rusza; po powrocie na dół
// śledzenie wraca. Lista ma cienki pasek przewijania z motywu (klasa .g-scroll).
//   node tests/lobby-scroll.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

// Boty łączą się z różnych „adresów” (x-forwarded-for), żeby nie trafić w limit połączeń z jednego IP.
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));
const bots = [];

try {
	const { browser: admin } = await makeAdmin(srv, 'poczekalnia@example.com');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Przewijanie' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Przewijanie', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: false, phoneAnswerText: true, countdown: 0 },
		questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }]
	};
	const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz zapisany');

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await ctx.newPage());
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');
	const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
	await screen.setViewportSize({ width: 1280, height: 720 });
	await screen.waitForSelector('.pin');

	let seq = 0;
	const join = async () => {
		const i = ++seq;
		const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.1.${(i >> 8) & 255}.${i & 255}` } });
		await new Promise((r) => s.on('connect', r));
		await emit(s, 'check', { pin });
		const res = await emit(s, 'join', { pin, random: true, deviceId: `przewijanie-${i}`, avatar: i % 20 });
		if (res?.error) throw new Error(`join ${res.error}`);
		bots.push(s);
	};
	const count = (page, n) => page.waitForFunction((k) => document.querySelectorAll('ul.players li.player').length === k, n, { timeout: 15000 });
	/** Stan listy: czy się przewija, pozycja i czy ostatni wpis jest w widoku listy. */
	const listState = (page) => page.evaluate(() => {
		const ul = document.querySelector('ul.players');
		const li = ul.querySelector('li.player:last-of-type');
		const u = ul.getBoundingClientRect();
		const r = li.getBoundingClientRect();
		const cs = getComputedStyle(ul);
		return {
			scrolls: ul.scrollHeight > ul.clientHeight + 20,
			top: ul.scrollTop,
			lastVisible: r.top >= u.top - 2 && r.bottom <= u.bottom + 2,
			thin: cs.scrollbarWidth === 'thin'
		};
	});

	const N = 90;
	for (let i = 0; i < N; i++) await join();
	await count(host, N);
	await count(screen, N);
	await sleep(1200); // płynne przewijanie i animacja wejścia

	for (const [name, page] of [['prowadzący', host], ['ekran dla widzów', screen]]) {
		const st = await listState(page);
		ok(st.scrolls, `${name}: przy ${N} graczach lista się przewija`);
		ok(st.lastVisible, `${name}: ostatnio dołączony jest w widoku listy`);
		ok(st.thin, `${name}: lista ma cienki pasek przewijania (.g-scroll)`);
	}

	// Prowadzący przewija listę w górę – nowy gracz nie zmienia pozycji.
	await host.hover('ul.players li.player');
	await host.mouse.wheel(0, -100000);
	await sleep(600);
	const before = (await listState(host)).top;
	ok(before < 5, 'prowadzący przewinął listę na górę');
	await join();
	await count(host, N + 1);
	await sleep(1200);
	const after = await listState(host);
	ok(Math.abs(after.top - before) < 2, `po ręcznym przewinięciu w górę dołączenie nie rusza listy (${before} → ${after.top})`);
	ok(!after.lastVisible, 'nowy gracz jest poza widokiem – lista została na miejscu');
	// Ekran dla widzów ma własną listę i dalej śledzi nowych.
	await count(screen, N + 1);
	await sleep(1200);
	ok((await listState(screen)).lastVisible, 'ekran dla widzów: nowy gracz w widoku mimo przewinięcia u prowadzącego');

	// Powrót na dół – śledzenie wraca.
	await host.mouse.wheel(0, 100000);
	await sleep(600);
	await join();
	await count(host, N + 2);
	await sleep(1200);
	ok((await listState(host)).lastVisible, 'po powrocie na dół nowy gracz znów jest w widoku');

	// Wyjście gracza (nie nowy wpis) nie przewija listy przewiniętej w górę.
	await host.mouse.wheel(0, -100000);
	await sleep(600);
	const top0 = (await listState(host)).top;
	bots.pop().disconnect();
	await sleep(1500);
	ok(Math.abs((await listState(host)).top - top0) < 2, 'zmiana statusu połączenia nie przewija listy');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	for (const s of bots) s.disconnect();
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

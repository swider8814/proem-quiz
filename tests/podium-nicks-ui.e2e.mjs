// Nicki na podium (#208): łamią się tylko między słowami – żadne słowo nie jest dzielone na dwie linie,
// zbyt długie słowo zmniejsza czcionkę, a dopiero słowo dłuższe niż stopień (20 liter bez spacji) może się złamać.
// Ekran widzów 768×1024 (iPad pionowo), 1024×768, 1366×768 i 1920×1080, oba tryby planszy (#197).
//   node tests/podium-nicks-ui.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { mkdirSync } from 'node:fs';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));
// Kolejność odpowiedzi = kolejność na podium: dwa długie nicki ze spacją i jeden bez spacji (20 znaków).
const NICKS = ['Uśmiechnięty Kot', 'Pomysłowa Wiewiórka', 'Aaaaaaaaaaaaaaaaaaaa'];

try {
	const { browser: admin } = await makeAdmin(srv, 'podium-nicks@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Nicki' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Nicki', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true, countdown: 0 },
		questions: [{ type: 'choice', prompt: 'Stolica Francji?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'choice', answers: ['Paryż', 'Lyon', 'Marsylia', 'Nicea'], correct: [0] } }]
	};
	let ipSeq = 0;
	for (const places of [10, 3]) {
		const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify({ ...quiz, settings: { ...quiz.settings, podiumPlaces: places } }), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		ok(save.status === 200, `quiz zapisany (plansza: ${places})`);
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);

		const bots = [];
		for (let i = 0; i < 6; i++) {
			const ip = ++ipSeq;
			const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.${(ip >> 8) & 255}.${ip & 255}.11` } });
			await new Promise((r) => s.on('connect', r));
			await emit(s, 'check', { pin });
			const res = await emit(s, 'join', { pin, ...(NICKS[i] ? { nick: NICKS[i] } : { random: true }), deviceId: `nicks-${places}-${i}`, avatar: i });
			if (res?.error) throw new Error(`join ${res.error}`);
			bots.push(s);
		}
		await host.waitForFunction(() => document.body.textContent.includes('6'));
		await host.keyboard.press('Space');
		await sleep(1500);
		for (const s of bots) { await emit(s, 'answer', { index: 0, choice: 0 }); await sleep(250); }
		for (let k = 0; k < 6 && !(await screen.locator('.podium').count()); k++) {
			await host.keyboard.press('Space');
			await screen.waitForSelector('.podium', { timeout: 3000 }).catch(() => {});
		}
		ok((await screen.locator('.podium').count()) === 1, `plansza ${places}: ekran podium`);
		await sleep(11_000);

		for (const [w, h] of [[768, 1024], [1024, 768], [1366, 768], [1920, 1080]]) {
			await screen.setViewportSize({ width: w, height: h });
			await sleep(700);
			const r = await screen.evaluate(() => [...document.querySelectorAll('.podium .who')].map((who) => {
				const step = who.closest('.step').getBoundingClientRect();
				const words = [...who.querySelectorAll('.w')];
				return {
					nick: who.textContent,
					spaces: words.length > 1,
					wordsWhole: words.every((el) => el.getClientRects().length === 1),
					inside: words.every((el) => { const b = el.getBoundingClientRect(); return b.left >= step.left - 1 && b.right <= step.right + 1; }) && who.scrollWidth <= who.clientWidth + 1,
					font: parseFloat(getComputedStyle(who).fontSize),
					forced: who.classList.contains('force-break')
				};
			}));
			const tag = `plansza ${places}, ${w}×${h}:`;
			ok(r.length === 3, `${tag} trzy nicki na podium`);
			for (const n of r) {
				if (n.spaces) ok(n.wordsWhole && !n.forced, `${tag} „${n.nick}” łamie się tylko między słowami`);
				ok(n.inside, `${tag} „${n.nick}” mieści się w szerokości stopnia`);
				ok(n.font >= 10, `${tag} „${n.nick}” czytelny (${n.font.toFixed(1)} px)`);
			}
			if (shots) await screen.screenshot({ path: `${shots}/nicki-${places}-${w}x${h}.png` });
		}
		for (const s of bots) s.close();
		await ctx.close();
	}
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

// Szybkie ustawienia gry (#216): „Plansza na koniec gry” zmieniona w poczekalni na „Tylko podium (1–3)”
// – po ostatnim pytaniu ekran widzów pokazuje samo podium, bez miejsc 4–10, choć quiz ma „Pierwszą dziesiątkę”.
//   node tests/podium-settings-ui.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

// Boty łączą się z różnych „adresów” (x-forwarded-for), żeby nie trafić w limit połączeń z jednego IP.
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));

try {
	const { browser: admin } = await makeAdmin(srv, 'plansza@example.com');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Plansza' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Plansza', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true, countdown: 0, podiumPlaces: 10 },
		questions: [{ type: 'choice', prompt: 'Ile nóg ma pająk?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'choice', answers: ['8', '6', '4', '10'], correct: [0] } }]
	};
	const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz zapisany (plansza: pierwsza dziesiątka)');

	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await ctx.newPage());
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');
	const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
	await screen.setViewportSize({ width: 1920, height: 1080 });

	// Szybkie ustawienia: pole wyboru w sekcji przebiegu gry, domyślnie wartość z quizu.
	await host.click('button[aria-haspopup="dialog"]:has-text("Ustawienia")');
	await host.waitForSelector('dialog.gsettings[open] select[data-setting="podiumPlaces"]');
	ok((await host.inputValue('select[data-setting="podiumPlaces"]')) === '10', 'szybkie ustawienia: „Plansza na koniec gry” pokazuje wartość z quizu (pierwsza dziesiątka)');
	const opts = await host.locator('select[data-setting="podiumPlaces"] option').allTextContents();
	ok(opts.join('|') === 'Pierwsza dziesiątka|Tylko podium (1–3)', `opcje jak w edytorze (${opts.join(' / ')})`);
	await host.selectOption('select[data-setting="podiumPlaces"]', '3');
	await sleep(500);
	ok((await host.inputValue('select[data-setting="podiumPlaces"]')) === '3', 'serwer przyjął „Tylko podium” (pole nie wróciło do poprzedniej wartości)');
	await host.click('dialog.gsettings .gs-foot button');

	const bots = [];
	for (let i = 0; i < 6; i++) {
		const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.9.${i + 1}.9` } });
		await new Promise((r) => s.on('connect', r));
		await emit(s, 'check', { pin });
		const res = await emit(s, 'join', { pin, nick: `Testowy Gracz ${i + 1}`, deviceId: `plansza-${i}`, avatar: i });
		if (res?.error) throw new Error(`join ${res.error}`);
		bots.push(s);
	}
	await host.waitForFunction(() => document.body.textContent.includes('6'));

	await host.keyboard.press('Space'); // pytanie
	await sleep(1500);
	for (const [i, s] of bots.entries()) { await emit(s, 'answer', { index: 0, choice: i % 3 === 2 ? 1 : 0 }); await sleep(40); }
	for (let k = 0; k < 6 && !(await screen.locator('.podium').count()); k++) {
		await host.keyboard.press('Space');
		await screen.waitForSelector('.podium', { timeout: 3000 }).catch(() => {});
	}
	ok((await screen.locator('.podium').count()) === 1, 'ekran podium');
	await sleep(8000); // animacje wjazdu
	const only = await screen.locator('.board.only').count();
	const rows = await screen.locator('.rank.rest li:not(.sum-cell)').count();
	ok(only === 1 && rows === 0, `po zmianie w szybkich ustawieniach: samo podium, bez miejsc 4–10 (lista: ${rows})`);
	for (const s of bots) s.close();
	await ctx.close();
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

// Losowy nick idzie za awatarem (#198) na telefonie 320 px: zmiana postaci → to samo zwierzę w nicku,
// wpisany nick bez zmian, nick mieści się w podglądzie i w chipie u góry ekranu gracza.
//   node tests/nick-avatar.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const phone = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const shown = (p) => p.textContent('.nick-show span');
const waitNickEnds = (p, end) => p.waitForFunction((e) => document.querySelector('.nick-show span')?.textContent?.endsWith(e), end);
/** Prawa krawędź elementu mieści się w szerokości ekranu (320 px). */
const fits = async (p, sel) => {
	const b = await p.locator(sel).first().boundingBox();
	return !!b && b.x >= 0 && b.x + b.width <= 320.5;
};

try {
	const { browser: admin } = await makeAdmin(srv, 'awatar@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Postacie' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Postacie', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'Prawda?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }]
	};
	const save = await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz zapisany');

	const hctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await hctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await hctx.newPage());
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');

	// Telefon 1: losowy nick idzie za postacią.
	const ph = waitForHydration(await (await browser.newContext(phone)).newPage());
	await ph.goto(`${srv.base}/play`);
	await ph.fill('#pin', pin);
	await ph.click('button:has-text("Dalej")');
	await ph.waitForSelector('.nick-show');
	await ph.click('button[role="radio"][aria-label="kaczuszka"]');
	await waitNickEnds(ph, ' Kaczuszka');
	const duck = await shown(ph);
	ok(true, `kaczuszka → „${duck}”`);
	await ph.click('button[role="radio"][aria-label="wilk"]');
	await waitNickEnds(ph, ' Wilk');
	const wolf = await shown(ph);
	ok(wolf.slice(0, 4) === duck.slice(0, 4), `wilk → „${wolf}”: ten sam przymiotnik w formie męskiej`);
	ok(await fits(ph, '.nick-show'), 'podgląd nicka mieści się na ekranie 320 px');
	await ph.click('button:has-text("Wylosuj inny")');
	await ph.waitForTimeout(500); // może wylosować ten sam nick – nie czekamy na zmianę tekstu
	ok((await shown(ph)).endsWith(' Wilk'), '„Wylosuj inny” – nadal wilk');
	const finalNick = await shown(ph);
	await ph.click('button:has-text("Dołącz do gry")');
	await ph.waitForSelector('text=Jesteś w grze!');
	await host.waitForSelector(`.player:has-text("${finalNick}")`);
	ok(true, `gracz „${finalNick}” widoczny u prowadzącego`);
	ok(await fits(ph, '.g-chip.nick'), 'chip z nickiem u góry ekranu gracza mieści się na 320 px');

	// Telefon 2: wpisany nick (20 znaków) nie zmienia się po zmianie postaci.
	const ph2 = waitForHydration(await (await browser.newContext(phone)).newPage());
	await ph2.goto(`${srv.base}/play`);
	await ph2.fill('#pin', pin);
	await ph2.click('button:has-text("Dalej")');
	await ph2.waitForSelector('.nick-show');
	await ph2.click('button:has-text("Wpisz własny nick")');
	const own = 'Uśmiechnięty Pingwin';
	await ph2.fill('input[aria-label="Twój nick"]', own);
	await ph2.click('button[role="radio"][aria-label="sowa"]');
	await ph2.waitForTimeout(500);
	ok((await ph2.inputValue('input[aria-label="Twój nick"]')) === own, 'wpisany nick bez zmian po zmianie postaci');
	await ph2.click('button:has-text("Dołącz do gry")');
	await ph2.waitForSelector('text=Jesteś w grze!');
	await host.waitForSelector(`.player:has-text("${own}")`);
	ok(await fits(ph2, '.g-chip.nick'), 'najdłuższy nick (20 znaków) mieści się w chipie na 320 px');

	// Telefon 3 (uwaga Codexa w PR #203): wolne łącze – kaczuszka, „Dołącz do gry” i wilk, zanim przyjdzie podpowiedź.
	// Telefon nie może wysłać starego nicka („… Sowa”) z awatarem wilka. Prośby `suggest` opóźniamy o 1,5 s.
	const ctx3 = await browser.newContext(phone);
	await ctx3.addInitScript(() => {
		const slow = (data) => window.__slowSuggest && typeof data === 'string' && data.includes('"suggest"');
		const ws = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (slow(data)) setTimeout(() => ws.call(this, data), 1500);
			else ws.call(this, data);
		};
		const xhr = XMLHttpRequest.prototype.send;
		XMLHttpRequest.prototype.send = function (body) {
			if (slow(body)) setTimeout(() => xhr.call(this, body), 1500);
			else xhr.call(this, body);
		};
	});
	const ph3 = waitForHydration(await ctx3.newPage());
	await ph3.goto(`${srv.base}/play`);
	await ph3.fill('#pin', pin);
	await ph3.click('button:has-text("Dalej")');
	await ph3.waitForSelector('.nick-show');
	await ph3.click('button[role="radio"][aria-label="sowa"]');
	await waitNickEnds(ph3, ' Sowa');
	await ph3.evaluate(() => (window.__slowSuggest = true));
	await ph3.click('button[role="radio"][aria-label="kaczuszka"]');
	await ph3.click('button:has-text("Dołącz do gry")');
	await ph3.click('button[role="radio"][aria-label="wilk"]', { timeout: 1000 }).catch(() => {});
	await ph3.waitForSelector('text=Jesteś w grze!');
	const joined3 = (await ph3.textContent('.g-chip.nick .nick-text'))?.trim() ?? '';
	ok(joined3.endsWith(' Kaczuszka'), `wolne łącze: dołączył „${joined3}” z kaczuszką, a nie ze starym zwierzęciem`);
	await host.waitForSelector(`.player:has-text("${joined3}")`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

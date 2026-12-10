// Plakietka „Dołączanie zamknięte” w poczekalni (#187): zastępuje zdanie „Wejdź na … i wpisz PIN”, stoi nad cyframi
// PIN-u (bez position: absolute), ma czerwone tło i biały tekst w każdym stylu (plakatowy, jasny, kolorowy), a PIN,
// QR i chip „PIN” w nagłówku są przygaszone. Kłódka tam i z powrotem: podgląd prowadzącego i ekran widzów.
// Wąski ekran: plakietka na całą szerokość kolumny, nad PIN-em, nie wychodzi poza ekran.
//   node tests/join-closed-badge.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// Stan poczekalni na jednej stronie: kolory i położenie plakietki, przygaszenie PIN-u, QR i chipu w nagłówku.
const lobbyState = (page) => page.evaluate(() => {
	const q = (s) => document.querySelector(s);
	const cs = (el) => (el ? getComputedStyle(el) : null);
	const r = (el) => el?.getBoundingClientRect();
	const badge = q('.closed-badge'), pin = q('.join .pin'), qr = q('.join .qr'), chip = q('.pinchip'), join = q('.join');
	const players = q('.players');
	return {
		badge: badge && {
			bg: cs(badge).backgroundColor, color: cs(badge).color, position: cs(badge).position,
			font: parseFloat(cs(badge).fontSize), role: badge.getAttribute('role'),
			iconHidden: badge.querySelector('svg')?.getAttribute('aria-hidden'), text: badge.textContent.trim(),
			rect: r(badge).toJSON(), colRect: r(badge.parentElement).toJSON()
		},
		lead: !!q('.join .lead'),
		pinRect: r(pin).toJSON(), joinRect: r(join).toJSON(), playersTop: players ? r(players).top : null,
		chipFont: parseFloat(cs(chip).fontSize),
		pinOpacity: +cs(pin).opacity, qrOpacity: +cs(qr).opacity, qrFilter: cs(qr).filter, chipOpacity: +cs(chip).opacity,
		transition: cs(pin).transitionDuration, vw: innerWidth
	};
});

const checkClosed = (s, tag) => {
	ok(!!s.badge, `${tag}: plakietka widoczna`);
	if (!s.badge) return;
	ok(s.badge.text.includes('Dołączanie zamknięte'), `${tag}: napis „Dołączanie zamknięte”`);
	ok(s.badge.bg === 'rgb(179, 38, 30)' && s.badge.color === 'rgb(255, 255, 255)', `${tag}: czerwone tło i biały tekst (${s.badge.bg} / ${s.badge.color})`);
	ok(s.badge.position === 'static', `${tag}: w normalnym układzie (position: ${s.badge.position})`);
	ok(!s.lead, `${tag}: plakietka zamiast zdania „Wejdź na … i wpisz PIN”`);
	ok(s.badge.rect.bottom <= s.pinRect.top + 1, `${tag}: plakietka nad cyframi PIN-u`);
	ok(s.badge.rect.left >= s.joinRect.left - 1 && s.badge.rect.right <= s.joinRect.right + 1 && s.badge.rect.top >= s.joinRect.top - 1 && s.badge.rect.bottom <= s.joinRect.bottom + 1, `${tag}: plakietka w całości na karcie z PIN-em`);
	ok(s.playersTop == null || s.badge.rect.bottom <= s.playersTop, `${tag}: plakietka nie nachodzi na listę drużyn`);
	ok(s.badge.font >= s.chipFont * 1.2, `${tag}: czcionka większa niż w zwykłym chipie (${s.badge.font} vs ${s.chipFont} px)`);
	ok(s.badge.role === 'status' && s.badge.iconHidden === 'true', `${tag}: role="status", ikona aria-hidden`);
	ok(Math.abs(s.pinOpacity - 0.35) < 0.02 && Math.abs(s.qrOpacity - 0.35) < 0.02 && Math.abs(s.chipOpacity - 0.35) < 0.02, `${tag}: PIN, QR i chip przygaszone (${s.pinOpacity}, ${s.qrOpacity}, ${s.chipOpacity})`);
	ok(s.qrFilter.includes('blur'), `${tag}: QR rozmyty (${s.qrFilter})`);
};
const checkOpen = (s, tag) => {
	ok(!s.badge && s.lead, `${tag}: bez plakietki, wraca zdanie „Wejdź na … i wpisz PIN”`);
	ok(s.pinOpacity === 1 && s.qrOpacity === 1 && s.chipOpacity === 1 && !s.qrFilter.includes('blur'), `${tag}: PIN, QR i chip znów wyraźne (${s.pinOpacity}, ${s.qrOpacity}, ${s.chipOpacity}, ${s.qrFilter})`);
};

try {
	const { browser: admin } = await makeAdmin(srv, 'plakietka@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Plakietka' } });
	const id = c.loc.split('/').pop();
	const saveQuiz = (themeId) => admin.req(`/panel/api/quizzes/${id}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify({
			title: 'Plakietka', description: null, themeId, locale: 'pl',
			settings: { defaultTimeLimit: 30, countdown: 0, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: true, teamTalk: 0, lateJoin: false, phoneAnswerText: true },
			questions: [{ type: 'truefalse', prompt: 'Czy bałwan lubi zimę?', promptTranslation: null, imageMediaId: null, timeLimit: 30, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }]
		})
	});

	for (const [themeId, styleName] of [['theme_proem', 'plakatowy'], ['theme_proem_calm', 'jasny'], ['theme_proem_vivid', 'kolorowy']]) {
		ok((await saveQuiz(themeId)).status === 200, `${styleName}: quiz zapisany`);
		// Styl jasny z ograniczonym ruchem: przygaszenie bez przejścia.
		const reduced = styleName === 'jasny';
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
		await screen.setViewportSize({ width: 1920, height: 1080 });
		await screen.waitForSelector('.join .pin');

		const lock = host.locator('[data-join-lock]');
		for (const round of [1, 2]) {
			await lock.click();
			await host.waitForSelector('.closed-badge');
			await screen.waitForSelector('.closed-badge');
			await sleep(500); // koniec przejścia (0,3 s)
			for (const [page, who] of [[host, 'prowadzący'], [screen, 'ekran widzów']]) {
				const s = await lobbyState(page);
				checkClosed(s, `${styleName}, ${who}, zamknięcie ${round}`);
				if (round === 1) ok(reduced ? s.transition === '0s' : s.transition !== '0s', `${styleName}, ${who}: przejście ${reduced ? 'wyłączone (prefers-reduced-motion)' : 'krótkie'} (${s.transition})`);
			}
			if (round === 1) { await snap(host, `badge-${styleName}-prowadzacy`); await snap(screen, `badge-${styleName}-ekran`); }

			await lock.click();
			await host.waitForSelector('.closed-badge', { state: 'detached' });
			await screen.waitForSelector('.closed-badge', { state: 'detached' });
			await sleep(500);
			for (const [page, who] of [[host, 'prowadzący'], [screen, 'ekran widzów']]) checkOpen(await lobbyState(page), `${styleName}, ${who}, otwarcie ${round}`);
		}

		// Wąski ekran (układ kolumnowy): plakietka na całą szerokość kolumny, nad PIN-em, w granicach ekranu.
		await lock.click();
		await host.waitForSelector('.closed-badge');
		await host.setViewportSize({ width: 360, height: 780 });
		await sleep(500);
		const n = await lobbyState(host);
		checkClosed(n, `${styleName}, telefon`);
		if (n.badge) {
			ok(Math.abs(n.badge.rect.width - n.badge.colRect.width) <= 1, `${styleName}, telefon: plakietka na całą szerokość kolumny (${Math.round(n.badge.rect.width)} / ${Math.round(n.badge.colRect.width)} px)`);
			ok(n.badge.rect.left >= 0 && n.badge.rect.right <= n.vw, `${styleName}, telefon: plakietka mieści się na ekranie`);
		}
		await snap(host, `badge-${styleName}-telefon`);
		await lock.click();
		await host.waitForSelector('.closed-badge', { state: 'detached' });
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

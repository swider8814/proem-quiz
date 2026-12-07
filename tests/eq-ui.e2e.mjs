// Słupki przy pytaniu audio reagują na dźwięk (#156): analizator Web Audio u prowadzącego, wysokości na ekranie
// widzów, a bez Web Audio – dźwięk gra jak dotąd i słupki mają animację CSS.
//   node tests/eq-ui.e2e.mjs   (wymaga npm run build i ffmpeg)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, upload, waitForHydration } from './_helpers.mjs';

/** Ton narastający od 100 Hz do ok. 4 kHz – widmo przesuwa się po słupkach od lewej do prawej. */
function sweepMp3(seconds = 5) {
	const f = path.join(os.tmpdir(), `pq-sweep-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
	execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc=0.8*sin(2*PI*(100*t+400*t*t)):d=${seconds}`, '-b:a', '96k', f]);
	const data = fs.readFileSync(f);
	fs.rmSync(f);
	return data;
}

const srv = await startServer();
const browser = await chromium.launch({
	executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
	args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox']
});
const heights = (page) => page.$$eval('.eq span', (els) => els.map((s) => parseFloat(s.style.height)));

try {
	const { browser: admin } = await makeAdmin(srv, 'slupki@proem.pl');
	const audio = JSON.parse((await upload(admin, sweepMp3(5), 'narastajacy-ton.mp3')).text);
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Słupki' } });
	const quizId = c.loc.split('/').pop();
	const quiz = {
		title: 'Słupki', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 30, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [
			{ type: 'audio', prompt: 'Co to za dźwięk?', promptTranslation: null, imageMediaId: null, timeLimit: 30, pointsMultiplier: 1, data: { type: 'audio', answers: ['Ton', 'Szum'], correct: [0], audioMediaId: audio.id, startMs: 0, endMs: 4500, loop: true, revealEndMs: null } }
		]
	};
	const save = await admin.req(`/panel/api/quizzes/${quizId}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz z pytaniem audio zapisany');

	/** Prowadzący + jeden telefon, gra do pytania audio. `noWebAudio` – AudioContext rzuca błąd. */
	async function play(noWebAudio) {
		const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		await ctx.addInitScript((off) => {
			if (off) {
				const Broken = class { constructor() { throw new Error('Web Audio wyłączone w teście'); } };
				window.AudioContext = Broken;
				window.webkitAudioContext = Broken;
			}
			// Fragment pytania (plik z /media/) – do sprawdzenia, czy dźwięk gra.
			const play = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function () {
				if (this.src.includes('/media/')) window.__clip = this;
				return play.call(this);
			};
		}, noWebAudio);
		const host = waitForHydration(await ctx.newPage());
		const errors = [];
		host.on('pageerror', (e) => errors.push(String(e)));
		await host.goto(`${srv.base}/panel/quizzes/${quizId}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const pc = await browser.newContext({ ...devices['iPhone 14'] });
		const phone = waitForHydration(await pc.newPage());
		await phone.goto(`${srv.base}/play?pin=${pin}`);
		await phone.click('button:has-text("Dołącz do gry")');
		await phone.waitForSelector('text=Jesteś w grze!');
		const [screen] = await Promise.all([host.waitForEvent('popup'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
		screen.on('pageerror', (e) => errors.push(String(e)));
		await screen.waitForSelector('.pin');
		await host.click('button:has-text("Zaczynamy")');
		await host.waitForSelector('.eq', { timeout: 15000 });
		await screen.waitForSelector('.eq', { timeout: 15000 });
		await host.waitForFunction(() => window.__clip && !window.__clip.paused && window.__clip.currentTime > 0.3, null, { timeout: 10000 });
		return { ctx, pc, host, screen, errors };
	}

	// ── Web Audio działa: słupki z analizatora ──────────────────────────
	{
		const { ctx, pc, host, screen, errors } = await play(false);
		await host.waitForSelector('.eq.live', { timeout: 5000 });
		ok((await host.$('.eq.on')) === null, 'prowadzący: słupki z analizatora zamiast animacji CSS');
		const samples = [];
		for (let i = 0; i < 12; i++) {
			samples.push(await heights(host));
			await sleep(150);
		}
		const spread = samples.map((h) => Math.max(...h) - Math.min(...h));
		ok(samples.every((h) => h.length === 24 && h.every((v) => v >= 8 && v <= 100)), 'prowadzący: 24 słupki z wysokością 8–100%');
		ok(Math.max(...spread) >= 20, `prowadzący: słupki różnią się między sobą (największa różnica ${Math.max(...spread)} pp)`);
		ok(new Set(samples.map((h) => h.join(','))).size >= 4, 'prowadzący: wysokości zmieniają się razem z dźwiękiem');
		// Ekran widzów (bez dźwięku) dostaje wysokości z okna prowadzącego
		await screen.waitForSelector('.eq.live', { timeout: 3000 });
		const scr = [];
		for (let i = 0; i < 6; i++) {
			scr.push(await heights(screen));
			await sleep(150);
		}
		ok(scr.some((h) => Math.max(...h) - Math.min(...h) >= 20), 'ekran widzów: słupki różnej wysokości');
		ok(new Set(scr.map((h) => h.join(','))).size >= 2, 'ekran widzów: wysokości się zmieniają');
		const rate = await screen.evaluate(async (name) => {
			let n = 0;
			const ch = new BroadcastChannel(name);
			ch.onmessage = (e) => e.data?.t === 'eq' && Array.isArray(e.data.l) && n++;
			await new Promise((r) => setTimeout(r, 2000));
			ch.close();
			return n / 2;
		}, `pq-screen-${quizId}-${new URL(screen.url()).searchParams.get('pin')}`);
		ok(rate >= 8 && rate <= 20, `do ekranu widzów ok. 15–20 komunikatów z wysokościami na sekundę (${rate}/s)`);
		// Bez sygnału z okna prowadzącego ekran wraca do animacji CSS
		await host.evaluate(() => window.__clip.pause());
		await screen.waitForSelector('.eq.live', { state: 'detached', timeout: 3000 });
		ok((await host.$('.eq.live')) === null, 'pauza: słupki wracają do spoczynku');
		ok(errors.length === 0, `bez błędów na stronie ${errors.join(' | ')}`);
		await pc.close();
		await ctx.close();
	}

	// ── Web Audio nie działa: dźwięk gra, słupki z animacją CSS ──────────
	{
		const { ctx, pc, host, screen, errors } = await play(true);
		ok(await host.evaluate(() => !window.__clip.paused && window.__clip.currentTime > 0.3), 'bez Web Audio fragment gra jak dotąd');
		await host.waitForSelector('.eq.on', { timeout: 3000 });
		await sleep(500);
		ok((await host.$('.eq.live')) === null, 'bez Web Audio: brak słupków z analizatora');
		const anim = await host.$eval('.eq.on span', (s) => getComputedStyle(s).animationName);
		ok(anim !== 'none' && anim.includes('eq'), `bez Web Audio: słupki z animacją CSS (${anim})`);
		ok((await screen.$('.eq.on')) !== null && (await screen.$('.eq.live')) === null, 'bez Web Audio: ekran widzów z animacją CSS');
		await host.click('button:has-text("Odtwórz ponownie")');
		await sleep(500);
		ok(await host.evaluate(() => !window.__clip.paused), '„Odtwórz ponownie” bez Web Audio: fragment gra');
		ok(errors.length === 0, `bez błędów na stronie ${errors.join(' | ')}`);
		await pc.close();
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

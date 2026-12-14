// Przewodnik w poczekalni gry (#236): startuje sam przy pierwszej grze tylko w oknie prowadzącego, 3 kroki
// (PIN i QR, ekran dla widzów, ustawienia), teksty w języku quizu, start gry go zamyka i zapisuje „widziane”,
// nie ma go na ekranie dla widzów; przycisk w Pomocy pokazuje go jeszcze raz.
//   node tests/tours-host.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer({ TOURS_DISABLED: '' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const POP = '.driver-popover.pq-tour';
try {
	const { browser: admin } = await makeAdmin(srv, 'przewodnik-gra@proem.pl');
	// Przewodniki panelu i edytora jako widziane – tu sprawdzamy tylko poczekalnię.
	for (const id of ['panel', 'editor']) await admin.req('/panel/api/tours', { method: 'POST', body: JSON.stringify({ id }), headers: { 'content-type': 'application/json' } });
	const quizFor = async (title, locale) => {
		const c = await admin.req('/panel?/create', { method: 'POST', form: { title } });
		const id = c.loc.split('/').pop();
		const quiz = { title, description: null, themeId: 'theme_proem', locale,
			settings: { defaultTimeLimit: 60, countdown: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, teamTalk: 0, lateJoin: false, phoneAnswerText: true },
			questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 60, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
		await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		return id;
	};
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const openLobby = async (quizId) => {
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/panel/quizzes/${quizId}/host`);
		await p.click('form[action="?/start"] button');
		await p.waitForSelector('.pin');
		return p;
	};

	// ── Pierwsza gra ───────────────────────────────────────────────────────
	const idPl = await quizFor('Zimowy quiz', 'pl');
	const idEn = await quizFor('Winter quiz', 'en');
	const h = await openLobby(idPl);
	await h.waitForSelector(POP, { timeout: 8000 });
	ok(true, 'pierwsza gra: przewodnik w poczekalni startuje sam');
	for (const k of ['pin', 'screen', 'settings']) ok((await h.locator(`[data-tour="${k}"]`).count()) >= 1, `element data-tour="${k}" istnieje`);
	const count = () => h.locator(`${POP} .pq-tour-count`).textContent();
	const activeIs = (sel) => h.evaluate((s) => !!document.querySelector('.driver-active-element')?.matches(s), sel);
	ok((await count()) === 'Krok 1 z 3' && (await h.locator(`${POP} .driver-popover-title`).textContent()) === 'PIN i kod QR', `krok 1 (${await count()})`);
	ok(await activeIs('[data-tour="pin"]'), 'krok 1: PIN i kod QR');
	if (process.argv[2]) await h.waitForTimeout(800), await h.screenshot({ path: `${process.argv[2]}/host-tour-1.png` });
	await h.click(`${POP} .pq-tour-next`);
	await h.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 2 z 3');
	ok(await activeIs('[data-tour="screen"]'), 'krok 2: „Otwórz ekran dla widzów”');
	await h.click(`${POP} .pq-tour-next`);
	await h.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 3 z 3');
	ok(await activeIs('[data-tour="settings"]'), 'krok 3: „Ustawienia”');
	if (process.argv[2]) await h.waitForTimeout(800), await h.screenshot({ path: `${process.argv[2]}/host-tour-3.png` });

	// Ekran dla widzów (ta sama gra) – bez dymka, nawet gdy przewodnik nie jest jeszcze widziany.
	const pin = (await h.textContent('.pin')).replace(/\s/g, '');
	const scr = waitForHydration(await ctx.newPage());
	await scr.goto(`${srv.base}/panel/quizzes/${idPl}/screen?pin=${pin}`);
	await scr.waitForTimeout(2000);
	ok((await scr.locator(POP).count()) === 0, 'ekran dla widzów: bez przewodnika');
	await scr.close();

	// Gracz dołącza, prowadzący startuje grę (kliknięcie z kodu – nakładka przewodnika przykrywa stronę).
	const phone = waitForHydration(await ctx.newPage());
	await phone.goto(`${srv.base}/play?pin=${pin}`);
	await phone.waitForSelector('.nick-show');
	await phone.click('button:has-text("Dołącz do gry")');
	await phone.waitForSelector('text=Jesteś w grze!');
	ok((await phone.locator(POP).count()) === 0, 'telefon gracza: bez przewodnika');
	await h.waitForSelector('.players li');
	ok((await h.locator(POP).count()) === 1, 'dołączenie gracza nie zamyka przewodnika');
	// Spacja na przycisku dymka (jest na nim fokus) obsługuje przewodnik, a nie skrót „Dalej” prowadzącego.
	await h.click(`${POP} .pq-tour-back`);
	await h.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 2 z 3');
	await h.focus(`${POP} .pq-tour-next`);
	await h.keyboard.press('Space');
	await h.waitForFunction(() => document.querySelector('.pq-tour-count')?.textContent === 'Krok 3 z 3');
	await h.keyboard.press('ArrowRight');
	await h.keyboard.press('PageDown');
	await h.waitForTimeout(500);
	ok((await h.locator('.pin').count()) === 1, 'Spacja i strzałki przy otwartym przewodniku nie startują gry');
	const saved = h.waitForResponse((r) => r.url().endsWith('/panel/api/tours') && r.request().method() === 'POST');
	await h.evaluate(() => document.querySelector('.controls .g-btn.primary')?.click());
	await saved;
	await h.waitForFunction(() => !document.querySelector('.driver-popover'));
	ok((await h.locator(POP).count()) === 0, 'start gry zamyka przewodnik');
	await h.close();

	await phone.close();

	// ── Druga gra: przewodnik już widziany ─────────────────────────────────
	const h2 = await openLobby(idEn);
	await h2.waitForTimeout(1500);
	ok((await h2.locator(POP).count()) === 0, 'druga gra: przewodnik się nie pokazuje');
	await h2.close();

	// ── Pomoc: „Przewodniki” → „Poczekalnia gry” ─────────────
	const help = waitForHydration(await ctx.newPage());
	await help.goto(`${srv.base}/panel/help`);
	await help.getByRole('button', { name: 'Przewodniki' }).click();
	await help.getByRole('button', { name: /^Poczekalnia gry/ }).click();
	await help.waitForSelector('text=Przewodnik pokaże się w poczekalni przy następnej grze.');
	ok(true, 'Pomoc: reset przewodnika w poczekalni');
	await help.close();
	const h3 = await openLobby(idEn);
	await h3.waitForSelector(POP, { timeout: 8000 });
	ok((await h3.locator(`${POP} .driver-popover-title`).textContent()) === 'PIN and QR code' && (await h3.locator(`${POP} .pq-tour-count`).textContent()) === 'Step 1 of 3', 'po resecie: przewodnik znowu, w języku quizu (EN)');
	await h3.close();
	await ctx.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

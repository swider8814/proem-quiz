// Zmiana miejsca na telefonie gracza między pytaniami (#172), telefony 320 px:
// awans – zielona linia z ikoną strzałki w górę, spadek – szary tekst bez ikony i bez czerwieni, bez zmiany – nic.
// Po pierwszym pytaniu i na ekranie końcowym linii nie ma. Najdłuższe teksty (PL/EN/UK) mieszczą się w jednym wierszu.
//   node tests/phone-rank-change.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });

/** Kolor CSS → [r, g, b] w skali 0–255 (rgb(…) albo color(srgb …) z color-mix). */
const rgbOf = (s) => {
	const n = (s.match(/[\d.]+/g) ?? []).map(Number);
	return s.startsWith('color(') ? n.slice(0, 3).map((x) => x * 255) : n.slice(0, 3);
};

try {
	const { browser: admin } = await makeAdmin(srv, 'miejsca@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Miejsca' } });
	const id = c.loc.split('/').pop();
	const q = (prompt, pointsMultiplier) => ({ type: 'choice', prompt, promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier, data: { type: 'choice', answers: ['Nie', 'Tak'], correct: [1] } });
	const quiz = {
		title: 'Miejsca', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, countdown: 0, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		// Drugie pytanie za podwójne punkty – kto odpowie tylko na nie, wyprzedza zwycięzcę pierwszego.
		// Trzecie pytanie: po ostatnim nie ma rankingu (od razu zwycięzcy, #272), a test potrzebuje dwóch rankingów.
		questions: [q('Czy jeż ma kolce?', 1), q('Czy sowa ma pióra?', 2), q('Czy kot miauczy?', 1)]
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

	// Cztery telefony 320 px, dołączają po kolei (kolejność dołączenia rozstrzyga remisy w rankingu).
	const phones = [];
	for (let i = 0; i < 4; i++) {
		const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'pl-PL' });
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/play?pin=${pin}`);
		await p.click('button:has-text("Dołącz do gry")');
		await p.waitForSelector('text=Jesteś w grze!');
		phones.push(p);
	}
	const [p1, p2, p3, p4] = phones;
	await host.waitForFunction(() => document.querySelectorAll('.players li').length === 4);

	// Spacja u prowadzącego działa według stanu gry, który zna jego ekran. Telefony dostają nowy stan czasem wcześniej niż
	// ekran prowadzącego – Spacja naciśnięta w tej chwili wysyła polecenie dla poprzedniego stanu, serwer je odrzuca
	// i gra stoi (niestabilne w CI, #292). Dlatego przed każdą Spacją czekamy, aż główny przycisk prowadzącego pokaże
	// właściwy krok.
	const hostPress = async (label) => {
		await host.locator('button.g-btn.primary', { hasText: label }).waitFor({ timeout: 8000 });
		await host.keyboard.press('Space');
	};
	const all = (sel, timeout = 8000) => Promise.all(phones.map((p) => p.waitForSelector(sel, { timeout })));
	const place = async (p) => Number((await p.textContent('.place')).replace(/\D/g, ''));
	const toBoard = async () => {
		await hostPress('Zakończ pytanie'); // koniec pytania → wyniki
		await all('main.result');
		await hostPress('Dalej'); // → ranking
		await all('.place');
	};

	// Pytanie 1: odpowiada tylko gracz 1. Ranking: 1, 2, 3, 4.
	await hostPress('Zaczynamy');
	await all('.tiles .g-tile');
	await p1.click('.tiles .g-tile.a1');
	await p1.waitForSelector('text=Odpowiedź wysłana!');
	await toBoard();
	ok((await Promise.all(phones.map(place))).join() === '1,2,3,4', 'ranking 1: miejsca 1–4 w kolejności dołączenia');
	ok((await Promise.all(phones.map((p) => p.locator('.moved').count()))).every((n) => n === 0), 'ranking po pierwszym pytaniu: bez linii zmiany miejsca');

	// Pytanie 2 (×2): odpowiada tylko gracz 3. Ranking: 3, 1, 2, 4.
	await hostPress('Dalej');
	await all('.tiles .g-tile');
	await p3.click('.tiles .g-tile.a1');
	await p3.waitForSelector('text=Odpowiedź wysłana!');
	await toBoard();
	ok((await Promise.all(phones.map(place))).join() === '2,3,1,4', `ranking 2: miejsca ${(await Promise.all(phones.map(place))).join()}`);
	await snap(p3, 'rank-01-awans');
	await snap(p2, 'rank-02-spadek');

	// Awans: zielona linia z ikoną (SVG, nie znak Unicode).
	const up = await p3.evaluate(() => {
		const el = document.querySelector('.moved');
		if (!el) return null;
		const card = el.closest('.card').getBoundingClientRect(), r = el.getBoundingClientRect();
		return { cls: el.className, text: el.textContent.trim(), color: getComputedStyle(el).color, svg: el.querySelectorAll('svg.icon').length, h: r.height, lh: parseFloat(getComputedStyle(el).fontSize) * 2, inside: r.left >= card.left && r.right <= card.right };
	});
	ok(up && up.cls.includes('up'), `awans: linia widoczna (${JSON.stringify(up)})`);
	ok(up?.text === 'W górę o 2 miejsca', `awans: tekst „W górę o 2 miejsca” (${up?.text})`);
	ok(up?.color === 'rgb(31, 143, 58)', `awans: zielony jak na ekranie prowadzącego (${up?.color})`);
	ok(up?.svg === 1, 'awans: ikona strzałki w górę (SVG z Lucide)');
	ok(up && up.h < up.lh && up.inside, `awans: jeden wiersz w karcie przy 320 px (${up?.h} px)`);

	// Spadek: szary tekst, bez ikony i bez czerwieni.
	const down = await p2.evaluate(() => {
		const el = document.querySelector('.moved');
		if (!el) return null;
		const card = el.closest('.card').getBoundingClientRect(), r = el.getBoundingClientRect();
		return { cls: el.className, text: el.textContent.trim(), color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor, svg: el.querySelectorAll('svg').length, h: r.height, lh: parseFloat(getComputedStyle(el).fontSize) * 2, inside: r.left >= card.left && r.right <= card.right };
	});
	ok(down && down.cls.includes('was') && !down.cls.includes('up'), `spadek: neutralna linia (${JSON.stringify(down)})`);
	ok(down?.text === 'Wcześniej 2. miejsce', `spadek: tekst „Wcześniej 2. miejsce” (${down?.text})`);
	ok(down?.svg === 0, 'spadek: bez ikony (bez strzałki w dół)');
	const [r, g, b] = rgbOf(down?.color ?? '');
	ok(Math.max(r, g, b) - Math.min(r, g, b) < 30, `spadek: szary, bez czerwieni (${down?.color})`);
	ok(down?.bg === 'rgba(0, 0, 0, 0)', `spadek: bez kolorowego tła (${down?.bg})`);
	ok(!/spad/i.test(await p2.textContent('.card')), 'spadek: bez słowa „spadek”');
	ok(down && down.h < down.lh && down.inside, `spadek: jeden wiersz w karcie przy 320 px (${down?.h} px)`);
	// Gracz 1 też spadł (1 → 2).
	ok((await p1.textContent('.moved'))?.trim() === 'Wcześniej 1. miejsce', 'spadek z 1. miejsca: „Wcześniej 1. miejsce”');

	// Bez zmiany: nic.
	ok((await p4.locator('.moved').count()) === 0, 'bez zmiany miejsca: brak linii');

	// Najdłuższe warianty tekstów (300 graczy) w PL/EN/UK też mieszczą się w jednym wierszu przy 320 px.
	const longest = ['W górę o 299 miejsc', 'Wcześniej 300. miejsce', 'Up 299 places', 'Previously 300th place', 'Вище на 299 місць', 'Раніше на 300-му місці'];
	for (const [p, cls] of [[p3, 'up'], [p2, 'was']]) {
		const fits = await p.evaluate((texts) => {
			const el = document.querySelector('.moved');
			const card = el.closest('.card').getBoundingClientRect();
			const keep = [...el.childNodes].filter((n) => n.nodeType !== Node.TEXT_NODE);
			return texts.map((t) => {
				el.replaceChildren(...keep, document.createTextNode(t));
				const r = el.getBoundingClientRect();
				return { t, ok: r.height < parseFloat(getComputedStyle(el).fontSize) * 2 && r.left >= card.left && r.right <= card.right };
			});
		}, longest);
		const bad = fits.filter((f) => !f.ok).map((f) => f.t);
		ok(bad.length === 0, `320 px, linia „${cls}”: najdłuższe teksty mieszczą się w jednym wierszu${bad.length ? ` (nie: ${bad.join(', ')})` : ''}`);
	}

	// Pytanie 3 (ostatnie) bez odpowiedzi, po wynikach od razu koniec gry: bez linii zmiany miejsca.
	await hostPress('Dalej');
	await all('.tiles .g-tile');
	await hostPress('Zakończ pytanie'); // koniec pytania → wyniki
	await all('main.result');
	await hostPress('Pokaż zwycięzców'); // → zwycięzcy
	// Telefony pokazują koniec dopiero po odsłonięciu podium (miejsca 4–10, potem 3 → 2 → 1) – na wolnym runnerze CI
	// trwa to blisko 8 s, więc tu dłuższy limit.
	await all('text=Koniec gry!', 20000);
	ok((await Promise.all(phones.map((p) => p.locator('.moved').count()))).every((n) => n === 0), 'ekran końcowy: bez linii zmiany miejsca');
	await sleep(100);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

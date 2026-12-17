// Slajd, ankieta i suwak w przeglądarce (prowadzący + telefon) oraz walidacja zapisu.
//   node tests/types-ui.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build i Chrome)
import fs from 'node:fs';
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, sleep, startServer } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const snap = async (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });

try {
	const { browser: admin } = await makeAdmin(srv, 'typy@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Typy' } });
	const quizId = c.loc.split('/').pop();
	const base = { promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1 };
	const body = (questions) => JSON.stringify({
		title: 'Typy', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, countdown: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions
	});
	const json = { 'content-type': 'application/json', accept: 'application/json' };
	const slider = (d, prompt = 'Ile dni ma grudzień?') => ({ ...base, type: 'slider', prompt, data: { type: 'slider', min: 0, max: 100, step: 1, correct: 31, margin: 'low', unit: 'dni', ...d } });
	const put = (qs) => admin.req(`/panel/api/quizzes/${quizId}`, { method: 'PUT', headers: json, body: body(qs) });
	// Zapis przyjmuje szkice (autozapis) – błędne pytanie zatrzymuje dopiero start gry.
	const notReady = async (re) => {
		const s = await admin.req(`/panel/quizzes/${quizId}/host?/start`, { method: 'POST', form: {} });
		return s.status === 400 && /nie jest gotowy do gry/.test(s.text) && (!re || re.test(s.text));
	};
	let r = await put([slider({ min: 100, max: 0 })]);
	ok(r.status === 200 && (await notReady(/maksimum/)), 'suwak: odwrócony zakres – szkic zapisany, start gry zablokowany');
	r = await put([slider({ correct: 31.5 })]);
	ok(r.status === 200 && (await notReady(/na kroku/)), 'suwak: wartość poza krokiem – start gry zablokowany');
	r = await put([slider({ step: 0.001, max: 1000 })]);
	ok(r.status === 200 && (await notReady(/maksimum/)), 'suwak: zbyt wiele kroków – start gry zablokowany');
	r = await put([{ ...base, type: 'poll', prompt: 'Ankieta', data: { type: 'poll', answers: ['A', ''] } }]);
	ok(r.status === 200 && (await notReady(/pusta odpowiedź/i)), 'ankieta: pusta odpowiedź – start gry zablokowany');
	r = await put([
		{ ...base, type: 'slide', prompt: 'Witajcie na quizie!', data: { type: 'slide', text: 'Za chwilę pierwsze pytanie.\nPowodzenia!' } },
		{ ...base, type: 'poll', prompt: 'Która kolęda podobała się najbardziej?', data: { type: 'poll', answers: ['Cicha noc', 'Lulajże, Jezuniu', 'Bóg się rodzi'] } },
		slider({})
	]);
	ok(r.status === 200, 'quiz ze slajdem, ankietą i suwakiem zapisany');

	const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
	await hostCtx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = await hostCtx.newPage();
	const errors = [];
	host.on('pageerror', (e) => errors.push(String(e)));
	await host.goto(`${srv.base}/panel/quizzes/${quizId}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');
	// Ekran PIN (#202): bez logo motywu – ikona aplikacji i nazwa; nieaktywne „Dalej” szare, pełne krycie, kursor „niedozwolone”.
	const pinPage = await hostCtx.newPage();
	await pinPage.goto(`${srv.base}/play`);
	await pinPage.waitForSelector('.brand img[src="/icons/icon.svg"]');
	ok((await pinPage.textContent('.brand')).includes('Proem Quiz'), 'ekran PIN bez logo: ikona i „Proem Quiz”');
	const dis = await pinPage.$eval('button:has-text("Dalej")', (b) => { const s = getComputedStyle(b); return { disabled: b.disabled, opacity: s.opacity, bg: s.backgroundColor, color: s.color, cursor: s.cursor }; });
	ok(dis.disabled && dis.opacity === '1' && dis.bg === 'rgb(217, 218, 224)' && dis.color === 'rgb(69, 70, 79)' && dis.cursor === 'not-allowed', `nieaktywny przycisk czytelny (${JSON.stringify(dis)})`);
	await pinPage.focus('#pin');
	const focus = await pinPage.$eval('#pin', (el) => { const s = getComputedStyle(el); return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`; });
	ok(focus === 'solid 3px rgb(17, 17, 17) 3px', `aktywne pole: czarne obramowanie 3 px z odstępem (${focus})`);
	await pinPage.close();

	const phone = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage();
	phone.on('pageerror', (e) => errors.push(String(e)));
	await phone.goto(`${srv.base}/play?pin=${pin}`);
	await phone.click('button:has-text("Wpisz własny nick")');
	await phone.fill('input[aria-label="Twój nick"]', '=1+1 Ola');
	await phone.click('button:has-text("Dołącz do gry")');
	await phone.waitForSelector('text=Jesteś w grze!');
	// Poczekalnia (#202): postać, nick i dopisek; bez punktów w nagłówku; stan gry w obszarze role="status".
	await phone.waitForSelector('.me-card svg');
	ok((await phone.textContent('.me-card')).includes('=1+1 Ola') && (await phone.textContent('.me-card')).includes('Tak widzi Cię prowadzący'), 'poczekalnia: postać, nick i „Tak widzi Cię prowadzący”');
	ok((await phone.$('.g-chip.score')) === null, 'poczekalnia: bez punktów w nagłówku');
	ok((await phone.textContent('[role="status"][data-testid="game-status"]')).includes('Jesteś w grze!'), 'czytnik ekranu: „Jesteś w grze!” w role="status"');
	await snap(phone, 'typ-00-poczekalnia-telefon');

	await host.keyboard.press('Space');
	await host.waitForSelector('.slide-title');
	await phone.waitForSelector('text=Patrz na ekran');
	ok((await phone.$('.g-chip.score')) === null, 'slajd: bez punktów w nagłówku');
	ok((await host.textContent('.controls')).includes('Dalej'), 'slajd: przycisk „Dalej” (bez „Zakończ pytanie”)');
	await sleep(700);
	await snap(host, 'typ-01-slajd');

	await host.keyboard.press('Space');
	await phone.waitForSelector('.tiles .g-tile');
	await phone.click('.g-tile.a1');
	await phone.waitForSelector('text=Wyniki ankiety są na ekranie');
	ok((await phone.$('.g-chip.score')) === null, 'wyniki ankiety: bez punktów w nagłówku');
	ok(!/Twój głos jest policzony/.test(await phone.textContent('main')), 'wyniki ankiety: bez drugiego podziękowania');
	await host.waitForSelector('.dist .pct');
	ok((await host.textContent('.dist')).includes('100%'), 'ankieta: procenty na ekranie');
	ok((await host.$$('.answers .g-tile.dim')).length === 0, 'ankieta: żadna odpowiedź nie jest „zła”');
	await sleep(800);
	await snap(host, 'typ-02-ankieta');
	await snap(phone, 'typ-03-ankieta-telefon');

	await host.keyboard.press('Space'); // ranking
	await host.keyboard.press('Space'); // suwak
	await phone.waitForSelector('input.range');
	await host.waitForSelector('.big-range');
	// Suwak nieruszony (#202): podpowiedź i jaśniejsza wartość; „Wyślij” aktywne.
	ok((await phone.textContent('.slider-hint')) === 'Przesuń suwak' && (await phone.$('.slider-val.untouched')) !== null, 'suwak nieruszony: „Przesuń suwak”, wartość jaśniej');
	ok(await phone.$eval('button:has-text("Wyślij")', (b) => !b.disabled), 'suwak nieruszony: „Wyślij” działa');
	await phone.$eval('input.range', (el) => {
		el.value = '33';
		el.dispatchEvent(new Event('input', { bubbles: true }));
	});
	ok((await phone.textContent('.slider-val')).includes('33'), 'suwak: wartość widoczna na telefonie');
	ok((await phone.$('.slider-hint')) === null && (await phone.$('.slider-val.untouched')) === null, 'suwak ruszony: bez podpowiedzi, pełny kolor wartości');
	await snap(phone, 'typ-04-suwak-telefon');
	await phone.click('button:has-text("Wyślij")');
	await phone.waitForSelector('text=Dobrze!');
	await host.waitForSelector('.slider-res');
	ok((await host.textContent('.slider-res')).includes('31'), 'suwak: poprawna wartość na ekranie');
	await sleep(700);
	await snap(host, 'typ-05-suwak-wynik');
	// ── Raport po grze ──
	await host.keyboard.press('Space'); // podium – po ostatnim pytaniu bez tablicy wyników (#272)
	await host.waitForSelector('.podium');
	ok((await host.$('a:has-text("Raport z gry")')) !== null, 'po grze link do raportu');
	const list = await admin.req(`/panel/quizzes/${quizId}/reports`);
	const rid = list.text.match(/reports\/(rep_[A-Za-z0-9_-]+)/)?.[1];
	ok(list.status === 200 && !!rid, 'raport zapisany po zakończeniu gry');
	const view = await admin.req(`/panel/quizzes/${quizId}/reports/${rid}`);
	ok(view.status === 200 && view.text.includes('=1+1 Ola') && view.text.includes('Ile dni ma grudzień?'), 'podgląd raportu: gracze i pytania');
	const csv = await admin.req(`/panel/quizzes/${quizId}/reports/${rid}/csv`, { raw: true });
	const buf = Buffer.from(await csv.res.arrayBuffer());
	const csvText = buf.toString('utf8');
	ok(csv.status === 200 && /attachment/.test(csv.headers.get('content-disposition') ?? ''), 'raport do pobrania jako CSV');
	ok(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && csvText.includes(';'), 'CSV dla Excela: BOM i średniki');
	ok(csvText.includes(`"'=1+1 Ola"`) && !csvText.includes(`"=1+1`), 'CSV: nick zaczynający się od „=” zabezpieczony przed formułą');
	const outsider = await makeAuthor(srv, admin, 'obcy@proem.pl');
	ok((await outsider.req(`/panel/quizzes/${quizId}/reports/${rid}`)).status === 404 && (await outsider.req(`/panel/quizzes/${quizId}/reports/${rid}/csv`)).status === 404, 'raport niedostępny bez dostępu do quizu');
	const hostPage = await hostCtx.newPage();
	await hostPage.goto(`${srv.base}/panel/quizzes/${quizId}/reports/${rid}`);
	await snap(hostPage, 'typ-06-raport');
	const del = await admin.req(`/panel/quizzes/${quizId}/reports/${rid}?/delete`, { method: 'POST', form: {} });
	ok(del.status === 303 && (await admin.req(`/panel/quizzes/${quizId}/reports/${rid}`)).status === 404, 'usunięcie raportu');
	ok(errors.length === 0, `brak błędów JS ${errors.join(' | ')}`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

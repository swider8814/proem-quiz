// Kłódka dołączania, „Popraw nazwę” i zmiana nazwy w przeglądarce: prowadzący na tablecie (dotyk), gracze na iPhonie.
//   node tests/join-lock.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium, devices } from 'playwright-core';
import { appDialogs, finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'klodka@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Kłódka' } });
	const id = c.loc.split('/').pop();
	const quiz = { title: 'Kłódka', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 60, countdown: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: true, teamTalk: 0, lateJoin: false, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 60, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
	await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });

	const hctx = await browser.newContext({ viewport: { width: 1080, height: 810 }, hasTouch: true, isMobile: true });
	await hctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await hctx.newPage());
	const dlg = await appDialogs(host);
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');

	const phone = async () => waitForHydration(await (await browser.newContext({ ...devices['iPhone 14'] })).newPage());
	const joinTeam = async (p, name, member) => {
		await p.goto(`${srv.base}/play?pin=${pin}`);
		await p.click('button.own-nick');
		await p.fill('input.g-input:not(.member)', name);
		await p.fill('input.member >> nth=0', member);
		await p.click('button:has-text("Dołącz do gry")');
		await p.waitForSelector('text=Jesteś w grze!');
	};

	// 1. Drużyna z literówką dołącza, prowadzący zamyka dołączanie.
	const a = await phone();
	await joinTeam(a, 'Druzyan', 'Ola');
	await host.waitForSelector('.players li:has-text("Druzyan")');
	const lock = host.locator('[data-join-lock]');
	ok((await lock.getAttribute("aria-label")) === "Zamknij dołączanie", 'pasek prowadzącego: „Zamknij dołączanie”');
	await lock.click();
	await host.waitForSelector('.closed-badge');
	ok((await lock.getAttribute("aria-label")) === "Otwórz dołączanie" && (await lock.getAttribute('aria-pressed')) === 'true', 'po kliknięciu: „Otwórz dołączanie”, przycisk wciśnięty');
	ok((await host.textContent('.closed-badge')).includes('Dołączanie zamknięte'), 'na ekranie przy PIN-ie: „Dołączanie zamknięte”');
	const lb = await lock.boundingBox();
	ok(lb.width >= 43.5 && lb.height >= 43.5, `kłódka na tablecie ≥ 44 px (${Math.round(lb.width)}×${Math.round(lb.height)})`);
	await sleep(700); // koniec animacji wejścia gracza (in:scale od 0.6) – wcześniej przycisk jest mniejszy
	const edit = await host.locator('.players .mini[aria-label^="Zmień nazwę"]').first().boundingBox();
	ok(edit.width >= 43.5 && edit.height >= 43.5, `ołówek przy graczu ≥ 44 px (${Math.round(edit.width)})`);
	await sleep(400);
	await snap(host, 'lock-01-prowadzacy-zamkniete');
	// Inne szerokości: komputer (pełny napis) i telefon prowadzącego (pasek zawija się, nic nie wyjeżdża).
	for (const [w, h, name] of [[1600, 900, 'komputer'], [390, 844, 'telefon']]) {
		await host.setViewportSize({ width: w, height: h });
		await sleep(300);
		const out = await host.evaluate(() => [...document.querySelectorAll('.controls .g-btn')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.textContent.trim()));
		ok(out.length === 0, `${name}: przyciski paska mieszczą się (${out.join(', ')})`);
		const lbl = await host.locator('[data-join-lock] .lbl').evaluate((e) => e.getBoundingClientRect().width > 2);
		ok(name === 'telefon' ? lbl : !lbl, `${name}: kłódka ${name === 'telefon' ? 'z napisem' : 'jako ikona'}`);
		await snap(host, `lock-01-prowadzacy-${name}`);
	}
	await host.setViewportSize({ width: 1080, height: 810 });
	const overflow = await host.evaluate(() => [...document.querySelectorAll('.controls .g-btn')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()));
	ok(overflow.filter((t) => /dołączanie/.test(t)).length === 0, `tablet: kłódka bez uciętego napisu (${overflow.join(', ')})`);

	// 2. Nowy telefon nie wchodzi do zamkniętej gry.
	const b = await phone();
	await b.goto(`${srv.base}/play?pin=${pin}`);
	await b.waitForSelector('text=Prowadzący zamknął dołączanie do tej gry.');
	ok(true, 'nowy telefon: komunikat o zamkniętym dołączaniu po wpisaniu PIN-u');
	await snap(b, 'lock-02-telefon-zamkniete');

	// 3. „Popraw nazwę”: telefon wraca do formularza z dawną nazwą, mimo zamkniętej gry.
	let actions = [];
	dlg.once('dialog', (d) => { actions = d.actions(); d.choose('fix'); });
	await host.click('.players li:has-text("Druzyan") .mini[aria-label^="Usuń gracza"]');
	await a.waitForSelector('text=Prowadzący prosi o poprawienie nazwy.');
	ok(actions.join(',') === 'fix,ban,cancel', `okno usuwania: Popraw nazwę / Usuń i zablokuj / Anuluj (${actions})`);
	await snap(a, 'lock-03-telefon-popraw');
	// Odświeżenie strony przed poprawieniem nazwy nie gubi przepustki (review Codexa).
	await a.reload();
	await a.waitForSelector('text=Prowadzący prosi o poprawienie nazwy.');
	ok(true, 'po odświeżeniu telefon nadal może poprawić nazwę');
	await a.click('button:has-text("Popraw nazwę")');
	await a.waitForSelector('input.g-input:not(.member)');
	ok((await a.inputValue('input.g-input:not(.member)')) === 'Druzyan' && (await a.inputValue('input.member >> nth=0')) === 'Ola', 'formularz z dawną nazwą i członkami drużyny');
	await a.fill('input.g-input:not(.member)', 'Drużyna');
	await snap(a, 'lock-04-telefon-formularz');
	await a.click('button:has-text("Dołącz do gry")');
	await a.waitForSelector('text=Jesteś w grze!');
	await host.waitForSelector('.players li:has-text("Drużyna")');
	ok(!(await host.isVisible('.players li:has-text("Druzyan")')), 'prowadzący widzi poprawioną nazwę (zamknięta gra wpuściła ją jednorazowo)');

	// 4. Otwarcie: drugi telefon wchodzi, start gry.
	await lock.click();
	await host.waitForSelector('.closed-badge', { state: 'detached' });
	await joinTeam(b, 'Orły', 'Jan');
	await host.waitForSelector('.players li:has-text("Orły")');
	await host.keyboard.press('Space');
	// Stan po starcie przychodzi z serwera chwilę później – czekamy na niego, a nie na stałą pauzę.
	await host.waitForSelector('.closed-badge', { state: 'detached' });
	await host.waitForFunction(() => document.querySelector('[data-join-lock]')?.getAttribute('aria-label') === 'Otwórz dołączanie', null, { timeout: 10000 }).catch(() => {});
	ok((await lock.getAttribute("aria-label")) === "Otwórz dołączanie", 'po starcie (quiz bez dołączania w trakcie): kłódka zamknięta');

	// 5. Zmiana nazwy w trakcie gry – punkty zostają, telefon dostaje nową nazwę.
	await host.click('button:has-text("Gracze")');
	await host.waitForSelector('.side li:has-text("Drużyna")');
	await host.click('.side li:has-text("Drużyna") .mini[aria-label^="Zmień nazwę"]');
	await host.waitForSelector('dialog.rename[open]');
	ok((await host.inputValue('dialog.rename input[name="nick"]')) === 'Drużyna', 'okno zmiany nazwy z obecną nazwą');
	await host.fill('dialog.rename input[name="nick"]', 'orły');
	await host.click('dialog.rename button:has-text("Zapisz")');
	await host.waitForSelector('dialog.rename .rn-err');
	ok((await host.textContent('dialog.rename .rn-err')).includes('zajęty'), 'zajęta nazwa: komunikat w oknie');
	await host.fill('dialog.rename input[name="nick"]', 'Drużyna Śnieżki');
	await sleep(300);
	await snap(host, 'lock-05-prowadzacy-zmiana-nazwy');
	await host.click('dialog.rename button:has-text("Zapisz")');
	await host.waitForSelector('dialog.rename[open]', { state: 'detached' }).catch(() => {});
	await host.waitForSelector('.side li:has-text("Drużyna Śnieżki")');
	await a.waitForSelector('.nick-text:has-text("Drużyna Śnieżki")');
	ok(true, 'zmiana nazwy w trakcie gry: ranking i telefon');
	await snap(a, 'lock-06-telefon-nowa-nazwa');

	// 6. „Usuń i zablokuj”: telefon nie wraca.
	dlg.once('dialog', (d) => d.choose('ban'));
	await host.click('.side li:has-text("Orły") .mini[aria-label^="Usuń gracza"]');
	await b.waitForSelector('text=Prowadzący usunął Cię z gry.');
	ok(true, '„Usuń i zablokuj”: dotychczasowy komunikat');

	// 7. Gra kończy się, zanim gracz kliknie „Popraw nazwę” – telefon wraca do ekranu PIN-u z komunikatem (review Codexa).
	dlg.once('dialog', (d) => d.choose('fix'));
	await host.click('.side li:has-text("Drużyna Śnieżki") .mini[aria-label^="Usuń gracza"]');
	await a.waitForSelector('text=Prowadzący prosi o poprawienie nazwy.');
	dlg.once('dialog', (d) => d.accept());
	await host.click('.game button.g-btn:has-text("Zakończ grę")');
	await host.waitForSelector('.podium', { timeout: 15000 }).catch(() => {});
	await a.click('button:has-text("Popraw nazwę")');
	await a.waitForSelector('#pin');
	ok(await a.isVisible('.err'), `gra zakończona: ekran PIN-u z komunikatem (${(await a.textContent('.err'))?.trim()})`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

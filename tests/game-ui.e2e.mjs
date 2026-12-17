// Pełna gra w prawdziwej przeglądarce: prowadzący + 3 telefony (iPhone).   node tests/game-ui.e2e.mjs [katalog-na-zrzuty]
// Wymaga: npm run build oraz Chrome/Chromium (CHROME_PATH lub /usr/bin/google-chrome).
import fs from 'node:fs';
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeMp3, ok, sleep, startServer, upload, appDialogs } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const srv = await startServer();
const browser = await chromium.launch({
	executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
	args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox']
});
const snap = async (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });

try {
	// ── Przygotowanie: admin + quiz z 5 typami pytań ─────────────────────
	const { browser: admin } = await makeAdmin(srv, 'host@proem.pl');
	const audio = JSON.parse((await upload(admin, makeMp3(4), 'koleda.mp3')).text);
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Wigilia – test' } });
	const quizId = c.loc.split('/').pop();
	const base = { promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1 };
	const quiz = {
		title: 'Wigilia – test', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [
			{ ...base, type: 'audio', prompt: 'Jaka to kolęda?', promptTranslation: 'Which carol is this?', data: { type: 'audio', answers: ['Cicha noc', 'Wśród nocnej ciszy', 'Lulajże, Jezuniu', 'Dzisiaj w Betlejem'], correct: [0], audioMediaId: audio.id, startMs: 500, endMs: 3500, loop: false, revealEndMs: null } },
			{ ...base, type: 'truefalse', prompt: 'Boże Narodzenie jest 25 grudnia', data: { type: 'truefalse', correct: true, thumbs: true } },
			{ ...base, type: 'text', prompt: 'Jak ma na imię renifer z czerwonym nosem?', data: { type: 'text', accepted: ['Rudolf', 'Rudolph', 'Rudi', 'Rudolfek Czerwononosy', 'Rudy'], typoTolerance: 1 } },
			{ ...base, type: 'order', prompt: 'Ułóż zdanie', data: { type: 'order', items: ['I', 'love', 'Christmas'], partialCredit: false } }
		]
	};
	const save = await admin.req(`/panel/api/quizzes/${quizId}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz zapisany (z wycięciem fragmentu audio)');

	// ── Prowadzący ────────────────────────────────────────────────────────
	const hostCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
	await hostCtx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	// Zapis odtwarzanych dźwięków (muzyka w tle, podium) – Audio nie trafia do DOM.
	await hostCtx.addInitScript(() => {
		window.__plays = [];
		const play = HTMLMediaElement.prototype.play;
		HTMLMediaElement.prototype.play = function () {
			window.__plays.push(new URL(this.src, location.href).pathname);
			if (this.src.includes('/sounds/music-')) window.__music = this;
			return play.call(this).catch(() => {});
		};
	});
	const host = await hostCtx.newPage();
	const hostDlg = await appDialogs(host);
	const hostErrors = [];
	host.on('pageerror', (e) => hostErrors.push(String(e)));
	host.on('console', (m) => m.type() === 'error' && hostErrors.push(m.text()));
	await host.goto(`${srv.base}/panel/quizzes/${quizId}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');
	ok(/^\d{6}$/.test(pin), `gra uruchomiona, PIN ${pin}`);

	// ── 3 telefony ────────────────────────────────────────────────────────
	const phones = [];
	for (let i = 0; i < 3; i++) {
		const ctx = await browser.newContext({ ...devices['iPhone 14'] });
		const p = await ctx.newPage();
		p.errors = [];
		p.on('pageerror', (e) => p.errors.push(String(e)));
		phones.push(p);
	}
	// Telefon 1: PIN wpisany ręcznie, własny nick
	await phones[0].goto(`${srv.base}/play`);
	await snap(phones[0], '01-telefon-pin');
	await phones[0].fill('#pin', pin);
	await phones[0].click('button:has-text("Dalej")');
	await phones[0].waitForSelector('.nick-show');
	await snap(phones[0], '02-telefon-nick');
	await phones[0].click('button:has-text("Wpisz własny nick")');
	await phones[0].fill('input[aria-label="Twój nick"]', 'Kasia');
	await phones[0].click('button:has-text("Dołącz do gry")');
	await phones[0].waitForSelector('text=Jesteś w grze!');
	// Telefon 2: z kodu QR (PIN w adresie), losowy nick
	await phones[1].goto(`${srv.base}/play?pin=${pin}`);
	await phones[1].waitForSelector('.nick-show');
	await phones[1].click('button:has-text("Dołącz do gry")');
	await phones[1].waitForSelector('text=Jesteś w grze!');
	// Telefon 3: wulgarny nick odrzucony, potem poprawny
	await phones[2].goto(`${srv.base}/play?pin=${pin}`);
	await phones[2].click('button:has-text("Wpisz własny nick")');
	await phones[2].fill('input[aria-label="Twój nick"]', 'kurwa');
	await phones[2].click('button:has-text("Dołącz do gry")');
	await phones[2].waitForSelector('text=Wybierz inny nick.');
	ok(true, 'wulgarny nick odrzucony w interfejsie');
	await phones[2].fill('input[aria-label="Twój nick"]', 'Ola');
	await phones[2].click('button:has-text("Dołącz do gry")');
	await phones[2].waitForSelector('text=Jesteś w grze!');
	await snap(phones[2], '03-telefon-poczekalnia');

	await host.waitForFunction(() => document.querySelectorAll('.players .player').length === 3);
	ok(true, 'prowadzący widzi 3 graczy');
	ok((await host.$('button:has-text("Wycisz muzykę")')) !== null, 'muzyka w poczekalni z przyciskiem wyciszenia');
	// „Wycisz muzykę” – łagodnie, nie ucina; „Włącz muzykę” – gra dalej
	await host.click('button:has-text("Wycisz muzykę")');
	await sleep(300);
	const muting = await host.evaluate(() => ({ paused: window.__music?.paused, volume: window.__music?.volume }));
	ok(muting.paused === false && muting.volume < 0.45, `wyciszanie przyciskiem stopniowe (głośność ${muting.volume?.toFixed(2)})`);
	await host.waitForFunction(() => window.__music?.paused === true, null, { timeout: 3000 });
	await host.mouse.click(5, 300);
	await sleep(200);
	ok(await host.evaluate(() => window.__music?.paused === true), 'kliknięcie w stronę nie wznawia wyciszonej muzyki');
	await host.click('button:has-text("Włącz muzykę")');
	await host.waitForFunction(() => window.__music?.paused === false && window.__music.volume > 0.4, null, { timeout: 3000 });
	ok(true, 'po wyciszeniu muzyka się zatrzymuje, „Włącz muzykę” wznawia');
	ok((await host.evaluate(() => window.__plays)).includes('/sounds/music-background.mp3'), 'w poczekalni gra nagranie muzyki w tle');
	await snap(host, '04-prowadzacy-poczekalnia');

	// ── Ekran dla widzów (osobne okno na projektor) ───────────────────────
	const [screen] = await Promise.all([host.waitForEvent('popup'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
	screen.errors = [];
	screen.on('pageerror', (e) => screen.errors.push(String(e)));
	await screen.setViewportSize({ width: 1920, height: 1080 });
	await screen.waitForSelector('.pin');
	ok((await screen.textContent('.pin')).replace(/\s/g, '') === pin, 'ekran widzów pokazuje PIN');
	ok(new URL(screen.url()).searchParams.get('pin') === pin, 'okno widzów przypięte do PIN-u tej gry (kanał per gra)');
	// Inna gra tego samego quizu w tej samej przeglądarce nie miesza się z tym ekranem
	await host.evaluate(([qid]) => new BroadcastChannel(`pq-screen-${qid}-000000`).postMessage({ t: 'closed' }), [quizId]);
	await sleep(300);
	ok((await screen.$('.pin')) !== null, 'komunikat z kanału innej gry ignorowany');
	ok(await screen.$eval('.qr', (i) => i.src.startsWith('data:image/')), 'ekran widzów pokazuje kod QR');
	ok((await screen.$$('.game .controls, .game .mini, .game button')).length === 0, 'ekran widzów nie ma żadnych przycisków');
	await screen.waitForFunction(() => document.querySelectorAll('.players .player').length === 3);
	await host.waitForSelector('text=Ekran widzów połączony');
	ok(true, 'prowadzący widzi, że ekran widzów jest połączony');
	ok(await host.isVisible('.screen-hint:not(.warn):has-text("drugi ekran")'), 'w poczekalni wskazówka: okno widzów na drugi ekran');
	// Schowane okno widzów (pełny ekran na innym biurku tego samego monitora) – przeglądarka go nie rysuje
	const setHidden = (h) => screen.evaluate((v) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
		document.dispatchEvent(new Event('visibilitychange'));
	}, h);
	await setHidden(true);
	// 1 s: wystarczy komunikat „vis” z visibilitychange (ping jest co 2 s)
	await host.waitForSelector('.screen-hint.warn:has-text("schowany")', { timeout: 1000 });
	ok(true, 'prowadzący od razu widzi ostrzeżenie, gdy okno widzów jest schowane');
	// Schowane okno przestaje wysyłać sygnały (wstrzymane timery) – ostrzeżenie zostaje
	await host.evaluate(() => { const real = (window.__realNow = Date.now); Date.now = () => real() + 10000; });
	await sleep(500);
	ok(await host.isVisible('.screen-hint.warn'), 'ostrzeżenie zostaje, gdy schowane okno przestało wysyłać sygnały');
	await host.evaluate(() => { Date.now = window.__realNow; });
	await setHidden(false);
	await host.waitForSelector('.screen-hint.warn', { state: 'detached', timeout: 3000 });
	ok(true, 'ostrzeżenie znika, gdy okno widzów znów jest widoczne');
	await snap(screen, '04b-ekran-widzow-poczekalnia');

	// ── Pytanie 1: audio ──────────────────────────────────────────────────
	await host.click('button:has-text("Zaczynamy")');
	await phones[0].waitForSelector('.tiles .g-tile', { timeout: 10000 });
	await host.waitForSelector('.eq');
	await sleep(500);
	// .on = animacja CSS, .live = słupki z analizatora Web Audio (#156)
	const audioPlaying = await host.evaluate(() => !!document.querySelector('.eq.on, .eq.live'));
	ok(audioPlaying, 'fragment audio gra u prowadzącego');
	await snap(host, '05-prowadzacy-audio');
	await snap(phones[0], '06-telefon-pytanie-audio');
	await phones[0].click('.g-tile.a0'); // Cicha noc – dobrze
	await phones[1].click('.g-tile.a1');
	await phones[2].click('.g-tile.a0');
	await phones[0].waitForSelector('text=Dobrze!');
	await phones[1].waitForSelector('text=Niestety źle');
	ok(true, 'wszyscy odpowiedzieli → wynik od razu (bez czekania na koniec czasu)');
	ok((await phones[1].textContent('.good-answer'))?.trim() === 'Dobra odpowiedź: Cicha noc', 'po złej odpowiedzi telefon pokazuje poprawną odpowiedź (#101)');
	ok((await phones[0].$('.good-answer')) === null, 'po dobrej odpowiedzi bez linii z poprawną odpowiedzią');
	await snap(phones[0], '07-telefon-dobrze');
	await snap(phones[1], '08-telefon-zle');
	await snap(host, '09-prowadzacy-wyniki');
	// Przyciski prowadzącego muszą być widoczne także na mniejszym ekranie laptopa
	// (np. 1280×720 przy skalowaniu Windows), bez przewijania.
	const footerFits = async (label) => {
		for (const vp of [{ width: 1600, height: 900 }, { width: 1280, height: 600 }, { width: 1024, height: 560 }]) {
			await host.setViewportSize(vp);
			await sleep(150);
			const m = await host.evaluate(() => {
				const f = document.querySelector('.controls').getBoundingClientRect();
				return { bottom: Math.round(f.bottom), vh: innerHeight, scroll: document.scrollingElement.scrollHeight };
			});
			ok(m.bottom <= m.vh && m.scroll <= m.vh, `${label} ${vp.width}×${vp.height}: przyciski na dole widoczne ${JSON.stringify(m)}`);
		}
		await host.setViewportSize({ width: 1600, height: 900 });
	};
	await footerFits('wyniki pytania audio');
	await screen.waitForSelector('.dist .barv');
	ok(true, 'ekran widzów pokazuje wyniki pytania');
	await host.waitForSelector('.side li');
	ok((await host.$$('.side li')).length === 3, 'prowadzący ma ranking na żywo w panelu bocznym');
	ok((await screen.$$('.side')).length === 0, 'ranking na żywo nie trafia na ekran widzów');
	// Karta prowadzącego w tle albo zamrożona (#180): okno prowadzącego przestaje wysyłać sygnał „op”.
	// Ekran widzów zostawia ostatni obraz i pokazuje tylko mały napis w rogu, bez komunikatu startowego.
	await host.evaluate(() => {
		const p = BroadcastChannel.prototype;
		window.__realPost = p.postMessage;
		p.postMessage = () => {};
	});
	await screen.waitForSelector('[data-op-lost]', { timeout: 10_000 });
	ok(await screen.isVisible('.dist .barv'), 'bez sygnału od prowadzącego ekran widzów dalej pokazuje wyniki pytania');
	ok(await screen.isVisible('[data-op-lost]:has-text("Okno prowadzącego nie odpowiada")'), 'bez sygnału od prowadzącego: mały napis na ekranie widzów');
	ok((await screen.$('text=czekam na okno prowadzącego')) === null, 'bez sygnału od prowadzącego: bez komunikatu startowego');
	// Powrót karty prowadzącego na wierzch: sygnał i stan od razu, bez czekania na kolejny takt (co 2 s).
	await host.evaluate(() => {
		BroadcastChannel.prototype.postMessage = window.__realPost;
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await screen.waitForSelector('[data-op-lost]', { state: 'detached', timeout: 1500 });
	ok(true, 'po powrocie sygnału napis na ekranie widzów znika');
	await snap(screen, '09b-ekran-widzow-wyniki');
	// Spacja w oknie widzów (np. pilot do prezentacji) przełącza grę u prowadzącego.
	await screen.keyboard.press('Space');
	await host.waitForSelector('.board');
	await screen.waitForSelector('.board');
	ok(true, 'spacja w oknie widzów → ranking u prowadzącego i na ekranie');
	// Pierwsza tablica: bez poprzedniego rankingu, więc bez fazy „sprzed pytania” i bez strzałek awansu –
	// od razu nowa kolejność, a punkty nabijają się od zera (jeszcze nie końcowe wartości).
	const scoresNow = () => host.$$eval('.rank li .sc', (els) => els.map((e) => Number(e.textContent)));
	const firstScores = await scoresNow();
	ok((await host.locator('.rank li.up, .rank .moved').count()) === 0, 'pierwsza tablica: bez strzałek awansu i zielonych pasków');
	// #178: zapis punktów w każdej klatce (wiersz = ten sam <li>, bo lista jest kluczowana) – kłódka nie może
	// restartować liczenia, więc punkty w każdym wierszu tylko rosną.
	await host.evaluate(() => {
		let n = 0;
		window.__scoreLog = [];
		const tick = () => {
			if (!window.__scoreLog) return;
			const row = {};
			for (const li of document.querySelectorAll('.rank li')) {
				li.dataset.k ??= String(n++);
				row[li.dataset.k] = Number(li.querySelector('.sc')?.textContent);
			}
			window.__scoreLog.push(row);
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	const toggleLock = async () => {
		const pressed = await host.getAttribute('[data-join-lock]', 'aria-pressed');
		await host.click('[data-join-lock]');
		await host.waitForFunction((p) => document.querySelector('[data-join-lock]')?.getAttribute('aria-pressed') !== p, pressed);
	};
	await sleep(1500);
	await toggleLock(); // w trakcie liczenia
	await sleep(3000);
	const after = await scoresNow();
	const places = await host.$$eval('.rank li', (els) => els.map((e) => e.querySelector('.pos')?.textContent ?? 'medal'));
	const sum = (a) => a.reduce((x, y) => x + y, 0);
	ok(sum(firstScores) < sum(after), `pierwsza tablica: punkty nabijają się od zera (na początku ${firstScores}, potem ${after})`);
	ok(after.some((x) => x > 0) && after.every((x, i) => i === 0 || after[i - 1] >= x), `potem punkty dobiegają i kolejność według wyników (${after}; ${places})`);
	await toggleLock();
	await toggleLock();
	await toggleLock(); // dołączanie znów otwarte
	await sleep(1200);
	const scoreLog = await host.evaluate(() => { const l = window.__scoreLog; window.__scoreLog = null; return l; });
	const drops = [];
	for (let i = 1; i < scoreLog.length; i++) for (const k in scoreLog[i]) if (scoreLog[i - 1][k] > scoreLog[i][k]) drops.push(`${k}: ${scoreLog[i - 1][k]}→${scoreLog[i][k]}`);
	ok(drops.length === 0, `kłódka w trakcie i po liczeniu nie restartuje punktów (#178) ${drops.slice(0, 5)}`);
	ok(JSON.stringify(await scoresNow()) === JSON.stringify(after), `po kliknięciach kłódki te same punkty (${await scoresNow()})`);
	await snap(host, '09a-prowadzacy-tablica');
	await screen.waitForSelector('.rejoin .qr-sm');
	ok(true, 'między pytaniami ekran widzów pokazuje kod QR do powrotu');

	// „Wstecz” na telefonie nie wyrzuca z gry
	await phones[0].goBack();
	await phones[0].waitForSelector('.toast');
	ok(new URL(phones[0].url()).pathname === '/play' && (await phones[0].$('text=Nadal grasz!')) !== null, 'wstecz w trakcie gry: zostaje w grze i widzi podpowiedź');
	// Wyjście ze strony i powrót przez kod QR → to samo konto (nick i punkty)
	const nickBefore = await phones[1].textContent('.g-chip.nick');
	await phones[1].goto('about:blank');
	await host.waitForSelector('.side li.off');
	ok(true, 'prowadzący widzi rozłączonego gracza');
	await phones[1].goto(`${srv.base}/play?pin=${pin}`);
	await phones[1].waitForSelector('.g-chip.nick');
	ok((await phones[1].textContent('.g-chip.nick')) === nickBefore, `po powrocie przez kod QR ten sam gracz: ${nickBefore}`);
	await host.waitForFunction(() => !document.querySelector('.side li.off'));
	ok(true, 'gracz znów połączony');
	await sleep(100);
	ok(JSON.stringify(await scoresNow()) === JSON.stringify(after), `powrót gracza nie liczy punktów od nowa (#178): ${await scoresNow()}`);
	await host.keyboard.press('Space');
	// Odliczanie przed pytaniem (domyślnie 5 s) na ekranie i na telefonie
	await host.waitForSelector('.intro .cd');
	const cd1 = Number(await host.textContent('.intro .cd'));
	await phones[0].waitForSelector('.cd');
	await snap(host, '09c-prowadzacy-odliczanie');
	await snap(phones[0], '09d-telefon-odliczanie');
	await sleep(1300);
	const cd2 = Number(await host.textContent('.intro .cd'));
	ok(cd1 >= 4 && cd1 <= 5 && cd2 < cd1, `odliczanie przed pytaniem: ${cd1} → ${cd2}`);
	await phones[0].waitForSelector('.prompt');
	await phones[0].waitForFunction(() => !document.body.innerText.includes('Przygotuj się'), null, { timeout: 8000 });

	const nextQ = async () => {
		await host.keyboard.press('Space'); // ranking
		await host.waitForSelector('.board');
		await host.keyboard.press('Space'); // kolejne pytanie
		await phones[0].waitForSelector('.prompt');
		await phones[0].waitForFunction(() => !document.body.innerText.includes('Przygotuj się'), null, { timeout: 8000 });
	};

	// ── Pytanie 2: prawda/fałsz ───────────────────────────────────────────
	await phones[0].waitForSelector('button.thumb svg');
	ok((await host.$$('.answers .thumb svg')).length === 2, 'prawda/fałsz jako kciuki: telefon i ekran');
	// Podpis pod kciukiem i dostępna nazwa przycisku ze słowem (młodsze dzieci, czytniki ekranu)
	await phones[0].getByRole('button', { name: 'Prawda', exact: true }).waitFor();
	await phones[0].getByRole('button', { name: 'Fałsz', exact: true }).waitFor();
	const thumbLabels = await phones[0].$$eval('button.thumb .thumb-label', (els) => els.map((e) => ({ t: e.textContent.trim(), visible: e.getBoundingClientRect().height > 0 })));
	ok(JSON.stringify(thumbLabels.map((l) => l.t)) === '["Prawda","Fałsz"]' && thumbLabels.every((l) => l.visible), `podpisy pod kciukami widoczne: ${JSON.stringify(thumbLabels)}`);
	await snap(phones[0], '09e-telefon-kciuki');
	for (const p of phones) await p.getByRole('button', { name: 'Prawda', exact: true }).click();
	await phones[0].waitForSelector('text=Dobrze!');
	ok(true, 'prawda/fałsz działa');
	await host.waitForSelector('.dist .barv');
	const tfBars = await host.$$eval('.dist .barv', (els) => els.map((e) => ({ cls: e.className, h: parseFloat(e.style.height), dim: e.classList.contains('dim') })));
	const tallest = tfBars.reduce((a, b) => (b.h > a.h ? b : a));
	ok(/\ba1\b/.test(tallest.cls) && !tallest.dim, `słupek „Prawda” ma kolor kafla „Prawda” (a1) i jest wyróżniony: ${JSON.stringify(tfBars)}`);

	// ── Pytanie 3: tekst ──────────────────────────────────────────────────
	await nextQ();
	await snap(phones[0], '10-telefon-tekst');
	await phones[0].fill('input[aria-label="Wpisz odpowiedź"]', 'rudolf');
	await phones[0].click('button:has-text("Wyślij")');
	await phones[1].fill('input[aria-label="Wpisz odpowiedź"]', 'Kometa');
	await phones[1].click('button:has-text("Wyślij")');
	await phones[2].fill('input[aria-label="Wpisz odpowiedź"]', 'Rudolff');
	await phones[2].click('button:has-text("Wyślij")');
	await phones[2].waitForSelector('text=Dobrze!');
	ok(true, 'odpowiedź tekstowa z literówką zaliczona');
	// Ekran: każda akceptowana odpowiedź na osobnym kafelku, tekst nie wychodzi poza kafelek
	await host.waitForSelector('.answers.accepted .g-tile');
	await sleep(700);
	const acc = await host.$$eval('.answers.accepted .g-tile', (els) => els.map((e) => ({ t: e.textContent.trim(), fits: e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1 })));
	ok(acc.length === 5 && acc.every((a) => a.fits), `akceptowane odpowiedzi: ${acc.length} osobnych kafelków, tekst się mieści`);
	await snap(host, '10b-prowadzacy-akceptowane');
	// Wynik „2 poprawnie · 1 źle” przy liczniku odpowiedzi, czcionką nie mniejszą niż etykieta licznika (prowadzący i ekran widzów)
	for (const [name, pg] of [['prowadzący', host], ['ekran widzów', screen]]) {
		await pg.waitForSelector('.count .verdict');
		const v = await pg.$eval('.count', (box) => {
			const size = (el) => parseFloat(getComputedStyle(el).fontSize);
			const label = box.querySelector(':scope > span:not(.n)');
			const verdict = box.querySelector('.verdict');
			return { text: verdict.textContent.replace(/\s+/g, ' ').trim(), label: size(label), verdict: size(verdict) };
		});
		ok(/2 poprawnie/.test(v.text) && /1 źle/.test(v.text) && v.verdict >= v.label, `${name}: wynik przy liczniku, czytelny (${JSON.stringify(v)})`);
	}
	await snap(screen, '10c-ekran-widzow-wynik-tekst');

	// ── Pytanie 4: kolejność ──────────────────────────────────────────────
	await nextQ();
	const words = ['I', 'love', 'Christmas'];
	const orderNow = (p) => p.$$eval('.order .item .label', (els) => els.map((e) => e.textContent.trim()));
	// Telefon 1: przeciąganie palcem/myszą
	for (let k = 0; k < words.length; k++) {
		const cur = await orderNow(phones[0]);
		const from = cur.indexOf(words[k]);
		if (from === k) continue;
		const items = await phones[0].$$('.order .item');
		const a = await items[from].boundingBox();
		const b = await items[k].boundingBox();
		await phones[0].mouse.move(a.x + 40, a.y + a.height / 2);
		await phones[0].mouse.down();
		for (let t = 1; t <= 8; t++) await phones[0].mouse.move(a.x + 40, a.y + a.height / 2 + ((b.y - a.y) * t) / 8);
		await phones[0].mouse.up();
		await sleep(100);
	}
	ok(JSON.stringify(await orderNow(phones[0])) === JSON.stringify(words), `przeciąganie ułożyło kolejność: ${await orderNow(phones[0])}`);
	// Pozostałe: strzałki (dostępność, klawiatura)
	for (const p of phones.slice(1)) {
		for (let k = 0; k < words.length; k++) {
			let cur = await orderNow(p);
			while (cur.indexOf(words[k]) > k) {
				await p.click(`.order .item:nth-child(${cur.indexOf(words[k]) + 1}) .arrow[aria-label^="Wyżej"]`);
				cur = await orderNow(p);
			}
		}
	}
	await snap(phones[0], '11-telefon-kolejnosc');
	for (const p of phones) await p.click('button:has-text("Wyślij")');
	await phones[0].waitForSelector('text=Dobrze!');
	ok(true, 'pytanie „kolejność” działa');

	// ── Koniec ────────────────────────────────────────────────────────────
	// Wyniki ostatniego pytania: następny krok to od razu zwycięzcy, bez pośredniej tablicy (#272).
	await host.waitForSelector('.controls button.primary:has-text("Pokaż zwycięzców")');
	ok(true, 'ostatnie pytanie: przycisk „Pokaż zwycięzców”');
	// Spacja przy otwartym oknie „Usunąć gracza?” klika zaznaczone „Anuluj”, a nie przechodzi dalej (review Codexa)
	await host.click('.side li:has-text("Ola") .mini[aria-label^="Usuń gracza"]');
	await host.waitForSelector('dialog.pq-dialog[open]');
	// Hover na czerwonym przycisku: globalne panel.css (button.danger:hover) nie może dać białego napisu na jasnym tle
	await host.hover('dialog.pq-dialog button.danger');
	await sleep(250);
	const dangerHover = await host.$eval('dialog.pq-dialog button.danger', (b) => { const c = getComputedStyle(b); return [c.color, c.backgroundColor]; });
	ok(dangerHover[1] === 'rgb(138, 13, 35)' && dangerHover[0] === 'rgb(255, 255, 255)', `okno z pytaniem: czerwony przycisk po najechaniu nadal czytelny (${dangerHover.join(' na ')})`);
	ok(await host.isVisible('dialog.pq-dialog button.danger:has-text("Usuń i zablokuj")') && await host.isVisible('dialog.pq-dialog button:has-text("Popraw nazwę")'), 'okno usuwania: „Popraw nazwę” i „Usuń i zablokuj” w języku gry');
	await host.keyboard.press('Space');
	await host.waitForSelector('dialog.pq-dialog[open]', { state: 'detached' }).catch(() => {});
	await sleep(400);
	ok(!(await host.isVisible('dialog.pq-dialog[open]')) && !(await host.isVisible('.board')) && !(await host.isVisible('.podium')) && (await host.$$('.side li')).length === 3,
		'Spacja w oknie z pytaniem: zamyka je (Anuluj), gra nie przechodzi dalej, gracz zostaje');
	// Wyrzucenie gracza w trakcie gry – z potwierdzeniem
	hostDlg.once('dialog', (d) => d.dismiss());
	await host.click('.side li:has-text("Ola") .mini[aria-label^="Usuń gracza"]');
	await sleep(300);
	ok((await host.$$('.side li')).length === 3, 'anulowane potwierdzenie → gracz zostaje');
	hostDlg.once('dialog', (d) => d.choose('ban'));
	await host.click('.side li:has-text("Ola") .mini[aria-label^="Usuń gracza"]');
	await phones[2].waitForSelector('text=Prowadzący usunął Cię z gry.');
	await host.waitForFunction(() => document.querySelectorAll('.side li').length === 2);
	ok(true, 'wyrzucenie w trakcie gry: gracz dostaje komunikat, znika z rankingu');
	const musicBefore = await host.evaluate(() => ({ paused: window.__music?.paused, volume: window.__music?.volume }));
	await host.keyboard.press('Space'); // podium
	await host.waitForSelector('.podium');
	// Muzyka w tle na podium gra jeszcze chwilę, potem wycisza się łagodnie (nie urywa) i kończy przed fanfarą
	// przy 1. miejscu (4,1 s bez listy 4–10 – w tej grze są 2 osoby).
	await sleep(300);
	const musicStill = await host.evaluate(() => ({ paused: window.__music?.paused, volume: window.__music?.volume }));
	// Podium po kolei: 3. → 2. → 1. miejsce (na początku zwycięzcy jeszcze nie widać)
	const op = (sel) => host.$eval(sel, (e) => Number(getComputedStyle(e).opacity)).catch(() => 1);
	const early = await op('.step.s1');
	ok(musicBefore.paused === false && musicStill.paused === false && musicStill.volume === musicBefore.volume, `na początku podium muzyka gra dalej (${musicStill.volume?.toFixed(2)})`);
	// Przed 1. miejscem telefony pokazują „Patrz na ekran!” bez miejsca i rankingu (#274), także po odświeżeniu.
	// Mieści się w tych samych 3 s co wcześniej – pomiary muzyki niżej mają ten sam czas.
	const pendingFrom = Date.now();
	await phones[0].waitForSelector('[data-testid="winners-pending"]', { timeout: 2000 });
	ok(/Patrz na ekran!/.test(await phones[0].textContent('[data-testid="winners-pending"]'))
		&& (await phones[0].locator('.place-line, .ranks, .g-chip.score').count()) === 0,
		'plansza zwycięzców trwa: telefon pokazuje „Patrz na ekran!”, bez miejsca, punktów i rankingu');
	await snap(phones[0], '12a-telefon-patrz-na-ekran');
	await phones[1].reload();
	await phones[1].waitForSelector('[data-testid="winners-pending"]', { timeout: 2000 });
	ok((await phones[1].locator('.place-line').count()) === 0, 'odświeżenie w trakcie planszy zwycięzców: dalej „Patrz na ekran!”');
	await sleep(Math.max(0, 3000 - (Date.now() - pendingFrom)));
	const musicFading = await host.evaluate(() => ({ paused: window.__music?.paused, volume: window.__music?.volume }));
	ok(musicFading.paused === false && musicFading.volume < musicBefore.volume,
		`przed 1. miejscem muzyka cichnie stopniowo (${musicBefore.volume?.toFixed(2)} → ${musicFading.volume?.toFixed(2)}), nie urywa się`);
	await host.waitForFunction(() => window.__music?.paused === true, null, { timeout: 4000 });
	ok(true, 'po wyciszeniu muzyka się zatrzymuje');
	await sleep(2000);
	ok(early < 0.5 && (await op('.step.s1')) === 1, `podium wjeżdża po kolei: 1. miejsce na początku ukryte (${early}), potem widoczne`);
	ok((await host.evaluate(() => window.__plays)).includes('/sounds/podium-fanfare.mp3'), 'na podium gra nagranie fanfary');
	await phones[0].waitForSelector('text=Koniec gry!');
	// Miejsce na telefonie dopiero po pokazaniu 1. miejsca na planszy zwycięzców (#273).
	await phones[0].waitForSelector('.place-line', { timeout: 10000 });
	await snap(host, '12-prowadzacy-podium');
	await snap(phones[0], '13-telefon-koniec');
	ok(/Twoje miejsce/.test(await phones[0].textContent('.msg')) && /^\d+ z \d+$/.test(await phones[0].textContent('.place-line')) && (await phones[0].textContent('.rows li.me .you')) === 'Ty',
		'koniec gry na telefonie: „Twoje miejsce / N z M” bez kropki, „Ty” jako plakietka przy nicku');
	const first = await host.textContent('.step.s1 .who');
	ok(first === 'Kasia', `zwyciężczyni na podium: ${first}`);
	await screen.waitForSelector('.podium');
	await sleep(6500); // 3. → 2. → 1. miejsce, konfetti, reszta listy
	await snap(screen, '12b-ekran-widzow-podium');
	ok(true, 'ekran widzów pokazuje podium');
	// Tytuł „Zwycięzcy” nad konfetti: ustawiony (nie static) i z wyższym z-index niż canvas (zgłoszenie #102).
	// Ekran widzów (#215): tytuł w pasku z PIN-em – nad konfetti jest cały pasek.
	for (const [name, page] of [['prowadzący', host], ['ekran widzów', screen]]) {
		const z = await page.evaluate((onScreen) => {
			const h = onScreen ? document.querySelector('.bar.titled') : document.querySelector('.board.ended > h1');
			const c = document.querySelector('canvas.confetti');
			if (!h || !c || (onScreen && (!h.querySelector('.bar-title') || document.querySelector('.board.ended > h1')))) return null;
			const hs = getComputedStyle(h), cs = getComputedStyle(c);
			return { pos: hs.position, title: Number(hs.zIndex), confetti: Number(cs.zIndex), same: onScreen || c.parentElement === h.parentElement };
		}, page === screen);
		ok(z && z.pos !== 'static' && z.same && Number.isFinite(z.title) && Number.isFinite(z.confetti) && z.title > z.confetti,
			`${name}: tytuł podium nad konfetti (${JSON.stringify(z)})`);
	}
	await footerFits('podium');

	// Po końcu gry „wstecz” znów wychodzi ze strony (review Codexa)
	await phones[0].goBack();
	await sleep(300);
	await phones[0].goBack().catch(() => {});
	await sleep(300);
	ok(!phones[0].url().includes('/play'), `po zakończeniu gry „wstecz” nie jest blokowane (${phones[0].url()})`);

	// ── Odświeżenie telefonu w trakcie gry nie gubi gracza ───────────────
	await phones[1].reload();
	await phones[1].waitForSelector('text=Koniec gry!');
	ok(true, 'po odświeżeniu telefon wraca do gry');

	// Prowadzący zamyka zakończoną grę: telefony zostają na wynikach, bez paska „Łączenie…”
	hostDlg.once('dialog', (d) => d.accept());
	await host.click('.game button.g-btn:has-text("Zakończ grę")');
	await sleep(2500);
	ok((await phones[1].$$('.offline')).length === 0 && (await phones[1].isVisible('text=Koniec gry!')), 'po zamknięciu gry telefon zostaje na wynikach bez paska „Łączenie…”');
	// Serwer potwierdza „host:close” przed rozłączeniem – wcześniej potwierdzenie ginęło i okno prowadzącego
	// zamykało grę dopiero po 8 s (limit czasu), a ekran widzów do tego czasu pokazywał podium.
	ok(await screen.isVisible('text=Gra zakończona.'), 'po zamknięciu gry ekran widzów od razu: „Gra zakończona.”');

	ok(hostErrors.length === 0, `brak błędów JS u prowadzącego ${hostErrors.join(' | ')}`);
	// Zamknięcie okna prowadzącego: ekran widzów nie może zostać zamrożony na ostatnim widoku.
	// runBeforeUnload: zamknięcie jak przez użytkownika – strona przechodzi zwykłe wyładowanie z „pagehide”.
	await host.close({ runBeforeUnload: true });
	// Gra była już zamknięta, więc po zamknięciu karty prowadzącego („op-bye”) ekran zostaje na „Gra zakończona.” –
	// bez podium i bez „czekam na okno prowadzącego”, niezależnie od kolejności ostatnich wiadomości z okna prowadzącego.
	// Sam brak sygnału życia (karta w tle, #180) zostawia ostatni obraz z małym napisem – sprawdzane przy pytaniu 1.
	await sleep(1500);
	ok((await screen.isVisible('text=Gra zakończona.')) && (await screen.locator('.podium').count()) === 0 && !(await screen.isVisible('text=czekam na okno prowadzącego')), 'po zamknięciu okna prowadzącego ekran widzów zostaje na „Gra zakończona.”');
	ok(screen.errors.length === 0, `brak błędów JS na ekranie widzów ${screen.errors.join(' | ')}`);
	ok(phones.every((p) => p.errors.length === 0), `brak błędów JS na telefonach ${phones.flatMap((p) => p.errors).join(' | ')}`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

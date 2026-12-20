// Podsumowanie w formie stories (#288) w Chrome, telefon i komputer (wysokość 640 px): nawigacja dotykiem i klawiszami,
// pauza przytrzymaniem, spacją i przyciskiem, auto-przejście, ograniczony ruch bez auto-przejścia,
// żaden tekst nie wychodzi poza slajd.
//   node tests/summary-stories.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne – wpisy game_stats dodane wprost do bazy.
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(new Date())) - 1;

const d = new Database(path.join(srv.dataDir, 'quiz.db'));
try {
	const ins = d.prepare(
		`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
			question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
		VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, 0, 6, '{"audio":2,"choice":4}', ?, ?, ?, 4200, ?)`
	);
	[[2, 3, 44], [4, 20, 1275], [10, 30, 12]].forEach(([m, day, players], i) => {
		const at = Date.UTC(year, m, day, 17);
		ins.run(`sui_${i}`, `quiz_sui_${i}`, `Quiz testowy ${i + 1}`, at, at + 600_000, players, players * 6, players * 4, players * 2, Date.now());
	});
	// Rok wcześniej: jedna gra (jeden miesiąc w kalendarzu, jeden quiz na podium) – #289.
	const one = Date.UTC(year - 1, 5, 14, 17);
	ins.run('sui_one', 'quiz_sui_one', 'Quiz o wiewiórkach i innych zwierzętach z parku miejskiego', one, one + 600_000, 7, 42, 28, 14, Date.now());
} finally {
	d.close();
}

const URL_PATH = `/panel/summary/${year}/stories`;
const cur = async (p) => Number(await p.locator('.phone').getAttribute('data-current'));
const paused = (p) => p.locator('.phone').getAttribute('data-paused');
const waitCur = (p, n, timeout = 3000) =>
	p.waitForFunction((n) => document.querySelector('.phone')?.getAttribute('data-current') === String(n), n, { timeout }).then(() => true, () => false);

/** Teksty bieżącego slajdu (bez ozdób aria-hidden), które wychodzą poza slajd. */
const overflowing = (p) =>
	p.evaluate(() => {
		const phone = document.querySelector('.phone').getBoundingClientRect();
		const out = [];
		for (const el of document.querySelectorAll('.slide.on *')) {
			if (el.closest('[aria-hidden="true"]')) continue;
			const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
			if (!own && el.tagName !== 'BUTTON') continue;
			const r = el.getBoundingClientRect();
			if (r.left < phone.left - 1 || r.right > phone.right + 1 || r.top < phone.top - 1 || r.bottom > phone.bottom + 1) {
				out.push(`${el.tagName}.${el.className}: „${el.textContent.trim().slice(0, 30)}”`);
			}
		}
		return out;
	});

/** Bloki treści bieżącego slajdu (także grafika aria-hidden: kalendarz, kropki, kwadraty, podium), które wychodzą poza slajd. */
const blocksOut = (p) =>
	p.evaluate(() => {
		const phone = document.querySelector('.phone').getBoundingClientRect();
		return [...document.querySelectorAll('.slide.on .body > *')]
			.filter((el) => {
				const r = el.getBoundingClientRect();
				return r.left < phone.left - 1 || r.right > phone.right + 1 || r.top < phone.top - 1 || r.bottom > phone.bottom + 1;
			})
			.map((el) => `${el.tagName}.${el.className}`);
	});

const SLIDES = ['Początek', 'Gracze', 'Kalendarz', 'Rekord', 'Pytania', 'Podium', 'Czas i poprawne odpowiedzi', 'Autorzy', 'Koniec'];

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-stories-ui@example.test');
	// Autor gier = admin („Test Admin” → plakietka „Test A.”), żeby był slajd autorów.
	{
		const db = new Database(path.join(srv.dataDir, 'quiz.db'));
		try {
			db.prepare(`UPDATE game_stats SET owner_id = (SELECT id FROM users WHERE email = ?)`).run('admin-stories-ui@example.test');
			// Dwa lata wcześniej: 16 autorów z długimi imionami („Maria-Magdalena A.”) – plakietki nie mieszczą się przy 640 px (#289).
			const insU = db.prepare(`INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)`);
			const insG = db.prepare(
				`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
					question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
				VALUES (?, NULL, ?, ?, ?, ?, ?, 5, 0, 6, '{"audio":2,"choice":4}', 30, 20, 10, 4200, ?)`
			);
			for (let i = 0; i < 16; i++) {
				const at = Date.UTC(year - 2, 3, 1 + i, 17);
				insU.run(`sua_u${i}`, `autor-${i}@example.test`, `Maria-Magdalena ${'ABCDEFGHIJKLMNOP'[i]}owalska`, Date.now());
				insG.run(`sua_${i}`, `quiz_sua_${i}`, `sua_u${i}`, `Quiz autorski ${i + 1}`, at, at + 600_000, Date.now());
			}
		} finally {
			db.close();
		}
	}
	for (const [label, viewport] of [['telefon', { width: 360, height: 640 }], ['komputer', { width: 1280, height: 640 }]]) {
		const touch = label === 'telefon';
		const open = async (opts = {}, urlPath = URL_PATH) => {
			const ctx = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch, ...opts });
			await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
			const p = waitForHydration(await ctx.newPage());
			await p.goto(`${srv.base}${urlPath}`);
			await p.waitForSelector('.phone');
			return { ctx, p };
		};

		// ── Ograniczony ruch, jedna gra: kalendarz z jednym miesiącem, podium z jednym quizem; wszystko mieści się ──
		{
			const { ctx, p } = await open({ reducedMotion: 'reduce' }, `/panel/summary/${year - 1}/stories`);
			const names = await p.locator('.phone .slide').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
			ok(JSON.stringify(names) === JSON.stringify(SLIDES), `${label}, 1 gra: komplet slajdów (${names.join(', ')})`);
			for (let i = 0; i < names.length; i++) {
				const bad = [...(await overflowing(p)), ...(await blocksOut(p))];
				ok(bad.length === 0, `${label}, 1 gra: slajd ${names[i]} mieści się${bad.length ? ` (${bad.join('; ')})` : ''}`);
				if (names[i] === 'Kalendarz') ok((await p.locator('.slide.on .big-cal .g').count()) === 1, `${label}, 1 gra: jeden miesiąc, jeden dzień z grami`);
				if (names[i] === 'Podium') ok((await p.locator('.slide.on .pod li').count()) === 1, `${label}, 1 gra: podium z jednym quizem`);
				if (names[i] === 'Autorzy') ok((await p.locator('.slide.on .chips li').innerText()).includes('Test A.'), `${label}: plakietka „Test A.”`);
				if (i < names.length - 1) {
					await p.keyboard.press('ArrowRight');
					await waitCur(p, i + 1);
				}
			}
			await ctx.close();
		}

		// ── 16 autorów z długimi imionami: widać tyle plakietek, ile się mieści, reszta w „i jeszcze X osób” ──
		{
			const { ctx, p } = await open({ reducedMotion: 'reduce' }, `/panel/summary/${year - 2}/stories`);
			const names = await p.locator('.phone .slide').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
			const at = names.indexOf('Autorzy');
			ok(at > 0, `${label}, 16 autorów: slajd autorów (${names.join(', ')})`);
			for (let i = 0; i < at; i++) {
				await p.keyboard.press('ArrowRight');
				await waitCur(p, i + 1);
			}
			await sleep(300);
			const bad = [...(await overflowing(p)), ...(await blocksOut(p))];
			ok(bad.length === 0, `${label}, 16 autorów: slajd mieści się${bad.length ? ` (${bad.join('; ')})` : ''}`);
			const chips = await p.locator('.slide.on .chips li:not(.more)').count();
			const more = (await p.locator('.slide.on .chips li.more').count()) ? await p.locator('.slide.on .chips li.more').innerText() : '';
			const rest = Number(more.replace(/\D/g, '') || 0);
			ok(chips > 0 && chips + rest === 16 && (chips === 16 || /^i jeszcze \d+ os/.test(more)), `${label}, 16 autorów: ${chips} plakietek + „${more}”`);
			ok(await p.locator('.slide.on .note').isVisible(), `${label}, 16 autorów: podziękowanie widoczne`);
			await ctx.close();
		}

		// ── Ograniczony ruch: bez auto-przejścia, stan końcowy; tekst w granicach slajdu ─────────────
		{
			const { ctx, p } = await open({ reducedMotion: 'reduce' });
			const n = await p.locator('.phone .slide').count();
			ok(n === SLIDES.length, `${label}: wszystkie slajdy (${n})`);
			for (let i = 0; i < n; i++) {
				const bad = [...(await overflowing(p)), ...(await blocksOut(p))];
				ok(bad.length === 0, `${label}: slajd ${i} – treść w granicach slajdu${bad.length ? ` (${bad.join('; ')})` : ''}`);
				if (i === 2) ok((await p.locator('.slide.on .year .mini').count()) === 12 && (await p.locator('.slide.on .year .g').count()) === 3, `${label}: kalendarz – 12 małych miesięcy, 3 dni z grami`);
				if (i === 3) {
					const dots = await p.locator('.slide.on .crowd i').count();
					ok(dots > 0 && dots <= 100 && (await p.locator('.slide.on .per').innerText()) === '1 kropka = 13 graczy', `${label}: rekord 1275 graczy – ${dots} kropek z podpisem`);
				}
				if (i === 4) ok((await p.locator('.slide.on .qs i').count()) === 18 && (await p.locator('.slide.on .qs i.hit').count()) === 6, `${label}: pytania – 18 kwadratów, 6 audio`);
				if (i === 6) ok((await p.locator('.slide.on .clock').innerText()).startsWith('4,2'), `${label}: średni czas z przecinkiem`);
				if (i < n - 1) {
					await p.keyboard.press('ArrowRight');
					ok(await waitCur(p, i + 1), `${label}: ograniczony ruch – strzałka w prawo → slajd ${i + 1}`);
				}
			}
			await p.keyboard.press('ArrowLeft');
			ok(await waitCur(p, n - 2), `${label}: ograniczony ruch – strzałka w lewo`);
			while ((await cur(p)) > 1) await p.keyboard.press('ArrowLeft');
			ok(await waitCur(p, 1), `${label}: ograniczony ruch – slajd graczy`);
			await sleep(6500);
			ok((await cur(p)) === 1, `${label}: ograniczony ruch – bez auto-przejścia po 6,5 s`);
			ok((await p.locator('.slide.on .big').innerText()).replace(/\D/g, '') === '1331', `${label}: ograniczony ruch – liczba od razu końcowa`);
			await ctx.close();
		}

		// ── Zwykły ruch: dotyk/klik, klawisze, przycisk, auto-przejście, pauza ─────────────────────
		const { ctx, p } = await open();
		ok((await cur(p)) === 0, `${label}: start na pierwszym slajdzie`);
		const box = await p.locator('.phone').boundingBox();
		const tapAt = async (fx, fy) => {
			const x = box.x + box.width * fx, y = box.y + box.height * fy;
			if (touch) await p.touchscreen.tap(x, y);
			else await p.mouse.click(x, y);
		};
		await tapAt(0.85, 0.3);
		ok(await waitCur(p, 1), `${label}: dotknięcie prawej części → dalej`);
		await tapAt(0.12, 0.5);
		ok(await waitCur(p, 0), `${label}: dotknięcie lewej ⅓ → wstecz`);
		await p.keyboard.press('ArrowRight');
		ok(await waitCur(p, 1), `${label}: strzałka w prawo`);
		await p.keyboard.press('ArrowLeft');
		ok(await waitCur(p, 0), `${label}: strzałka w lewo`);
		await p.getByRole('button', { name: 'Zaczynamy' }).click();
		ok(await waitCur(p, 1), `${label}: „Zaczynamy” → slajd graczy`);
		ok(await waitCur(p, 2, 9000), `${label}: auto-przejście po ~5 s`);
		const last = (await p.locator('.phone .slide').count()) - 1;
		for (let guard = 0; (await cur(p)) < last && guard < 20; guard++) {
			const c = await cur(p);
			await p.keyboard.press('ArrowRight');
			await waitCur(p, c + 1);
		}
		ok(await p.getByRole('button', { name: 'Jeszcze raz' }).isVisible(), `${label}: finał z „Jeszcze raz”`);
		await p.getByRole('button', { name: 'Jeszcze raz' }).click();
		ok(await waitCur(p, 1), `${label}: „Jeszcze raz” → od slajdu graczy`);

		// Pauza zatrzymuje też licznik graczy; po wznowieniu liczy dalej do wartości końcowej.
		await p.keyboard.press(' ');
		ok((await paused(p)) === 'true', `${label}: spacja na początku slajdu graczy → pauza`);
		const num = async () => Number((await p.locator('.slide.on .big').innerText()).replace(/\D/g, ''));
		await sleep(2000);
		const atPause = await num();
		await sleep(1000);
		ok(atPause < 1331 && (await num()) === atPause, `${label}: w pauzie licznik stoi (${atPause})`);
		await p.keyboard.press(' ');
		ok((await paused(p)) === 'false', `${label}: spacja → wznów licznik`);
		ok(
			await p.waitForFunction(() => document.querySelector('.slide.on .big')?.textContent?.replace(/\D/g, '') === '1331', null, { timeout: 2500 }).then(() => true, () => false),
			`${label}: po wznowieniu licznik dochodzi do 1331`
		);
		ok((await cur(p)) === 1, `${label}: po wznowieniu licznika nadal slajd graczy`);

		// Przytrzymanie = pauza; puszczenie wznawia bez przejścia; przytrzymanie nie zaznacza tekstu.
		await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
		await p.mouse.down();
		await sleep(400);
		ok((await paused(p)) === 'true', `${label}: przytrzymanie → pauza`);
		await sleep(5500);
		ok((await cur(p)) === 1, `${label}: w pauzie bez auto-przejścia`);
		ok(await p.evaluate(() => (getSelection()?.toString() ?? '') === ''), `${label}: przytrzymanie nie zaznacza tekstu`);
		await p.mouse.up();
		ok((await paused(p)) === 'false' && (await cur(p)) === 1, `${label}: puszczenie wznawia, bez przejścia`);

		// Spacja i przycisk pauzy.
		await p.keyboard.press(' ');
		ok((await paused(p)) === 'true', `${label}: spacja → pauza`);
		await p.keyboard.press(' ');
		ok((await paused(p)) === 'false', `${label}: spacja → wznów`);
		await p.getByRole('button', { name: 'Pauza' }).click();
		ok((await paused(p)) === 'true' && (await p.getByRole('button', { name: 'Wznów' }).count()) === 1, `${label}: przycisk pauzy`);
		await p.getByRole('button', { name: 'Wznów' }).click();
		ok((await paused(p)) === 'false', `${label}: przycisk „Wznów”`);

		// Strzałki obok slajdu tylko na dużym ekranie.
		const side = p.getByRole('button', { name: 'Następny slajd' });
		if (touch) ok(!(await side.isVisible()), `${label}: bez strzałek obok slajdu`);
		else {
			await p.keyboard.press('ArrowLeft');
			await waitCur(p, 0);
			await side.click();
			ok(await waitCur(p, 1), `${label}: strzałka obok slajdu → dalej`);
		}
		ok((await p.getByRole('link', { name: 'Zamknij' }).getAttribute('href')) === `/panel/summary?year=${year}`, `${label}: X wraca do „Podsumowania”`);
		const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		ok(overflow <= 0, `${label}: bez poziomego przewijania (${overflow} px)`);
		await ctx.close();
	}

	// ── Przycisk wyciszenia (#309) na telefonie 390×844: widoczny, nie zasłania X ani pasków, przełącza się i zapamiętuje ──
	{
		const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}${URL_PATH}`);
		await p.waitForSelector('.phone');
		const mute = p.locator('.phone button.mute');
		ok(await mute.isVisible(), 'wyciszenie: przycisk widoczny');
		ok((await mute.getAttribute('aria-label')) === 'Wycisz dźwięk', 'wyciszenie: „Wycisz dźwięk” na start');
		const mb = await mute.boundingBox();
		const cb = await p.getByRole('link', { name: 'Zamknij' }).boundingBox();
		const bars = await p.locator('.phone .bars').boundingBox();
		const hit = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
		ok(mb && mb.width >= 44 && mb.height >= 44, `wyciszenie: cel dotyku ≥ 44 px (${mb?.width}×${mb?.height})`);
		ok(mb && cb && !hit(mb, cb), 'wyciszenie: nie zasłania przycisku zamknięcia');
		ok(mb && bars && !hit(mb, bars), 'wyciszenie: nie zasłania paska postępu');
		const icon = () => mute.locator('svg').innerHTML();
		const before = await icon();
		await mute.tap();
		ok((await mute.getAttribute('aria-label')) === 'Włącz dźwięk' && (await icon()) !== before, 'wyciszenie: po dotknięciu „Włącz dźwięk” i inna ikona');
		ok((await cur(p)) === 0, 'wyciszenie: dotknięcie przycisku nie zmienia slajdu');
		await p.reload();
		await p.waitForSelector('.phone');
		ok(
			await p.waitForFunction(() => document.querySelector('.phone button.mute')?.getAttribute('aria-label') === 'Włącz dźwięk', null, { timeout: 3000 }).then(() => true, () => false),
			'wyciszenie: wybór zapamiętany po odświeżeniu'
		);
		await p.locator('.phone button.mute').tap();
		ok((await p.locator('.phone button.mute').getAttribute('aria-label')) === 'Wycisz dźwięk' && (await p.locator('.phone button.mute svg').innerHTML()) === before, 'wyciszenie: drugie dotknięcie włącza dźwięk');
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

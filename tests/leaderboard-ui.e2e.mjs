// Tablica wyników między pytaniami (ekran dla widzów, #171): 10 drużyn, kilka z awansem obok siebie,
// jedna drużyna bez członków. Wszystkie karty mają tę samą wysokość i ten sam cień, odstępy między kartami są równe,
// nazwy zaczynają się w jednej linii (miejsca 1–3 i 4–10), punkty kończą się w jednej linii. Awans = pasek
// wewnątrz karty (nie zmienia jej rozmiaru) i znaczek z ikoną SVG zamiast znaku Unicode. Style: plakatowy, jasny,
// kolorowy; ekrany: TV 1920×1080, iPad, telefon.
//   node tests/leaderboard-ui.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { io as connect } from 'socket.io-client';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
// Boty łączą się z różnych „adresów” (x-forwarded-for), żeby nie trafić w limit połączeń z jednego IP.
const srv = await startServer({ TRUSTED_PROXIES: '127.0.0.1,::1,::ffff:127.0.0.1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const emit = (s, ev, arg) => new Promise((r) => s.timeout(10000).emit(ev, arg, (err, res) => r(err ? { error: 'timeout' } : res)));

// Fikcyjne drużyny. Indeks 5 bez członków – po drugim pytaniu wskakuje na 1. miejsce.
const TEAMS = ['Szybkie Lisy', 'Wesołe Sowy', 'Zielone Żaby', 'Mądre Jeże', 'Dzielne Bobry', 'Skaczące Pingwiny', 'Rude Wiewiórki', 'Ciche Kuny', 'Złote Pszczoły', 'Leśne Borsuki'];
const MEMBERS = [['Ala', 'Ola'], ['Kuba'], ['Ewa', 'Jan', 'Iga'], ['Tola'], ['Staś', 'Zosia'], [], ['Maja', 'Leon'], ['Hela'], ['Igor', 'Nina'], ['Bartek']];
const VIEWPORTS = [['tv', 1920, 1080], ['laptop', 1280, 800], ['projektor', 1024, 768], ['ipad', 1180, 820], ['ipad-pion', 820, 1180], ['telefon', 390, 844]];

try {
	const { browser: admin } = await makeAdmin(srv, 'tablica@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Tablica' } });
	const id = c.loc.split('/').pop();
	const choice = (prompt) => ({ type: 'choice', prompt, promptTranslation: null, imageMediaId: null, timeLimit: 30, pointsMultiplier: 1, data: { type: 'choice', answers: ['Tak', 'Nie', 'Może', 'Nie wiem'], correct: [0] } });
	const saveQuiz = (themeId) => admin.req(`/panel/api/quizzes/${id}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify({
			title: 'Tablica', description: null, themeId, locale: 'pl',
			settings: { defaultTimeLimit: 30, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: true, teamTalk: 0, lateJoin: true, phoneAnswerText: true, countdown: 0 },
			// Trzecie pytanie tylko po to, by po drugim była tablica (po ostatnim są od razu zwycięzcy, #272).
			questions: [choice('Pytanie pierwsze?'), choice('Pytanie drugie?'), choice('Pytanie trzecie?')]
		})
	});

	let ipSeq = 0;
	for (const [themeId, styleName] of [['theme_proem', 'plakatowy'], ['theme_proem_calm', 'jasny'], ['theme_proem_vivid', 'kolorowy']]) {
		ok((await saveQuiz(themeId)).status === 200, `${styleName}: quiz zapisany`);
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		const pin = (await host.textContent('.pin')).replace(/\s/g, '');
		const [screen] = await Promise.all([ctx.waitForEvent('page'), host.click('button:has-text("Otwórz ekran dla widzów")')]);
		await screen.setViewportSize({ width: 1920, height: 1080 });

		const bots = [];
		for (const [i, nick] of TEAMS.entries()) {
			const ip = ++ipSeq;
			const s = connect(srv.base + '/game', { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': `10.${(ip >> 8) & 255}.${ip & 255}.17` } });
			await new Promise((r) => s.on('connect', r));
			await emit(s, 'check', { pin });
			const res = await emit(s, 'join', { pin, nick, random: false, teamMode: true, members: MEMBERS[i], deviceId: `tablica-${styleName}-${i}`, avatar: i });
			if (res?.error) throw new Error(`join ${nick}: ${res.error}`);
			bots.push(s);
		}
		await host.waitForFunction((n) => document.body.textContent.includes(String(n)), TEAMS.length);

		// Jedno pytanie: odpowiedzi po kolei (wcześniej = więcej punktów), `right(i)` – kto odpowiada dobrze.
		const play = async (index, order, right) => {
			await host.keyboard.press('Space');
			await sleep(1500);
			for (const i of order) { await emit(bots[i], 'answer', { index, choice: right(i) ? 0 : 1 }); await sleep(150); }
			for (let k = 0; k < 6 && !(await screen.locator('.lb li').count()); k++) {
				await host.keyboard.press('Space');
				await screen.waitForSelector('.lb li', { timeout: 3000 }).catch(() => {});
			}
		};
		// 1. pytanie: kolejność 1–10 jak na liście. 2. pytanie: dobrze tylko 6.–10. → wszyscy awansują na 1.–5. (obok siebie).
		await play(0, [...TEAMS.keys()], () => true);
		ok((await screen.locator('.lb li').count()) === 10, `${styleName}: tablica po 1. pytaniu`);
		await sleep(4000);
		// Po 1. pytaniu nie ma poprzedniego rankingu (kolejność dołączenia to nie miejsca) – bez strzałek i zielonych pasków.
		const first = await screen.evaluate(() => ({ up: document.querySelectorAll('.lb li.up').length, moved: document.querySelectorAll('.lb .moved').length, dash: [...document.querySelectorAll('.lb .pos')].filter((p) => p.textContent.trim() === '–').length }));
		ok(first.up === 0 && first.moved === 0 && first.dash === 0, `${styleName}: po 1. pytaniu bez strzałek awansu i zielonych pasków (${JSON.stringify(first)})`);
		await play(1, [5, 6, 7, 8, 9, 0, 1, 2, 3, 4], (i) => i >= 5);
		// Ekran widzów: kafelek „Skaczące Pingwiny” najpierw stoi na starym miejscu (6.), potem przesuwa się na 1.
		const rowTop = () => screen.evaluate(() => { const li = [...document.querySelectorAll('.lb li')].find((l) => l.textContent.includes('Skaczące Pingwiny')); const rows = [...document.querySelectorAll('.lb li')]; return li ? { top: li.getBoundingClientRect().top, idx: rows.indexOf(li) } : null; });
		const startPos = await rowTop();
		await sleep(2600);
		const endPos = await rowTop();
		ok(startPos && endPos && startPos.idx === 5 && endPos.idx === 0 && startPos.top - endPos.top > 100, `${styleName}: ekran widzów – kafelek przesuwa się ze starego miejsca na nowe (${JSON.stringify(startPos)} → ${JSON.stringify(endPos)})`);
		await screen.waitForFunction(() => document.querySelectorAll('.lb li.up').length >= 5, null, { timeout: 15000 }).catch(() => {});
		await sleep(2500); // przesunięcie kart, liczniki punktów, powiększenie nazw w 1–3

		for (const [vpName, w, h] of VIEWPORTS) {
			await screen.setViewportSize({ width: w, height: h });
			await sleep(700);
			const r = await screen.evaluate(() => {
				const rows = [...document.querySelectorAll('.lb li')];
				const rect = (el) => el.getBoundingClientRect();
				const cs = (el, p) => getComputedStyle(el, p);
				const up = rows.map((li) => li.classList.contains('up'));
				const bars = rows.filter((li) => li.classList.contains('up')).map((li) => {
					const b = cs(li, '::before'), s = cs(li);
					const left = parseFloat(b.left), width = parseFloat(b.width), top = parseFloat(b.top), bottom = parseFloat(b.bottom);
					return { left, width, top, bottom, radius: b.borderTopLeftRadius, content: b.content, anim: b.animationName, position: s.position };
				});
				return {
					n: rows.length,
					heights: rows.map((li) => rect(li).height),
					topRows: rows.map((li) => li.classList.contains('top')),
					gaps: rows.slice(1).map((li, i) => rect(li).top - rect(rows[i]).bottom),
					nameLeft: rows.map((li) => rect(li.querySelector('.nm')).left),
					scoreRight: rows.map((li) => rect(li.querySelector('.sc')).right),
					// Wynik w karcie, karta w tablicy, nazwa nie ściśnięta (#181: czcionka ograniczona też szerokością listy).
					overflow: rows.filter((li) => rect(li.querySelector('.sc')).right > rect(li).right + 0.5 || rect(li).right > rect(document.querySelector('.board')).right + 0.5).length,
					nameEm: Math.min(...rows.map((li) => rect(li.querySelector('.nm')).width / parseFloat(cs(li).fontSize))),
					shadows: rows.map((li) => cs(li).boxShadow),
					// #189: pasek 3D (styl kolorowy) to dolna ramka – medal / miejsce wyśrodkowane względem jasnej części karty.
					depth: Math.max(...rows.map((li) => parseFloat(cs(li).borderBottomWidth) - parseFloat(cs(li).borderTopWidth))),
					offCenter: Math.max(...rows.map((li) => {
						const b = rect(li), s = rect(li.querySelector('.slot'));
						const light = (b.top + parseFloat(cs(li).borderTopWidth) + b.bottom - parseFloat(cs(li).borderBottomWidth)) / 2;
						return Math.abs((s.top + s.bottom) / 2 - light);
					})),
					up,
					bars,
					noMembers: rows.filter((li) => !li.querySelector('.members')).length,
					badges: [...document.querySelectorAll('.lb .moved')].map((m) => ({ svg: !!m.querySelector('svg'), text: m.textContent.trim() })),
					radiusVar: cs(document.querySelector('.game')).getPropertyValue('--radius').trim(),
					// Ostatni wiersz nie może być ucięty przez `.board { overflow: hidden }` ani przez dolną krawędź okna.
					lastBottom: rect(rows[rows.length - 1]).bottom,
					boardBottom: rect(document.querySelector('.board')).bottom,
					winH: window.innerHeight,
					// #215: tytuł „Ranking” w rzędzie z PIN-em, na środku; bez osobnego rzędu nad tablicą.
					title: (() => {
						const t = document.querySelector('.bar.titled > .bar-title'), pin = document.querySelector('.pinchip');
						if (!t || !pin) return null;
						const a = rect(t), p = rect(pin), chips = [...document.querySelectorAll('.bar-end > *')].map(rect);
						return {
							text: t.textContent.trim(), inBoard: !!document.querySelector('.board > h1'),
							sameRow: a.top < p.bottom && p.top < a.bottom,
							clear: chips.every((c) => a.right <= c.left + 0.5),
							offCenter: Math.round(Math.abs((a.left + a.right) / 2 - innerWidth / 2)),
							// Poza środkiem tylko wtedy, gdy plakietki z prawej nie mieszczą się w połowie paska – tytuł stoi tuż przy nich.
							pushed: Math.min(...chips.map((c) => c.left)) - a.right <= parseFloat(getComputedStyle(document.querySelector('.bar')).columnGap) + 2,
							listGap: Math.round(rect(rows[0]).top - a.bottom)
						};
					})()
				};
			});
			const tag = `${styleName}, ${vpName} ${w}×${h}:`;
			const spread = (a) => Math.max(...a) - Math.min(...a);
			ok(r.n === 10, `${tag} 10 drużyn na tablicy`);
			ok(r.noMembers === 1, `${tag} jedna drużyna bez członków`);
			ok(r.lastBottom <= r.boardBottom + 0.5, `${tag} 10. miejsce mieści się w tablicy (dół wiersza ${Math.round(r.lastBottom)}, dół tablicy ${Math.round(r.boardBottom)})`);
			// Telefon: strona się przewija, więc okno nie ogranicza tablicy. TV i iPad: cała dziesiątka bez przewijania.
			if (vpName !== 'telefon') ok(r.lastBottom <= r.winH + 0.5, `${tag} 10. miejsce widoczne bez przewijania (${Math.round(r.lastBottom)} ≤ ${r.winH})`);
			// #189: wyraźny dolny margines (ok. 4,5vh, na 1080p ok. 49 px), lista nie kończy się tuż przy krawędzi.
			if (vpName !== 'telefon') ok(r.winH - r.lastBottom >= 0.04 * r.winH, `${tag} dolny margines tablicy min. 4vh (${Math.round(r.winH - r.lastBottom)} px)`);
			const t = r.title;
			ok(t && t.text === 'Ranking' && !t.inBoard, `${tag} tytuł „Ranking” w pasku z PIN-em, nie nad tablicą (${JSON.stringify(t)})`);
			if (vpName !== 'telefon' && t) {
				ok(t.sameRow && t.clear, `${tag} tytuł w jednym rzędzie z PIN-em i nie nachodzi na plakietki (${JSON.stringify(t)})`);
				ok(t.offCenter <= 2 || t.pushed, `${tag} tytuł na środku ekranu (odchylenie ${t.offCenter} px)`);
				ok(t.listGap >= 0 && t.listGap <= 0.03 * h, `${tag} lista zaczyna się zaraz pod rzędem tytułu i PIN-u (${t.listGap} px)`);
			}
			ok(r.depth === (styleName === 'kolorowy' ? 6 : 0), `${tag} pasek 3D jako dolna ramka tylko w stylu kolorowym (${r.depth} px)`);
			ok(r.offCenter <= 1, `${tag} treść karty wyśrodkowana względem jasnej części (odchylenie ${r.offCenter.toFixed(1)} px)`);
			ok(spread(r.heights) <= 1,`${tag} wszystkie karty tej samej wysokości (${r.heights.map(Math.round)})`);
			ok(spread(r.gaps) <= 1, `${tag} równe odstępy między kartami (${r.gaps.map((g) => g.toFixed(1))})`);
			ok(spread(r.nameLeft) <= 1, `${tag} nazwy w 1–3 i 4–10 zaczynają się w jednej linii (${r.nameLeft.map(Math.round)})`);
			ok(spread(r.scoreRight) <= 1, `${tag} punkty kończą się w jednej linii (${r.scoreRight.map(Math.round)})`);
			// Telefon ma osobny układ (bez dopasowania do wysokości) – sprawdzamy TV i iPad (poziomo i pionowo).
			if (vpName !== 'telefon') {
				ok(r.overflow === 0, `${tag} punkty nie wychodzą poza kartę ani karta poza tablicę (${r.overflow} wierszy)`);
				ok(r.nameEm >= 5, `${tag} na nazwę zostaje min. 5em szerokości (${r.nameEm.toFixed(1)}em)`);
			}
			ok(new Set(r.shadows).size === 1, `${tag} ten sam cień na każdej karcie, z awansem i bez`);
			const ups = r.up.map((u, i) => (u ? i : -1)).filter((i) => i >= 0);
			ok(ups.length >= 5 && ups.slice(1).every((x, k) => x === ups[k] + 1), `${tag} kilka kart z awansem obok siebie (${ups})`);
			ok(r.bars.length === ups.length && r.bars.every((b) => b.position === 'relative' && b.content !== 'none' && b.width >= 2 && b.width <= 8 && b.left >= 0 && b.top > 0 && b.bottom > 0),
				`${tag} pasek awansu wewnątrz karty, nie na całą wysokość ${JSON.stringify(r.bars[0])}`);
			if (r.radiusVar === '0px') ok(r.bars.every((b) => parseFloat(b.radius) === 0), `${tag} styl bez zaokrągleń – prosty pasek`);
			ok(r.badges.length === ups.length && r.badges.every((b) => b.svg && /^\d+$/.test(b.text)), `${tag} znaczek awansu z ikoną SVG i liczbą miejsc, bez znaku „▲” (${JSON.stringify(r.badges)})`);
			if (shots) await screen.screenshot({ path: `${shots}/tablica-${styleName}-${vpName}.png` });
		}

		// Bez animacji, gdy system prosi o ograniczenie ruchu.
		await screen.emulateMedia({ reducedMotion: 'reduce' });
		await sleep(200);
		const anim = await screen.evaluate(() => [...document.querySelectorAll('.lb li.up')].map((li) => getComputedStyle(li, '::before').animationName));
		ok(anim.length > 0 && anim.every((a) => a === 'none'), `${styleName}: przy ograniczeniu ruchu pasek bez animacji (${anim})`);

		for (const s of bots) s.close();
		await ctx.close();
	}
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

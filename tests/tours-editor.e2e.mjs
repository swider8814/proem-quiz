// Przewodnik po edytorze (#235) w Chrome, telefon 390 px: pojawia się sam przy pierwszym otwarciu edytora,
// 4 kroki wskazują widoczne elementy (lista pytań → rodzaj → czas i punkty → „Uruchom grę”), po „Pomiń”
// nie wraca po odświeżeniu, a Pomoc → „Pokaż przewodnik po edytorze jeszcze raz” uruchamia go przy
// następnym wejściu do edytora (także bez przeładowania strony).
//   node tests/tours-editor.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer({ TOURS_DISABLED: '' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const POP = '.driver-popover.pq-tour';
const isTourCall = (method) => (r) => r.url().endsWith('/panel/api/tours') && r.request().method() === method;
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-edytor-przewodnik@example.test');
	const author = await makeAuthor(srv, admin, 'autor.edytor.przewodnik@example.test');
	const c = await author.req('/panel?/create', { method: 'POST', form: { title: 'Quiz o kosmosie' } });
	const id = c.loc.split('/').pop();
	const quiz = {
		title: 'Quiz o kosmosie', description: null, themeId: null, locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'Księżyc krąży wokół Ziemi?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true } }]
	};
	const put = await author.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(put.status === 200, `quiz z pytaniem zapisany (${put.status})`);

	const phone = await browser.newContext({ ...devices['iPhone 12'], viewport: { width: 390, height: 844 }, locale: 'pl-PL' });
	await phone.addCookies([{ name: 'pq_session', value: author.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await phone.newPage());
	const count = () => p.locator(`${POP} .pq-tour-count`).textContent();
	const activeIs = (sel) => p.evaluate((s) => !!document.querySelector('.driver-active-element')?.matches(s), sel);
	const step = (n) => p.waitForFunction((t) => document.querySelector('.pq-tour-count')?.textContent === t, `Krok ${n} z 4`);

	// ── Pierwsze wejście do edytora ───────────────────────────────────────
	await p.goto(`${srv.base}/panel/quizzes/${id}`);
	await p.waitForSelector(POP, { timeout: 5000 });
	ok(true, 'pierwsze otwarcie edytora: przewodnik startuje sam');
	ok((await count()) === 'Krok 1 z 4', `licznik „Krok 1 z 4” (${await count()})`);
	ok(await activeIs('.qnav'), 'krok 1 na telefonie: pasek „Pytanie 1 z 1” z przyciskiem dodawania');
	const pop = await p.locator(POP).evaluate((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom) }; });
	ok(pop.left === 0 && pop.right === 390 && Math.abs(pop.bottom - 844) <= 1, `telefon: dymek jako panel od dołu (${JSON.stringify(pop)})`);
	const btn = (sel) => p.locator(`${POP} ${sel}`).evaluate((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) }; });
	const [back, next, skip] = [await btn('.pq-tour-back'), await btn('.pq-tour-next'), await btn('.pq-tour-skip')];
	ok(back.top === next.top && back.h >= 44 && next.h >= 44, `Wstecz i Dalej obok siebie, ≥ 44 px (${back.h} / ${next.h})`);
	ok(skip.top > next.top && skip.h >= 44, `„Pomiń przewodnik” pod przyciskami, ≥ 44 px (${skip.h})`);
	ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'bez przewijania w poziomie na 390 px');

	await p.click(`${POP} .pq-tour-next`);
	await step(2);
	ok(await activeIs('[data-tour="type"]') && (await p.locator('.driver-active-element select').count()) === 1, 'krok 2: rodzaj pytania');
	await p.click(`${POP} .pq-tour-next`);
	await step(3);
	ok(await activeIs('.field[data-tour="time"]'), 'krok 3: czas (i punkty pod nim)');
	await p.click(`${POP} .pq-tour-next`);
	await step(4);
	ok(await activeIs('a.btn.start'), 'krok 4: „Uruchom grę”');
	ok((await p.locator(`${POP} .pq-tour-next`).textContent()) === 'Gotowe', 'ostatni krok: „Gotowe”');
	ok((await p.locator(`${POP} .driver-popover-description`).textContent())?.includes('zapisują się same'), 'krok 4: zmiany zapisują się same');

	// „Pomiń” zapisuje „widziane” – po odświeżeniu przewodnik nie wraca.
	await Promise.all([p.waitForResponse(isTourCall('POST')), p.click(`${POP} .pq-tour-skip`)]);
	ok((await p.locator(POP).count()) === 0, 'po „Pomiń” dymek znika');
	await p.reload();
	await p.waitForTimeout(1500);
	ok((await p.locator(POP).count()) === 0, 'po odświeżeniu przewodnik nie wraca');

	// ── Pomoc → „Pokaż przewodnik po edytorze jeszcze raz” ───────────────
	await p.goto(`${srv.base}/panel/help`);
	const again = p.getByRole('button', { name: 'Pokaż przewodnik po edytorze jeszcze raz' });
	ok((await again.evaluate((el) => el.getBoundingClientRect().height)) >= 44, 'przycisk w Pomocy ≥ 44 px');
	await Promise.all([p.waitForResponse(isTourCall('DELETE')), again.click()]);
	await p.waitForFunction(() => document.querySelector('.tour-msg')?.textContent?.includes('znowu otworzysz edytor'));
	ok(true, 'Pomoc: komunikat, że przewodnik pokaże się w edytorze');
	ok((await p.locator(POP).count()) === 0, 'w Pomocy przewodnik po edytorze sam się nie pokazuje');

	// Przejście bez przeładowania strony (router SvelteKit): dane layoutu i pamięć karty muszą wiedzieć o resecie.
	await p.evaluate((href) => {
		const a = document.createElement('a');
		a.href = href;
		a.id = 'go-editor';
		a.textContent = 'edytor';
		document.querySelector('h1')?.after(a);
	}, `/panel/quizzes/${id}`);
	await Promise.all([p.waitForURL(`**/panel/quizzes/${id}`), p.click('#go-editor')]);
	await p.waitForSelector(POP, { timeout: 5000 });
	ok((await count()) === 'Krok 1 z 4', 'po resecie przewodnik startuje przy następnym wejściu do edytora');
	for (let i = 2; i <= 4; i++) {
		await p.click(`${POP} .pq-tour-next`);
		await step(i);
	}
	await Promise.all([p.waitForResponse(isTourCall('POST')), p.click(`${POP} .pq-tour-next`)]);
	ok((await p.locator(POP).count()) === 0, '„Gotowe” zamyka przewodnik');
	await p.reload();
	await p.waitForTimeout(1500);
	ok((await p.locator(POP).count()) === 0, 'po „Gotowe” i odświeżeniu przewodnik nie wraca');
	await phone.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

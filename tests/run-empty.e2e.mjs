// Quiz bez pytań (#103): na liście „Uruchom” to nieaktywny przycisk bez href, poza tabulacją, z podpisem;
// ekran uruchamiania pokazuje „Quiz nie ma pytań” z linkiem do edytora zamiast instrukcji projektora.
//   node tests/run-empty.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'pusty@proem.pl');
	const e = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Pusty quiz' } });
	const emptyId = e.loc.split('/').pop();
	const f = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Pełny quiz' } });
	const fullId = f.loc.split('/').pop();
	const quiz = {
		title: 'Pełny quiz', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'Prawda?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }]
	};
	const save = await admin.req(`/panel/api/quizzes/${fullId}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
	ok(save.status === 200, 'quiz z jednym pytaniem zapisany');

	const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());
	await p.goto(`${srv.base}/panel`);

	const card = (title) => p.locator('li.card').filter({ has: p.locator('a.title', { hasText: title }) });
	const empty = card('Pusty quiz');
	const full = card('Pełny quiz');

	// Lista: quiz bez pytań – przycisk, nie link
	ok((await empty.locator('a.run').count()) === 0, 'quiz bez pytań: „Uruchom” nie jest linkiem');
	const btn = empty.locator('button.run');
	ok((await btn.count()) === 1 && (await btn.isDisabled()) && (await btn.getAttribute('href')) === null, 'quiz bez pytań: „Uruchom” to nieaktywny przycisk bez href');
	const hint = empty.locator('.run-hint');
	ok((await hint.isVisible()) && (await hint.innerText()).trim() === 'Dodaj pytania, żeby uruchomić', 'quiz bez pytań: podpis „Dodaj pytania, żeby uruchomić” widoczny');
	ok((await btn.getAttribute('aria-describedby')) === (await hint.getAttribute('id')), 'przycisk opisany podpisem (aria-describedby)');

	// Tab z tytułu quizu bez pytań przeskakuje nieaktywne „Uruchom” i trafia na „Edytuj”
	await empty.locator('a.title').focus();
	await p.keyboard.press('Tab');
	const focused = await p.evaluate(() => ({ tag: document.activeElement?.tagName, cls: document.activeElement?.className ?? '', href: document.activeElement?.getAttribute('href') }));
	ok(focused.tag === 'A' && focused.href === `/panel/quizzes/${emptyId}` && !/\brun\b/.test(focused.cls), `Tab nie zatrzymuje się na nieaktywnym „Uruchom” (fokus: ${focused.tag} ${focused.href})`);

	// Lista: quiz z pytaniami – nadal zwykły link
	ok((await full.locator(`a.run[href="/panel/quizzes/${fullId}/host"]`).count()) === 1 && (await full.locator('.run-hint').count()) === 0, 'quiz z pytaniami: „Uruchom” to link do ekranu gry, bez podpisu');

	// Ekran uruchamiania quizu bez pytań
	await p.goto(`${srv.base}/panel/quizzes/${emptyId}/host`);
	const text = await p.locator('.start .card').innerText();
	ok(text.includes('Quiz nie ma pytań'), 'ekran uruchamiania: komunikat „Quiz nie ma pytań”');
	ok((await p.locator(`.start .card a[href="/panel/quizzes/${emptyId}"]`).count()) === 1, 'ekran uruchamiania: link do edytora');
	ok((await p.locator('form[action="?/start"]').count()) === 0 && !text.includes('projektor'), 'ekran uruchamiania: bez „Uruchom grę” i instrukcji projektora');

	// Ekran uruchamiania quizu z pytaniami – bez zmian
	await p.goto(`${srv.base}/panel/quizzes/${fullId}/host`);
	const start = p.locator('form[action="?/start"] button');
	ok((await start.count()) === 1 && !(await start.isDisabled()) && !(await p.locator('.start .card').innerText()).includes('Quiz nie ma pytań'), 'quiz z pytaniami: aktywne „Uruchom grę”');
} catch (err) {
	ok(false, `wyjątek: ${err.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

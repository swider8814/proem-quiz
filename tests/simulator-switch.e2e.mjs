// Symulator graczy: wybór innej gry zatrzymuje boty poprzedniej (review Codexa, #163).
// Zmienia się tylko ?pin=, strona zostaje zamontowana – wcześniej „Zatrzymaj” dotyczył starej gry, a nowej nie dało się uruchomić.
//   node tests/simulator-switch.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'symulator@proem.pl');
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);

	const hostGame = async (title) => {
		const c = await admin.req('/panel?/create', { method: 'POST', form: { title } });
		const id = c.loc.split('/').pop();
		const quiz = { title, description: null, themeId: 'theme_proem', locale: 'pl',
			settings: { defaultTimeLimit: 60, countdown: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, teamTalk: 0, lateJoin: false, phoneAnswerText: true },
			questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 60, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
		await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });
		const host = waitForHydration(await ctx.newPage());
		await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
		await host.click('form[action="?/start"] button');
		await host.waitForSelector('.pin');
		return { host, pin: (await host.textContent('.pin')).replace(/\s/g, '') };
	};
	const a = await hostGame('Gra A');
	const b = await hostGame('Gra B');

	// #165: przycisk stoi w jednej linii z polem (ta sama góra i wysokość), podpis „Od 1 do 300.” go nie przesuwa.
	const inLine = async (page, field, button, label) => {
		const f = await page.locator(field).boundingBox();
		const b = await page.locator(button).boundingBox();
		ok(!!f && !!b && Math.abs(f.y - b.y) < 1 && Math.abs(f.height - b.height) < 1, `${label}: przycisk w linii z polem (pole ${f?.y}/${f?.height}, przycisk ${b?.y}/${b?.height})`);
		return b;
	};
	// Telefon: przycisk może zejść do nowej linii – wtedy ta sama wysokość i odstęp od pola, a podpis zostaje pod przyciskiem.
	const inLineOrWrapped = async (page, field, button, label, hint) => {
		const f = await page.locator(field).boundingBox();
		const b = await page.locator(button).boundingBox();
		if (f && b && b.y > f.y + f.height - 1) {
			ok(Math.abs(f.height - b.height) < 1 && b.y - (f.y + f.height) >= 8, `${label}: przycisk w nowej linii, z odstępem i wysokością pola`);
			if (hint) {
				const h = await page.locator(hint).boundingBox();
				ok(!!h && h.y >= b.y + b.height + 4, `${label}: podpis pod przyciskiem, z odstępem`);
			}
		} else await inLine(page, field, button, label);
	};

	const sim = waitForHydration(await ctx.newPage());
	await sim.goto(`${srv.base}/panel/simulator?pin=${a.pin}`);
	await inLine(sim, '#pin', 'form.pin button', 'PIN, szeroki ekran');
	const startBox = await inLine(sim, '#count', '.run button', 'Start, szeroki ekran');
	await sim.fill('#count', '2');
	await sim.click('button:has-text("Start")');
	await sim.waitForSelector('button.danger:has-text("Zatrzymaj")');
	const stopBox = await inLine(sim, '#count', '.run button', 'Zatrzymaj, szeroki ekran');
	ok(!!startBox && !!stopBox && Math.abs(startBox.x - stopBox.x) < 1 && Math.abs(startBox.width - stopBox.width) < 1, 'zmiana Start → Zatrzymaj nie przesuwa układu');
	await sim.setViewportSize({ width: 375, height: 800 });
	await inLineOrWrapped(sim, '#pin', 'form.pin button', 'PIN, telefon');
	await inLineOrWrapped(sim, '#count', '.run button', 'Zatrzymaj, telefon', '#count-hint');
	await sim.setViewportSize({ width: 1280, height: 900 });
	await a.host.waitForSelector('.players li', { timeout: 30000 });
	ok(true, 'gra A: boty dołączyły');

	// Wybór gry B z listy – tylko zmiana ?pin=.
	await sim.click(`.games li:has-text("PIN ${b.pin}") a`);
	await sim.waitForSelector(`h2:has-text("PIN ${b.pin}")`);
	await sim.waitForSelector('button:has-text("Start")', { timeout: 5000 }).catch(() => {});
	ok(!(await sim.isVisible('button.danger:has-text("Zatrzymaj")')), 'po wyborze gry B nie ma „Zatrzymaj” od gry A');
	ok(!(await sim.isVisible('.stats')), 'po wyborze gry B nie ma statystyk gry A');

	await sim.click('button:has-text("Start")');
	await sim.waitForSelector('button.danger:has-text("Zatrzymaj")', { timeout: 5000 }).catch(() => {});
	ok(await sim.isVisible('button.danger:has-text("Zatrzymaj")'), 'gra B: symulacja się uruchomiła');
	const joinedB = await b.host.waitForSelector('.players li', { timeout: 30000 }).then(() => true, () => false);
	ok(joinedB, 'gra B: boty dołączyły');
	await sim.click('button.danger:has-text("Zatrzymaj")');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

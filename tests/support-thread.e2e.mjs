// Rozmowa w zgłoszeniu (#250) w Chrome: po wysłaniu pole wiadomości jest puste (drugie kliknięcie nie dubluje
// wiadomości), przy błędzie tekst zostaje. Admin na komputerze, zgłaszający na telefonie.
//   node tests/support-thread.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

// Bez skonfigurowanej poczty – komunikat nie może obiecywać maila, którego nie było.
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-rozmowa@example.test');
	const author = await makeAuthor(srv, admin, 'autor.rozmowa@example.test');
	await author.req('/panel/support/new', { method: 'POST', form: { kind: 'bug', title: 'Brak dźwięku', body: 'Opis.' } });

	const run = async (who, ctxOpts, url) => {
		const ctx = await browser.newContext(ctxOpts);
		await ctx.addCookies([{ name: 'pq_session', value: who.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(srv.base + url);
		return { p, ctx };
	};

	// ── Admin ──
	const { p: a, ctx: ca } = await run(admin, { viewport: { width: 1280, height: 900 } }, '/panel/support/1');
	await a.fill('#tk-msg', 'Czy to HDMI?');
	await a.click('.compose button:not([value])');
	await a.waitForFunction(() => document.querySelectorAll('.msgs .msg').length === 1);
	ok((await a.inputValue('#tk-msg')) === '', 'admin: po wysłaniu pole wiadomości puste');
	ok(await a.isChecked('.compose input[name="notify"]'), 'admin: „Powiadom” znowu zaznaczone');
	await a.click('.compose button:not([value])'); // puste – przeglądarka nie wyśle (required)
	await a.waitForTimeout(500);
	ok((await a.locator('.msgs .msg').count()) === 1, 'admin: drugie kliknięcie nie dubluje wiadomości');
	await ca.close();

	// ── Zgłaszający (telefon) ──
	const { p: r, ctx: cr } = await run(author, { ...devices['iPhone 12'], viewport: { width: 390, height: 844 } }, '/panel/support/mine/1');
	await r.fill('#mine-msg', 'Tak, HDMI.');
	await r.click('.compose button');
	await r.waitForFunction(() => document.querySelectorAll('.msgs .msg').length === 2);
	ok((await r.inputValue('#mine-msg')) === '', 'zgłaszający: po wysłaniu pole puste');
	const st = (await r.locator('.msg-status').textContent()) ?? '';
	ok(st.includes('Wysłane.') && !st.includes('e-mail'), `zgłaszający bez poczty: „Wysłane.” bez obietnicy maila (${st.trim()})`);
	// Błąd (za długa wiadomość, pominięty maxlength) – tekst zostaje w polu.
	await r.evaluate(() => { const t = document.querySelector('#mine-msg'); t.removeAttribute('maxlength'); t.value = 'x'.repeat(5001); });
	await r.click('.compose button');
	await r.waitForFunction(() => document.querySelector('.msg-status .error'));
	ok((await r.inputValue('#mine-msg')).length === 5001, 'zgłaszający: przy błędzie tekst zostaje w polu');
	ok((await r.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'telefon: bez przewijania w bok');
	await cr.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

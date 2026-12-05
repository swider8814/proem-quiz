// Ekran PIN na wąskich telefonach (#96): cały 6-cyfrowy PIN i podpowiedź „000 000” mieszczą się w polu
// od 320 px wzwyż; od 360 px wygląd pola bez zmian.
//   node tests/pin-narrow.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	for (const width of [320, 360]) {
		const ctx = await browser.newContext({ viewport: { width, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/play`);
		await p.fill('#pin', '123456');
		ok((await p.inputValue('#pin')) === '123456', `${width} px: PIN wpisany (6 cyfr)`);
		const fit = await p.locator('#pin').evaluate((el) => {
			const filled = { scroll: el.scrollWidth, client: el.clientWidth };
			// Podpowiedź „000 000” (7 znaków) – mierzymy jako wartość, bez zdarzenia input (obsługa usunęłaby spację).
			const v = el.value;
			el.value = el.placeholder;
			const hint = { scroll: el.scrollWidth, client: el.clientWidth };
			el.value = v;
			const st = getComputedStyle(el);
			return { filled, hint, spacing: parseFloat(st.letterSpacing) / parseFloat(st.fontSize), placeholder: el.placeholder };
		});
		ok(fit.filled.scroll <= fit.filled.client, `${width} px: cały PIN widoczny w polu ${JSON.stringify(fit.filled)}`);
		ok(fit.placeholder === '000 000' && fit.hint.scroll <= fit.hint.client, `${width} px: podpowiedź „000 000” mieści się w polu ${JSON.stringify(fit.hint)}`);
		if (width >= 360) ok(Math.abs(fit.spacing - 0.25) < 0.01, `${width} px: odstęp między cyframi bez zmian (${fit.spacing.toFixed(2)} em)`);
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

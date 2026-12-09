// Panel (#168): wygląd „po najechaniu” tylko przy prawdziwym kursorze. Na ekranie dotykowym (iOS zostawia :hover
// po dotknięciu) przycisk po tap() wygląda tak samo jak przed dotknięciem; na komputerze hover() dalej go zmienia.
//   node tests/touch-hover.e2e.mjs   (wymaga npm run build)
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
// Odmiany przycisków z globalnego panel.css (każda ma własną regułę :hover) + pole wyboru.
const kinds = [
	['zwykły', 'button', ''],
	['secondary', 'button', 'secondary'],
	['danger', 'button', 'danger'],
	['link', 'button', 'link'],
	['link danger-link', 'button', 'link danger-link']
];
const look = (el) => {
	const s = getComputedStyle(el);
	return `${s.filter}|${s.backgroundColor}|${s.borderColor}`;
};
const settle = (p) => p.waitForTimeout(300); // przejścia filter/background trwają 0.15 s
try {
	const { browser: admin } = await makeAdmin(srv, 'hover@example.test');
	const cases = [
		['dotyk', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, true],
		['komputer', { viewport: { width: 1280, height: 800 } }, false]
	];
	for (const [name, opts, touch] of cases) {
		const ctx = await browser.newContext({ ...opts, locale: 'pl-PL' });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/panel`);
		const hoverMq = await p.evaluate(() => matchMedia('(hover: hover)').matches);
		ok(hoverMq === !touch, `${name}: (hover: hover) = ${hoverMq}`);
		// Przyciski testowe w panelu – bez akcji, żeby dotknięcie niczego nie zmieniało poza stanem :hover.
		await p.evaluate((list) => {
			const box = document.createElement('div');
			box.id = 'hover-probe';
			box.style.cssText = 'display:flex;flex-direction:column;gap:1rem;padding:1rem;position:relative;z-index:100;background:#fff';
			list.forEach(([, , cls], i) => {
				const b = document.createElement('button');
				b.type = 'button';
				b.className = cls;
				b.id = `probe-${i}`;
				b.textContent = `Próba ${i}`;
				box.append(b);
			});
			const cb = document.createElement('input');
			cb.type = 'checkbox';
			cb.id = 'probe-cb';
			box.append(cb);
			const spacer = document.createElement('p');
			spacer.id = 'probe-away';
			spacer.textContent = 'Tło';
			box.append(spacer);
			document.querySelector('main').prepend(box);
		}, kinds);
		for (let i = 0; i < kinds.length; i++) {
			const sel = `#probe-${i}`;
			await p.locator('#probe-away').scrollIntoViewIfNeeded();
			if (!touch) await p.mouse.move(0, 0);
			await settle(p);
			const before = await p.locator(sel).evaluate(look);
			if (touch) {
				await p.tap(sel);
				await settle(p);
				const after = await p.locator(sel).evaluate(look);
				ok(after === before, `${name}, ${kinds[i][0]}: po dotknięciu wygląd bez zmian (${before} → ${after})`);
			} else {
				await p.hover(sel);
				await settle(p);
				const after = await p.locator(sel).evaluate(look);
				ok(after !== before, `${name}, ${kinds[i][0]}: najechanie myszą zmienia wygląd (${before} → ${after})`);
			}
		}
		// Pole wyboru: ramka przy najechaniu tylko z kursorem; dotknięcie zaznacza pole, więc porównujemy z powrotem do stanu.
		if (touch) {
			await p.tap('#probe-cb');
			await p.tap('#probe-cb');
			await p.locator('#probe-cb').evaluate((el) => el.blur()); // :focus ma własną (niebieską) ramkę
			await settle(p);
			const border = await p.locator('#probe-cb').evaluate((el) => getComputedStyle(el).borderColor);
			ok(border === 'rgb(158, 163, 181)', `${name}, pole wyboru: po dotknięciu zwykła ramka (${border})`);
		} else {
			await p.hover('#probe-cb');
			await settle(p);
			const border = await p.locator('#probe-cb').evaluate((el) => getComputedStyle(el).borderColor);
			ok(border === 'rgb(27, 31, 59)', `${name}, pole wyboru: ramka przy najechaniu (${border})`);
			// Klawiatura: obramowanie :focus-visible zostaje.
			await p.mouse.move(0, 0);
			await p.locator('#probe-1').focus();
			await p.keyboard.press('Shift+Tab');
			await p.keyboard.press('Tab');
			const focus = await p.locator('#probe-1').evaluate((el) => el.matches(':focus-visible') && getComputedStyle(el).boxShadow !== 'none');
			ok(focus, `${name}: widoczny focus z klawiatury`);
		}
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

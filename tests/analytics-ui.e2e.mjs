// Kod statystyk (#282) w prawdziwej przeglądarce: fragment Umami (script z src i data-website-id) z Ustawień
// ładuje się przy obecnym CSP, wysyłka /api/send nie jest blokowana (także po przejściu w SPA przez History API),
// konsola bez błędów CSP. Karta „Statystyki” sprawdzona też na ekranie telefonu.
// Testy nie mają dostępu do sieci: cloud.umami.is podstawia context.route. Skrypt-zastępnik robi to, co Umami
// (wysyłka przy wejściu i po history.pushState), więc CSP sprawdzamy dla tych samych adresów.
//   node tests/analytics-ui.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { chromium } from 'playwright-core';
import { finish, hydrated, makeAdmin, ok, startServer } from './_helpers.mjs';

const WEBSITE = '00000000-0000-4000-8000-000000000000';
const UMAMI = `<script defer src="https://cloud.umami.is/script.js" data-website-id="${WEBSITE}"></script>`;
const STUB = `(() => {
	const s = document.currentScript;
	const website = s && s.getAttribute('data-website-id');
	const send = () => fetch('https://cloud.umami.is/api/send', { method: 'POST', body: JSON.stringify({ type: 'event', payload: { website, url: location.pathname } }), headers: { 'content-type': 'text/plain' }, keepalive: true }).catch(() => {});
	for (const k of ['pushState', 'replaceState']) {
		const orig = history[k];
		history[k] = function (...a) { const r = orig.apply(this, a); setTimeout(send, 0); return r; };
	}
	send();
})();`;

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const waitFor = async (fn, ms = 10000) => {
	for (let t = 0; t < ms; t += 100) {
		if (fn()) return true;
		await new Promise((r) => setTimeout(r, 100));
	}
	return fn();
};

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-statystyki-ui@example.test');
	const r = await admin.req('/panel/settings', { method: 'POST', form: { section: 'analytics', enabled: 'on', code: UMAMI, game: 'on', panel: 'on' } });
	ok(r.status === 200, 'zapis statystyk z kodem Umami');
	const cookies = Object.entries(admin.jar).map(([name, value]) => ({ name, value, url: srv.base }));

	// ── Komputer: /play, /panel i przejście w SPA ───────────────────────
	{
		const ctx = await browser.newContext({ locale: 'pl-PL', viewport: { width: 1280, height: 800 } });
		await ctx.addCookies(cookies);
		const sends = [];
		let scriptLoads = 0;
		await ctx.route('https://cloud.umami.is/**', (route) => {
			const url = route.request().url();
			if (url.endsWith('/script.js')) {
				scriptLoads++;
				return route.fulfill({ status: 200, contentType: 'application/javascript', body: STUB });
			}
			if (url.endsWith('/api/send')) {
				try {
					sends.push(JSON.parse(route.request().postData() ?? '{}').payload);
				} catch {
					sends.push({});
				}
				return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
			}
			return route.fulfill({ status: 404, body: '' });
		});
		const page = await ctx.newPage();
		const errors = [];
		page.on('pageerror', (e) => errors.push(e.message));
		page.on('console', (m) => { if (m.type() === 'error' && !/Cross-Origin-Opener-Policy/.test(m.text())) errors.push(m.text()); });
		const sentFor = (p) => sends.some((s) => s?.url === p && s?.website === WEBSITE);

		await page.goto(srv.base + '/play');
		await hydrated(page);
		ok(await waitFor(() => sentFor('/play')), `/play: skrypt się załadował i wysłał zdarzenie (${JSON.stringify(sends)})`);

		await page.goto(srv.base + '/panel');
		await hydrated(page);
		ok(await waitFor(() => sentFor('/panel')), '/panel: wysyłka nie jest blokowana');
		const loadsBefore = scriptLoads;
		await Promise.all([page.waitForURL(/\/panel\/help$/), page.locator('a[href="/panel/help"]:visible').first().click()]);
		ok(await waitFor(() => sentFor('/panel/help')), `przejście w SPA (/panel → /panel/help): zdarzenie wysłane (${JSON.stringify(sends.map((s) => s?.url))})`);
		ok(scriptLoads === loadsBefore, 'przejście bez przeładowania strony (skrypt nie ładuje się ponownie)');
		const csp = errors.filter((e) => /Content Security Policy|Refused to/i.test(e));
		ok(csp.length === 0, `brak błędów CSP w konsoli ${csp.join(' | ')}`);
		ok(errors.length === 0, `brak błędów JavaScript ${errors.join(' | ')}`);
		await ctx.close();
	}

	// ── Telefon: karta „Statystyki” mieści się na ekranie ────────────────
	{
		const ctx = await browser.newContext({ locale: 'pl-PL', viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
		await ctx.addCookies(cookies);
		await ctx.route('https://cloud.umami.is/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
		const page = await ctx.newPage();
		await page.goto(srv.base + '/panel/settings');
		await hydrated(page);
		const card = page.locator('form.analytics');
		await card.scrollIntoViewIfNeeded();
		ok(await card.isVisible(), 'telefon: karta „Statystyki” widoczna');
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
		ok(overflow <= 1, `telefon: strona bez przewijania w bok (${overflow}px)`);
		for (const sel of ['#analytics-code', '#analytics-domains', 'form.analytics button.save']) {
			const box = await page.locator(sel).boundingBox();
			ok(!!box && box.x >= 0 && box.x + box.width <= 376, `telefon: ${sel} mieści się w szerokości ekranu`);
		}
		for (const name of ['game', 'panel']) {
			const box = await page.locator(`form.analytics label:has(input[name="${name}"])`).boundingBox();
			ok(!!box && box.height >= 44, `telefon: pole „${name}” ma co najmniej 44 px wysokości (${box?.height})`);
		}
		const font = await page.locator('#analytics-code').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		ok(font >= 16, `telefon: pole kodu ma czcionkę ≥ 16 px (iOS nie powiększa strony) (${font})`);
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

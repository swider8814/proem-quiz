// Kod statystyk (#282): karta „Statystyki” w Ustawieniach (tylko admin), wstawianie kodu w <head> z nonce,
// zakres stron i rozszerzenie CSP. Wyłączone statystyki = HTML i CSP jak wcześniej.
//   node tests/run-e2e.mjs analytics-embed.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer();
const SET = '/panel/settings';
const UMAMI = '<script defer src="https://cloud.umami.is/script.js" data-website-id="00000000-0000-4000-8000-000000000000"></script>';
const INLINE = '<script>window.pqStats = 1</script>';
const EXTRA = 'https://api-gateway.example.com';
const csp = (r) => r.headers.get('content-security-policy') ?? '';
const nonceOf = (r) => /'nonce-([^']+)'/.exec(csp(r))?.[1] ?? null;
const noNonce = (h) => h.replace(/'nonce-[^']+'/g, "'nonce'");
const head = (html) => html.slice(0, html.indexOf('</head>'));
const directive = (r, name) => csp(r).split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
const save = (b, form) => b.req(SET, { method: 'POST', form: { section: 'analytics', ...form } });

try {
	const anon = new Browser(srv.base);
	const { browser: admin } = await makeAdmin(srv, 'admin-statystyki@example.test');
	const author = await makeAuthor(srv, admin, 'autor-statystyki@example.test');

	// ── Domyślnie wyłączone: bez kodu i bez znacznika, CSP jak dotąd ─────
	const play0 = await anon.req('/play');
	const panel0 = await admin.req('/panel');
	const csp0 = noNonce(csp(play0));
	ok(play0.status === 200 && !play0.text.includes('<!--analytics-->') && !play0.text.includes('umami'), 'wyłączone: /play bez kodu i bez znacznika');
	ok(panel0.status === 200 && !panel0.text.includes('<!--analytics-->'), 'wyłączone: /panel bez znacznika');
	ok(/script-src 'self' 'nonce-/.test(csp(play0)) && !csp(play0).includes('https://'), `wyłączone: CSP bez obcych domen (${csp(play0)})`);

	// ── Karta tylko dla admina ───────────────────────────────────────────
	const s1 = (await admin.req(SET)).text;
	ok(s1.includes('Statystyki') && s1.includes('Kod do osadzenia w &lt;head') && s1.includes('Dodatkowe domeny'), 'admin: karta „Statystyki”');
	ok(s1.includes('Strony gry (gracze, projektor)') && /name="panel"[^>]*>\s*Panel\s*<\/label>/.test(s1), 'admin: zakres stron');
	ok(/<input[^>]*name="game"[^>]*\schecked/.test(s1) && /<input[^>]*name="panel"[^>]*\schecked/.test(s1), 'oba zakresy domyślnie zaznaczone');
	ok(s1.includes('cloud.umami.is/script.js'), 'podpowiedź z kodem Umami w polu');
	const forbidden = await save(author, { enabled: 'on', code: UMAMI, game: 'on', panel: 'on' });
	ok(forbidden.status === 403, 'autor: zapis statystyk → 403');
	ok(!(await anon.req('/play')).text.includes('umami'), 'po próbie autora nadal bez kodu');

	// ── Walidacja ────────────────────────────────────────────────────────
	const badDomain = await save(admin, { enabled: 'on', code: UMAMI, domains: 'http://api-gateway.example.com', game: 'on', panel: 'on' });
	ok(badDomain.status === 400 && badDomain.text.includes('„http://api-gateway.example.com” to nie jest poprawna domena.'), 'domena bez https → 400 i komunikat');
	ok(badDomain.text.includes('value="http://api-gateway.example.com"'), 'po błędzie wpisany tekst zostaje w polu');
	const noScheme = await save(admin, { enabled: 'on', code: UMAMI, domains: 'api-gateway.example.com', game: 'on', panel: 'on' });
	ok(noScheme.status === 400, 'domena bez schematu → 400');
	const badSrc = await save(admin, { enabled: 'on', code: '<script src="http://stats.example.com/s.js"></script>', game: 'on', panel: 'on' });
	ok(badSrc.status === 400 && badSrc.text.includes('Dozwolone są tylko adresy https://.'), 'src bez https → 400');
	const long = await save(admin, { enabled: 'on', code: `<script>${'x'.repeat(5000)}</script>`, game: 'on', panel: 'on' });
	ok(long.status === 400 && long.text.includes('Kod jest za długi. Wklej najwyżej 5000 znaków.'), 'za długi kod → 400');
	ok(!(await anon.req('/play')).text.includes('umami'), 'po błędach nadal bez kodu');

	// ── Włączone: kod w <head> z nonce, CSP z domenami ───────────────────
	const saved = await save(admin, { enabled: 'on', code: `${UMAMI}\n${INLINE}`, domains: EXTRA, game: 'on', panel: 'on' });
	ok(saved.status === 200 && saved.text.includes('Zapisano ustawienia.'), 'zapis statystyk');
	for (const [who, b, p] of [['gracz', anon, '/play'], ['admin', admin, '/panel']]) {
		const r = await b.req(p);
		const nonce = nonceOf(r);
		const h = head(r.text);
		ok(r.status === 200 && !!nonce, `${p}: strona z nonce w CSP`);
		ok(h.includes(`<script nonce="${nonce}" defer src="https://cloud.umami.is/script.js"`), `${p} (${who}): skrypt Umami w <head> z nonce żądania`);
		ok(h.includes(`<script nonce="${nonce}">window.pqStats = 1</script>`), `${p}: skrypt inline z nonce żądania`);
		ok(!r.text.includes('<!--analytics-->'), `${p}: znacznik podmieniony`);
		for (const d of ['script-src', 'connect-src', 'img-src']) {
			ok(directive(r, d).includes('https://cloud.umami.is') && directive(r, d).includes(EXTRA), `${p}: ${d} z domeną ze src i z pola (${directive(r, d)})`);
		}
		ok(directive(r, 'default-src') === "default-src 'self'" && directive(r, 'frame-ancestors') === "frame-ancestors 'none'", `${p}: reszta CSP bez zmian`);
	}
	const login = await anon.req('/login');
	ok(!login.text.includes('umami') && !csp(login).includes('umami') && !login.text.includes('<!--analytics-->'), '/login: bez kodu i bez domen w CSP mimo zaznaczonego panelu');
	const second = await anon.req('/play');
	ok(nonceOf(second) !== nonceOf(play0) && head(second.text).includes(`nonce="${nonceOf(second)}" defer`), 'każde żądanie ma własny nonce');
	const health = await anon.req('/health', { headers: { accept: 'application/json' } });
	ok(!health.text.includes('umami') && !csp(health).includes('umami'), '/health bez kodu i bez zmian CSP');

	// ── Zakres: odznaczony panel ─────────────────────────────────────────
	await save(admin, { enabled: 'on', code: UMAMI, domains: EXTRA, game: 'on' });
	const panelOff = await admin.req('/panel');
	const playOn = await anon.req('/play');
	ok(!panelOff.text.includes('umami') && !csp(panelOff).includes('umami') && !panelOff.text.includes('<!--analytics-->'), 'panel odznaczony: /panel bez kodu i bez domen w CSP');
	ok(!(await anon.req('/login')).text.includes('umami'), 'panel odznaczony: /login bez kodu');
	ok(head(playOn.text).includes('cloud.umami.is') && csp(playOn).includes('https://cloud.umami.is'), 'panel odznaczony: /play nadal z kodem');
	const s2 = (await admin.req(SET)).text;
	ok(/<input[^>]*name="game"[^>]*\schecked/.test(s2) && !/<input[^>]*name="panel"[^>]*\schecked/.test(s2), 'karta pokazuje zapisany zakres');

	// ── Wyłączenie: wszystko jak na początku ─────────────────────────────
	await save(admin, { code: UMAMI, domains: EXTRA, game: 'on', panel: 'on' });
	const play1 = await anon.req('/play');
	ok(!play1.text.includes('umami') && !play1.text.includes('<!--analytics-->'), 'wyłączone: /play bez kodu');
	ok(noNonce(csp(play1)) === csp0, 'wyłączone: CSP identyczne jak przed włączeniem');
	ok(srv.alive(), 'serwer działa');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

// Kod statystyk (#282): walidacja ustawień, zakres tras, wstawianie kodu z nonce i rozszerzanie CSP.
//   npx tsx tests/analytics.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-analytics-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const a = await import('../src/lib/server/analytics.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

const UMAMI = '<script defer src="https://cloud.umami.is/script.js" data-website-id="00000000-0000-4000-8000-000000000000"></script>';
const setting = (key: string) => db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get()?.value;

// ── Wartości startowe ────────────────────────────────────────────────────
const s0 = a.analyticsSettings();
ok(!s0.enabled && s0.code === '' && s0.game && s0.panel && s0.origins.length === 0, 'domyślnie: wyłączone, pusty kod, oba zakresy zaznaczone');
ok(a.analyticsFor('/play') === null && a.analyticsFor('/panel') === null, 'wyłączone → nic nie trafia na strony');

// ── originsFromCode ──────────────────────────────────────────────────────
const o1 = a.originsFromCode(`${UMAMI}<script src='https://cdn.example.com/a.js'></script><img src=https://px.example.com/p.gif><script src="/local.js"></script><script src="//proto.example.com/x.js"></script>`);
ok(o1.ok && o1.origins.join(' ') === 'https://cloud.umami.is https://cdn.example.com https://px.example.com https://proto.example.com', `originy ze src (${JSON.stringify(o1)})`);
for (const bad of ['<script src="http://stats.example.com/s.js"></script>', '<script src="javascript:alert(1)"></script>', '<script src="https://user:pw@stats.example.com/s.js"></script>', '<script src="data:text/javascript,1"></script>']) {
	const r = a.originsFromCode(bad);
	ok(!r.ok, `originsFromCode odrzuca ${bad}`);
}
ok(!a.originsFromCode({ toString: () => UMAMI }).ok && !a.originsFromCode(null).ok && !a.originsFromCode('x'.repeat(5001)).ok, 'originsFromCode: zły typ i za długi kod odrzucone');
ok(a.originsFromCode('<script data-src="http://x.example.com/a.js"></script>').ok, 'data-src to nie src');

// ── parseOrigins ─────────────────────────────────────────────────────────
const p = a.parseOrigins('https://API.example.com/, https://b.example.com:8443\nhttps://api.example.com');
ok(p.ok && p.domains.join(' ') === 'https://api.example.com https://b.example.com:8443', `parseOrigins: małe litery, port, bez powtórek (${JSON.stringify(p)})`);
ok(a.parseOrigins('').ok && a.parseOrigins(' , ').ok, 'puste pole dozwolone');
for (const bad of ['http://api.example.com', 'api.example.com', 'https://api.example.com/path', 'https://api.example.com/?x=1', 'https://api.example.com/#x', 'https://*.example.com', "https://a.example.com'", 'wss://api.example.com', 'https://u@api.example.com']) {
	const r = a.parseOrigins(bad);
	ok(!r.ok && r.error === 'invalid', `parseOrigins odrzuca „${bad}”`);
}
const many = Array.from({ length: 21 }, (_, i) => `https://s${i}.example.com`).join(',');
const tm = a.parseOrigins(many);
ok(!tm.ok && tm.error === 'tooMany', '21 domen → za dużo');
ok(!a.parseOrigins(['https://a.example.com']).ok && !a.parseOrigins('a'.repeat(2001)).ok, 'parseOrigins: zły typ i za długi tekst odrzucone');

// ── Zapis i pamięć podręczna ─────────────────────────────────────────────
const tooLong = a.setAnalyticsSettings({ enabled: true, code: 'x'.repeat(5001), domains: '', game: true, panel: true });
ok(!tooLong.ok && tooLong.error === 'tooLong', 'za długi kod → błąd');
const badSrc = a.setAnalyticsSettings({ enabled: true, code: '<script src="http://stats.example.com/s.js"></script>', domains: '', game: true, panel: true });
ok(!badSrc.ok && badSrc.error === 'badSrc' && badSrc.bad === 'http://stats.example.com/s.js', 'src bez https → błąd z adresem');
const badDomain = a.setAnalyticsSettings({ enabled: true, code: UMAMI, domains: 'http://api.example.com', game: true, panel: true });
ok(!badDomain.ok && badDomain.error === 'badDomain' && badDomain.bad === 'http://api.example.com', 'domena bez https → błąd');
ok(setting('analytics_enabled') === undefined && !a.analyticsSettings().enabled, 'po błędach nic nie zapisane');
const weird = a.setAnalyticsSettings({ enabled: 'on', code: { x: 1 }, domains: 5, game: 1, panel: null });
ok(weird.ok && !a.analyticsSettings().enabled && a.analyticsSettings().code === '' && !a.analyticsSettings().game, 'złe typy: nie rzuca, wartości bezpieczne');

const saved = a.setAnalyticsSettings({ enabled: true, code: `  ${UMAMI}\r\n`, domains: 'https://api-gateway.example.com', game: true, panel: false });
ok(saved.ok, 'zapis poprawnych ustawień');
const s1 = a.analyticsSettings();
ok(s1.enabled && s1.code === UMAMI && s1.game && !s1.panel, 'pamięć podręczna odświeżona po zapisie (kod przycięty)');
ok(s1.origins.join(' ') === 'https://cloud.umami.is https://api-gateway.example.com', `originy: ze src i z pola (${s1.origins.join(' ')})`);
a.resetAnalyticsCache();
const s2 = a.analyticsSettings();
ok(s2.enabled && s2.code === UMAMI && !s2.panel && s2.origins.length === 2, 'po wyczyszczeniu pamięci odczyt z bazy daje to samo');

// ── Zakres tras ──────────────────────────────────────────────────────────
const scopes: [string | null, string | null][] = [
	['/play', 'game'],
	['/panel/quizzes/[id]/host', 'game'],
	['/panel/quizzes/[id]/screen', 'game'],
	['/', 'game'],
	[null, 'game'],
	['/panel', 'panel'],
	['/panel/settings', 'panel'],
	['/panel/quizzes/[id]', 'panel'],
	['/login', null],
	['/login/2fa', null],
	['/login/forgot', null],
	['/access', 'panel'],
	['/invite/[token]', null],
	['/reset/[token]', null],
	['/logout', null],
	['/panel/2fa-setup', null],
	['/panel/security', null],
	['/playground', 'game']
];
for (const [id, want] of scopes) ok(a.analyticsScope(id) === want, `zakres ${id} → ${want}`);
ok(a.analyticsFor('/play') === s2 && a.analyticsFor('/panel') === null && a.analyticsFor('/login') === null, 'odznaczony panel → kod tylko na stronach gry');
ok(a.analyticsFor('/play', { ...s2, code: '' }) === null, 'pusty kod → nic do wstawienia');
const both = { ...s2, panel: true };
ok(a.analyticsFor('/panel', both) === both && a.analyticsFor('/login', both) === null && a.analyticsFor('/panel/2fa-setup', both) === null && a.analyticsFor('/panel/security', both) === null, 'strony logowania, hasła i 2FA bez kodu także przy obu zakresach');
ok(a.analyticsScopes({ ...s2, enabled: false }) === null && a.analyticsScopes({ ...s2, code: '' }) === null, 'zakresy dla przeglądarki: null, gdy wyłączone albo pusty kod');

// ── Przejścia w aplikacji przez granicę zakresu (pełne przeładowanie) ───
const sc = await import('../src/lib/analytics-scope.ts');
const onlyGame = { game: true, panel: false }, onlyPanel = { game: false, panel: true }, all = { game: true, panel: true };
ok(sc.crossesAnalyticsBoundary('/panel/quizzes/[id]', '/panel/quizzes/[id]/host', onlyGame), 'tylko gra: edytor → ekran prowadzącego przeładowuje stronę');
ok(sc.crossesAnalyticsBoundary('/panel/quizzes/[id]', '/panel/quizzes/[id]/host', onlyPanel), 'tylko panel: edytor → ekran prowadzącego przeładowuje stronę');
ok(!sc.crossesAnalyticsBoundary('/panel/quizzes/[id]', '/panel/quizzes/[id]/host', all), 'oba zakresy: edytor → ekran prowadzącego bez przeładowania');
ok(sc.crossesAnalyticsBoundary('/panel', '/panel/security', all), 'panel → Moje konto przeładowuje (strona bez kodu)');
ok(sc.needsAnalyticsReload(true, '/panel/2fa-setup', null), 'kod załadowany, potem wyłączony w Ustawieniach → wejście na 2FA przeładowuje stronę');
ok(sc.needsAnalyticsReload(false, '/panel', all) && !sc.needsAnalyticsReload(true, '/panel/settings', all) && !sc.needsAnalyticsReload(false, '/panel', null), 'przeładowanie wg stanu dokumentu, nie tylko ustawień');
ok(!sc.crossesAnalyticsBoundary('/panel', '/panel/settings', onlyPanel) && !sc.crossesAnalyticsBoundary('/panel', '/panel/security', null), 'w tym samym zakresie albo przy wyłączonych statystykach bez przeładowania');

// ── Wstawianie kodu ──────────────────────────────────────────────────────
const page = `<html><head>\n<!--analytics-->\n</head><body><script nonce="AbC+/09=">boot()</script></body></html>`;
ok(a.injectAnalytics(page, null) === page.replace('<!--analytics-->', ''), 'bez kodu znacznik znika');
const withCode = a.injectAnalytics(page, `${UMAMI}<SCRIPT>window.x = '$&$1'</SCRIPT>`);
ok(withCode.includes('<script nonce="AbC+/09=" defer src="https://cloud.umami.is/script.js"'), 'skrypt zewnętrzny dostaje nonce strony');
ok(withCode.includes(`<script nonce="AbC+/09=">window.x = '$&$1'</SCRIPT>`), 'skrypt inline dostaje nonce, „$&” zostaje dosłownie');
ok(withCode.indexOf('cloud.umami.is') < withCode.indexOf('</head>') && !withCode.includes('<!--analytics-->'), 'kod w <head> zamiast znacznika');
ok(a.injectAnalytics('<html><head></head></html>', UMAMI) === '<html><head></head></html>', 'bez znacznika (np. dalsze części strony) bez zmian');
ok(a.injectAnalytics('<head><!--analytics--></head><script nonce="x&quot;y">', UMAMI).includes('<script defer'), 'nonce z niedozwolonymi znakami nie jest kopiowany');

// ── CSP ──────────────────────────────────────────────────────────────────
const csp = "default-src 'self'; script-src 'self' 'nonce-abc'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'";
ok(a.extendCsp(csp, []) === csp, 'bez originów CSP bez zmian');
const ext = a.extendCsp(csp, ['https://cloud.umami.is', 'https://api.example.com']);
ok(
	ext === "default-src 'self'; script-src 'self' 'nonce-abc' https://cloud.umami.is https://api.example.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cloud.umami.is https://api.example.com; connect-src 'self' ws: wss: https://cloud.umami.is https://api.example.com; frame-ancestors 'none'",
	`originy w script-src, img-src i connect-src, reszta bez zmian (${ext})`
);
ok(a.extendCsp(ext, ['https://cloud.umami.is']) === ext, 'bez powtórek');
ok(a.extendCsp(csp, ['https://x.example.com; script-src *', "'unsafe-inline'"]) === csp, 'wartości spoza wzorca originu pomijane');
ok(a.extendCsp("default-src 'self'", ['https://a.example.com']).includes("connect-src 'self' https://a.example.com"), 'brakująca dyrektywa dopisana z \'self\'');

process.exit(finish() ? 1 : 0);

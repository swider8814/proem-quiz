// Kod statystyk (#282): admin wkleja w Ustawieniach kod narzędzia do statystyk (docelowo Umami), a hooks.server.ts
// wstawia go w <head> stron (znacznik <!--analytics--> w app.html), dodaje nonce do <script> i dopisuje
// originy https:// ze `src` oraz z pola „Dodatkowe domeny” do CSP (script-src, connect-src, img-src).
// Ustawienia w app_settings, czytane z pamięci podręcznej odświeżanej przy zapisie (bez zapytania przy każdym żądaniu).
// Wszystkie wejścia są niezaufane (unknown): sprawdzamy typ i długość, funkcje nie rzucają przy złych danych.
import { eq } from 'drizzle-orm';
import { db, schema } from './db/index.js';

export const ANALYTICS_LIMITS = { code: 5000, domainsRaw: 2000, domains: 20 } as const;
export const ANALYTICS_MARKER = '<!--analytics-->';

const KEY_ENABLED = 'analytics_enabled';
const KEY_CODE = 'analytics_code';
const KEY_DOMAINS = 'analytics_domains';
const KEY_GAME = 'analytics_scope_game';
const KEY_PANEL = 'analytics_scope_panel';

export type AnalyticsScope = 'game' | 'panel';
export type AnalyticsSettings = {
	enabled: boolean;
	code: string;
	/** Dodatkowe originy https:// z pola w Ustawieniach (po walidacji). */
	domains: string[];
	game: boolean;
	panel: boolean;
	/** Originy do CSP: ze `src` w kodzie i z dodatkowych domen, bez powtórek. */
	origins: string[];
};

const DISABLED: AnalyticsSettings = { enabled: false, code: '', domains: [], game: true, panel: true, origins: [] };

// Origin bez ścieżki, użytkownika i znaków, które mogłyby rozbić nagłówek CSP (; , ' spacja).
const ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?$/;

/** Origin https:// z adresu albo null (http:, ścieżka względna, błędny adres). */
function httpsOrigin(raw: string): string | null {
	const v = raw.trim();
	if (!v || v.length > 2048) return null;
	try {
		const u = new URL(v.startsWith('//') ? `https:${v}` : v);
		if (u.protocol !== 'https:' || u.username || u.password) return null;
		return ORIGIN_RE.test(u.origin) ? u.origin : null;
	} catch {
		return null;
	}
}

export type SrcResult = { ok: true; origins: string[] } | { ok: false; bad: string };

/**
 * Originy z atrybutów `src` w kodzie. Adresy względne (ta sama domena) pomijane.
 * Adres bezwzględny inny niż https:// (np. http://) → błąd z tym adresem.
 */
export function originsFromCode(code: unknown): SrcResult {
	if (typeof code !== 'string' || code.length > ANALYTICS_LIMITS.code) return { ok: false, bad: '' };
	const origins: string[] = [];
	for (const m of code.matchAll(/\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
		const src = (m[1] ?? m[2] ?? m[3] ?? '').trim();
		// Bez schematu i bez „//” na początku: adres względny, czyli nasza domena ('self').
		if (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) continue;
		const o = httpsOrigin(src);
		if (!o) return { ok: false, bad: src.slice(0, 100) };
		if (!origins.includes(o)) origins.push(o);
	}
	return { ok: true, origins };
}

export type ParseOriginsResult = { ok: true; domains: string[] } | { ok: false; error: 'invalid'; bad: string } | { ok: false; error: 'tooMany' };

/** Pole „Dodatkowe domeny”: adresy https:// po przecinku (spacja i nowy wiersz też dzielą). Max 20. */
export function parseOrigins(raw: unknown): ParseOriginsResult {
	if (typeof raw !== 'string' || raw.length > ANALYTICS_LIMITS.domainsRaw) return { ok: false, error: 'invalid', bad: '' };
	const domains: string[] = [];
	for (const part of raw.split(/[\s,;]+/)) {
		if (!part) continue;
		let o: string | null = null;
		try {
			const u = new URL(part);
			// Tylko sam origin (ewentualnie z „/” na końcu) – bez ścieżki, zapytania i kotwicy.
			if (u.pathname === '/' && !u.search && !u.hash && !/[?#]/.test(part)) o = httpsOrigin(part);
		} catch {
			o = null;
		}
		if (!o) return { ok: false, error: 'invalid', bad: part.slice(0, 100) };
		if (!domains.includes(o)) domains.push(o);
	}
	if (domains.length > ANALYTICS_LIMITS.domains) return { ok: false, error: 'tooMany' };
	return { ok: true, domains };
}

const readSetting = (key: string) => db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, key)).get()?.value;

const writeSetting = (key: string, value: string) =>
	db.insert(schema.appSettings).values({ key, value }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value } }).run();

const build = (enabled: boolean, code: string, domains: string[], game: boolean, panel: boolean): AnalyticsSettings => {
	const src = originsFromCode(code);
	const origins = [...(src.ok ? src.origins : [])];
	for (const d of domains) if (!origins.includes(d)) origins.push(d);
	return { enabled, code, domains, game, panel, origins };
};

let cache: AnalyticsSettings | null = null;

/** Ustawienia statystyk z pamięci podręcznej (pierwszy odczyt z bazy). Nie rzuca: błąd bazy → wyłączone. */
export function analyticsSettings(): AnalyticsSettings {
	if (cache) return cache;
	try {
		const code = readSetting(KEY_CODE) ?? '';
		const parsed = parseOrigins(readSetting(KEY_DOMAINS) ?? '');
		cache = build(
			readSetting(KEY_ENABLED) === '1',
			code.length <= ANALYTICS_LIMITS.code ? code : '',
			parsed.ok ? parsed.domains : [],
			readSetting(KEY_GAME) !== '0',
			readSetting(KEY_PANEL) !== '0'
		);
	} catch (e) {
		console.error('[statystyki] odczyt ustawień nie powiódł się', (e as Error).message);
		return DISABLED;
	}
	return cache;
}

export type SetAnalyticsResult =
	| { ok: true }
	| { ok: false; error: 'tooLong' }
	| { ok: false; error: 'badSrc'; bad: string }
	| { ok: false; error: 'badDomain'; bad: string }
	| { ok: false; error: 'tooMany' };

/** Zapis z karty „Statystyki”. Przy błędzie nic nie zapisuje. Po zapisie odświeża pamięć podręczną. */
export function setAnalyticsSettings(input: { enabled: unknown; code: unknown; domains: unknown; game: unknown; panel: unknown }): SetAnalyticsResult {
	const code = typeof input.code === 'string' ? input.code.replace(/\r\n?/g, '\n').trim() : '';
	if (code.length > ANALYTICS_LIMITS.code) return { ok: false, error: 'tooLong' };
	const src = originsFromCode(code);
	if (!src.ok) return { ok: false, error: 'badSrc', bad: src.bad };
	const parsed = parseOrigins(typeof input.domains === 'string' ? input.domains : '');
	if (!parsed.ok) return parsed.error === 'tooMany' ? { ok: false, error: 'tooMany' } : { ok: false, error: 'badDomain', bad: parsed.bad };
	const enabled = input.enabled === true;
	const game = input.game === true;
	const panel = input.panel === true;
	db.transaction(() => {
		writeSetting(KEY_ENABLED, enabled ? '1' : '0');
		writeSetting(KEY_CODE, code);
		writeSetting(KEY_DOMAINS, parsed.domains.join(', '));
		writeSetting(KEY_GAME, game ? '1' : '0');
		writeSetting(KEY_PANEL, panel ? '1' : '0');
	});
	cache = build(enabled, code, parsed.domains, game, panel);
	return { ok: true };
}

// ── Osadzanie (hooks.server.ts) ─────────────────────────────────────────

const GAME_ROUTES = new Set(['/play', '/panel/quizzes/[id]/host', '/panel/quizzes/[id]/screen']);
const PRIVATE_RE = /^\/(panel|login|invite|logout|reset|access)(\/|$)/;

/** Zakres trasy: ekran gracza, prowadzącego i projektora → 'game'; reszta panelu i logowanie → 'panel'; pozostałe strony → 'game'. */
export function analyticsScope(routeId: string | null): AnalyticsScope {
	if (routeId && GAME_ROUTES.has(routeId)) return 'game';
	return routeId && PRIVATE_RE.test(routeId) ? 'panel' : 'game';
}

/** Ustawienia, gdy kod ma trafić na tę trasę (włączone, niepusty kod, zakres obejmuje trasę); inaczej null. */
export function analyticsFor(routeId: string | null, s: AnalyticsSettings = analyticsSettings()): AnalyticsSettings | null {
	if (!s.enabled || !s.code) return null;
	return s[analyticsScope(routeId)] ? s : null;
}

/** Podmienia znacznik <!--analytics--> na kod (z nonce z tej strony w każdym <script>) albo go usuwa. */
export function injectAnalytics(html: string, code: string | null): string {
	if (!html.includes(ANALYTICS_MARKER)) return html;
	if (!code) return html.replace(ANALYTICS_MARKER, '');
	// Nonce bieżącego żądania: SvelteKit (CSP mode 'auto') dodaje go do swojego skryptu startowego.
	const nonce = /<script\b[^>]*?\snonce="([A-Za-z0-9+/=_-]+)"/.exec(html)?.[1];
	const withNonce = nonce ? code.replace(/<script\b/gi, `<script nonce="${nonce}"`) : code;
	// Funkcja zamiast tekstu: „$&” i podobne w kodzie nie są wzorcami zamiany.
	return html.replace(ANALYTICS_MARKER, () => withNonce);
}

const CSP_EXTEND = ['script-src', 'connect-src', 'img-src'] as const;

/** Dopisuje originy do script-src, connect-src i img-src. Reszta polityki bez zmian. */
export function extendCsp(header: string, origins: readonly string[]): string {
	const safe = origins.filter((o) => ORIGIN_RE.test(o));
	if (!safe.length) return header;
	const seen = new Set<string>();
	const parts = header.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
		const [name, ...values] = p.split(/\s+/);
		const key = name.toLowerCase();
		if (!(CSP_EXTEND as readonly string[]).includes(key)) return p;
		seen.add(key);
		return [name, ...values, ...safe.filter((o) => !values.includes(o))].join(' ');
	});
	for (const d of CSP_EXTEND) if (!seen.has(d)) parts.push([d, "'self'", ...safe].join(' '));
	return parts.join('; ');
}

/** Tylko do testów: wyczyść pamięć podręczną (następny odczyt z bazy). */
export function resetAnalyticsCache() {
	cache = null;
}

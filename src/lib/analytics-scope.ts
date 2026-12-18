// Zakres stron dla kodu statystyk (#282) – wspólny dla serwera (hooks.server.ts) i przeglądarki (główny layout).
// Bez importów z serwera: plik trafia też do paczki klienta.

export type AnalyticsScope = 'game' | 'panel';
/** Zaznaczone zakresy w Ustawieniach → Statystyki. null = statystyki wyłączone albo pusty kod. */
export type AnalyticsScopes = { game: boolean; panel: boolean } | null;

const GAME_ROUTES = new Set(['/play', '/panel/quizzes/[id]/host', '/panel/quizzes/[id]/screen']);
const PRIVATE_RE = /^\/(panel|login|invite|logout|reset|access)(\/|$)/;
// Strony z hasłami, kodami 2FA i sekretem TOTP: kod z zewnątrz nie trafia na nie nigdy, niezależnie od ustawień.
const NEVER_RE = /^\/(login|reset|invite|logout)(\/|$)/;
const NEVER_ROUTES = new Set(['/panel/2fa-setup', '/panel/security']);

/** Zakres trasy: ekran gracza, prowadzącego i projektora → 'game'; panel → 'panel'; pozostałe strony → 'game'.
 *  null: strony logowania, hasła i 2FA – bez kodu statystyk. */
export function analyticsScope(routeId: string | null): AnalyticsScope | null {
	if (routeId && (NEVER_ROUTES.has(routeId) || NEVER_RE.test(routeId))) return null;
	if (routeId && GAME_ROUTES.has(routeId)) return 'game';
	return routeId && PRIVATE_RE.test(routeId) ? 'panel' : 'game';
}

/** Czy kod statystyk działa na tej trasie przy danych zakresach. */
export function analyticsOn(routeId: string | null, scopes: AnalyticsScopes): boolean {
	if (!scopes) return false;
	const s = analyticsScope(routeId);
	return s !== null && scopes[s];
}

/**
 * Przejście w aplikacji (bez przeładowania) między trasą z kodem a trasą bez niego: kod wstawia serwer w <head>,
 * a CSP jest z pierwszego dokumentu, więc trzeba przeładować stronę – inaczej skrypt nie wczyta się albo zostanie
 * na stronie, z której powinno go nie być.
 */
export function crossesAnalyticsBoundary(from: string | null, to: string | null, scopes: AnalyticsScopes): boolean {
	return !!scopes && analyticsOn(from, scopes) !== analyticsOn(to, scopes);
}

/**
 * Czy przejście w aplikacji na `to` wymaga pełnego załadowania strony. `loaded`: czy bieżący dokument ma kod
 * statystyk (ustalone raz, przy załadowaniu dokumentu – zmiana ustawień nie usuwa już uruchomionego skryptu).
 */
export function needsAnalyticsReload(loaded: boolean, to: string | null, scopes: AnalyticsScopes): boolean {
	return analyticsOn(to, scopes) !== loaded;
}

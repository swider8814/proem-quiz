import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import {
	SESSION_COOKIE,
	clearSessionCookie,
	purgeExpiredSessions,
	setSessionCookie,
	touchLastSeen,
	validateSession
} from '#lib/server/auth/index.js';

import { sweepOrphanMedia } from '#lib/server/media-access.js';
import { stripLegacyReportDetails, sweepOldReports } from '#lib/server/reports.js';
import { backfillStats } from '#lib/server/game-stats.js';
import { LANG_COOKIE, resolveLang } from '#lib/server/lang.js';
import { guardRestoredDb } from '#lib/server/restore-guard.js';
import { purgeOldAccessRequests } from '#lib/server/access-requests.js';
import { analyticsFor, extendCsp, injectAnalytics } from '#lib/server/analytics.js';
import { runSummarySchedule } from '#lib/server/summary-publish.js';

// Przed obsługą pierwszego żądania: baza odtworzona ze starszej kopii → bez sesji i nieużytych linków.
// Błąd tej ochrony PRZERYWA start (rzucony dalej) – serwer nie może obsługiwać żądań z ważnymi linkami
// z odtworzonej kopii. Kontener się nie uruchomi, a deploy wróci do poprzedniej wersji.
try {
	const g = guardRestoredDb();
	if (g.restored) console.log(`[kopie] wykryto odtworzoną bazę – unieważniono ${g.sessions} sesji i ${g.links} nieużytych linków jednorazowych`);
} catch (e) {
	console.error('[kopie] sprawdzenie odtworzonej bazy nie powiodło się – zatrzymuję start', e);
	throw e;
}

try {
	const n = stripLegacyReportDetails();
	if (n) console.log(`[raporty] usunięto szczegóły odpowiedzi graczy z ${n} starszych raportów`);
} catch (e) {
	console.error('[raporty] przycinanie starszych raportów nie powiodło się', e);
}

try {
	const b = backfillStats();
	if (b.games || b.quizzes) console.log(`[statystyki] przepisano ${b.games} gier z raportów, dopisano utworzenie ${b.quizzes} quizów`);
} catch (e) {
	console.error('[statystyki] przepisanie istniejących danych nie powiodło się', e);
}

setInterval(() => {
	purgeExpiredSessions();
	sweepOrphanMedia().catch((e) => console.error('[media] sprzątanie nie powiodło się', e));
	try {
		sweepOldReports();
	} catch (e) {
		console.error('[raporty] sprzątanie nie powiodło się', e);
	}
	try {
		purgeOldAccessRequests();
	} catch (e) {
		console.error('[prośby o dostęp] sprzątanie nie powiodło się', e);
	}
}, 60 * 60 * 1000).unref();

// Podsumowanie roku (#296): o 10:00 w dniu z Ustawień – publikacja i maile. Sprawdzane co minutę i przy starcie
// (serwer wyłączony o 10:00 opublikuje przy najbliższym starcie). runSummarySchedule nie rzuca wyjątków.
runSummarySchedule().catch(() => {});
setInterval(() => {
	runSummarySchedule().catch(() => {});
}, 60 * 1000).unref();

const SETUP_2FA_ROUTE = '/panel/2fa-setup';

/**
 * Kontrola dostępu opiera się na ROZPOZNANEJ trasie (event.route.id), a nie na surowej ścieżce URL –
 * zakodowane warianty (/%70anel/...) trafiają do tej samej trasy i podlegają tym samym regułom.
 */
const isPanelRoute = (id: string | null) => id === '/panel' || !!id?.startsWith('/panel/');
const isPanelApi = (id: string | null) => !!id?.startsWith('/panel/api/');
const isPrivateRoute = (id: string | null) => isPanelRoute(id) || !!id && /^\/(login|invite|logout|reset|access)(\/|$)/.test(id);

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE);
	const found = token ? validateSession(token) : null;
	if (token && !found) clearSessionCookie(event.cookies);
	if (token && found?.refreshed) setSessionCookie(event.cookies, token, found.session.expiresAt);
	event.locals.user = found?.user ?? null;
	event.locals.session = found?.session ?? null;
	event.locals.lang = resolveLang(event.locals.user, !!event.locals.session?.mfaPassed, event.cookies.get(LANG_COOKIE), event.request.headers.get('accept-language'));

	const routeId = event.route.id;

	// API panelu (JSON): zapisy tylko z naszej domeny (CSRF poza formularzami).
	if (isPanelApi(routeId) && event.request.method !== 'GET' && event.request.method !== 'HEAD') {
		if (event.request.headers.get('origin') !== event.url.origin) {
			return new Response('Forbidden', { status: 403 });
		}
	}

	if (isPanelRoute(routeId)) {
		const { user, session } = event.locals;
		if (!user || !session) {
			if (isPanelApi(routeId)) return new Response('Unauthorized', { status: 401 });
			redirect(303, `/login?next=${encodeURIComponent(event.url.pathname)}`);
		}
		const setupRequired = user.role === 'admin' && !user.totpEnabled;
		if (!session.mfaPassed) {
			// Sesja pośrednia: albo kod TOTP, albo (admin bez TOTP) wyłącznie konfiguracja.
			if (user.totpEnabled) redirect(303, '/login/2fa');
			if (!setupRequired) redirect(303, '/login');
		}
		if (setupRequired && routeId !== SETUP_2FA_ROUTE) {
			if (isPanelApi(routeId)) return new Response('Forbidden', { status: 403 });
			redirect(303, SETUP_2FA_ROUTE);
		}
		// „Ostatnio aktywny” (widzi tylko admin): pełna sesja w panelu, zapis najwyżej raz na 15 min.
		// Błąd zapisu nie może przerwać obsługi żądania.
		if (session.mfaPassed) {
			try {
				touchLastSeen(user);
			} catch (e) {
				console.error('[konta] zapis ostatniej aktywności nie powiódł się', e);
			}
		}
	}

	// Kod statystyk (Ustawienia → Statystyki) dla tej trasy albo null. Z pamięci podręcznej, bez zapytania do bazy.
	const analytics = analyticsFor(routeId);
	const response = await resolve(event, {
		// Strony panelu i logowania: <html lang> w języku panelu (gra ustawia swój język sama).
		// Czytane przy renderowaniu – strona zaproszenia/resetu ustawia język konta w load().
		// Na każdej stronie znacznik <!--analytics--> zamieniamy na kod statystyk albo usuwamy.
		transformPageChunk: ({ html }) =>
			injectAnalytics(isPrivateRoute(routeId) ? html.replace('<html lang="pl">', `<html lang="${event.locals.lang}">`) : html, analytics?.code ?? null)
	});
	// CSP tylko dla stron HTML (endpointy i /media nie mają tego nagłówka): originy skryptu statystyk.
	const csp = analytics?.origins.length ? response.headers.get('content-security-policy') : null;
	if (csp && analytics) response.headers.set('content-security-policy', extendCsp(csp, analytics.origins));
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	if (event.url.protocol === 'https:') {
		response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}
	if (isPrivateRoute(routeId)) response.headers.set('Cache-Control', 'no-store');
	return response;
};

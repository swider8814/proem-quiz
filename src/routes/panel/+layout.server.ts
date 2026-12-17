import type { LayoutServerLoad } from './$types';
import { appVersion, fmtBuiltAt } from '#lib/server/version.js';
import { toursEnabled } from '#lib/server/tours.js';
import { normalizeSeen } from '#lib/tour/ids.js';
import { countNewTickets } from '#lib/server/support.js';
import { countAccessRequests } from '#lib/server/access-requests.js';

export const load: LayoutServerLoad = ({ locals }) => {
	const u = locals.user!;
	return {
		user: { id: u.id, name: u.name, email: u.email, role: u.role, totpEnabled: u.totpEnabled },
		// Przewodniki (<Tour>): czy włączone (w testach automatycznych nie) i które ten użytkownik już widział.
		tours: { enabled: toursEnabled(), seen: normalizeSeen(u.seenTours) },
		// Licznik przy „Zgłoszenia” w menu admina (liczony przy każdym ładowaniu layoutu, bez odpytywania w tle).
		newTickets: u.role === 'admin' ? countNewTickets() : 0,
		// Licznik przy „Użytkownicy”: oczekujące prośby o dostęp (tylko admin).
		accessRequests: u.role === 'admin' ? countAccessRequests() : 0,
		version: (() => { const v = appVersion(); return { label: v.label, short: v.short, commitUrl: v.commitUrl, builtAt: fmtBuiltAt(v.builtAt, locals.lang) }; })()
	};
};

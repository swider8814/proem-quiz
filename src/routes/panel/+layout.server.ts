import type { LayoutServerLoad } from './$types';
import { getSettings } from '#lib/server/themes.js';
import { appVersion, fmtBuiltAt } from '#lib/server/version.js';
import { toursEnabled } from '#lib/server/tours.js';
import { normalizeSeen } from '#lib/tour/ids.js';
import { countNewTickets } from '#lib/server/support.js';

export const load: LayoutServerLoad = ({ locals }) => {
	const u = locals.user!;
	const org = getSettings();
	return {
		org: { name: org.orgName, logoUrl: org.orgLogo ? `/media/${org.orgLogo}` : null },
		user: { id: u.id, name: u.name, email: u.email, role: u.role, totpEnabled: u.totpEnabled },
		// Przewodniki (<Tour>): czy włączone (w testach automatycznych nie) i które ten użytkownik już widział.
		tours: { enabled: toursEnabled(), seen: normalizeSeen(u.seenTours) },
		// Licznik przy „Zgłoszenia” w menu admina (liczony przy każdym ładowaniu layoutu, bez odpytywania w tle).
		newTickets: u.role === 'admin' ? countNewTickets() : 0,
		version: (() => { const v = appVersion(); return { label: v.label, short: v.short, commitUrl: v.commitUrl, builtAt: fmtBuiltAt(v.builtAt, locals.lang) }; })()
	};
};

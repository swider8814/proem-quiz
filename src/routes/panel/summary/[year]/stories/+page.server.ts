import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSummaryYear, yearSummary } from '#lib/server/summary.js';
import { panelDict } from '#lib/i18n/panel.js';

// Podsumowanie roku w formie stories (#288) – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
// Dane z tej samej funkcji co strona „Podsumowanie”.
export const load: PageServerLoad = ({ locals, params }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, panelDict(locals.lang).summary.badYear);
	return { summary: yearSummary(Number(params.year)) };
};

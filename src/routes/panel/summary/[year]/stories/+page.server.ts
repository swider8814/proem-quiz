import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSummaryYear, yearSummary } from '#lib/server/summary.js';
import { readSnapshot } from '#lib/server/summary-publish.js';
import { editionFor } from '#lib/stories/editions/index.js';
import { panelDict } from '#lib/i18n/panel.js';

// Podsumowanie roku w formie stories (#288) – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
// Rok opublikowany (#296): migawka z dnia publikacji i jej wydanie. Wcześniej – liczby na bieżąco, jak strona „Podsumowanie”.
export const load: PageServerLoad = ({ locals, params }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, panelDict(locals.lang).summary.badYear);
	const year = Number(params.year);
	const snap = readSnapshot(year, null);
	if (snap) return { summary: snap.summary, edition: snap.edition };
	return { summary: yearSummary(year), edition: editionFor(year).year };
};

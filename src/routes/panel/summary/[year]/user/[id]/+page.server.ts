import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { authorSummary, isSummaryYear } from '#lib/server/summary.js';
import { panelDict } from '#lib/i18n/panel.js';

// Admin podgląda podsumowanie roku wybranego autora (#295). Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
export const load: PageServerLoad = ({ locals, params }) => {
	const T = panelDict(locals.lang);
	if (locals.user?.role !== 'admin') error(403, T.err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, T.summary.badYear);
	const summary = params.id.length <= 100 ? authorSummary(params.id, Number(params.year)) : null;
	if (!summary) error(404, T.summary.stories.noUser);
	return { summary, active: summary.games > 0 || summary.quizzesCreated > 0, mine: false };
};

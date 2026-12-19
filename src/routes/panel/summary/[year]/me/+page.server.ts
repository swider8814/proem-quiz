import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { authorSummary, isSummaryYear } from '#lib/server/summary.js';
import { panelDict } from '#lib/i18n/panel.js';

// Podsumowanie roku zalogowanego autora (#295), jego własne liczby. Do czasu publikacji (kolejny etap) tylko admin.
// Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
export const load: PageServerLoad = ({ locals, params }) => {
	const T = panelDict(locals.lang);
	const user = locals.user;
	if (!user || user.role !== 'admin') error(403, T.err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, T.summary.badYear);
	const summary = authorSummary(user.id, Number(params.year));
	if (!summary) error(404, T.summary.stories.noUser);
	// Aktywny w roku (isActive): stworzył quiz, poprowadził grę albo grano jego quiz.
	return { summary, active: summary.games > 0 || summary.quizzesCreated > 0, mine: true };
};

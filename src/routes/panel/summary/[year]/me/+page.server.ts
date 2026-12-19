import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSummaryYear } from '#lib/server/summary.js';
import { mySummary } from '#lib/server/summary-publish.js';
import { panelDict } from '#lib/i18n/panel.js';
import { markSummarySeen } from '#lib/server/summary-banner.js';

// Podsumowanie roku zalogowanego autora (#295, #296). Przed publikacją tylko admin (liczby na bieżąco),
// po publikacji każdy autor – swoja migawka. Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
export const load: PageServerLoad = ({ locals, params }) => {
	const T = panelDict(locals.lang);
	const user = locals.user;
	if (!user) error(403, T.err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, T.summary.badYear);
	const year = Number(params.year);
	const r = mySummary(user, year);
	// Autor przed publikacją albo przy wyłączonym „Udostępnij autorom” (#302): komunikat, bez danych.
	if (!r.ok) error(user.role === 'admin' ? 404 : 403, user.role === 'admin' ? T.summary.stories.noUser : T.summary.stories.unavailable(year));
	// Belka w panelu (#297) pokaże potem „Obejrzyj ponownie”.
	if (r.published && r.active) markSummarySeen(user.id, year);
	// Autor nie ma strony „Podsumowanie” – zamknięcie wraca do panelu.
	const back = user.role === 'admin' ? `/panel/summary?year=${year}` : '/panel';
	return { summary: r.summary, active: r.active, edition: r.edition, published: r.published, mine: true, back };
};

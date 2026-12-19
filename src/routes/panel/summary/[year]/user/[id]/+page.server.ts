import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { authorSummary, isSummaryYear } from '#lib/server/summary.js';
import { isPublished, readSnapshot, summaryDate } from '#lib/server/summary-publish.js';
import { editionFor } from '#lib/stories/editions/index.js';
import { panelDict } from '#lib/i18n/panel.js';

// Admin podgląda podsumowanie roku wybranego autora (#295). Rok opublikowany (#296) – migawka z dnia publikacji.
// Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
export const load: PageServerLoad = ({ locals, params }) => {
	const T = panelDict(locals.lang);
	if (locals.user?.role !== 'admin') error(403, T.err.adminsOnly);
	if (!/^\d{4}$/.test(params.year) || !isSummaryYear(Number(params.year))) error(400, T.summary.badYear);
	const year = Number(params.year);
	const id = params.id.length <= 100 ? params.id : '';
	if (id && isPublished(year)) {
		const snap = readSnapshot(year, id);
		if (snap) return { summary: snap.summary, active: true, edition: snap.edition, mine: false };
		const empty = authorSummary(id, year, new Date(), summaryDate(year) ?? undefined);
		if (!empty) error(404, T.summary.stories.noUser);
		return { summary: empty, active: false, edition: editionFor(year).year, mine: false };
	}
	const summary = id ? authorSummary(id, year) : null;
	if (!summary) error(404, T.summary.stories.noUser);
	return { summary, active: summary.games > 0 || summary.quizzesCreated > 0, edition: editionFor(year).year, mine: false };
};

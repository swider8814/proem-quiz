import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { activeUsers, isSummaryYear, summaryYears, warsawYear, yearSummary } from '#lib/server/summary.js';
import { panelDict } from '#lib/i18n/panel.js';

// Podsumowanie roku (#287) – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts po event.route.id.
export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
	const now = new Date();
	const raw = url.searchParams.get('year');
	let year = warsawYear(now);
	if (raw !== null) {
		if (!/^\d{4}$/.test(raw) || !isSummaryYear(Number(raw))) error(400, panelDict(locals.lang).summary.badYear);
		year = Number(raw);
	}
	const years = summaryYears(now);
	if (!years.includes(year)) years.push(year);
	years.sort((a, b) => b - a);
	// Podgląd podsumowań autorów (#295): aktywni w roku, z linkiem do ich slajdów.
	return { summary: yearSummary(year, now), years, authors: activeUsers(year, now) };
};

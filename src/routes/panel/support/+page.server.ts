import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listTickets } from '#lib/server/support.js';
import { panelDict } from '#lib/i18n/panel.js';
import { SUPPORT_KINDS, type SupportKind } from '#lib/server/db/schema.js';

// Lista zgłoszeń – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
const FILTERS = ['open', 'new', 'in_progress', 'closed', 'mine', 'all'] as const;
type Filter = (typeof FILTERS)[number];

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.invalid);
	const raw = url.searchParams.get('status');
	const filter: Filter = (FILTERS as readonly string[]).includes(raw ?? '') ? (raw as Filter) : 'open';
	// Rodzaj: brak parametru = wszystkie, nieznana wartość = 400.
	const rawKind = url.searchParams.get('kind');
	if (rawKind !== null && !(SUPPORT_KINDS as readonly string[]).includes(rawKind)) error(400, panelDict(locals.lang).err.invalid);
	const kind = rawKind as SupportKind | null;
	const { items } = listTickets();
	const me = locals.user!.id;
	type Item = (typeof items)[number];
	const byStatus = (f: Filter) => (i: Item) => (f === 'all' ? true : f === 'mine' ? i.authorId === me : f === 'open' ? i.status !== 'closed' : i.status === f);
	const byKind = (k: SupportKind | null) => (i: Item) => k === null || i.kind === k;
	const shown = items.filter(byStatus(filter)).filter(byKind(kind));
	// Liczniki statusów w obrębie wybranego rodzaju, liczniki rodzajów w obrębie wybranego statusu.
	const ofKind = items.filter(byKind(kind));
	const ofStatus = items.filter(byStatus(filter));
	return {
		filter,
		kind,
		total: items.length,
		counts: Object.fromEntries(FILTERS.map((f) => [f, ofKind.filter(byStatus(f)).length])) as Record<Filter, number>,
		kindCounts: { all: ofStatus.length, ...Object.fromEntries(SUPPORT_KINDS.map((k) => [k, ofStatus.filter(byKind(k)).length])) } as Record<SupportKind | 'all', number>,
		tickets: shown.map((i) => ({
			id: i.id,
			kind: i.kind,
			title: i.title,
			status: i.status,
			author: i.authorName,
			onBehalfOfPlayer: i.onBehalfOfPlayer,
			hasShot: !!i.screenshotMediaId,
			// Zgłaszający napisał ostatni, a zgłoszenie jest otwarte – czeka na odpowiedź admina.
			awaiting: i.status !== 'closed' && i.lastMessage?.role === 'reporter',
			createdAt: i.createdAt.getTime()
		}))
	};
};

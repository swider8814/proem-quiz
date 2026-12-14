import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listTickets } from '#lib/server/support.js';
import { panelDict } from '#lib/i18n/panel.js';

// Lista zgłoszeń – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
const FILTERS = ['open', 'new', 'in_progress', 'closed', 'mine', 'all'] as const;
type Filter = (typeof FILTERS)[number];

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.invalid);
	const raw = url.searchParams.get('status');
	const filter: Filter = (FILTERS as readonly string[]).includes(raw ?? '') ? (raw as Filter) : 'open';
	const { items, counts } = listTickets();
	const me = locals.user!.id;
	const shown = items.filter((i) => (filter === 'all' ? true : filter === 'mine' ? i.authorId === me : filter === 'open' ? i.status !== 'closed' : i.status === filter));
	return {
		filter,
		counts: { ...counts, open: counts.new + counts.in_progress, mine: items.filter((i) => i.authorId === me).length },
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

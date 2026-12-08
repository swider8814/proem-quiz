import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { activeGames, simulatorGame } from '#lib/server/simulator.js';
import { panelDict } from '#lib/i18n/panel.js';

// Symulator graczy (#162) – tylko administrator. Logowanie i 2FA sprawdza hooks.server.ts po event.route.id
// (/panel/…); tutaj rola. Klucz odpowiedzi wybranej gry trafia tylko na tę stronę, nigdy do socketu graczy.
export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
	const pin = (url.searchParams.get('pin') ?? '').trim().slice(0, 6);
	return { games: activeGames(), pin, selected: pin ? simulatorGame(pin) : null };
};

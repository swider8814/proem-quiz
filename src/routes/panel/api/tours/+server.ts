import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isTourId, type TourId } from '#lib/tour/ids.js';
import { seenTours, setTourSeen, toursEnabled } from '#lib/server/tours.js';
import { panelDict } from '#lib/i18n/panel.js';

// Dostęp (zalogowany, pełna sesja) i sprawdzenie Origin przy zapisach: hooks.server.ts po event.route.id (/panel/api/…).

async function tourOf(request: Request): Promise<TourId | null> {
	const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
	return body && typeof body === 'object' && isTourId(body.id) ? body.id : null;
}

/** Czy przewodniki są włączone i które ten użytkownik już widział. */
export const GET: RequestHandler = ({ locals }) => json({ enabled: toursEnabled(), seen: seenTours(locals.user!.id) });

/** Przewodnik obejrzany albo pominięty – nie pokazuj go więcej. Body: { id: 'panel' | 'editor' | 'host' }. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const id = await tourOf(request);
	if (!id) error(400, panelDict(locals.lang).err.invalid);
	return json({ seen: setTourSeen(locals.user!.id, id, true) });
};

/** Reset jednego przewodnika – pokaże się znowu. Body: { id }. */
export const DELETE: RequestHandler = async ({ request, locals }) => {
	const id = await tourOf(request);
	if (!id) error(400, panelDict(locals.lang).err.invalid);
	return json({ seen: setTourSeen(locals.user!.id, id, false) });
};

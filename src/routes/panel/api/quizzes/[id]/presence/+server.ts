import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canEdit, quizAccess } from '#lib/server/quizzes.js';
import { presenceLeave, presencePing } from '#lib/server/presence.js';
import { panelDict } from '#lib/i18n/panel.js';

const TAB = /^[A-Za-z0-9_-]{8,40}$/;

async function tabOf(request: Request): Promise<string | null> {
	const body = (await request.json().catch(() => null)) as { tab?: unknown } | null;
	return typeof body?.tab === 'string' && TAB.test(body.tab) ? body.tab : null;
}

/** „Jestem w edytorze” – odpowiedź: kto jeszcze ma otwarty ten quiz i kto ostatnio zapisał. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	const access = quizAccess(locals.user!, params.id);
	if (!access) error(404, panelDict(locals.lang).err.quizNotFound);
	const tab = await tabOf(request);
	if (!tab) error(400, panelDict(locals.lang).err.invalid);
	return json(presencePing(params.id, tab, locals.user!, canEdit(access)));
};

/** Wyjście z edytora (zamknięcie karty, przejście gdzie indziej). */
export const DELETE: RequestHandler = async ({ params, request, locals }) => {
	const tab = await tabOf(request);
	if (tab) presenceLeave(params.id, tab, locals.user!.id);
	return new Response(null, { status: 204 });
};

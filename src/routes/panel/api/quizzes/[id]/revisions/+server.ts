import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canEdit, listRevisions, quizAccess, restoreRevision } from '#lib/server/quizzes.js';
import { noteSave } from '#lib/server/presence.js';
import { errText, panelDict } from '#lib/i18n/panel.js';

/** Historia wersji quizu (dla osób z prawem edycji). */
export const GET: RequestHandler = ({ params, locals }) => {
	if (!canEdit(quizAccess(locals.user!, params.id))) error(403, panelDict(locals.lang).err.noEditRights);
	return json({ revisions: listRevisions(params.id) });
};

/** Przywrócenie wersji: { id } → nowa wersja quizu. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!canEdit(quizAccess(locals.user!, params.id))) error(403, panelDict(locals.lang).err.noEditRights);
	const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
	if (typeof body?.id !== 'string' || body.id.length > 40) error(400, panelDict(locals.lang).err.invalid);
	const res = restoreRevision(locals.user!, params.id, body.id);
	if ('error' in res) return json({ error: errText(locals.lang, res.error) }, { status: res.error === 'noEditRights' ? 403 : 404 });
	noteSave(params.id, locals.user!, res.version);
	return json(res);
};

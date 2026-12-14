import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getTicket } from '#lib/server/support.js';
import { quizAccess } from '#lib/server/quizzes.js';
import { db, schema } from '#lib/server/db/index.js';
import { mediaUrl } from '#lib/server/media.js';
import { panelDict } from '#lib/i18n/panel.js';
import { eq } from 'drizzle-orm';

// Własne zgłoszenie, tylko do odczytu: autorzy i admini, wyłącznie swoje (cudze = 404, jak nieistniejące).
// Bez historii, danych technicznych i adresów – to widzi tylko admin w /panel/support/[id].
// Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
export const load: PageServerLoad = ({ locals, params }) => {
	const user = locals.user;
	if (!user || (user.role !== 'admin' && user.role !== 'author')) error(403, panelDict(locals.lang).err.invalid);
	const t = getTicket(params.id);
	if (!t || t.authorId !== user.id) error(404, panelDict(locals.lang).tickets.notFound);
	// Nazwa quizu tylko wtedy, gdy autor nadal ma do niego dostęp.
	const quiz = t.quizId && quizAccess(user, t.quizId) ? db.select({ id: schema.quizzes.id, title: schema.quizzes.title }).from(schema.quizzes).where(eq(schema.quizzes.id, t.quizId)).get() : null;
	return {
		ticket: {
			id: t.id,
			kind: t.kind,
			title: t.title,
			body: t.body,
			status: t.status,
			reply: t.adminReply,
			onBehalfOfPlayer: t.onBehalfOfPlayer,
			pin: t.pin,
			quiz: quiz ?? null,
			shot: mediaUrl(t.screenshotMediaId),
			createdAt: t.createdAt.getTime()
		}
	};
};

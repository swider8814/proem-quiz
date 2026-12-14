import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { addMessage, getTicket, notifyAdminsAboutMessage, releaseMessageSlot, reserveMessageSlot } from '#lib/server/support.js';
import { quizAccess } from '#lib/server/quizzes.js';
import { db, schema } from '#lib/server/db/index.js';
import { mediaUrl } from '#lib/server/media.js';
import { panelDict } from '#lib/i18n/panel.js';
import { eq } from 'drizzle-orm';

// Własne zgłoszenie, tylko do odczytu: autorzy i admini, wyłącznie swoje (cudze = 404, jak nieistniejące).
// Bez historii, danych technicznych i adresów – to widzi tylko admin w /panel/support/[id].
// Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
/** Własne zgłoszenie albo 404 (cudze wygląda jak nieistniejące). */
function ownTicket(locals: App.Locals, id: string) {
	const user = locals.user;
	if (!user || (user.role !== 'admin' && user.role !== 'author')) error(403, panelDict(locals.lang).err.invalid);
	const t = getTicket(id);
	if (!t || t.authorId !== user.id) error(404, panelDict(locals.lang).tickets.notFound);
	return { user, t };
}

export const load: PageServerLoad = ({ locals, params }) => {
	const { user, t } = ownTicket(locals, params.id);
	// Nazwa quizu tylko wtedy, gdy autor nadal ma do niego dostęp.
	const quiz = t.quizId && quizAccess(user, t.quizId) ? db.select({ id: schema.quizzes.id, title: schema.quizzes.title }).from(schema.quizzes).where(eq(schema.quizzes.id, t.quizId)).get() : null;
	return {
		ticket: {
			id: t.id,
			kind: t.kind,
			title: t.title,
			body: t.body,
			status: t.status,
			// Bez nazwisk adminów – zgłaszający widzi „Administrator”.
			messages: t.messages.map((m) => ({ id: m.id, role: m.role, body: m.body, at: m.createdAt.getTime() })),
			onBehalfOfPlayer: t.onBehalfOfPlayer,
			pin: t.pin,
			quiz: quiz ?? null,
			shot: mediaUrl(t.screenshotMediaId),
			createdAt: t.createdAt.getTime()
		}
	};
};

export const actions: Actions = {
	// Dopisek zgłaszającego: limit rezerwowany synchronicznie przed zapisem; mail do odbiorców z Ustawień.
	message: async ({ request, locals, params, url }) => {
		const { user } = ownTicket(locals, params.id);
		const S = panelDict(locals.lang).support;
		const f = await request.formData().catch(() => null);
		const body = typeof f?.get('body') === 'string' ? (f!.get('body') as string) : '';
		const wait = reserveMessageSlot(user.id);
		if (wait) return fail(429, { error: S.mineRate(Math.max(1, Math.ceil(wait / 60))), body });
		const res = addMessage(params.id, user.id, 'reporter', body);
		if (!res.ok) {
			releaseMessageSlot(user.id);
			if (res.error === 'not_found') error(404, panelDict(locals.lang).tickets.notFound);
			return fail(400, { error: panelDict(locals.lang).tickets.errMsg, body });
		}
		// Wiadomość zapisana niezależnie od maila; o mailu mówimy tylko, gdy naprawdę wyszedł (review Codexa).
		const mailed = await notifyAdminsAboutMessage(params.id, url.origin, body.trim());
		return { sent: mailed > 0 ? `${S.mineSent} ${S.mineNotified}` : S.mineSent };
	}
};

import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { deleteTicket, getTicket, notifyReporter, parseTicketId, updateTicket } from '#lib/server/support.js';
import { db, schema } from '#lib/server/db/index.js';
import { mediaUrl } from '#lib/server/media.js';
import { panelDict } from '#lib/i18n/panel.js';

// Jedno zgłoszenie – tylko admin. Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
const isAdmin = (u: App.Locals['user']) => u?.role === 'admin';
const str = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = ({ locals, params }) => {
	if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
	const t = getTicket(params.id);
	if (!t) error(404, panelDict(locals.lang).tickets.notFound);
	const quiz = t.quizId ? db.select({ id: schema.quizzes.id, title: schema.quizzes.title }).from(schema.quizzes).where(eq(schema.quizzes.id, t.quizId)).get() : undefined;
	const author = t.authorId ? db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, t.authorId)).get() : undefined;
	return {
		ticket: {
			id: t.id,
			kind: t.kind,
			title: t.title,
			body: t.body,
			status: t.status,
			reply: t.adminReply ?? '',
			author: t.authorName,
			authorEmail: author?.email ?? null,
			onBehalfOfPlayer: t.onBehalfOfPlayer,
			pin: t.pin,
			shot: mediaUrl(t.screenshotMediaId),
			quiz: quiz ? { id: quiz.id, title: quiz.title } : null,
			quizGone: !!t.quizId && !quiz,
			tech: t.tech ? Object.entries(t.tech).map(([k, v]) => ({ k, v: v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v) })) : [],
			createdAt: t.createdAt.getTime(),
			history: t.history.map((h) => ({ id: h.id, action: h.action, detail: h.detail, actor: h.actorName, at: h.createdAt.getTime() }))
		}
	};
};

/** Zapis statusu i odpowiedzi; `status` z formularza albo narzucony przyciskiem (zamknij / otwórz ponownie). */
async function save(request: Request, locals: App.Locals, origin: string, id: string, force?: 'closed' | 'in_progress') {
	if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
	const T = panelDict(locals.lang).tickets;
	const f = await request.formData().catch(() => null);
	if (!f) return fail(400, { error: panelDict(locals.lang).err.invalid });
	const reply = str(f.get('reply'));
	const res = updateTicket(id, locals.user!.id, { status: force ?? str(f.get('status')), reply });
	if (!res.ok) {
		if (res.error === 'not_found') error(404, T.notFound);
		return fail(400, { error: res.error === 'reply' ? T.errReply : panelDict(locals.lang).err.invalid, reply });
	}
	const saved = force === 'closed' ? T.closed : force === 'in_progress' ? T.reopened : T.saved;
	// Mail do zgłaszającego tylko przy zaznaczonym polu i tylko wtedy, gdy coś się zmieniło.
	if (f.get('notify') === 'on' && res.changed) {
		const sent = await notifyReporter(id, locals.user!.id, origin);
		return { saved: `${saved} ${sent ? T.notified : T.notifyFailed}` };
	}
	return { saved };
}

export const actions: Actions = {
	save: ({ request, locals, params, url }) => save(request, locals, url.origin, params.id),
	close: ({ request, locals, params, url }) => save(request, locals, url.origin, params.id, 'closed'),
	reopen: ({ request, locals, params, url }) => save(request, locals, url.origin, params.id, 'in_progress'),
	delete: ({ locals, params }) => {
		if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
		if (parseTicketId(params.id) === null || !deleteTicket(params.id)) error(404, panelDict(locals.lang).tickets.notFound);
		redirect(303, '/panel/support');
	}
};

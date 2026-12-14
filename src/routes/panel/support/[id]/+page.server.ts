import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { addMessage, deleteTicket, getTicket, notifyReporter, parseTicketId, updateTicket } from '#lib/server/support.js';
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
			author: t.authorName,
			authorEmail: author?.email ?? null,
			onBehalfOfPlayer: t.onBehalfOfPlayer,
			pin: t.pin,
			shot: mediaUrl(t.screenshotMediaId),
			quiz: quiz ? { id: quiz.id, title: quiz.title } : null,
			quizGone: !!t.quizId && !quiz,
			tech: t.tech ? Object.entries(t.tech).map(([k, v]) => ({ k, v: v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v) })) : [],
			createdAt: t.createdAt.getTime(),
			history: t.history.map((h) => ({ id: h.id, action: h.action, detail: h.detail, actor: h.actorName, at: h.createdAt.getTime() })),
			messages: t.messages.map((m) => ({ id: m.id, role: m.role, body: m.body, author: m.authorName, at: m.createdAt.getTime() }))
		}
	};
};

/** Zmiana statusu: z listy albo narzucona przyciskiem (zamknij / otwórz ponownie). Bez maila. */
async function setStatus(request: Request, locals: App.Locals, id: string, force?: 'closed' | 'in_progress') {
	if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
	const T = panelDict(locals.lang).tickets;
	const f = await request.formData().catch(() => null);
	if (!f) return fail(400, { error: panelDict(locals.lang).err.invalid });
	const res = updateTicket(id, locals.user!.id, { status: force ?? str(f.get('status')) });
	if (!res.ok) {
		if (res.error === 'not_found') error(404, T.notFound);
		return fail(400, { error: panelDict(locals.lang).err.invalid });
	}
	return { saved: force === 'closed' ? T.closed : force === 'in_progress' ? T.reopened : T.saved };
}

/** Wiadomość admina w rozmowie; „Wyślij i zamknij” (then=close) zamyka po wysłaniu. Mail tylko przy zaznaczonym polu. */
async function message(request: Request, locals: App.Locals, origin: string, id: string) {
	if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
	const T = panelDict(locals.lang).tickets;
	const f = await request.formData().catch(() => null);
	if (!f) return fail(400, { error: panelDict(locals.lang).err.invalid });
	const body = str(f.get('body'));
	const res = addMessage(id, locals.user!.id, 'admin', body);
	if (!res.ok) {
		if (res.error === 'not_found') error(404, T.notFound);
		return fail(400, { error: T.errMsg, body });
	}
	const close = f.get('then') === 'close';
	if (close) updateTicket(id, locals.user!.id, { status: 'closed' });
	let saved = close ? `${T.sent} ${T.closed}` : T.sent;
	if (f.get('notify') === 'on') saved += ` ${(await notifyReporter(id, locals.user!.id, origin, body.trim(), close)) ? T.notified : T.notifyFailed}`;
	return { saved, sentMessage: true };
}

export const actions: Actions = {
	message: ({ request, locals, params, url }) => message(request, locals, url.origin, params.id),
	save: ({ request, locals, params }) => setStatus(request, locals, params.id),
	close: ({ request, locals, params }) => setStatus(request, locals, params.id, 'closed'),
	reopen: ({ request, locals, params }) => setStatus(request, locals, params.id, 'in_progress'),
	delete: ({ locals, params }) => {
		if (!isAdmin(locals.user)) error(403, panelDict(locals.lang).err.invalid);
		if (parseTicketId(params.id) === null || !deleteTicket(params.id)) error(404, panelDict(locals.lang).tickets.notFound);
		redirect(303, '/panel/support');
	}
};

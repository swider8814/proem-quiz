import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { listQuizzes, quizAccess } from '#lib/server/quizzes.js';
import { SUPPORT_LIMITS, SUPPORT_SHOT, createTicket, listTickets, notifyAdminsAboutTicket, releaseTicketSlot, reserveTicketSlot, sanitizeTech } from '#lib/server/support.js';
import { UPLOAD_LIMIT, consume } from '#lib/server/auth/rate-limit.js';
import { SUPPORT_KINDS } from '#lib/server/db/schema.js';
import { panelDict } from '#lib/i18n/panel.js';
import { appVersion } from '#lib/server/version.js';
import { MediaError, deleteMedia, saveUpload, sniff } from '#lib/server/media.js';

// „Zgłoś problem”: autorzy i admini. Logowanie i 2FA sprawdza hooks.server.ts (po event.route.id, jak cały /panel).
const allowed = (u: App.Locals['user']) => u?.role === 'admin' || u?.role === 'author';

type Field = 'kind' | 'title' | 'body' | 'pin' | 'quiz' | 'screenshot';
type Errors = Partial<Record<Field, string>>;

// Zrzut ekranu idzie przez ffmpeg: jedno przetwarzanie naraz na osobę (jak w /panel/api/media).
const shotInFlight = new Set<string>();
// Cały formularz: plik + tekst (opis 5000 znaków, dane techniczne 8000) + narzut multipart.
const MAX_BODY = SUPPORT_SHOT.maxBytes + 256 * 1024;

/** Wartość pola formularza: tylko napis (plik albo brak pola = pusty napis), bez String(). */
const str = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

/** „Moje zgłoszenia”: tylko zgłoszenia tej osoby i tylko to, co ją dotyczy (bez historii adminów). */
function myTickets(userId: string) {
	return listTickets({ authorId: userId }).items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, status: i.status, last: i.lastMessage ? { role: i.lastMessage.role, body: i.lastMessage.body } : null, createdAt: i.createdAt.getTime() }));
}

export const load: PageServerLoad = ({ locals }) => {
	if (!allowed(locals.user)) error(403, panelDict(locals.lang).err.invalid);
	return { quizzes: listQuizzes(locals.user!).map((q) => ({ id: q.id, title: q.title })), mine: myTickets(locals.user!.id) };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		const user = locals.user;
		if (!user || !allowed(user)) error(403, panelDict(locals.lang).err.invalid);
		const S = panelDict(locals.lang).support;
		const len = Number(request.headers.get('content-length'));
		if (Number.isFinite(len) && len > MAX_BODY) return fail(413, { errors: { screenshot: S.errShotSize } as Errors, formError: S.fix, values: null });
		const f = await request.formData().catch(() => null);
		if (!f) return fail(400, { errors: {} as Errors, formError: panelDict(locals.lang).err.invalid, values: null });

		const values = {
			kind: str(f.get('kind')),
			title: str(f.get('title')),
			body: str(f.get('body')),
			pin: str(f.get('pin')),
			quiz: str(f.get('quiz')),
			forPlayer: f.get('forPlayer') === 'on'
		};

		// Wszystkie błędy naraz, każdy pod swoim polem. Ostateczną walidację robi i tak createTicket.
		const errors: Errors = {};
		if (!(SUPPORT_KINDS as readonly string[]).includes(values.kind)) errors.kind = S.errKind;
		const title = values.title.trim();
		if (!title || title.length > SUPPORT_LIMITS.title) errors.title = S.errTitle;
		const body = values.body.replace(/\r\n?/g, '\n').trim(); // przeglądarka wysyła nowe linie jako CRLF
		if (!body || body.length > SUPPORT_LIMITS.body) errors.body = S.errBody;
		if (values.pin.trim() && !/^\d{6}$/.test(values.pin.trim())) errors.pin = S.errPin;
		// Quiz tylko spośród tych, do których zgłaszający ma dostęp.
		if (values.quiz && (values.quiz.length > 64 || !quizAccess(user, values.quiz))) errors.quiz = S.errQuiz;
		// Zrzut ekranu (opcjonalny): typ po zawartości pliku, nie po nazwie ani nagłówku przeglądarki.
		const shotFile = f.get('screenshot');
		let shot: Uint8Array | null = null;
		if (shotFile instanceof File && shotFile.size > 0) {
			if (shotFile.size > SUPPORT_SHOT.maxBytes) errors.screenshot = S.errShotSize;
			else {
				shot = new Uint8Array(await shotFile.arrayBuffer());
				const type = sniff(shot);
				if (!type || !SUPPORT_SHOT.types.includes(type.ext)) errors.screenshot = S.errShotType;
			}
		}
		if (Object.keys(errors).length) return fail(400, { errors, formError: S.fix, values });

		// Dane techniczne z przeglądarki (niezaufane, przycina sanitizeTech); język i wersję dopisuje serwer.
		let raw: unknown = null;
		const techStr = str(f.get('tech'));
		if (techStr && techStr.length <= 8000) {
			try {
				raw = JSON.parse(techStr);
			} catch {
				raw = null;
			}
		}
		const client = sanitizeTech(raw) ?? {};
		delete client.lang;
		delete client.version;
		const tech = { lang: locals.lang, version: appVersion().label, ...client };

		// Ze zrzutem: limit zgłoszeń rezerwujemy PRZED konwersją pliku (synchronicznie), żeby po wyczerpaniu
		// limitu nikt nie zajmował kolejki ffmpeg; do tego limit uploadów i jedno przetwarzanie naraz na osobę.
		let screenshotMediaId: string | undefined;
		const reserved = !!shot;
		if (shot) {
			const T = panelDict(locals.lang).err;
			const wait = reserveTicketSlot(user.id);
			if (wait) return fail(429, { errors: {} as Errors, formError: S.errRate(Math.max(1, Math.ceil(wait / 60))), values });
			const busy = shotInFlight.has(user.id) ? T.waitUpload : consume(`upload:${user.id}`, UPLOAD_LIMIT.max, UPLOAD_LIMIT.windowMs) ? T.tooManyUploads : null;
			if (busy) {
				releaseTicketSlot(user.id);
				return fail(429, { errors: { screenshot: busy } as Errors, formError: S.fix, values });
			}
			shotInFlight.add(user.id);
			try {
				screenshotMediaId = (await saveUpload(user.id, (shotFile as File).name || 'zrzut', shot)).id;
			} catch (e) {
				releaseTicketSlot(user.id);
				if (!(e instanceof MediaError)) throw e;
				return fail(e.status === 503 ? 503 : 400, { errors: { screenshot: e.status === 503 ? T[e.key] : S.errShotType } as Errors, formError: S.fix, values });
			} finally {
				shotInFlight.delete(user.id);
			}
		}

		let res: ReturnType<typeof createTicket>;
		try {
			res = createTicket(user.id, {
				kind: values.kind,
				title: values.title,
				body: body,
				onBehalfOfPlayer: values.forPlayer,
				pin: values.pin,
				quizId: values.quiz || undefined,
				tech,
				screenshotMediaId
			}, { reserved });
		} catch (e) {
			if (reserved) releaseTicketSlot(user.id);
			if (screenshotMediaId) await deleteMedia(screenshotMediaId);
			throw e;
		}
		if (!res.ok) {
			if (reserved) releaseTicketSlot(user.id);
			if (screenshotMediaId) await deleteMedia(screenshotMediaId); // zgłoszenie nie powstało – plik zbędny
			if (res.error === 'rate') return fail(429, { errors: {} as Errors, formError: S.errRate(Math.max(1, Math.ceil(res.retryAfter / 60))), values });
			const field: Record<string, Field> = { kind: 'kind', title: 'title', body: 'body', pin: 'pin', quiz: 'quiz', screenshot: 'screenshot' };
			const msg: Record<Field, string> = { kind: S.errKind, title: S.errTitle, body: S.errBody, pin: S.errPin, quiz: S.errQuiz, screenshot: S.errShotType };
			const key = field[res.error];
			return fail(400, { errors: (key ? { [key]: msg[key] } : {}) as Errors, formError: key ? S.fix : panelDict(locals.lang).err.invalid, values });
		}

		// Mail do adminów w tle: nie opóźnia odpowiedzi, a błąd wysyłki nie cofa zgłoszenia (funkcja nie rzuca).
		void notifyAdminsAboutTicket(res.id, url.origin);
		return { sent: res.id };
	}
};

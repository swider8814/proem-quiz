// Zgłoszenia do admina (błąd, pomysł, pytanie): zapis, lista z licznikami, zmiana statusu i odpowiedzi, historia.
// Tu baza, walidacja i mail do adminów o nowym zgłoszeniu. Formularz: src/routes/panel/support/new.
// Wszystkie dane wejściowe traktujemy jak niezaufane: sprawdzamy typ, długość i dozwolone wartości, bez String().
import { and, asc, count, desc, eq, getTableColumns, inArray, isNotNull, sql } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { consume, refund } from './auth/rate-limit.js';
import { deleteMedia } from './media.js';
import { SUPPORT_KINDS, SUPPORT_STATUSES, type SupportKind, type SupportMessageRole, type SupportStatus, type SupportTech } from './db/schema.js';

export const SUPPORT_LIMITS = {
	title: 120,
	body: 5000,
	reply: 5000,
	recipient: 254,
	techKeys: 20,
	techValue: 300
} as const;

/** 10 zgłoszeń na godzinę na użytkownika. */
/** Zrzut ekranu: jeden plik, PNG/JPG/WebP (rozpoznane po zawartości), do 5 MB. */
export const SUPPORT_SHOT = { maxBytes: 5 * 1024 * 1024, types: ['png', 'jpg', 'webp'] as readonly string[] } as const;

export const SUPPORT_RATE = { max: 10, windowMs: 60 * 60 * 1000 } as const;
/** Wiadomości zgłaszającego w rozmowie: osobny, luźniejszy limit na osobę. */
export const SUPPORT_MESSAGE_RATE = { max: 30, windowMs: 60 * 60 * 1000 } as const;
const rateKey = (userId: string) => `support:${userId}`;

const t = schema.supportTickets;
const ev = schema.supportTicketEvents;
const msg = schema.supportMessages;

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
	const proto = Object.getPrototypeOf(v);
	return proto === Object.prototype || proto === null;
};

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
	typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null;

/**
 * Tekst od użytkownika: tylko string, bez znaków sterujących, przycięte spacje, 1..max znaków.
 * Tytuł (multiline = false) ma jedną linię; w opisie zostają nowe linie i tabulatory.
 */
function cleanText(v: unknown, max: number, multiline: boolean): string | null {
	if (typeof v !== 'string' || v.length > max * 2 + 100) return null; // bez obróbki megabajtowych napisów
	let s = v.replace(/\r\n?/g, '\n');
	s = multiline ? s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '') : s.replace(/[\u0000-\u001F\u007F\s]+/g, ' ');
	s = s.trim();
	return s && s.length <= max ? s : null;
}

/** Brak wartości w polu opcjonalnym: undefined, null albo pusty napis. */
const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Numer zgłoszenia z adresu albo formularza: dodatnia liczba całkowita. */
export function parseTicketId(v: unknown): number | null {
	if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
	if (typeof v === 'string' && /^[1-9]\d{0,14}$/.test(v)) return Number(v);
	return null;
}

/**
 * Dane techniczne (przeglądarka, strona, wersja…): płaski obiekt, najwyżej 20 kluczy o prostych nazwach,
 * wartości tylko string (przycięty do 300 znaków), skończona liczba, boolean albo null. Reszta jest pomijana.
 */
export function sanitizeTech(v: unknown): SupportTech | null {
	if (!isPlainObject(v)) return null;
	const out: SupportTech = {};
	let n = 0;
	for (const key of Object.keys(v)) {
		if (n >= SUPPORT_LIMITS.techKeys) break;
		if (!/^[A-Za-z][A-Za-z0-9_.-]{0,39}$/.test(key)) continue;
		const val = v[key];
		if (typeof val === 'string') out[key] = val.replace(/[\u0000-\u001F\u007F]+/g, ' ').slice(0, SUPPORT_LIMITS.techValue);
		else if (typeof val === 'number' && Number.isFinite(val)) out[key] = val;
		else if (typeof val === 'boolean' || val === null) out[key] = val;
		else continue;
		n++;
	}
	return n ? out : null;
}

export type NewTicketInput = {
	kind?: unknown;
	title?: unknown;
	body?: unknown;
	onBehalfOfPlayer?: unknown;
	pin?: unknown;
	quizId?: unknown;
	tech?: unknown;
	/** Id obrazka zapisanego przez saveUpload; musi należeć do zgłaszającego. */
	screenshotMediaId?: unknown;
};

export type TicketError = 'author' | 'kind' | 'title' | 'body' | 'onBehalfOfPlayer' | 'pin' | 'quiz' | 'screenshot';
export type CreateTicketResult =
	| { ok: true; id: number }
	| { ok: false; error: TicketError }
	| { ok: false; error: 'rate'; retryAfter: number };

/**
 * Nowe zgłoszenie. Najpierw walidacja (błędne dane nie zużywają limitu), potem synchroniczna rezerwacja
 * limitu 10/h, potem zapis. Całość jest synchroniczna – równoległe żądania nie przekroczą limitu.
 */
/**
 * Rezerwacja miejsca w limicie zgłoszeń przed kosztowną pracą (np. konwersją zrzutu ekranu).
 * Zwraca 0 (zarezerwowano) albo liczbę sekund do odczekania. Zwrot rezerwacji: releaseTicketSlot.
 */
export function reserveTicketSlot(authorId: string): number {
	return consume(rateKey(authorId), SUPPORT_RATE.max, SUPPORT_RATE.windowMs);
}
export function releaseTicketSlot(authorId: string) {
	refund(rateKey(authorId));
}

/** opts.reserved: limit zarezerwował już wywołujący (reserveTicketSlot) i on go zwraca, gdy zapis się nie uda. */
export function createTicket(authorId: string, input: NewTicketInput, opts: { reserved?: boolean } = {}): CreateTicketResult {
	if (typeof authorId !== 'string' || !authorId) return { ok: false, error: 'author' };
	const i: Record<string, unknown> = isPlainObject(input) ? input : {};

	const kind = oneOf<SupportKind>(SUPPORT_KINDS, i.kind);
	if (!kind) return { ok: false, error: 'kind' };
	const title = cleanText(i.title, SUPPORT_LIMITS.title, false);
	if (!title) return { ok: false, error: 'title' };
	const body = cleanText(i.body, SUPPORT_LIMITS.body, true);
	if (!body) return { ok: false, error: 'body' };

	if (i.onBehalfOfPlayer !== undefined && typeof i.onBehalfOfPlayer !== 'boolean') return { ok: false, error: 'onBehalfOfPlayer' };
	const onBehalfOfPlayer = i.onBehalfOfPlayer === true;

	let pin: string | null = null;
	if (!isBlank(i.pin)) {
		if (typeof i.pin !== 'string' || !/^\d{6}$/.test(i.pin.trim())) return { ok: false, error: 'pin' };
		pin = i.pin.trim();
	}

	let quizId: string | null = null;
	if (!isBlank(i.quizId)) {
		if (typeof i.quizId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(i.quizId)) return { ok: false, error: 'quiz' };
		const quiz = db.select({ id: schema.quizzes.id }).from(schema.quizzes).where(eq(schema.quizzes.id, i.quizId)).get();
		if (!quiz) return { ok: false, error: 'quiz' };
		quizId = quiz.id;
	}

	const tech = sanitizeTech(i.tech);

	let screenshotMediaId: string | null = null;
	if (!isBlank(i.screenshotMediaId)) {
		if (typeof i.screenshotMediaId !== 'string') return { ok: false, error: 'screenshot' };
		const m = db.select().from(schema.media).where(eq(schema.media.id, i.screenshotMediaId)).get();
		if (!m || m.kind !== 'image' || m.ownerId !== authorId) return { ok: false, error: 'screenshot' };
		screenshotMediaId = m.id;
	}

	// Rezerwacja limitu – synchronicznie, przed zapisem i przed każdą operacją asynchroniczną (np. e-mailem).
	const key = rateKey(authorId);
	const wait = opts.reserved ? 0 : consume(key, SUPPORT_RATE.max, SUPPORT_RATE.windowMs);
	if (wait) return { ok: false, error: 'rate', retryAfter: wait };

	try {
		const id = db.transaction((tx) => {
			const row = tx
				.insert(t)
				.values({ authorId, kind, title, body, onBehalfOfPlayer, pin, quizId, tech, screenshotMediaId })
				.returning({ id: t.id })
				.get();
			tx.insert(ev).values({ ticketId: row.id, actorId: authorId, action: 'created' }).run();
			return row.id;
		});
		return { ok: true, id };
	} catch (e) {
		if (!opts.reserved) refund(key); // nieudany zapis nie zużywa limitu
		throw e;
	}
}

export type TicketCounts = Record<SupportStatus | 'all', number>;

/**
 * Lista zgłoszeń (najnowsze na górze) z licznikami statusów. Nieznany filtr statusu = wszystkie.
 * authorId zawęża listę i liczniki do zgłoszeń jednej osoby. authorName = null: konto usunięte.
 */
export function listTickets(opts: { status?: unknown; authorId?: string } = {}) {
	const status = oneOf<SupportStatus>(SUPPORT_STATUSES, opts.status);
	const byAuthor = opts.authorId !== undefined ? eq(t.authorId, opts.authorId) : undefined;
	const items = db
		.select({
			id: t.id,
			kind: t.kind,
			title: t.title,
			status: t.status,
			authorId: t.authorId,
			authorName: schema.users.name,
			onBehalfOfPlayer: t.onBehalfOfPlayer,
			pin: t.pin,
			quizId: t.quizId,
			screenshotMediaId: t.screenshotMediaId,
			createdAt: t.createdAt,
			updatedAt: t.updatedAt,
			adminReply: t.adminReply,
			closedAt: t.closedAt
		})
		.from(t)
		.leftJoin(schema.users, eq(schema.users.id, t.authorId))
		.where(and(byAuthor, status ? eq(t.status, status) : undefined))
		.orderBy(desc(t.id))
		.all();
	// Ostatnia wiadomość w każdej rozmowie (kto napisał ostatni i co) – lista admina i „Moje zgłoszenia”.
	const last = new Map<number, { role: SupportMessageRole; body: string; at: Date }>();
	if (items.length) {
		const latest = db
			.select({ ticketId: msg.ticketId, id: sql<number>`max(${msg.id})` })
			.from(msg)
			.where(inArray(msg.ticketId, items.map((i) => i.id)))
			.groupBy(msg.ticketId)
			.all();
		if (latest.length)
			for (const m of db.select({ ticketId: msg.ticketId, role: msg.role, body: msg.body, at: msg.createdAt }).from(msg).where(inArray(msg.id, latest.map((l) => l.id))).all())
				last.set(m.ticketId, { role: m.role, body: m.body, at: m.at });
	}
	const withLast = items.map((i) => ({ ...i, lastMessage: last.get(i.id) ?? null }));
	const counts: TicketCounts = { all: 0, new: 0, in_progress: 0, closed: 0 };
	for (const r of db.select({ status: t.status, n: count() }).from(t).where(byAuthor).groupBy(t.status).all()) {
		counts[r.status] = r.n;
		counts.all += r.n;
	}
	return { items: withLast, counts };
}

/** Jedno zgłoszenie z historią (od najstarszego wpisu). null = brak albo błędny numer. */
export function getTicket(idRaw: unknown) {
	const id = parseTicketId(idRaw);
	if (id === null) return null;
	const ticket = db
		.select({ ...getTableColumns(t), authorName: schema.users.name })
		.from(t)
		.leftJoin(schema.users, eq(schema.users.id, t.authorId))
		.where(eq(t.id, id))
		.get();
	if (!ticket) return null;
	const history = db
		.select({ id: ev.id, action: ev.action, detail: ev.detail, actorId: ev.actorId, actorName: schema.users.name, createdAt: ev.createdAt })
		.from(ev)
		.leftJoin(schema.users, eq(schema.users.id, ev.actorId))
		.where(eq(ev.ticketId, id))
		.orderBy(asc(ev.id))
		.all();
	return { ...ticket, history, messages: listMessages(id) };
}

export type UpdateTicketResult = { ok: true; changed: boolean } | { ok: false; error: 'not_found' | 'status' | 'reply' | 'empty' };

/**
 * Zmiana statusu i/lub odpowiedzi admina. Każda zmiana trafia do historii. Zamknięcie ustawia closedAt,
 * ponowne otwarcie je czyści. Pusta odpowiedź (null albo same spacje) usuwa odpowiedź.
 */
export function updateTicket(idRaw: unknown, actorId: string | null, patch: { status?: unknown; reply?: unknown }): UpdateTicketResult {
	const id = parseTicketId(idRaw);
	if (id === null) return { ok: false, error: 'not_found' };
	const p: Record<string, unknown> = isPlainObject(patch) ? patch : {};

	let status: SupportStatus | undefined;
	if (p.status !== undefined) {
		const s = oneOf<SupportStatus>(SUPPORT_STATUSES, p.status);
		if (!s) return { ok: false, error: 'status' };
		status = s;
	}
	let reply: string | null | undefined;
	if (p.reply !== undefined) {
		if (isBlank(p.reply)) reply = null;
		else {
			const r = cleanText(p.reply, SUPPORT_LIMITS.reply, true);
			if (!r) return { ok: false, error: 'reply' };
			reply = r;
		}
	}
	if (status === undefined && reply === undefined) return { ok: false, error: 'empty' };

	return db.transaction((tx): UpdateTicketResult => {
		const cur = tx.select({ status: t.status, adminReply: t.adminReply }).from(t).where(eq(t.id, id)).get();
		if (!cur) return { ok: false, error: 'not_found' };
		const now = new Date();
		const set: Partial<typeof t.$inferInsert> = {};
		if (status !== undefined && status !== cur.status) {
			set.status = status;
			set.closedAt = status === 'closed' ? now : null;
			tx.insert(ev).values({ ticketId: id, actorId, action: 'status', detail: status }).run();
		}
		if (reply !== undefined && reply !== cur.adminReply) {
			set.adminReply = reply;
			tx.insert(ev).values({ ticketId: id, actorId, action: 'reply' }).run();
		}
		if (!Object.keys(set).length) return { ok: true, changed: false };
		tx.update(t).set({ ...set, updatedAt: now }).where(eq(t.id, id)).run();
		return { ok: true, changed: true };
	});
}

/** Rozmowa w zgłoszeniu, od najstarszej wiadomości. authorName = null: konto usunięte. */
export function listMessages(ticketId: number) {
	return db
		.select({ id: msg.id, role: msg.role, body: msg.body, authorId: msg.authorId, authorName: schema.users.name, createdAt: msg.createdAt })
		.from(msg)
		.leftJoin(schema.users, eq(schema.users.id, msg.authorId))
		.where(eq(msg.ticketId, ticketId))
		.orderBy(asc(msg.id))
		.all();
}

export type AddMessageResult = { ok: true; id: number; status: SupportStatus } | { ok: false; error: 'not_found' | 'body' };

/**
 * Nowa wiadomość w rozmowie. Statusy jak w typowych systemach zgłoszeń: pierwsza wiadomość admina przy „Nowe”
 * → „W toku”; wiadomość zgłaszającego przy „Zamknięte” → „W toku” (zgłoszenie wraca). Zamknięcie zawsze ręczne.
 * Zmiana statusu trafia do historii (actorId: autor wiadomości). Dostęp sprawdza wywołujący.
 */
export function addMessage(idRaw: unknown, authorId: string | null, role: SupportMessageRole, bodyRaw: unknown): AddMessageResult {
	const id = parseTicketId(idRaw);
	if (id === null) return { ok: false, error: 'not_found' };
	const body = cleanText(bodyRaw, SUPPORT_LIMITS.reply, true);
	if (!body) return { ok: false, error: 'body' };
	return db.transaction((tx): AddMessageResult => {
		const cur = tx.select({ status: t.status }).from(t).where(eq(t.id, id)).get();
		if (!cur) return { ok: false, error: 'not_found' };
		const now = new Date();
		const m = tx.insert(msg).values({ ticketId: id, authorId, role, body, createdAt: now }).returning({ id: msg.id }).get();
		const next: SupportStatus | null = role === 'admin' && cur.status === 'new' ? 'in_progress' : role === 'reporter' && cur.status === 'closed' ? 'in_progress' : null;
		if (next) {
			tx.update(t).set({ status: next, closedAt: null, updatedAt: now }).where(eq(t.id, id)).run();
			tx.insert(ev).values({ ticketId: id, actorId: authorId, action: 'status', detail: next }).run();
		} else tx.update(t).set({ updatedAt: now }).where(eq(t.id, id)).run();
		return { ok: true, id: m.id, status: next ?? cur.status };
	});
}

/** Wpis w historii „wysłano e-mail do …”. false = brak zgłoszenia albo błędny adres. */
export function logTicketMail(idRaw: unknown, actorId: string | null, recipient: unknown): boolean {
	const id = parseTicketId(idRaw);
	if (id === null || typeof recipient !== 'string') return false;
	const to = recipient.trim();
	if (!to || to.length > SUPPORT_LIMITS.recipient || /[\u0000-\u001F\u007F\s]/.test(to) || !/^[^@]+@[^@]+$/.test(to)) return false;
	const exists = db.select({ id: t.id }).from(t).where(eq(t.id, id)).get();
	if (!exists) return false;
	db.insert(ev).values({ ticketId: id, actorId, action: 'mail', detail: to }).run();
	return true;
}

/** Aktywni admini: zaproszenie przyjęte (jest hasło), konto niezablokowane. */
export function activeAdmins() {
	const u = schema.users;
	return db
		.select({ id: u.id, email: u.email, name: u.name, locale: u.locale, supportMail: u.supportMail })
		.from(u)
		.where(and(eq(u.role, 'admin'), eq(u.disabled, false), isNotNull(u.passwordHash)))
		.orderBy(asc(u.email))
		.all();
}

/**
 * Odbiorcy maili o nowym zgłoszeniu: aktywni admini wybrani w Ustawieniach, a gdy nikt (aktywny) nie jest
 * wybrany – wszyscy aktywni admini. Zablokowany albo zdegradowany admin wypada z listy sam (activeAdmins).
 */
export function ticketRecipients() {
	const all = activeAdmins();
	const chosen = all.filter((a) => a.supportMail);
	return chosen.length ? chosen : all;
}

/** Zapis wyboru odbiorców: zaznaczeni są tylko podani aktywni admini (inne id są pomijane). Zwraca liczbę zaznaczonych. */
export function setTicketRecipients(ids: unknown): number | null {
	if (!Array.isArray(ids) || ids.length > 500 || !ids.every((v) => typeof v === 'string' && v.length <= 64)) return null;
	const wanted = new Set(ids as string[]);
	const pick = activeAdmins().filter((a) => wanted.has(a.id)).map((a) => a.id);
	db.transaction((tx) => {
		tx.update(schema.users).set({ supportMail: false }).where(eq(schema.users.supportMail, true)).run();
		if (pick.length) tx.update(schema.users).set({ supportMail: true }).where(inArray(schema.users.id, pick)).run();
	});
	return pick.length;
}

/**
 * Mail o nowym zgłoszeniu do odbiorców z Ustawień (ticketRecipients), każdy w języku swojego panelu.
 * Udana wysyłka = wpis „mail” w historii. Nie rzuca: błąd wysyłki ani zapisu historii nie cofa zgłoszenia.
 * Zwraca liczbę wysłanych maili.
 */
export async function notifyAdminsAboutTicket(idRaw: unknown, origin?: string): Promise<number> {
	let sent = 0;
	try {
		// Import na żądanie: zapis i walidacja zgłoszeń (i ich testy) nie ładują modułu maili ani słowników panelu.
		const { newTicketMail, sendMail } = await import('./mail.js');
		const ticket = getTicket(idRaw);
		if (!ticket) return 0;
		const quiz = ticket.quizId
			? db.select({ title: schema.quizzes.title }).from(schema.quizzes).where(eq(schema.quizzes.id, ticket.quizId)).get()
			: undefined;
		const author = ticket.authorId
			? db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, ticket.authorId)).get()
			: undefined;
		const info = {
			id: ticket.id,
			kind: ticket.kind,
			title: ticket.title,
			body: ticket.body,
			from: author ? fromLabel(ticket.authorName, author.email) : '—',
			pin: ticket.pin,
			quiz: quiz?.title ?? null,
			onBehalfOfPlayer: ticket.onBehalfOfPlayer,
			hasShot: !!ticket.screenshotMediaId,
			url: origin ? `${origin}/panel/support/${ticket.id}` : undefined
		};
		for (const admin of ticketRecipients()) {
			try {
				if (await sendMail(newTicketMail(admin.email, info, admin.locale))) {
					sent++;
					logTicketMail(ticket.id, ticket.authorId, admin.email);
				}
			} catch (e) {
				console.error('[zgłoszenia] mail do admina nie poszedł', (e as Error).message);
			}
		}
	} catch (e) {
		console.error('[zgłoszenia] powiadomienie adminów nie powiodło się', (e as Error).message);
	}
	return sent;
}

/** Liczba nowych zgłoszeń (licznik przy pozycji w menu admina). */
export function countNewTickets(): number {
	return db.select({ n: count() }).from(t).where(eq(t.status, 'new')).get()?.n ?? 0;
}

/** Usuwa zgłoszenie razem z historią (ON DELETE CASCADE) i zrzutem ekranu. */
export function deleteTicket(idRaw: unknown): boolean {
	const id = parseTicketId(idRaw);
	if (id === null) return false;
	const row = db.delete(t).where(eq(t.id, id)).returning({ shot: t.screenshotMediaId }).get();
	if (!row) return false;
	// Wiersz media znika od razu (synchronicznie, przed pierwszym await), plik – chwilę później.
	if (row.shot) void deleteMedia(row.shot).catch(() => {});
	return true;
}

/**
 * Mail do zgłaszającego o zmianie w jego zgłoszeniu (status, odpowiedź), w języku jego panelu.
 * Nie dostaje go konto zablokowane, usunięte ani z nieprzyjętym zaproszeniem. Udana wysyłka = wpis „mail”
 * w historii (actorId: admin, który zmienił zgłoszenie). Nie rzuca. Zwraca true, gdy mail wyszedł.
 */
/** „Marta Nowak (marta@…)” – nadawca w mailach do adminów. */
const fromLabel = (name: string | null | undefined, email: string) => (name?.trim() ? `${name.trim()} (${email})` : email);

export async function notifyReporter(idRaw: unknown, actorId: string | null, origin: string, message: string, closedNow = false): Promise<boolean> {
	try {
		const ticket = getTicket(idRaw);
		if (!ticket?.authorId) return false;
		const u = schema.users;
		const author = db
			.select({ email: u.email, locale: u.locale })
			.from(u)
			.where(and(eq(u.id, ticket.authorId), eq(u.disabled, false), isNotNull(u.passwordHash)))
			.get();
		if (!author) return false;
		const { sendMail, ticketReplyMail } = await import('./mail.js');
		const url = `${origin}/panel/support/mine/${ticket.id}`;
		const ok = await sendMail(ticketReplyMail(author.email, { id: ticket.id, title: ticket.title, status: ticket.status, reply: message, closedNow }, url, author.locale));
		if (ok) logTicketMail(ticket.id, actorId, author.email);
		return ok;
	} catch (e) {
		console.error('[zgłoszenia] mail do zgłaszającego nie poszedł', (e as Error).message);
		return false;
	}
}

/**
 * Wiadomość zgłaszającego – mail do odbiorców z Ustawień (ticketRecipients), każdy w języku swojego panelu.
 * Udana wysyłka = wpis „mail” w historii (actorId: zgłaszający). Nie rzuca. Zwraca liczbę wysłanych maili.
 */
export async function notifyAdminsAboutMessage(idRaw: unknown, origin: string, message: string): Promise<number> {
	let sent = 0;
	try {
		const ticket = getTicket(idRaw);
		if (!ticket) return 0;
		const { sendMail, ticketMessageMail } = await import('./mail.js');
		const author = ticket.authorId ? db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, ticket.authorId)).get() : undefined;
		const from = author ? fromLabel(ticket.authorName, author.email) : '—';
		const url = `${origin}/panel/support/${ticket.id}`;
		for (const admin of ticketRecipients()) {
			try {
				if (await sendMail(ticketMessageMail(admin.email, { id: ticket.id, title: ticket.title, from, body: message }, url, admin.locale))) {
					sent++;
					logTicketMail(ticket.id, ticket.authorId, admin.email);
				}
			} catch (e) {
				console.error('[zgłoszenia] mail do admina nie poszedł', (e as Error).message);
			}
		}
	} catch (e) {
		console.error('[zgłoszenia] powiadomienie o wiadomości nie powiodło się', (e as Error).message);
	}
	return sent;
}

/** Limit wiadomości zgłaszającego (synchronicznie, przed zapisem). 0 = można, inaczej sekundy do odczekania. */
export function reserveMessageSlot(userId: string): number {
	return consume(`support-msg:${userId}`, SUPPORT_MESSAGE_RATE.max, SUPPORT_MESSAGE_RATE.windowMs);
}
export function releaseMessageSlot(userId: string) {
	refund(`support-msg:${userId}`);
}

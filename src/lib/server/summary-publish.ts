// Publikacja podsumowania roku (#296): data w Ustawieniach, migawka liczb, maile do aktywnych autorów.
// Data: app_settings 'summary_date_<rok>' ('RRRR-MM-DD'). W tym dniu o 10:00 (Europe/Warsaw) zadanie w procesie
// serwera (hooks.server.ts) zapisuje migawkę (summary_snapshots) i kolejkę maili (summary_mails), potem wysyła maile.
// Opublikowany rok czyta wyłącznie migawkę – usunięcie quizu, konta albo zmiana kodu liczenia go nie zmienia.
// Przełącznik „Udostępnij autorom” (#302): app_settings 'summary_share_<rok>' = '1'. Domyślnie wyłączony – bez niego
// nie ma publikacji ani maili, a po publikacji autorzy nie widzą podsumowania (admin widzi zawsze).
import { and, eq, isNull, like, lt, or, sql } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { SUMMARY_TZ, activeUsers, authorSummary, isSummaryYear, warsawDay, warsawYear, yearSummary, type YearSummary } from './summary.js';
import { sendMail, summaryMail } from './mail.js';
import { editionFor } from '#lib/stories/editions/index.js';

/** Wersja kodu liczenia zapisywana w migawce. Zmiana sposobu liczenia = +1 (stare migawki zostają, jak były). */
export const SUMMARY_DATA_VERSION = 1;
export const SUMMARY_PUBLISH_TIME = '10:00';

const KEY_PREFIX = 'summary_date_';
const dateKey = (year: number) => `${KEY_PREFIX}${year}`;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const clockFmt = new Intl.DateTimeFormat('en-CA', {
	timeZone: SUMMARY_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

/** Czas w Polsce jako 'RRRR-MM-DD GG:MM' (do porównań tekstowych). */
export function warsawClock(d: Date | number): string {
	const p = Object.fromEntries(clockFmt.formatToParts(d).map((x) => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Poprawny dzień kalendarza 'RRRR-MM-DD' (bez 31.02). */
function isRealDate(v: string): boolean {
	if (!DATE_RE.test(v)) return false;
	const [y, m, d] = v.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d));
	return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function summaryDate(year: number): string | null {
	const v = db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, dateKey(year))).get()?.value;
	return v && isRealDate(v) && v.startsWith(`${year}-`) ? v : null;
}

const appSnapshotRow = (year: number) =>
	db
		.select({ createdAt: schema.summarySnapshots.createdAt })
		.from(schema.summarySnapshots)
		.where(and(eq(schema.summarySnapshots.year, year), isNull(schema.summarySnapshots.userId)))
		.get();

/** Rok opublikowany = jest migawka całej aplikacji. */
export const isPublished = (year: number) => isSummaryYear(year) && !!appSnapshotRow(year);

const SHARE_PREFIX = 'summary_share_';
const shareKey = (year: number) => `${SHARE_PREFIX}${year}`;

/** Przełącznik „Udostępnij autorom podsumowanie {rok}” – domyślnie wyłączony. */
export function isShared(year: number): boolean {
	if (!isSummaryYear(year)) return false;
	return db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, shareKey(year))).get()?.value === '1';
}

export function setSummaryShare(year: number, on: boolean): void {
	if (!isSummaryYear(year)) return;
	if (!on) {
		db.delete(schema.appSettings).where(eq(schema.appSettings.key, shareKey(year))).run();
		return;
	}
	db.insert(schema.appSettings)
		.values({ key: shareKey(year), value: '1' })
		.onConflictDoUpdate({ target: schema.appSettings.key, set: { value: '1' } })
		.run();
}

/** Dzień podsumowania z godziną 10:00 już minął (czas polski). */
const isDue = (date: string | null, now: Date) => !!date && warsawClock(now) >= `${date} ${SUMMARY_PUBLISH_TIME}`;

/** Mail dostaje tylko działające konto: niezablokowane i z ustawionym hasłem (bez niedokończonych zaproszeń). */
const mailable = (u: { disabled: boolean | null; passwordHash: string | null }) => !u.disabled && !!u.passwordHash;

/** Do ilu autorów pójdzie mail, gdy rok opublikuje się teraz (liczba do pytania przed włączeniem po dacie). */
function recipientCount(year: number, until: string, now: Date): number {
	const ids = new Set(activeUsers(year, now, until).map((u) => u.id));
	if (!ids.size) return 0;
	return db
		.select({ id: schema.users.id, disabled: schema.users.disabled, passwordHash: schema.users.passwordHash })
		.from(schema.users)
		.all()
		.filter((u) => ids.has(u.id) && mailable(u)).length;
}

export type ShareResult = { ok: true; publishedNow: boolean } | { ok: false; error: 'confirm' };

/**
 * Włącza albo wyłącza udostępnienie bieżącego roku. Włączenie po dacie (rok jeszcze nieopublikowany) publikuje od razu –
 * tylko z `confirmed` (admin potwierdził w oknie wysyłkę maili); bez niego nic się nie zmienia (np. strona sprzed 10:00).
 * Wyłączenie nie usuwa migawki ani zapisu wysyłki – ponowne włączenie nie wysyła maili drugi raz.
 */
export function shareSummary(on: boolean, confirmed: boolean, now = new Date()): ShareResult {
	const year = warsawYear(now);
	if (!on) {
		setSummaryShare(year, false);
		return { ok: true, publishedNow: false };
	}
	const date = summaryDate(year);
	const publishNow = !isPublished(year) && isDue(date, now);
	if (publishNow && !confirmed) return { ok: false, error: 'confirm' };
	setSummaryShare(year, true);
	return { ok: true, publishedNow: publishNow && publishSummary(year, date!, now) };
}

/** Mail 'sending' dłużej niż tyle uznajemy za przerwany (np. restart w trakcie wysyłki). */
export const RETRY_SENDING_AFTER_MS = 10 * 60 * 1000;

export type RetryResult = { ok: true; queued: number } | { ok: false; error: 'notPublished' | 'notShared' };

/**
 * „Wyślij ponownie niewysłane”: 'failed' i 'sending' starsze niż 10 minut wracają do kolejki ('pending').
 * Wysyłka idzie dalej zwykłą drogą pending → sending → sent/failed, więc mail w trakcie wysyłki nie wyjdzie dwa razy.
 * Przy wyłączonym przełączniku nic nie robi.
 */
export function retryUnsentMails(year: number, now = new Date()): RetryResult {
	if (!isPublished(year)) return { ok: false, error: 'notPublished' };
	if (!isShared(year)) return { ok: false, error: 'notShared' };
	const m = schema.summaryMails;
	const stale = new Date(now.getTime() - RETRY_SENDING_AFTER_MS);
	const r = db
		.update(m)
		.set({ status: 'pending', sentAt: null })
		.where(and(eq(m.year, year), or(eq(m.status, 'failed'), and(eq(m.status, 'sending'), or(isNull(m.sentAt), lt(m.sentAt, stale))))))
		.run();
	return { ok: true, queued: r.changes };
}

export type SetDateResult = { ok: true } | { ok: false; error: 'badDate' | 'past' | 'otherYear' | 'published' };

/** Ustawia (albo czyści pustą wartością) datę podsumowania bieżącego roku. Nie w przeszłości, nie w innym roku, nie po publikacji. */
export function setSummaryDate(raw: unknown, now = new Date()): SetDateResult {
	const year = warsawYear(now);
	if (isPublished(year)) return { ok: false, error: 'published' };
	const v = typeof raw === 'string' ? raw.trim() : '';
	if (!v) {
		db.delete(schema.appSettings).where(eq(schema.appSettings.key, dateKey(year))).run();
		return { ok: true };
	}
	if (v.length > 10 || !isRealDate(v)) return { ok: false, error: 'badDate' };
	if (!v.startsWith(`${year}-`)) return { ok: false, error: 'otherYear' };
	if (v < warsawDay(now)) return { ok: false, error: 'past' };
	db.insert(schema.appSettings)
		.values({ key: dateKey(year), value: v })
		.onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v } })
		.run();
	return { ok: true };
}

export type SummaryStatus = {
	year: number;
	date: string | null;
	/** Przełącznik „Udostępnij autorom” (#302). */
	shared: boolean;
	/** Data z 10:00 minęła, a rok nie jest opublikowany: włączenie przełącznika opublikuje od razu i wyśle tyle maili. */
	due: { mails: number } | null;
	/** Opublikowane: dzień publikacji ('RRRR-MM-DD'), liczba wysłanych maili i adresaci maili niewysłanych. */
	published: { day: string; sent: number; unsent: Array<{ name: string; email: string }> } | null;
};

export function summaryStatus(now = new Date()): SummaryStatus {
	const year = warsawYear(now);
	const row = appSnapshotRow(year);
	const date = summaryDate(year);
	const shared = isShared(year);
	if (!row) return { year, date, shared, due: isDue(date, now) ? { mails: recipientCount(year, date!, now) } : null, published: null };
	const m = schema.summaryMails;
	const sent = db
		.select({ n: sql<number>`count(*)` })
		.from(m)
		.where(and(eq(m.year, year), eq(m.status, 'sent')))
		.get()?.n ?? 0;
	// Niewysłane: 'failed' i 'sending' przerwane restartem (dłużej niż 10 min). Świeże 'sending' to wysyłka w toku.
	const stale = new Date(now.getTime() - RETRY_SENDING_AFTER_MS);
	const unsent = db
		.select({ name: schema.users.name, email: schema.users.email })
		.from(m)
		.innerJoin(schema.users, eq(schema.users.id, m.userId))
		.where(and(eq(m.year, year), or(eq(m.status, 'failed'), and(eq(m.status, 'sending'), or(isNull(m.sentAt), lt(m.sentAt, stale))))))
		.orderBy(schema.users.name)
		.all();
	return { year, date, shared, due: null, published: { day: warsawDay(row.createdAt), sent: Number(sent), unsent } };
}

export type Snapshot = { summary: YearSummary; edition: number; dataVersion: number };

/** Migawka roku: userId = autor, null = cała aplikacja. null = brak (rok nieopublikowany albo autor nieaktywny). */
export function readSnapshot(year: number, userId: string | null): Snapshot | null {
	if (!isSummaryYear(year) || (userId !== null && (typeof userId !== 'string' || !userId || userId.length > 100))) return null;
	const s = schema.summarySnapshots;
	const row = db
		.select({ data: s.data, edition: s.edition, dataVersion: s.dataVersion })
		.from(s)
		.where(and(eq(s.year, year), userId === null ? isNull(s.userId) : eq(s.userId, userId)))
		.get();
	return row ? { summary: row.data as YearSummary, edition: row.edition, dataVersion: row.dataVersion } : null;
}

/**
 * Zapisuje migawkę roku (aplikacja + każdy aktywny autor) i kolejkę maili – w jednej transakcji.
 * Drugie wywołanie nic nie zmienia (zwraca false). Liczby od 1 stycznia do `until` włącznie.
 */
export function publishSummary(year: number, until: string, now = new Date()): boolean {
	if (!isSummaryYear(year) || !isRealDate(until)) return false;
	const edition = editionFor(year).year;
	return db.transaction((tx) => {
		const s = schema.summarySnapshots;
		if (tx.select({ id: s.id }).from(s).where(and(eq(s.year, year), isNull(s.userId))).get()) return false;
		const base = { year, dataVersion: SUMMARY_DATA_VERSION, edition, createdAt: now };
		const users = activeUsers(year, now, until);
		for (const u of users) {
			const one = authorSummary(u.id, year, now, until);
			if (one) tx.insert(s).values({ ...base, userId: u.id, data: one }).run();
		}
		tx.insert(s).values({ ...base, userId: null, data: yearSummary(year, now, until) }).run();
		// Maile tylko do aktywnych autorów z działającym kontem (zablokowani i niedokończone zaproszenia – bez maila).
		const ids = new Set(users.map((u) => u.id));
		const mailTo = tx
			.select({ id: schema.users.id, disabled: schema.users.disabled, passwordHash: schema.users.passwordHash })
			.from(schema.users)
			.all()
			.filter((u) => ids.has(u.id) && mailable(u));
		for (const u of mailTo) tx.insert(schema.summaryMails).values({ year, userId: u.id, status: 'pending', createdAt: now }).onConflictDoNothing().run();
		return true;
	});
}

const origin = () => (process.env.ORIGIN ?? 'http://localhost:3000').replace(/\/+$/, '');
export const summaryUrl = (year: number) => `${origin()}/panel/summary/${year}/me`;

/** Mail testowy do zalogowanego admina – z linkiem do jego podsumowania bieżącego roku. */
export function sendTestSummaryMail(user: { email: string; name: string; locale?: string | null }, now = new Date()): Promise<boolean> {
	const year = warsawYear(now);
	return sendMail(summaryMail(user.email, user.name, year, summaryUrl(year), user.locale));
}

/**
 * Wysyła maile z kolejki ('pending'). Przed wysyłką status 'sending' – po restarcie w trakcie mail nie wyjdzie drugi raz.
 * Przy 'sending' kolumna sent_at trzyma początek próby (po niej „Wyślij ponownie niewysłane” rozpoznaje przerwane wysyłki).
 * Lata z wyłączonym przełącznikiem „Udostępnij autorom” czekają w kolejce – także gdy admin wyłączy go w trakcie wysyłki.
 */
async function sendPending(): Promise<number> {
	const m = schema.summaryMails;
	const rows = db
		.select({ year: m.year, userId: m.userId, email: schema.users.email, name: schema.users.name, locale: schema.users.locale })
		.from(m)
		.innerJoin(schema.users, eq(schema.users.id, m.userId))
		.where(eq(m.status, 'pending'))
		.all();
	let sent = 0;
	for (const r of rows) {
		// Przełącznik sprawdzany przed każdym mailem: wyłączenie w trakcie wysyłki zatrzymuje resztę ('pending' zostaje).
		if (!isShared(r.year)) continue;
		const where = and(eq(m.year, r.year), eq(m.userId, r.userId), eq(m.status, 'pending'));
		if (db.update(m).set({ status: 'sending', sentAt: new Date() }).where(where).run().changes !== 1) continue;
		let okSent = false;
		try {
			okSent = await sendMail(summaryMail(r.email, r.name, r.year, summaryUrl(r.year), r.locale));
		} catch (e) {
			console.error('[podsumowanie] wysyłka maila nie powiodła się', e);
		}
		db.update(m)
			.set({ status: okSent ? 'sent' : 'failed', sentAt: okSent ? new Date() : null })
			.where(and(eq(m.year, r.year), eq(m.userId, r.userId)))
			.run();
		if (okSent) sent++;
	}
	return sent;
}

let running: Promise<unknown> | null = null;

/**
 * Jeden krok harmonogramu: lata z datą, której 10:00 już minęła i które nie są opublikowane → publikacja.
 * Potem wysyłka maili z kolejki. Serwer wyłączony o 10:00 → publikacja przy najbliższym uruchomieniu kroku.
 * Nie rzuca wyjątków; dwa kroki naraz się nie nakładają.
 */
export function runSummarySchedule(now = new Date()): Promise<{ published: number[]; sent: number }> {
	if (running) return running as Promise<{ published: number[]; sent: number }>;
	const job = (async () => {
		const published: number[] = [];
		try {
			const clock = warsawClock(now);
			const rows = db.select().from(schema.appSettings).where(like(schema.appSettings.key, `${KEY_PREFIX}%`)).all();
			for (const r of rows) {
				const year = Number(r.key.slice(KEY_PREFIX.length));
				const date = summaryDate(year);
				// Wyłączony przełącznik „Udostępnij autorom” (#302) – bez publikacji, także w dniu daty.
				if (!date || clock < `${date} ${SUMMARY_PUBLISH_TIME}` || !isShared(year)) continue;
				if (publishSummary(year, date, now)) {
					published.push(year);
					console.log(`[podsumowanie] opublikowano rok ${year}`);
				}
			}
		} catch (e) {
			console.error('[podsumowanie] publikacja nie powiodła się', e);
		}
		let sent = 0;
		try {
			sent = await sendPending();
			if (sent) console.log(`[podsumowanie] wysłano ${sent} maili`);
		} catch (e) {
			console.error('[podsumowanie] wysyłka maili nie powiodła się', e);
		}
		return { published, sent };
	})();
	running = job.finally(() => (running = null));
	return job;
}

export type MySummary =
	| { ok: false }
	| { ok: true; summary: YearSummary; active: boolean; edition: number; published: boolean };

/**
 * /panel/summary/[rok]/me. Przed publikacją: tylko admin, liczby na bieżąco. Po publikacji: każdy swoją migawkę;
 * bez migawki (nieaktywny w roku) – active: false, bez slajdów. Wyłączony przełącznik „Udostępnij autorom” (#302):
 * autor nic nie dostaje, admin widzi dalej.
 */
export function mySummary(user: { id: string; role: string }, year: number, now = new Date()): MySummary {
	if (isPublished(year)) {
		if (user.role !== 'admin' && !isShared(year)) return { ok: false };
		const snap = readSnapshot(year, user.id);
		if (snap) return { ok: true, summary: snap.summary, active: true, edition: snap.edition, published: true };
		const empty = authorSummary(user.id, year, now, summaryDate(year) ?? undefined);
		return empty ? { ok: true, summary: empty, active: false, edition: editionFor(year).year, published: true } : { ok: false };
	}
	if (user.role !== 'admin') return { ok: false };
	const live = authorSummary(user.id, year, now);
	if (!live) return { ok: false };
	return { ok: true, summary: live, active: live.games > 0 || live.quizzesCreated > 0, edition: editionFor(year).year, published: false };
}

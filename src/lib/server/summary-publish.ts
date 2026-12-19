// Publikacja podsumowania roku (#296): data w Ustawieniach, migawka liczb, maile do aktywnych autorów.
// Data: app_settings 'summary_date_<rok>' ('RRRR-MM-DD'). W tym dniu o 10:00 (Europe/Warsaw) zadanie w procesie
// serwera (hooks.server.ts) zapisuje migawkę (summary_snapshots) i kolejkę maili (summary_mails), potem wysyła maile.
// Opublikowany rok czyta wyłącznie migawkę – usunięcie quizu, konta albo zmiana kodu liczenia go nie zmienia.
import { and, eq, isNull, like, sql } from 'drizzle-orm';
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
	/** Opublikowane: dzień publikacji ('RRRR-MM-DD') i liczba wysłanych maili. */
	published: { day: string; sent: number } | null;
};

export function summaryStatus(now = new Date()): SummaryStatus {
	const year = warsawYear(now);
	const row = appSnapshotRow(year);
	const sent = row
		? (db
				.select({ n: sql<number>`count(*)` })
				.from(schema.summaryMails)
				.where(and(eq(schema.summaryMails.year, year), eq(schema.summaryMails.status, 'sent')))
				.get()?.n ?? 0)
		: 0;
	return { year, date: summaryDate(year), published: row ? { day: warsawDay(row.createdAt), sent: Number(sent) } : null };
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
			.filter((u) => ids.has(u.id) && !u.disabled && u.passwordHash);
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

/** Wysyła maile z kolejki ('pending'). Przed wysyłką status 'sending' – po restarcie w trakcie mail nie wyjdzie drugi raz. */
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
		const where = and(eq(m.year, r.year), eq(m.userId, r.userId), eq(m.status, 'pending'));
		if (db.update(m).set({ status: 'sending' }).where(where).run().changes !== 1) continue;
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
				if (!date || clock < `${date} ${SUMMARY_PUBLISH_TIME}`) continue;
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
 * bez migawki (nieaktywny w roku) – active: false, bez slajdów.
 */
export function mySummary(user: { id: string; role: string }, year: number, now = new Date()): MySummary {
	if (isPublished(year)) {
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

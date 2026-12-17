// Prośby o dostęp (#262, etap 1 z 3): tabela próśb i ustawienia (włącznik, dozwolone domeny e-mail).
// Publiczny formularz (#263) i obsługa próśb w panelu (#264) korzystają z tych funkcji. Formularz sam sprawdza
// accessRequestsEnabled() – createAccessRequest pilnuje tylko poprawności danych i dozwolonej domeny.
// Wszystkie wejścia są niezaufane (unknown): sprawdzamy typ i długość, funkcje nie rzucają przy złych danych.
import { count, desc, eq, lt } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { newId } from './auth/crypto.js';

export const ACCESS_REQUEST_LIMITS = { email: 254, name: 100, ip: 64, domains: 20, domainsRaw: 10_000 } as const;
/** Prośby starsze niż 30 dni są usuwane (purgeOldAccessRequests, co godzinę w hooks.server.ts). */
export const ACCESS_REQUEST_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const DEFAULT_ACCESS_REQUEST_DOMAINS = ['proem.pl', 'proemedu.pl', 'proemzako.pl', 'schtomy.pl'] as const;
export const ACCESS_REQUEST_LOCALES = ['pl', 'en', 'uk'] as const;
export type AccessRequestLocale = (typeof ACCESS_REQUEST_LOCALES)[number];

const KEY_ENABLED = 'access_requests_enabled';
const KEY_DOMAINS = 'access_request_domains';

// ── Ustawienia (app_settings) ────────────────────────────────────────────

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Poprawna nazwa domeny (małe litery, co najmniej dwa człony, bez kropki na końcu). */
export const isValidDomain = (d: string) => DOMAIN_RE.test(d);

export type ParseDomainsResult = { ok: true; domains: string[] } | { ok: false; error: 'invalid'; bad: string } | { ok: false; error: 'tooMany' };

/**
 * Lista domen z pola w Ustawieniach: po jednej w wierszu albo po przecinku (średnik i spacja też dzielą).
 * Puste pozycje pomijane, wielkość liter bez znaczenia, „@” na początku obcinane, powtórki usuwane. Max 20 domen.
 */
export function parseDomains(raw: unknown): ParseDomainsResult {
	if (typeof raw !== 'string' || raw.length > ACCESS_REQUEST_LIMITS.domainsRaw) return { ok: false, error: 'invalid', bad: '' };
	const domains: string[] = [];
	for (const part of raw.split(/[\s,;]+/)) {
		const d = part.trim().toLowerCase().replace(/^@/, '');
		if (!d) continue;
		if (!isValidDomain(d)) return { ok: false, error: 'invalid', bad: part.slice(0, 100) };
		if (!domains.includes(d)) domains.push(d);
	}
	if (domains.length > ACCESS_REQUEST_LIMITS.domains) return { ok: false, error: 'tooMany' };
	return { ok: true, domains };
}

const readSetting = (key: string) => db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, key)).get()?.value;

const writeSetting = (key: string, value: string) =>
	db.insert(schema.appSettings).values({ key, value }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value } }).run();

/** Czy prośby o dostęp są włączone. Domyślnie (brak wpisu) – wyłączone. */
export function accessRequestsEnabled(): boolean {
	return readSetting(KEY_ENABLED) === '1';
}

/** Dozwolone domeny. Przy pierwszym odczycie (brak wpisu) zapisuje i zwraca listę startową. */
export function accessRequestDomains(): string[] {
	const raw = readSetting(KEY_DOMAINS);
	if (raw === undefined) {
		const value = DEFAULT_ACCESS_REQUEST_DOMAINS.join(', ');
		db.insert(schema.appSettings).values({ key: KEY_DOMAINS, value }).onConflictDoNothing().run();
		return [...DEFAULT_ACCESS_REQUEST_DOMAINS];
	}
	const parsed = parseDomains(raw);
	// Zapis zawsze przechodzi przez parseDomains, więc błędny wpis to ręczna zmiana w bazie – bierzemy poprawne domeny.
	return parsed.ok ? parsed.domains : raw.split(',').map((d) => d.trim().toLowerCase()).filter(isValidDomain).slice(0, ACCESS_REQUEST_LIMITS.domains);
}

/** Zapis ustawień z ekranu Ustawienia. Zwraca błąd listy domen albo zapisane domeny. */
export function setAccessRequestSettings(input: { enabled: unknown; domains: unknown }): ParseDomainsResult {
	const parsed = parseDomains(input.domains);
	if (!parsed.ok) return parsed;
	db.transaction(() => {
		writeSetting(KEY_ENABLED, input.enabled === true ? '1' : '0');
		writeSetting(KEY_DOMAINS, parsed.domains.join(', '));
	});
	return parsed;
}

// ── Adresy e-mail ────────────────────────────────────────────────────────

/** E-mail małymi literami albo null, gdy to nie wygląda na adres (dokładnie jedno „@”, bez spacji). */
export function normalizeEmail(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const e = v.trim().toLowerCase();
	if (!e || e.length > ACCESS_REQUEST_LIMITS.email || !/^[^\s@]+@[^\s@]+$/.test(e)) return null;
	return e;
}

/**
 * Czy domena adresu (część po „@”) jest dokładnie na liście dozwolonych. Bez subdomen
 * (x@sub.proem.pl ✗) i bez dopasowania początku (x@proem.pl.evil.com ✗); wielkość liter bez znaczenia.
 */
export function isAllowedDomain(email: unknown, domains: readonly string[] = accessRequestDomains()): boolean {
	const e = normalizeEmail(email);
	if (!e) return false;
	const domain = e.slice(e.indexOf('@') + 1);
	return domains.includes(domain);
}

// ── Tabela access_requests ───────────────────────────────────────────────

export type AccessRequestInput = { email: unknown; name: unknown; locale: unknown; ip?: unknown };
export type AccessRequestError = 'email' | 'name' | 'locale' | 'domain' | 'exists';
export type CreateAccessRequestResult = { ok: true; id: string } | { ok: false; error: AccessRequestError };

const cleanName = (v: unknown): string | null => {
	if (typeof v !== 'string') return null;
	// eslint-disable-next-line no-control-regex
	const n = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
	return n && n.length <= ACCESS_REQUEST_LIMITS.name ? n : null;
};

/** Nowa prośba. Jeden adres = jedna prośba (drugą z tym samym e-mailem odrzuca: 'exists'). */
export function createAccessRequest(input: AccessRequestInput): CreateAccessRequestResult {
	const email = normalizeEmail(input.email);
	if (!email) return { ok: false, error: 'email' };
	const name = cleanName(input.name);
	if (!name) return { ok: false, error: 'name' };
	const locale = ACCESS_REQUEST_LOCALES.find((l) => l === input.locale);
	if (!locale) return { ok: false, error: 'locale' };
	if (!isAllowedDomain(email)) return { ok: false, error: 'domain' };
	const ip = typeof input.ip === 'string' && input.ip ? input.ip.slice(0, ACCESS_REQUEST_LIMITS.ip) : null;
	const id = newId('ar');
	const r = db.insert(schema.accessRequests).values({ id, email, name, locale, ip }).onConflictDoNothing({ target: schema.accessRequests.email }).run();
	return r.changes ? { ok: true, id } : { ok: false, error: 'exists' };
}

/** Prośby od najnowszej. */
export function listAccessRequests() {
	const t = schema.accessRequests;
	return db.select().from(t).orderBy(desc(t.createdAt), desc(t.id)).all();
}

export function countAccessRequests(): number {
	return db.select({ n: count() }).from(schema.accessRequests).get()?.n ?? 0;
}

/** Jedna prośba albo undefined (także przy błędnym id: nie string, pusty, za długi). */
export function getAccessRequest(id: unknown) {
	if (typeof id !== 'string' || !id || id.length > 64) return undefined;
	return db.select().from(schema.accessRequests).where(eq(schema.accessRequests.id, id)).get();
}

/** Usunięcie prośby (po zatwierdzeniu albo odrzuceniu). false, gdy nie ma takiej prośby albo id jest błędne. */
export function deleteAccessRequest(id: unknown): boolean {
	if (typeof id !== 'string' || !id || id.length > 64) return false;
	return db.delete(schema.accessRequests).where(eq(schema.accessRequests.id, id)).run().changes > 0;
}

/** Najwięcej oczekujących próśb naraz. Powyżej formularz /access udaje sukces i nic nie zapisuje. */
export const ACCESS_REQUEST_MAX_PENDING = 100;

/**
 * Mail o nowej prośbie do odbiorców maili o zgłoszeniach (ticketRecipients), każdy w języku swojego panelu.
 * Nie rzuca. Zwraca liczbę wysłanych maili.
 */
export async function notifyAdminsAboutAccessRequest(id: string, origin: string): Promise<number> {
	let sent = 0;
	try {
		// Import na żądanie: testy jednostkowe tego modułu nie ładują maili ani słowników panelu.
		const [{ accessRequestMail, sendMail }, { ticketRecipients }] = await Promise.all([import('./mail.js'), import('./support.js')]);
		const row = db.select().from(schema.accessRequests).where(eq(schema.accessRequests.id, id)).get();
		if (!row) return 0;
		const info = { name: row.name, email: row.email, locale: row.locale };
		for (const admin of ticketRecipients()) {
			try {
				if (await sendMail(accessRequestMail(admin.email, info, `${origin}/panel/users`, admin.locale))) sent++;
			} catch (e) {
				console.error('[prośby o dostęp] mail do admina nie poszedł', (e as Error).message);
			}
		}
	} catch (e) {
		console.error('[prośby o dostęp] powiadomienie adminów nie powiodło się', (e as Error).message);
	}
	return sent;
}

/** Usuwa prośby starsze niż 30 dni. Zwraca liczbę usuniętych. */
export function purgeOldAccessRequests(now = Date.now()): number {
	return db.delete(schema.accessRequests).where(lt(schema.accessRequests.createdAt, new Date(now - ACCESS_REQUEST_MAX_AGE_MS))).run().changes;
}

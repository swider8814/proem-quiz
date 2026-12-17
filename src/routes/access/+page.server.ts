// Prośba o dostęp (#263, etap 2 z 3): publiczny formularz bez logowania. Wzór: /login/forgot.
// Dla adresu w dozwolonej domenie odpowiedź jest zawsze ta sama – nie zdradzamy, czy konto albo prośba już istnieje.
import { fail } from '@sveltejs/kit';
import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.js';
import {
	ACCESS_REQUEST_LIMITS,
	ACCESS_REQUEST_LOCALES,
	ACCESS_REQUEST_MAX_PENDING,
	accessRequestDomains,
	accessRequestsEnabled,
	countAccessRequests,
	createAccessRequest,
	isAllowedDomain,
	normalizeEmail,
	notifyAdminsAboutAccessRequest
} from '#lib/server/access-requests.js';
import { consume } from '#lib/server/auth/rate-limit.js';
import { clientIp } from '#lib/server/net.js';
import { panelDict } from '#lib/i18n/panel.js';

const HOUR = 60 * 60 * 1000;
const DONE = { sent: true };
const ACCESS_REQUEST_IP_LIMIT = 100;

export const load: PageServerLoad = () => {
	const enabled = accessRequestsEnabled();
	return { enabled, domains: enabled ? accessRequestDomains().join(', ') : '' };
};

const field = (f: FormData, key: string, max: number) => {
	const v = f.get(key);
	return typeof v === 'string' ? v.slice(0, max) : '';
};

function saveAndNotify(input: { email: string; name: string; locale: string; ip: string }, origin: string) {
	// Włącznik mógł zostać wyłączony między odpowiedzią a zapisem.
	if (!accessRequestsEnabled()) return;
	// Konto z tym adresem już jest – nic nie zapisujemy (odpowiedź była ta sama).
	if (db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, input.email)).get()) return;
	if (countAccessRequests() >= ACCESS_REQUEST_MAX_PENDING) {
		console.warn(`[prośby o dostęp] osiągnięto limit ${ACCESS_REQUEST_MAX_PENDING} oczekujących próśb – nowa prośba pominięta`);
		return;
	}
	// Prośba z tym adresem już czeka → createAccessRequest zwraca 'exists' i nic nie zapisuje.
	const r = createAccessRequest(input);
	if (r.ok) void notifyAdminsAboutAccessRequest(r.id, origin);
}

export const actions: Actions = {
	default: async (event) => {
		const { request, url, locals } = event;
		const t = panelDict(locals.lang);
		if (!accessRequestsEnabled()) return fail(403, { disabled: true });

		let f: FormData;
		try {
			f = await request.formData();
		} catch {
			// Te same pola co przy innych błędach – inaczej TypeScript wchłania typ z polami formularza w { error }.
			return fail(400, { email: '', name: '', locale: '', error: t.err.invalid });
		}
		// Pułapka na boty: ukryte pole wypełnione → udajemy sukces, nic nie zapisujemy.
		if (field(f, 'website', 200) !== '') return DONE;

		const rawEmail = field(f, 'email', 300);
		const rawName = field(f, 'name', 300);
		const rawLocale = field(f, 'locale', 10);
		const values = { email: rawEmail.trim().slice(0, ACCESS_REQUEST_LIMITS.email), name: rawName.trim().slice(0, ACCESS_REQUEST_LIMITS.name), locale: rawLocale };

		const email = normalizeEmail(rawEmail);
		if (!email) return fail(400, { ...values, error: t.err.badEmail });
		// eslint-disable-next-line no-control-regex
		const name = rawName.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
		if (!name || name.length > ACCESS_REQUEST_LIMITS.name) return fail(400, { ...values, error: t.accessForm.badName });
		const locale = ACCESS_REQUEST_LOCALES.find((l) => l === rawLocale);
		if (!locale) return fail(400, { ...values, error: t.err.invalid });
		const domains = accessRequestDomains();
		if (!isAllowedDomain(email, domains)) return fail(400, { ...values, error: t.accessForm.badDomain(domains.join(', ')) });

		// Limity rezerwowane synchronicznie, przed jakąkolwiek pracą asynchroniczną: 3 na adres i 100 na IP na godzinę.
		// Limit na IP równy limitowi czekających próśb: cała szkoła za jednym IP (szkolne Wi-Fi) zmieści się w nim.
		const ip = clientIp(event);
		if (consume(`access:${email}`, 3, HOUR) || consume(`access-ip:${ip}`, ACCESS_REQUEST_IP_LIMIT, HOUR)) return DONE;

		// Zapis i mail dopiero po odpowiedzi i z losowym opóźnieniem – nowy adres, istniejące konto
		// i czekająca prośba dostają tę samą odpowiedź w podobnym czasie.
		const origin = url.origin;
		setTimeout(() => {
			try {
				saveAndNotify({ email, name, locale, ip }, origin);
			} catch (e) {
				console.error('[prośby o dostęp] błąd obsługi prośby:', (e as Error).message);
			}
		}, 200 + randomInt(400));
		return DONE;
	}
};

import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { mailConfigured } from '#lib/server/mail.js';
import { panelDict } from '#lib/i18n/panel.js';
import { readBackupStatus } from '#lib/server/backup-status.js';
import { appVersion, fmtBuiltAt } from '#lib/server/version.js';
import { mediaUsage } from '#lib/server/media.js';
import { activeAdmins, setTicketRecipients } from '#lib/server/support.js';
import { ACCESS_REQUEST_LIMITS, accessRequestDomains, accessRequestsEnabled, setAccessRequestSettings } from '#lib/server/access-requests.js';
import { ANALYTICS_LIMITS, analyticsSettings, setAnalyticsSettings } from '#lib/server/analytics.js';

const requireAdmin = (locals: App.Locals) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
};

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const v = appVersion();
	const about = { ...v, builtAt: fmtBuiltAt(v.builtAt, locals.lang), node: process.version, startedAt: fmtBuiltAt(new Date(Date.now() - process.uptime() * 1000).toISOString(), locals.lang), media: await mediaUsage() };
	const ticketAdmins = activeAdmins().map((a) => ({ id: a.id, name: a.name, email: a.email, chosen: a.supportMail }));
	const access = { enabled: accessRequestsEnabled(), domains: accessRequestDomains(), maxDomains: ACCESS_REQUEST_LIMITS.domains };
	const a = analyticsSettings();
	const analytics = { enabled: a.enabled, code: a.code, domains: a.domains.join(', '), game: a.game, panel: a.panel, maxCode: ANALYTICS_LIMITS.code };
	return { mail: mailConfigured(), mailFrom: process.env.MAIL_FROM ?? null, backup: readBackupStatus(), about, ticketAdmins, access, analytics };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		requireAdmin(locals);
		const f = await request.formData();
		const S = panelDict(locals.lang).settings;
		// Formularze tej strony: odbiorcy maili o zgłoszeniach i prośby o dostęp. Karty organizacji (nazwa i logo
		// w nagłówku) już nie ma – nagłówek panelu zawsze pokazuje logo Proem Quiz.
		const section = f.get('section');
		if (section === 'access') {
			const domains = f.get('domains');
			const r = setAccessRequestSettings({ enabled: f.get('enabled') === 'on', domains: typeof domains === 'string' ? domains : '' });
			if (!r.ok) {
				const msg = r.error === 'tooMany' ? S.accessTooMany(ACCESS_REQUEST_LIMITS.domains) : r.bad ? S.accessBadDomain(r.bad) : panelDict(locals.lang).err.invalid;
				return fail(400, { accessError: msg, domainsDraft: typeof domains === 'string' ? domains.slice(0, ACCESS_REQUEST_LIMITS.domainsRaw) : '' });
			}
			return { savedAccess: true };
		}
		if (section === 'analytics') {
			const str = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');
			const draft = { enabled: f.get('enabled') === 'on', code: str(f.get('code')), domains: str(f.get('domains')), game: f.get('game') === 'on', panel: f.get('panel') === 'on' };
			const r = setAnalyticsSettings(draft);
			if (!r.ok) {
				const msg =
					r.error === 'tooLong' ? S.analyticsTooLong(ANALYTICS_LIMITS.code)
					: r.error === 'tooMany' ? S.analyticsTooMany(ANALYTICS_LIMITS.domains)
					: r.error === 'badSrc' ? S.analyticsBadSrc(r.bad)
					: S.analyticsBadDomain(r.bad);
				// Szkic wraca do formularza przycięty do limitów (bez odsyłania dowolnie długiego tekstu).
				const analyticsDraft = { ...draft, code: draft.code.slice(0, ANALYTICS_LIMITS.code * 2), domains: draft.domains.slice(0, ANALYTICS_LIMITS.domainsRaw) };
				return fail(400, { analyticsError: msg, analyticsDraft });
			}
			return { savedAnalytics: true };
		}
		if (section !== 'tickets') return fail(400, { error: panelDict(locals.lang).err.invalid });
		const ids = f.getAll('recipient').filter((v): v is string => typeof v === 'string');
		if (setTicketRecipients(ids) === null) return fail(400, { error: panelDict(locals.lang).err.invalid });
		return { savedTickets: true };
	}
};

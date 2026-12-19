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
import { retryUnsentMails, runSummarySchedule, sendTestSummaryMail, setSummaryDate, shareSummary, summaryStatus } from '#lib/server/summary-publish.js';
import { warsawDay, warsawYear } from '#lib/server/summary.js';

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
	const now = new Date();
	const ys = { ...summaryStatus(now), today: warsawDay(now) };
	return { mail: mailConfigured(), mailFrom: process.env.MAIL_FROM ?? null, backup: readBackupStatus(), about, ticketAdmins, access, analytics, ys };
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
		// Podsumowanie roku (#296): data publikacji bieżącego roku i mail testowy do zalogowanego admina.
		if (section === 'summary') {
			const raw = f.get('date');
			const now = new Date();
			const r = setSummaryDate(typeof raw === 'string' ? raw : '', now);
			if (!r.ok) {
				const Y = S.ys;
				const msg = r.error === 'published' ? Y.locked : r.error === 'past' ? Y.past : r.error === 'otherYear' ? Y.otherYear(warsawYear(now)) : Y.badDate;
				return fail(400, { ysError: msg });
			}
			return { savedYs: true };
		}
		if (section === 'summaryTest') {
			const u = locals.user!;
			const sent = await sendTestSummaryMail({ email: u.email, name: u.name, locale: u.locale });
			return sent ? { ysTestSent: S.ys.testSent(u.email) } : fail(400, { ysTestError: S.ys.testFailed });
		}
		// „Udostępnij autorom podsumowanie {rok}” (#302). Po dacie publikacja od razu – tylko po potwierdzeniu w oknie
		// (publishNow=yes); strona sprzed 10:00 bez potwierdzenia dostaje komunikat zamiast publikacji.
		if (section === 'summaryShare') {
			const on = f.get('enabled') === 'on';
			const r = shareSummary(on, f.get('publishNow') === 'yes');
			if (!r.ok) return fail(400, { ysShareError: S.ys.confirmNeeded });
			// Publikacja jest już zapisana; maile wychodzą w tle (krok harmonogramu nie rzuca wyjątków).
			if (on) runSummarySchedule().catch(() => {});
			return { savedShare: true };
		}
		if (section === 'summaryRetry') {
			const r = retryUnsentMails(warsawYear(new Date()));
			if (!r.ok) return fail(400, { ysRetryError: r.error === 'notShared' ? S.ys.retryOff : panelDict(locals.lang).err.invalid });
			if (r.queued) runSummarySchedule().catch(() => {});
			return { ysRetried: S.ys.retryDone(r.queued) };
		}
		if (section !== 'tickets') return fail(400, { error: panelDict(locals.lang).err.invalid });
		const ids = f.getAll('recipient').filter((v): v is string => typeof v === 'string');
		if (setTicketRecipients(ids) === null) return fail(400, { error: panelDict(locals.lang).err.invalid });
		return { savedTickets: true };
	}
};

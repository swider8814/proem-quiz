import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { mailConfigured } from '#lib/server/mail.js';
import { panelDict } from '#lib/i18n/panel.js';
import { readBackupStatus } from '#lib/server/backup-status.js';
import { appVersion, fmtBuiltAt } from '#lib/server/version.js';
import { mediaUsage } from '#lib/server/media.js';
import { activeAdmins, setTicketRecipients } from '#lib/server/support.js';

const requireAdmin = (locals: App.Locals) => {
	if (locals.user?.role !== 'admin') error(403, panelDict(locals.lang).err.adminsOnly);
};

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const v = appVersion();
	const about = { ...v, builtAt: fmtBuiltAt(v.builtAt, locals.lang), node: process.version, startedAt: fmtBuiltAt(new Date(Date.now() - process.uptime() * 1000).toISOString(), locals.lang), media: await mediaUsage() };
	const ticketAdmins = activeAdmins().map((a) => ({ id: a.id, name: a.name, email: a.email, chosen: a.supportMail }));
	return { mail: mailConfigured(), mailFrom: process.env.MAIL_FROM ?? null, backup: readBackupStatus(), about, ticketAdmins };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		requireAdmin(locals);
		const f = await request.formData();
		// Jedyny formularz tej strony: odbiorcy maili o zgłoszeniach. Karty organizacji (nazwa i logo w nagłówku)
		// już nie ma – nagłówek panelu zawsze pokazuje logo Proem Quiz.
		if (f.get('section') !== 'tickets') return fail(400, { error: panelDict(locals.lang).err.invalid });
		const ids = f.getAll('recipient').filter((v): v is string => typeof v === 'string');
		if (setTicketRecipients(ids) === null) return fail(400, { error: panelDict(locals.lang).err.invalid });
		return { savedTickets: true };
	}
};

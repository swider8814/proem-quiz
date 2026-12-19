// Wysyłka e-maili przez SendGrid (API v3). Bez konfiguracji maile nie wychodzą,
// a panel pokazuje link do skopiowania (zaproszenia). Klucz API tylko w .env.
//
//   SENDGRID_API_KEY=SG.xxxxx
//   MAIL_FROM=quiz@proem.pl          (adres zweryfikowany w SendGrid: Sender Identity / domena)
//   MAIL_FROM_NAME=Proem Quiz

import { isPanelLang, panelDict, type PanelLang } from '#lib/i18n/panel.js';

export type Mail = { to: string; subject: string; text: string; html: string };
type Sender = (mail: Mail) => Promise<void>;

const esc = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const mailConfigured = () => !!(process.env.SENDGRID_API_KEY && process.env.MAIL_FROM);

async function sendgrid(mail: Mail) {
	const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
		method: 'POST',
		headers: { authorization: `Bearer ${process.env.SENDGRID_API_KEY}`, 'content-type': 'application/json' },
		body: JSON.stringify({
			personalizations: [{ to: [{ email: mail.to }] }],
			from: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || 'Proem Quiz' },
			subject: mail.subject,
			content: [
				{ type: 'text/plain', value: mail.text },
				{ type: 'text/html', value: mail.html }
			],
			// Linki jednorazowe nie mogą być przepisywane przez śledzenie kliknięć.
			tracking_settings: { click_tracking: { enable: false, enable_text: false }, open_tracking: { enable: false } }
		}),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`SendGrid ${res.status}`);
}

// Testy nie podmieniają nadawcy – używają skrzynki w pliku (MAIL_TEST_OUTBOX=1, patrz sendMail).
const sender: Sender = sendgrid;
export const _testMode = () => process.env.MAIL_TEST_OUTBOX === '1';

/** Zwraca true, jeśli mail został wysłany. Błędy wysyłki są logowane, ale nie przerywają akcji. */
export async function sendMail(mail: Mail): Promise<boolean> {
	if (_testMode()) {
		// Testy: zamiast wysyłki dopisujemy do pliku w katalogu danych (tylko gdy MAIL_TEST_OUTBOX=1).
		const { appendFileSync } = await import('node:fs');
		const { join } = await import('node:path');
		appendFileSync(join(process.env.DATA_DIR ?? 'data', 'outbox.jsonl'), JSON.stringify(mail) + '\n');
		return true;
	}
	if (!mailConfigured()) return false;
	try {
		await sender(mail);
		return true;
	} catch (e) {
		console.error('[mail] wysyłka nie powiodła się:', (e as Error).message);
		return false;
	}
}

type Lang = string | null | undefined; // język konta odbiorcy (pl / en / uk; brak → pl)
const langOf = (lang: Lang): PanelLang => (isPanelLang(lang) ? lang : 'pl');
const dictFor = (lang: Lang) => panelDict(langOf(lang));

/**
 * Znak „Proem Quiz” na górze każdego maila: ikona (zwykły obrazek z ORIGIN – część programów pokazuje
 * obrazki dopiero po zgodzie, więc obok jest nazwa tekstem) i nazwa. Bez ORIGIN – sama nazwa.
 * Ikona to sam znak (Q: pierścień i kropka) bez granatowego kafelka (static/icons/mail-icon.png): w ciemnym motywie
 * Gmaila kafelek zlewał się z tłem. Żółty znak ma cienką granatową obwódkę, żeby był wyraźny także na białym tle.
 */
function brand() {
	const origin = process.env.ORIGIN?.replace(/\/+$/, '');
	const icon = origin
		? `<td style="padding:0 10px 0 0;vertical-align:middle"><img src="${esc(origin)}/icons/mail-icon.png" width="32" height="32" alt="" style="display:block;border:0"></td>`
		: '';
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px"><tr>${icon}<td style="vertical-align:middle;font-size:16px;font-weight:bold;color:#1d1d27">Proem <span style="color:#666a7a;font-weight:normal">Quiz</span></td></tr></table>`;
}

function layout(lang: Lang, title: string, bodyHtml: string) {
	const t = dictFor(lang);
	// Odstęp wokół białego pudełka robi komórka tabeli (padding), nie margin na <div>: część programów
	// pocztowych (m.in. aplikacja Gmail, Outlook) ignoruje margin i pudełko dotykało górnej i dolnej krawędzi.
	return `<!doctype html><html lang="${langOf(lang)}"><body style="margin:0;padding:0;background:#f6f6f8;font-family:Arial,sans-serif;color:#1d1d27">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f6f6f8;border-collapse:collapse"><tr><td style="padding:24px 12px">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e3e4ea;border-radius:12px;padding:28px">
${brand()}
<h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>${bodyHtml}
<p style="font-size:12px;color:#666a7a;margin-top:28px">${esc(t.mail.footer)}</p>
</div>
</td></tr></table></body></html>`;
}

const button = (lang: Lang, url: string, label: string) =>
	`<p><a href="${esc(url)}" style="display:inline-block;background:#1b1f3b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">${esc(label)}</a></p>
<p style="font-size:12px;color:#666a7a;word-break:break-all">${esc(dictFor(lang).mail.fallback)} ${esc(url)}</p>`;

export function inviteMail(to: string, name: string, inviter: string, url: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	return {
		to,
		subject: m.inviteSubject,
		text: `${m.hi(name)}\n\n${m.inviteText(inviter)}\n${url}\n`,
		html: layout(lang, m.inviteSubject, `<p>${esc(m.hi(name))}</p><p>${esc(m.inviteText(inviter))}</p>${button(lang, url, m.inviteButton)}`)
	};
}

export type TicketMailInfo = {
	id: number;
	kind: 'bug' | 'idea' | 'question';
	title: string;
	body: string;
	from: string;
	pin: string | null;
	quiz: string | null;
	onBehalfOfPlayer: boolean;
	/** Zgłoszenie ma zrzut ekranu (sam plik zostaje w panelu). */
	hasShot?: boolean;
	/** Adres zgłoszenia w panelu admina – przycisk „Otwórz zgłoszenie”. */
	url?: string;
};

/**
 * Wszystkie maile o jednym zgłoszeniu mają ten sam temat („Zgłoszenie #N: tytuł”), a kolejne – z „Re: ”,
 * żeby programy pocztowe układały je w jeden wątek. Co się stało, mówi pierwsze zdanie treści.
 * Nagłówek w treści maila – bez „Re: ”.
 */
const ticketThread = (lang: Lang, id: number, title: string) => dictFor(lang).mail.ticketSubject(id, title);

/** Nowe zgłoszenie – do admina, w języku jego panelu. Tytuł, opis, autor i nazwa quizu pochodzą od użytkowników: tylko escapowane. */
export function newTicketMail(to: string, t: TicketMailInfo, lang: Lang = 'pl'): Mail {
	const d = dictFor(lang);
	const m = d.mail;
	const subject = m.ticketSubject(t.id, t.title);
	const rows: [string, string][] = [
		[m.ticketKind, d.support.kinds[t.kind]],
		[m.ticketFrom, t.from],
		...(t.pin ? [[m.ticketPin, t.pin] as [string, string]] : []),
		...(t.quiz ? [[m.ticketQuiz, t.quiz] as [string, string]] : []),
		...(t.onBehalfOfPlayer ? [[m.ticketForPlayer, m.yes] as [string, string]] : []),
		...(t.hasShot ? [[m.ticketShot, m.yes] as [string, string]] : [])
	];
	const table = rows
		.map(([k, v]) => `<tr><td style="color:#666a7a;padding:2px 12px 2px 0;vertical-align:top">${esc(k)}</td><td style="padding:2px 0">${esc(v)}</td></tr>`)
		.join('');
	return {
		to,
		subject,
		text: `${m.ticketIntro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${t.body}\n${t.url ? `\n${m.ticketButton}: ${t.url}\n` : ''}`,
		html: layout(
			lang,
			subject,
			`<p>${esc(m.ticketIntro)}</p><table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">${table}</table><p style="white-space:pre-wrap;border-left:3px solid #e3e4ea;padding-left:12px">${esc(t.body)}</p>` +
				(t.url ? button(lang, t.url, m.ticketButton) : '')
		)
	};
}

export type TicketReplyInfo = {
	id: number;
	title: string;
	status: 'new' | 'in_progress' | 'closed';
	reply: string | null;
	/** Zgłoszenie zamknięto właśnie tą wiadomością („Wyślij i zamknij”) – inne pierwsze zdanie. */
	closedNow?: boolean;
};

/** Zmiana w zgłoszeniu – do zgłaszającego, w języku jego panelu. Tytuł i odpowiedź pochodzą od ludzi: tylko escapowane. */
export function ticketReplyMail(to: string, t: TicketReplyInfo, url: string, lang: Lang = 'pl'): Mail {
	const d = dictFor(lang);
	const m = d.mail;
	const heading = ticketThread(lang, t.id, t.title);
	const subject = m.reSubject(heading);
	const status = d.tickets.statuses[t.status];
	const reply = t.reply?.trim() ? t.reply : null;
	const intro = t.closedNow ? m.replyIntroClosed(t.title) : m.replyIntro(t.title);
	return {
		to,
		subject,
		text: `${intro}\n\n${m.replyStatus}: ${status}\n\n${m.replyText}:\n${reply ?? m.replyNone}\n\n${m.replyButton}: ${url}\n`,
		html: layout(
			lang,
			heading,
			`<p>${esc(intro)}</p><p><span style="color:#666a7a">${esc(m.replyStatus)}:</span> <strong>${esc(status)}</strong></p>` +
				`<p style="margin:16px 0 4px;color:#666a7a">${esc(m.replyText)}</p><p style="white-space:pre-wrap;border-left:3px solid #e3e4ea;padding-left:12px;margin-top:0">${esc(reply ?? m.replyNone)}</p>` +
				button(lang, url, m.replyButton)
		)
	};
}

export type TicketMessageInfo = { id: number; title: string; from: string; body: string };

/** Nowa wiadomość zgłaszającego w rozmowie – do admina. Tytuł, nadawca i treść od ludzi: tylko escapowane. */
export function ticketMessageMail(to: string, t: TicketMessageInfo, url: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	const heading = ticketThread(lang, t.id, t.title);
	const subject = m.reSubject(heading);
	return {
		to,
		subject,
		text: `${m.msgIntro(t.from, t.title)}\n\n${t.body}\n\n${m.msgButton}: ${url}\n`,
		html: layout(
			lang,
			heading,
			`<p>${esc(m.msgIntro(t.from, t.title))}</p><p style="white-space:pre-wrap;border-left:3px solid #e3e4ea;padding-left:12px">${esc(t.body)}</p>` + button(lang, url, m.msgButton)
		)
	};
}

export type AccessRequestMailInfo = { name: string; email: string; locale: string };

/**
 * Nowa prośba o dostęp (/access) – do odbiorców maili o zgłoszeniach, w języku ich panelu.
 * Imię i e-mail wpisuje dowolna osoba z internetu: w HTML tylko escapowane.
 */
export function accessRequestMail(to: string, r: AccessRequestMailInfo, url: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	const subject = m.accessSubject(r.name);
	const rows: [string, string][] = [
		[m.accessName, r.name],
		[m.accessEmail, r.email],
		[m.accessLang, panelDict(langOf(r.locale)).langName]
	];
	const table = rows
		.map(([k, v]) => `<tr><td style="color:#666a7a;padding:2px 12px 2px 0;vertical-align:top">${esc(k)}</td><td style="padding:2px 0">${esc(v)}</td></tr>`)
		.join('');
	return {
		to,
		subject,
		text: `${m.accessIntro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${m.accessButton}: ${url}\n`,
		html: layout(lang, subject, `<p>${esc(m.accessIntro)}</p><table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">${table}</table>${button(lang, url, m.accessButton)}`)
	};
}

/**
 * Odrzucona prośba o dostęp – do osoby z prośby, w języku wybranym w formularzu /access.
 * Uprzejmie i bez podawania powodu. Imię wpisała ta osoba: w HTML tylko escapowane.
 */
export function accessRejectedMail(to: string, name: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	return {
		to,
		subject: m.rejectSubject,
		text: `${m.hi(name)}\n\n${m.rejectText}\n`,
		html: layout(lang, m.rejectSubject, `<p>${esc(m.hi(name))}</p><p>${esc(m.rejectText)}</p>`)
	};
}

/** Podsumowanie roku (#296) – do autora, w języku jego panelu. Bez liczb (niespodzianka), tylko link do slajdów. */
export function summaryMail(to: string, name: string, year: number, url: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	const subject = m.summarySubject(year);
	return {
		to,
		subject,
		text: `${m.hi(name)}\n\n${m.summaryText(year)}\n${url}\n`,
		html: layout(lang, subject, `<p>${esc(m.hi(name))}</p><p>${esc(m.summaryText(year))}</p>${button(lang, url, m.summaryButton)}`)
	};
}

export function resetMail(to: string, name: string, url: string, lang: Lang = 'pl'): Mail {
	const m = dictFor(lang).mail;
	return {
		to,
		subject: m.resetSubject,
		text: `${m.hi(name)}\n\n${m.resetText}\n${url}\n\n${m.resetIgnore}\n`,
		html: layout(lang, m.resetTitle, `<p>${esc(m.hi(name))}</p><p>${esc(m.resetText)}</p>${button(lang, url, m.resetButton)}<p>${esc(m.resetIgnore)}</p>`)
	};
}

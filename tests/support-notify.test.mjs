// Mail do zgłaszającego (#230): tylko przy zaznaczonym polu i tylko przy zmianie; język panelu odbiorcy,
// escapowanie, link do „Moje zgłoszenia”, wpis w historii; zablokowane konto nie dostaje maila.
//   node tests/run-e2e.mjs support-notify.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const dbFile = path.join(srv.dataDir, 'quiz.db');
const idOf = (email) => {
	const d = new Database(dbFile, { readonly: true });
	try { return d.prepare('SELECT id FROM users WHERE email = ?').get(email)?.id; } finally { d.close(); }
};
const outbox = () => {
	const f = path.join(srv.dataDir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
// Zaproszenie z przygotowania testu też trafia do outboxa – liczymy tylko maile o zgłoszeniach.
const mailsTo = (email) => outbox().filter((m) => m.to === email && /^Re: (Zgłoszenie|Report) #/.test(m.subject));

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-powiadomienia@example.test');
	const AUTHOR = 'autorka.powiadomienia@example.test';
	const author = await makeAuthor(srv, admin, AUTHOR);
	await author.req('/panel/support/new', { method: 'POST', form: { kind: 'bug', title: 'Brak <b>dźwięku</b>', body: 'Opis.' } }); // #1
	const act = (action, form) => admin.req(`/panel/support/1?/${action}`, { method: 'POST', form });

	const v0 = (await admin.req('/panel/support/1')).text;
	ok(v0.includes('Powiadom zgłaszającego mailem') && /<input[^>]*name="notify"[^>]*checked/.test(v0), 'widok admina: pole „Powiadom zgłaszającego mailem”, domyślnie zaznaczone');

	// ── Bez zaznaczonego pola: bez maila ────────────────────────────────────
	await act('message', { body: 'Sprawdzamy.' });
	ok(mailsTo(AUTHOR).length === 0, 'wiadomość bez zaznaczonego pola → bez maila');

	// ── Zaznaczone pole przy wiadomości ─────────────────────────────────────
	const r1 = await act('message', { body: 'Głośnik <script>x</script> był wyciszony.', notify: 'on' });
	ok(r1.status === 200 && r1.text.includes('Zgłaszający dostał e-mail.'), 'wiadomość z zaznaczonym polem → komunikat o wysłanym mailu');
	const m1 = mailsTo(AUTHOR).at(-1);
	ok(mailsTo(AUTHOR).length === 1 && m1.subject === 'Re: Zgłoszenie #1: Brak <b>dźwięku</b>', `mail po wiadomości: temat wątku zgłoszenia (${m1?.subject})`);
	ok(m1.text.startsWith('Administrator odpisał w Twoim zgłoszeniu') && m1.text.includes('Otwórz zgłoszenie: '), 'pierwsze zdanie: „odpisał”, przycisk „Otwórz zgłoszenie”');
	ok(m1.html.includes('>Zgłoszenie #1: Brak &lt;b&gt;dźwięku&lt;/b&gt;</h1>'), 'nagłówek w treści bez „Re: ”');
	ok(m1.text.includes('Głośnik <script>x</script> był wyciszony.') && m1.text.includes('Status: W toku') && m1.text.includes('/panel/support/mine/1'), 'treść: wiadomość, status i link do zgłoszenia');
	ok(!m1.html.includes('<script>') && m1.html.includes('&lt;script&gt;') && !m1.html.includes('<b>dźwięku') && m1.html.includes('&lt;b&gt;dźwięku'), 'HTML: tytuł i wiadomość escapowane');
	ok((await admin.req('/panel/support/1')).text.includes(`E-mail do ${AUTHOR}`), 'historia: wpis o mailu do zgłaszającego');

	// ── Zmiana statusu (lista / przyciski) nie wysyła maila ──────────────────
	await act('close', { notify: 'on' });
	await act('reopen', {});
	ok(mailsTo(AUTHOR).length === 1, 'zamknięcie i ponowne otwarcie przyciskiem → bez maila');

	// ── „Wyślij i zamknij” ───────────────────────────────────────────────────
	await act('message', { body: 'Naprawione.', notify: 'on', then: 'close' });
	ok(mailsTo(AUTHOR).at(-1)?.subject === 'Re: Zgłoszenie #1: Brak <b>dźwięku</b>' && mailsTo(AUTHOR).at(-1).text.startsWith('Administrator zamknął Twoje zgłoszenie') && mailsTo(AUTHOR).at(-1).text.includes('Naprawione.'), '„Wyślij i zamknij” → ten sam wątek, „zamknął” w pierwszym zdaniu');
	// Wiadomość do już zamkniętego zgłoszenia nie udaje zamknięcia.
	await act('message', { body: 'Jeszcze dopiszę.', notify: 'on' });
	ok(mailsTo(AUTHOR).at(-1).text.startsWith('Administrator odpisał') && mailsTo(AUTHOR).at(-1).text.includes('Status: Zamknięte'), 'wiadomość przy zamkniętym: „odpisał”, nie „zamknął”');
	ok((await admin.req('/panel/support?status=closed')).text.includes('href="/panel/support/1"'), '„Wyślij i zamknij” zamyka zgłoszenie');

	// ── Dopisek zgłaszającego → mail do admina (odbiorcy z Ustawień) ─────────
	const ADMIN = 'admin-powiadomienia@example.test';
	const toAdmin = () => outbox().filter((m) => m.to === ADMIN && /^Re: Zgłoszenie #/.test(m.subject));
	await author.req('/panel/support/mine/1?/message', { method: 'POST', form: { body: 'Dalej <i>cisza</i> na sali.' } });
	const ma = toAdmin().at(-1);
	ok(toAdmin().length === 1 && ma.subject === 'Re: Zgłoszenie #1: Brak <b>dźwięku</b>' && ma.text.startsWith('Nowa wiadomość od ') && ma.text.includes('(autorka.powiadomienia@example.test)') && ma.text.includes('Dalej <i>cisza</i> na sali.') && ma.text.includes('/panel/support/1'), 'dopisek zgłaszającego → mail do admina z treścią i linkiem');
	ok(!ma.html.includes('<i>cisza') && ma.html.includes('&lt;i&gt;cisza'), 'mail do admina: treść escapowana');

	// ── Język panelu zgłaszającego ──────────────────────────────────────────
	await admin.req('/panel/users?/locale', { method: 'POST', form: { id: idOf(AUTHOR), locale: 'en' } });
	await act('message', { body: 'Fixed.', notify: 'on', then: 'close' });
	const en = mailsTo(AUTHOR).at(-1);
	ok(en?.subject === 'Re: Report #1: Brak <b>dźwięku</b>' && en.text.startsWith('An administrator closed your report') && en.text.includes('Status: Closed') && en.text.includes('Open report: '), 'mail po angielsku dla konta z panelem EN');

	// ── Zablokowane konto nie dostaje maila ────────────────────────────────
	await admin.req('/panel/users?/toggle', { method: 'POST', form: { id: idOf(AUTHOR) } });
	const before = mailsTo(AUTHOR).length;
	const r2 = await act('message', { body: 'Jeszcze coś.', notify: 'on' });
	ok(mailsTo(AUTHOR).length === before && r2.text.includes('E-mail do zgłaszającego nie wyszedł.'), 'zablokowane konto: bez maila, komunikat dla admina');
	ok(!outbox().some((m) => m.to === ADMIN && /^Administrator (odpisał|zamknął)/.test(m.text)), 'admin nie dostaje maili przeznaczonych dla zgłaszającego');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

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
const mailsTo = (email) => outbox().filter((m) => m.to === email && /^(Twoje zgłoszenie|Your report)/.test(m.subject));

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-powiadomienia@example.test');
	const AUTHOR = 'autorka.powiadomienia@example.test';
	const author = await makeAuthor(srv, admin, AUTHOR);
	await author.req('/panel/support/new', { method: 'POST', form: { kind: 'bug', title: 'Brak <b>dźwięku</b>', body: 'Opis.' } }); // #1
	const act = (action, form) => admin.req(`/panel/support/1?/${action}`, { method: 'POST', form });

	ok((await admin.req('/panel/support/1')).text.includes('Powiadom zgłaszającego mailem'), 'widok admina: pole „Powiadom zgłaszającego mailem”');

	// ── Bez zaznaczonego pola: bez maila ────────────────────────────────────
	await act('save', { status: 'in_progress', reply: 'Sprawdzamy.' });
	ok(mailsTo(AUTHOR).length === 0, 'zmiana statusu i odpowiedź bez zaznaczonego pola → bez maila');

	// ── Zaznaczone pole przy zapisie odpowiedzi ─────────────────────────────
	const r1 = await act('save', { status: 'in_progress', reply: 'Głośnik <script>x</script> był wyciszony.', notify: 'on' });
	ok(r1.status === 200 && r1.text.includes('Zgłaszający dostał e-mail.'), 'zapis z zaznaczonym polem → komunikat o wysłanym mailu');
	const m1 = mailsTo(AUTHOR).at(-1);
	ok(mailsTo(AUTHOR).length === 1 && m1.subject === 'Twoje zgłoszenie #1: nowe informacje', `mail po zapisie odpowiedzi (${m1?.subject})`);
	ok(m1.text.includes('Głośnik <script>x</script> był wyciszony.') && m1.text.includes('Status: W toku') && m1.text.includes('/panel/support/mine/1'), 'treść: odpowiedź, status i link do zgłoszenia');
	ok(!m1.html.includes('<script>') && m1.html.includes('&lt;script&gt;') && !m1.html.includes('<b>dźwięku') && m1.html.includes('&lt;b&gt;dźwięku'), 'HTML: tytuł i odpowiedź escapowane');
	ok((await admin.req('/panel/support/1')).text.includes(`E-mail do ${AUTHOR}`), 'historia: wpis o mailu do zgłaszającego');

	// Bez zmian (ten sam status i odpowiedź) – nawet z zaznaczonym polem nic nie wychodzi.
	await act('save', { status: 'in_progress', reply: 'Głośnik <script>x</script> był wyciszony.', notify: 'on' });
	ok(mailsTo(AUTHOR).length === 1, 'zaznaczone pole, ale bez zmian → bez maila');

	// ── Zamknięcie ───────────────────────────────────────────────────────────
	await act('close', { status: 'in_progress', reply: 'Naprawione.', notify: 'on' });
	ok(mailsTo(AUTHOR).at(-1)?.subject === 'Twoje zgłoszenie #1 zostało zamknięte' && mailsTo(AUTHOR).at(-1).text.includes('Naprawione.'), 'zamknięcie z zaznaczonym polem → mail „zostało zamknięte” z odpowiedzią');
	await act('reopen', { status: 'closed', reply: 'Naprawione.' });
	ok(mailsTo(AUTHOR).length === 2, 'ponowne otwarcie bez zaznaczonego pola → bez maila');

	// ── Język panelu zgłaszającego ──────────────────────────────────────────
	await admin.req('/panel/users?/locale', { method: 'POST', form: { id: idOf(AUTHOR), locale: 'en' } });
	await act('close', { status: 'in_progress', reply: 'Fixed.', notify: 'on' });
	const en = mailsTo(AUTHOR).at(-1);
	ok(en?.subject === 'Your report #1 has been closed' && en.text.includes('Status: Closed'), 'mail po angielsku dla konta z panelem EN');

	// ── Zablokowane konto nie dostaje maila ────────────────────────────────
	await admin.req('/panel/users?/toggle', { method: 'POST', form: { id: idOf(AUTHOR) } });
	const before = mailsTo(AUTHOR).length;
	const r2 = await act('reopen', { status: 'closed', reply: 'Fixed.', notify: 'on' });
	ok(mailsTo(AUTHOR).length === before && r2.text.includes('E-mail do zgłaszającego nie wyszedł.'), 'zablokowane konto: bez maila, komunikat dla admina');
	ok(!outbox().some((m) => m.to === 'admin-powiadomienia@example.test' && /^Twoje zgłoszenie/.test(m.subject)), 'admin nie dostaje maili przeznaczonych dla zgłaszającego');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

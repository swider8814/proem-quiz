// Podsumowanie roku autora (#295) przez HTTP: autor bez roli admina dostaje 403 na obu trasach (do czasu publikacji),
// admin widzi podgląd autora i swoje podsumowanie, lista autorów na stronie „Podsumowanie”.
//   node tests/run-e2e.mjs summary-author.test.mjs   (wymaga npm run build)
// Dane fikcyjne – wpisy game_stats dodane wprost do bazy.
import path from 'node:path';
import Database from 'better-sqlite3';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer();
const sql = (fn) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		return fn(d);
	} finally {
		d.close();
	}
};
const addGame = (id, ownerId, hostId, title, at, players) =>
	sql((d) =>
		d.prepare(
			`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
				question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 5, ?, ?, ?, ?, 3000, ?)`
		).run(id, hostId, `quiz_${id}`, ownerId, title, at, at + 600_000, players, JSON.stringify({ audio: 2, choice: 3 }), players * 5, players * 3, players * 2, Date.now())
	);
const userId = (email) => sql((d) => d.prepare('SELECT id FROM users WHERE email = ?').get(email).id);

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-autorzy@example.test');
	const author = await makeAuthor(srv, admin, 'autor-podsum@example.test');
	const authorId = userId('autor-podsum@example.test');
	const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(new Date()));
	const past = year - 1;
	const me = (y) => `/panel/summary/${y}/me`;
	const user = (y, id) => `/panel/summary/${y}/user/${encodeURIComponent(id)}`;

	// Quiz autora poprowadzony przez kogoś innego (host nieznany).
	addGame('au_1', authorId, null, 'Quiz o ptakach', Date.UTC(past, 4, 12, 10), 34);
	addGame('au_2', authorId, null, 'Quiz o ptakach', Date.UTC(past, 7, 3, 9), 21);

	// ── Dostęp: autor bez roli admina ───────────────────────────────────
	ok((await author.req(me(past))).status === 403, 'autor: własne podsumowanie → 403 (przed publikacją)');
	ok((await author.req(user(past, authorId))).status === 403, 'autor: podgląd autora → 403');
	ok((await author.req(me(year))).status === 403, 'autor: bieżący rok → 403');

	// ── Admin: podgląd autora ───────────────────────────────────────────
	const res = await admin.req(user(past, authorId));
	ok(res.status === 200, `admin: podgląd autora → 200 (${res.status})`);
	const html = res.text;
	ok(html.includes('class="phone') && html.includes('aria-roledescription="opowieść"'), 'admin: silnik stories');
	ok(html.includes('autor-podsum'), 'admin: imię autora w nagłówku');
	ok(html.includes('Twój') &&html.includes(`W ${past} roku na Twoich quizach zagrało`), 'slajdy w drugiej osobie');
	ok(html.includes('W 2 grach, przez 2 dni.'), 'gry na quizach autora prowadzone przez kogoś innego');
	ok(!html.includes('Za kulisami') && !/wrapped/i.test(html), 'bez „za kulisami” i bez „Wrapped”');
	ok(!html.includes('class="sidebar'), 'pełny ekran bez menu panelu');
	ok(html.includes(`href="/panel/summary?year=${past}"`), 'zamknięcie wraca do strony „Podsumowanie”');

	// Admin bez gier w roku: własne podsumowanie – komunikat bez slajdów.
	const mine = await admin.req(me(past));
	ok(mine.status === 200 && mine.text.includes('nie ma jeszcze gier ani nowych quizów') && !mine.text.includes('class="phone'), 'admin: własne podsumowanie bez aktywności – komunikat');

	// ── Lista na stronie „Podsumowanie” ─────────────────────────────────
	const page = (await admin.req(`/panel/summary?year=${past}`)).text;
	ok(page.includes('Podsumowania autorów') && page.includes(`href="${user(past, authorId)}"`) && page.includes(`href="${me(past)}"`), '„Podsumowanie”: linki do podsumowań autorów');
	ok(!page.includes('autor-podsum@example.test'), '„Podsumowanie”: bez adresów e-mail');

	// ── Ustawienia → Podsumowanie roku (#296) ───────────────────────────
	const settings = (await admin.req('/panel/settings')).text;
	ok(settings.includes('Podsumowanie roku') && settings.includes('Wyślij mail testowy do mnie'), 'Ustawienia: karta „Podsumowanie roku”');
	// #302: przełącznik „Udostępnij autorom” – domyślnie wyłączony.
	ok(settings.includes(`Udostępnij autorom podsumowanie ${year}`) && settings.includes('Wyłączone – autorzy nic nie widzą'), 'Ustawienia: przełącznik domyślnie wyłączony');
	ok((await author.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare', enabled: 'on' } })).status === 403, 'autor: przełącznik → 403');
	ok((await author.req('/panel/settings', { method: 'POST', form: { section: 'summaryRetry' } })).status === 403, 'autor: ponowna wysyłka → 403');
	ok((await author.req('/panel/settings', { method: 'POST', form: { section: 'summary', date: `${year}-12-31` } })).status === 403, 'autor: zapis daty → 403');
	const pastDate = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summary', date: `${past}-12-31` } });
	ok(pastDate.status === 400 && pastDate.text.includes(`Wybierz dzień z ${year} roku.`), `data z innego roku → 400 (${pastDate.status})`);
	const saved = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summary', date: `${year}-12-31` } });
	ok(saved.status === 200 && (await admin.req('/panel/settings')).text.includes('Wyłączone – autorzy nic nie widzą'), 'zapis daty przy wyłączonym przełączniku → nadal „Wyłączone”');
	const shareOn = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare', enabled: 'on' } });
	ok(shareOn.status === 200 && (await admin.req('/panel/settings')).text.includes(`Zaplanowane na 31 grudnia ${year}, 10:00`), 'włączenie przełącznika → „Zaplanowane na …”');
	const notYet = await author.req(me(year));
	ok(notYet.status === 403 && notYet.text.includes(`Podsumowanie ${year} roku jest niedostępne.`), 'autor: zaplanowane, ale nieopublikowane → 403 z komunikatem');
	const retryEarly = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryRetry' } });
	ok(retryEarly.status === 400, `ponowna wysyłka przed publikacją → 400 (${retryEarly.status})`);
	ok((await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare' } })).status === 200, 'wyłączenie przełącznika');
	// Bez konfiguracji SendGrid mail testowy nie wychodzi – komunikat zamiast błędu serwera.
	const testMail = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryTest' } });
	ok(testMail.status === 400 && testMail.text.includes('Nie udało się wysłać maila'), `mail testowy bez SendGrid → komunikat (${testMail.status})`);
	ok((await admin.req('/panel/settings', { method: 'POST', form: { section: 'summary', date: '' } })).status === 200, 'puste pole czyści datę');

	// ── Złe dane ────────────────────────────────────────────────────────
	ok((await admin.req(user(past, 'nie-ma-takiego'))).status === 404, 'nieznany autor → 404');
	ok((await admin.req(user(past, 'x'.repeat(300)))).status === 404, 'za długie id → 404');
	for (const bad of ['abcd', '20255', '1999']) {
		ok((await admin.req(user(encodeURIComponent(bad), authorId))).status === 400, `rok „${bad}” → 400`);
		ok((await admin.req(me(encodeURIComponent(bad)))).status === 400, `/me: rok „${bad}” → 400`);
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

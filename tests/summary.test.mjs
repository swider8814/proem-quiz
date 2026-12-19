// Podsumowanie roku (#287) przez HTTP: dostęp tylko dla admina, pusty rok, przełącznik roku, pozycja w menu.
//   node tests/run-e2e.mjs summary.test.mjs   (wymaga npm run build)
// Dane fikcyjne – wpisy game_stats dodane wprost do bazy.
import path from 'node:path';
import Database from 'better-sqlite3';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer();
const PAGE = '/panel/summary';
const addGame = (id, quizId, title, at, players) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		d.prepare(
			`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
				question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
			VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, 0, 5, ?, ?, ?, ?, 3000, ?)`
		).run(id, quizId, title, at, at + 600_000, players, JSON.stringify({ audio: 2, choice: 3 }), players * 5, players * 3, players * 2, Date.now());
	} finally {
		d.close();
	}
};

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-podsumowanie@example.test');
	const author = await makeAuthor(srv, admin, 'autor-podsumowanie@example.test');
	const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(new Date()));
	const past = year - 1;

	// ── Dostęp ──────────────────────────────────────────────────────────
	ok((await author.req(PAGE)).status === 403, 'autor: podsumowanie → 403');
	ok((await author.req(`${PAGE}?year=${past}`)).status === 403, 'autor: podsumowanie z rokiem → 403');
	ok(!(await author.req('/panel')).text.includes(`href="${PAGE}"`), 'autor: bez „Podsumowanie” w menu');
	ok((await admin.req('/panel')).text.includes(`href="${PAGE}"`), 'admin: „Podsumowanie” w menu');

	// ── Pusty rok ───────────────────────────────────────────────────────
	const empty = await admin.req(PAGE);
	ok(empty.status === 200 && empty.text.includes(`W ${year} roku nie było jeszcze gier.`), 'pusty bieżący rok: komunikat');
	ok(!empty.text.includes('Wszystkie gry'), 'pusty rok: bez listy gier');

	// ── Dane i przełącznik roku ─────────────────────────────────────────
	// Quizów nie ma w bazie (jak po usunięciu) – tytuł z game_stats, autor nieznany.
	addGame('e2e_1', 'quiz_planety', 'Quiz o planetach', Date.UTC(past, 4, 12, 10), 34);
	addGame('e2e_2', 'quiz_rzeki', 'Quiz o rzekach', Date.UTC(past, 4, 12, 14), 12);
	addGame('e2e_3', 'quiz_planety', 'Quiz o planetach', Date.UTC(past, 7, 3, 9), 61);
	const cur = (await admin.req(PAGE)).text;
	ok(cur.includes(`href="${PAGE}?year=${past}"`) && cur.includes(`href="${PAGE}?year=${year}"`), 'przełącznik: rok z danymi i bieżący');
	ok(cur.includes(`W ${year} roku nie było jeszcze gier.`), 'domyślnie bieżący rok');
	const prev = await admin.req(`${PAGE}?year=${past}`);
	ok(prev.status === 200, `rok ${past} → 200`);
	ok(prev.text.includes('107') && prev.text.includes('3 gry w 2 dni'), 'suma graczy i liczba gier w karcie');
	ok(prev.text.includes('Quiz o planetach') && prev.text.includes('Quiz o rzekach') && prev.text.includes('Wszystkie gry'), 'lista gier');
	ok(prev.text.includes('Najczęściej grane') && prev.text.includes('autor nieznany'), 'top 3, autor nieznany');
	ok(prev.text.includes('40%'), 'pytania audio: 40%');
	ok(/class="day high[ "]/.test(prev.text) && /class="day mid[ "]/.test(prev.text), 'kalendarz: dni pokolorowane według graczy');
	ok(prev.text.includes(`aria-current="page"`) && new RegExp(`aria-current="page"[^>]*>${past}<`).test(prev.text), 'zaznaczony wybrany rok');
	ok((await admin.req(`${PAGE}?year=${past - 1}`)).text.includes(`W ${past - 1} roku nie było jeszcze gier.`), 'rok bez gier spoza listy: komunikat');
	ok(!(await admin.req(`${PAGE}?year=${past - 1}`)).text.includes('Rok w liczbach'), 'rok bez gier i bez quizów: bez „Rok w liczbach”');

	// Rok bez gier, ale z nowym quizem: komunikat o braku gier i mimo to „Nowe quizy” / „Aktywni autorzy”.
	{
		const d = new Database(path.join(srv.dataDir, 'quiz.db'));
		try {
			d.prepare(`INSERT INTO quiz_events (quiz_id, user_id, type, created_at) VALUES (?, NULL, 'created', ?)`).run('quiz_bez_gier', Date.UTC(past - 1, 5, 10, 12));
		} finally {
			d.close();
		}
	}
	const noGames = (await admin.req(`${PAGE}?year=${past - 1}`)).text;
	ok(noGames.includes(`W ${past - 1} roku nie było jeszcze gier.`), 'rok z quizem bez gier: komunikat o braku gier');
	ok(noGames.includes('Rok w liczbach') && noGames.includes('Nowe quizy') && noGames.includes('Aktywni autorzy'), 'rok z quizem bez gier: widać nowe quizy i autorów');
	ok(!noGames.includes('Wszystkie gry'), 'rok z quizem bez gier: bez listy gier');

	// ── Złe dane ────────────────────────────────────────────────────────
	for (const bad of ['abc', '20255', '1999', '2101', '', '2025.5']) {
		ok((await admin.req(`${PAGE}?year=${encodeURIComponent(bad)}`)).status === 400, `rok „${bad}” → 400`);
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

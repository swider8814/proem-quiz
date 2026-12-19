// Podsumowanie w formie stories (#288) przez HTTP: admin widzi slajdy, autor 403, rok bez gier → komunikat,
// zły rok → 400, przycisk „Obejrzyj podsumowanie” na stronie „Podsumowanie”.
//   node tests/run-e2e.mjs summary-stories.test.mjs   (wymaga npm run build)
// Dane fikcyjne – wpisy game_stats dodane wprost do bazy.
import path from 'node:path';
import Database from 'better-sqlite3';
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer();
const addGame = (id, title, at, players) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		d.prepare(
			`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
				question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
			VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, 0, 5, ?, ?, ?, ?, 3000, ?)`
		).run(id, `quiz_${id}`, title, at, at + 600_000, players, JSON.stringify({ audio: 2, choice: 3 }), players * 5, players * 3, players * 2, Date.now());
	} finally {
		d.close();
	}
};

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-stories@example.test');
	const author = await makeAuthor(srv, admin, 'autor-stories@example.test');
	const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(new Date()));
	const past = year - 1;
	const url = (y) => `/panel/summary/${y}/stories`;

	addGame('st_1', 'Quiz o planetach', Date.UTC(past, 4, 12, 10), 34);
	addGame('st_2', 'Quiz o rzekach', Date.UTC(past, 4, 12, 14), 12);
	addGame('st_3', 'Quiz o planetach', Date.UTC(past, 7, 3, 9), 61);

	// ── Dostęp ──────────────────────────────────────────────────────────
	ok((await author.req(url(past))).status === 403, 'autor: stories → 403');
	ok((await author.req(url(year))).status === 403, 'autor: stories bieżącego roku → 403');

	// ── Admin: slajdy ───────────────────────────────────────────────────
	const res = await admin.req(url(past));
	ok(res.status === 200, `admin: stories ${past} → 200 (${res.status})`);
	const html = res.text;
	// Tekst jako cała zawartość elementu (Svelte może dodać znaczniki <!--…--> wokół wyrażeń).
	const el = (text) => new RegExp(`>(?:<!--[^>]*-->)*${text}(?:<!--[^>]*-->)*<`).test(html);
	ok(html.includes('class="phone') && html.includes('aria-roledescription="opowieść"'), 'admin: silnik stories');
	ok(html.includes('Podsumowanie') && html.includes('Zaczynamy'), 'slajd startowy z przyciskiem „Zaczynamy”');
	ok(el(past), 'rok na slajdzie startowym');
	ok(el(107) && html.includes(`W ${past} roku zagrało`), 'slajd graczy: suma graczy z danych');
	ok(html.includes('W 3 grach, przez 2 dni.'), 'slajd graczy: gry i dni');
	ok(html.includes('Jeszcze raz') && el(past + 1), 'finał: „Jeszcze raz” i kolejny rok');
	ok(!/wrapped/i.test(html), 'bez nazwy „Wrapped”');
	ok(!html.includes('class="sidebar'), 'pełny ekran bez menu panelu');
	ok(html.includes(`href="/panel/summary?year=${past}"`), 'zamknięcie wraca do strony „Podsumowanie”');

	// ── Rok bez gier ────────────────────────────────────────────────────
	const empty = await admin.req(url(past - 1));
	ok(empty.status === 200 && empty.text.includes(`W ${past - 1} roku nie było jeszcze gier.`), 'rok bez gier: komunikat');
	ok(!empty.text.includes('Zaczynamy') && !empty.text.includes('class="phone'), 'rok bez gier: bez slajdów');

	// ── Przycisk na stronie „Podsumowanie” ──────────────────────────────
	const page = (await admin.req(`/panel/summary?year=${past}`)).text;
	ok(page.includes(`href="${url(past)}"`) && page.includes('Obejrzyj podsumowanie'), '„Podsumowanie”: przycisk „Obejrzyj podsumowanie”');
	ok(!(await admin.req(`/panel/summary?year=${past - 1}`)).text.includes('Obejrzyj podsumowanie'), '„Podsumowanie” bez gier: bez przycisku');

	// ── Złe dane ────────────────────────────────────────────────────────
	for (const bad of ['abcd', '20255', '1999', '2101', '2025.5']) {
		ok((await admin.req(url(encodeURIComponent(bad)))).status === 400, `rok „${bad}” → 400`);
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

// Belka podsumowania roku w panelu i lista w Moim koncie (#297) przez HTTP: belka po publikacji tylko dla aktywnego autora,
// „Obejrzyj ponownie” po obejrzeniu, krzyżyk chowa belkę także w nowej sesji (inne urządzenie), lista „Twoje podsumowania”,
// przycisk podsumowania aplikacji u admina, wyłączenie „Udostępnij autorom” chowa wszystko. Belka po 31.12 – tests/summary-banner.test.ts.
//   node tests/run-e2e.mjs summary-banner.test.mjs   (wymaga npm run build)
// Dane fikcyjne. Rok publikujemy od razu: data podsumowania = 1 stycznia bieżącego roku (wpis wprost do bazy, minęła),
// potem admin włącza „Udostępnij autorom” z potwierdzeniem publikacji – tak jak w Ustawieniach.
import path from 'node:path';
import Database from 'better-sqlite3';
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const clock = Object.fromEntries(
	new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
		.formatToParts(new Date())
		.map((p) => [p.type, p.value])
);
const year = Number(clock.year);
if (clock.month === '01' && clock.day === '01' && Number(clock.hour) < 11) {
	console.log('pomijam: 1 stycznia przed 11:00 nie da się opublikować roku z grą z tego dnia');
	process.exit(0);
}

const srv = await startServer();
const sql = (fn) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		return fn(d);
	} finally {
		d.close();
	}
};
const userId = (email) => sql((d) => d.prepare('SELECT id FROM users WHERE email = ?').get(email).id);
const BANNER = 'id="sb-title"';

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-belka@example.test');
	const author = await makeAuthor(srv, admin, 'autor-belka@example.test');
	const idle = await makeAuthor(srv, admin, 'autor-bezczynny@example.test');
	const authorId = userId('autor-belka@example.test');
	const me = `/panel/summary/${year}/me`;

	// Gra na quizie autora 1 stycznia, 10:30 czasu polskiego (mieści się w okresie do daty podsumowania).
	const at = Date.UTC(year, 0, 1, 9, 30);
	sql((d) =>
		d.prepare(
			`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
				question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, 18, 0, 5, ?, 90, 60, 30, 3000, ?)`
		).run('bk_1', authorId, 'quiz_bk_1', authorId, 'Quiz o jeżach', at, at + 600_000, JSON.stringify({ choice: 5 }), Date.now())
	);

	// ── Przed publikacją ────────────────────────────────────────────────
	ok(!(await author.req('/panel')).text.includes(BANNER), 'przed publikacją: bez belki');
	ok(!(await author.req('/panel/security')).text.includes('Twoje podsumowania'), 'przed publikacją: bez listy w Moim koncie');

	// ── Podgląd belki dla admina (#310) – przed publikacją i bez „Udostępnij autorom” ──
	const adminId = userId('admin-belka@example.test');
	ok((await admin.req('/panel/settings')).text.includes('href="/panel?podglad-belki=1"'), 'Ustawienia: link „Podgląd belki”');
	let pv = (await admin.req('/panel?podglad-belki=1')).text;
	ok(pv.includes(BANNER) && pv.includes('class="sb-tag') && pv.includes('>Podgląd</span>'), 'admin z ?podglad-belki=1: belka ze znacznikiem „Podgląd”');
	ok(new RegExp(`Twoje podsumowanie <span class="sb-year[^"]*">${year}</span> jest gotowe`).test(pv), 'podgląd: belka jak u autora (bieżący rok)');
	ok(pv.includes(`href="${me}?podglad-belki=1"`) && pv.includes('Obejrzyj') && !pv.includes('Obejrzyj ponownie'), 'podgląd „Przed obejrzeniem”: „Obejrzyj”');
	ok(!pv.includes(`/panel/summary/${year}/stories`), 'podgląd: bez przycisku podsumowania aplikacji (jak u autora)');
	ok(!pv.includes('/summaryHide') && pv.includes('aria-label="Zamknij podgląd"'), 'podgląd: krzyżyk bez akcji summaryHide');
	ok(pv.includes('Przed obejrzeniem') && pv.includes('Po obejrzeniu'), 'podgląd: przełącznik wariantów');
	pv = (await admin.req('/panel?podglad-belki=obejrzane')).text;
	ok(pv.includes(BANNER) && pv.includes('Obejrzyj ponownie'), 'podgląd „Po obejrzeniu”: „Obejrzyj ponownie”');
	ok(!(await admin.req('/panel')).text.includes(BANNER), 'admin bez parametru przed publikacją: bez belki');
	const authorPv = await author.req('/panel?podglad-belki=1');
	ok(authorPv.status === 200 && !authorPv.text.includes(BANNER), `autor z ?podglad-belki=1: bez belki i bez błędu (${authorPv.status})`);
	ok((await admin.req(me)).status === 200, 'admin: podsumowanie otwiera się przed publikacją');
	await admin.req(`${me}?/seen`, { method: 'POST', form: {}, headers: { 'x-sveltekit-action': 'true' } });
	await admin.req('/panel?/summaryHide', { method: 'POST', form: {} });
	const adminViews = () => sql((d) => d.prepare('SELECT COUNT(*) AS n FROM summary_views WHERE user_id = ?').get(adminId).n);
	ok(adminViews() === 0, 'przed publikacją: ?/seen i krzyżyk nie zapisują nic w summary_views');

	// ── Publikacja ──────────────────────────────────────────────────────
	sql((d) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(`summary_date_${year}`, `${year}-01-01`));
	const pub = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare', enabled: 'on', publishNow: 'yes' } });
	ok(pub.status === 200, `włączenie „Udostępnij autorom” po dacie → publikacja (${pub.status})`);

	let html = (await author.req('/panel')).text;
	ok(html.includes(BANNER) && new RegExp(`Twoje podsumowanie <span class="sb-year[^"]*">${year}</span> jest gotowe`).test(html), 'aktywny autor: belka z rokiem');
	ok(html.includes(`href="${me}"`) && html.includes('Obejrzyj') && !html.includes('Obejrzyj ponownie'), 'aktywny autor: „Obejrzyj”');
	ok(html.includes('aria-label="Ukryj do końca roku"'), 'krzyżyk z opisem dla czytnika');
	ok(!html.includes(`/panel/summary/${year}/stories`), 'autor: bez podsumowania aplikacji');
	ok(!(await idle.req('/panel')).text.includes(BANNER), 'nieaktywny autor: bez belki');

	const adminHtml = (await admin.req('/panel')).text;
	ok(adminHtml.includes(BANNER) && adminHtml.includes(`href="/panel/summary/${year}/stories"`) && adminHtml.includes('Podsumowanie aplikacji'), 'admin: przycisk podsumowania aplikacji');

	// ── Obejrzenie ──────────────────────────────────────────────────────
	const watched = await author.req(me);
	ok(watched.status === 200 && watched.text.includes('class="phone'), `autor: podsumowanie się otwiera (${watched.status})`);
	// Samo załadowanie strony (np. wstępne ładowanie danych po najechaniu na link) nie oznacza obejrzenia (review Codexa).
	ok(!(await author.req('/panel')).text.includes('Obejrzyj ponownie'), 'samo załadowanie danych: dalej „Obejrzyj”');
	// Stories otwarte w przeglądarce wysyłają ?/seen.
	await author.req(`${me}?/seen`, { method: 'POST', form: {}, headers: { 'x-sveltekit-action': 'true' } });
	ok((await author.req('/panel')).text.includes('Obejrzyj ponownie'), 'po obejrzeniu: „Obejrzyj ponownie”');

	// ── Moje konto ──────────────────────────────────────────────────────
	const acc = (await author.req('/panel/security')).text;
	ok(acc.includes('Twoje podsumowania') && acc.includes(`href="${me}"`) && acc.includes(`Podsumowanie ${year}`), 'Moje konto: lista z bieżącym rokiem');
	ok(!(await idle.req('/panel/security')).text.includes('Twoje podsumowania'), 'nieaktywny: bez sekcji w Moim koncie');

	// ── Krzyżyk: chowa belkę na tym i na innym urządzeniu (nowa sesja) ───
	const other = new Browser(srv.base);
	await other.req('/login', { method: 'POST', form: { email: 'autor-belka@example.test', password: 'AutorHaslo123!' } });
	ok((await other.req('/panel')).text.includes(BANNER), 'nowa sesja: belka widoczna przed ukryciem');
	const hide = await author.req('/panel?/summaryHide', { method: 'POST', form: {} });
	ok(hide.status === 200, `krzyżyk → 200 (${hide.status})`);
	ok(!(await author.req('/panel')).text.includes(BANNER), 'po krzyżyku: bez belki');
	ok(!(await other.req('/panel')).text.includes(BANNER), 'po krzyżyku: bez belki także w innej sesji');
	ok((await admin.req('/panel')).text.includes(BANNER), 'ukrycie przez autora nie chowa belki adminowi');
	ok((await author.req('/panel/security')).text.includes(`href="${me}"`), 'po krzyżyku: lista w Moim koncie zostaje');

	// ── Wyłączenie „Udostępnij autorom” ─────────────────────────────────
	ok((await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare' } })).status === 200, 'wyłączenie przełącznika');
	ok(!(await author.req('/panel/security')).text.includes('Twoje podsumowania'), 'przełącznik wyłączony: bez listy w Moim koncie');
	ok(!(await admin.req('/panel')).text.includes(BANNER), 'przełącznik wyłączony: bez belki');
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

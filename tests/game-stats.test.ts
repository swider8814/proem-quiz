// Trwałe statystyki gier (#283): wpis razem z raportem, odporność na sprzątanie i usuwanie, przepisanie
// istniejących danych, brak danych osobowych graczy.
//   npx tsx tests/game-stats.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym, migracje uruchamia db/index.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-game-stats-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const reports = await import('../src/lib/server/reports.ts');
const quizzes = await import('../src/lib/server/quizzes.ts');
const { backfillStats } = await import('../src/lib/server/game-stats.ts');
const { eq, and } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

db.insert(schema.users).values({ id: 'u_autor', email: 'autor@example.test', name: 'Autorka Testowa', passwordHash: 'x' }).run();
db.insert(schema.users).values({ id: 'u_host', email: 'host@example.test', name: 'Prowadzący Testowy', passwordHash: 'x' }).run();
const author = { id: 'u_autor', locale: 'en' } as never;
const DAY = 24 * 3600 * 1000;

const data = (players: { nick: string; score: number; rank: number }[]) => ({
	teamMode: false,
	questions: [
		{ prompt: 'Jaka to melodia?', type: 'audio', answered: 2, correct: 1, wrong: 1, avgMs: 4000 },
		{ prompt: 'Stolica Francji?', type: 'choice', answered: 2, correct: 2, wrong: 0, avgMs: 2000 },
		{ prompt: 'Ile nóg ma pająk?', type: 'choice', answered: 1, correct: 0, wrong: 1, avgMs: 7000 },
		{ prompt: 'Przerwa', type: 'slide', answered: 0, correct: 0, wrong: 0, avgMs: null }
	],
	players
});
const players = [
	{ nick: 'Zielony Jeżyk', score: 1800, rank: 1 },
	{ nick: 'Szybka Sowa', score: 900, rank: 2 }
];
const stat = (id: string) => db.select().from(schema.gameStats).where(eq(schema.gameStats.id, id)).get();
const statCount = () => db.select().from(schema.gameStats).all().length;
const events = (quizId: string, type: 'created' | 'deleted') =>
	db.select().from(schema.quizEvents).where(and(eq(schema.quizEvents.quizId, quizId), eq(schema.quizEvents.type, type))).all();

// ── Przepisanie istniejących danych ──────────────────────────────────────
// Stan sprzed migracji: quizy i raporty bez wpisów w game_stats i quiz_events.
const oldCreated = new Date('2026-03-14T10:00:00Z');
db.insert(schema.quizzes).values({ id: 'quiz_stary', ownerId: 'u_autor', title: 'Stary quiz', locale: 'uk', settings: schema.DEFAULT_QUIZ_SETTINGS, createdAt: oldCreated }).run();
db.insert(schema.quizzes).values({ id: 'quiz_drugi', ownerId: 'u_autor', title: 'Drugi quiz', settings: schema.DEFAULT_QUIZ_SETTINGS }).run();
for (const [id, quizId] of [['rep_stary_1', 'quiz_stary'], ['rep_stary_2', 'quiz_stary'], ['rep_drugi_1', 'quiz_drugi']]) {
	db.insert(schema.gameReports)
		.values({ id, quizId, hostId: 'u_host', title: 'Stary quiz', playerCount: 2, startedAt: new Date(Date.now() - 2 * DAY), endedAt: new Date(Date.now() - 2 * DAY + 600_000), data: data(players) })
		.run();
}
const b1 = backfillStats();
ok(b1.games === 3 && statCount() === 3, `przepisanie: 3 raporty → 3 wpisy (${b1.games}, ${statCount()})`);
ok(b1.quizzes === 2, `przepisanie: zdarzenie „created” dla 2 istniejących quizów (${b1.quizzes})`);
const old = stat('rep_stary_1');
ok(old?.ownerId === 'u_autor' && old?.locale === 'uk' && old?.quizId === 'quiz_stary', 'przepisanie: autor i język z bieżącego quizu');
ok(old?.questionTypes?.audio === 1 && old?.questionTypes?.choice === 2, 'przepisanie: typy pytań z raportu');
ok(events('quiz_stary', 'created')[0]?.createdAt.getTime() === oldCreated.getTime(), 'przepisanie: data utworzenia = quizzes.createdAt');
const b2 = backfillStats();
ok(b2.games === 0 && b2.quizzes === 0 && statCount() === 3, 'drugie uruchomienie niczego nie dodaje');
ok(db.select().from(schema.quizEvents).all().length === 2, 'drugie uruchomienie: bez duplikatów zdarzeń');
// Utrata znacznika (np. starsza kopia bazy) też nie tworzy duplikatów – id wpisu = id raportu.
db.delete(schema.appSettings).where(eq(schema.appSettings.key, 'game_stats_backfilled')).run();
ok(backfillStats().games === 0 && statCount() === 3, 'bez znacznika: ponowne przepisanie bez duplikatów');

// ── Zapis razem z raportem ───────────────────────────────────────────────
const quizId = quizzes.createQuiz(author, 'Quiz o zwierzętach');
ok(events(quizId, 'created').length === 1 && events(quizId, 'created')[0].userId === 'u_autor', 'utworzenie quizu: zdarzenie „created”');
const copyId = quizzes.duplicateQuiz(author, quizId)!;
ok(events(copyId, 'created').length === 1, 'kopia quizu: zdarzenie „created”');

const startedAt = Date.now() - 900_000;
const endedAt = Date.now();
const repId = reports.saveReport('u_host', { quizId, title: 'Quiz o zwierzętach', startedAt, endedAt, data: data(players) })!;
const rep = reports.getReport(quizId, repId);
const s = stat(repId);
ok(!!rep && !!s, 'gra z graczami: raport i wpis w game_stats');
ok(s?.playerCount === rep?.playerCount && s?.playerCount === 2, 'zgodna liczba graczy');
ok(s?.hostId === 'u_host' && s?.ownerId === 'u_autor' && s?.quizId === quizId && s?.quizTitle === 'Quiz o zwierzętach', 'prowadzący, autor, quiz i tytuł');
ok(s?.locale === 'en', 'język quizu w chwili gry');
const theme = db.select().from(schema.themes).where(eq(schema.themes.isDefault, true)).get();
ok(s?.themeId === (theme?.id ?? null) && s?.themeSlug === (theme?.slug ?? null), 'motyw quizu w chwili gry');
ok(s?.startedAt.getTime() === startedAt && s?.endedAt.getTime() === endedAt && s?.teamMode === false, 'czas gry i tryb');
ok(s?.questionCount === 4 && JSON.stringify(s?.questionTypes) === JSON.stringify({ audio: 1, choice: 2, slide: 1 }), `typy pytań (${JSON.stringify(s?.questionTypes)})`);
ok(s?.answerCount === 5 && s?.correctCount === 3 && s?.wrongCount === 2, 'łączna liczba odpowiedzi, dobrych i złych');
// (4000·2 + 2000·2 + 7000·1) / 5 = 3800
ok(s?.avgAnswerMs === 3800, `średni czas odpowiedzi ważony liczbą odpowiedzi (${s?.avgAnswerMs})`);

const before = statCount();
ok(reports.saveReport('u_host', { quizId, title: 'Pusta gra', startedAt, endedAt, data: data([]) }) === null, 'gra bez graczy: brak raportu');
ok(statCount() === before, 'gra bez graczy: brak wpisu w game_stats');

// ── Brak danych osobowych ────────────────────────────────────────────────
const dump = JSON.stringify(db.select().from(schema.gameStats).all());
ok(!dump.includes('Zielony Jeżyk') && !dump.includes('Szybka Sowa'), 'w game_stats nie ma nicków graczy');
ok(!dump.includes('"rank"') && !dump.includes('"score"'), 'w game_stats nie ma wyników ani miejsc');
ok(!dump.includes('Jaka to melodia?'), 'w game_stats nie ma treści pytań');

// ── Sprzątanie i ręczne usuwanie raportów ────────────────────────────────
const oldRep = reports.saveReport('u_host', { quizId, title: 'Dawna gra', startedAt: Date.now() - 100 * DAY, endedAt: Date.now() - 100 * DAY + 600_000, data: data(players) })!;
ok(reports.sweepOldReports() >= 1 && !reports.getReport(quizId, oldRep), 'sprzątanie usuwa raport starszy niż 90 dni');
ok(!!stat(oldRep), 'sprzątanie nie rusza game_stats');
ok(reports.deleteReport(quizId, repId) && !reports.getReport(quizId, repId), 'ręczne usunięcie raportu');
ok(!!stat(repId), 'usunięcie raportu nie rusza game_stats');

// ── Usunięcie quizu ──────────────────────────────────────────────────────
const lastRep = reports.saveReport('u_host', { quizId, title: 'Ostatnia gra', startedAt, endedAt, data: data(players) })!;
const n = statCount();
ok(quizzes.deleteQuiz(quizId), 'usunięcie quizu');
ok(!reports.getReport(quizId, lastRep) && reports.listReports(quizId).length === 0, 'usunięcie quizu: raporty znikają');
ok(statCount() === n && stat(lastRep)?.quizId === quizId, 'usunięcie quizu: wpisy w game_stats zostają');
ok(events(quizId, 'deleted').length === 1 && events(quizId, 'deleted')[0].userId === 'u_autor', 'usunięcie quizu: zdarzenie „deleted”');
ok(events(quizId, 'created').length === 1, 'usunięcie quizu: zdarzenie „created” zostaje');
ok(!quizzes.deleteQuiz(quizId) && events(quizId, 'deleted').length === 1, 'ponowne usunięcie: bez drugiego zdarzenia');
ok(reports.saveReport('u_host', { quizId, title: 'Po usunięciu', startedAt, endedAt, data: data(players) }) === null && statCount() === n, 'quiz usunięty w trakcie gry: brak raportu i wpisu');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

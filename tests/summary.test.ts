// Podsumowanie roku (#287): sumy, rekordy, strefa czasu Europe/Warsaw, quiz usunięty po grze.
//   npx tsx tests/summary.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym, migracje uruchamia db/index.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-summary-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const { yearSummary, summaryYears, warsawDay } = await import('../src/lib/server/summary.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

for (const [id, name] of [['u_ala', 'Ala Testowa'], ['u_bob', 'Bob Próbny'], ['u_cyla', 'Cyla Przykładowa']]) {
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name, passwordHash: 'x' }).run();
}
const quiz = (id: string, ownerId: string, title: string, created: string) => {
	db.insert(schema.quizzes).values({ id, ownerId, title, settings: schema.DEFAULT_QUIZ_SETTINGS, createdAt: new Date(created) }).run();
	db.insert(schema.quizEvents).values({ quizId: id, userId: ownerId, type: 'created', createdAt: new Date(created) }).run();
};
quiz('q_zwierzeta', 'u_ala', 'Zwierzęta lasu', '2026-03-01T10:00:00Z');
quiz('q_muzyka', 'u_bob', 'Muzyka filmowa', '2026-05-01T10:00:00Z');
quiz('q_stary', 'u_bob', 'Stary quiz', '2025-06-01T10:00:00Z');
quiz('q_nowy', 'u_cyla', 'Nowy, jeszcze nie grany', '2026-11-01T10:00:00Z');

type G = { id: string; quizId: string; ownerId: string; title: string; at: string; players: number; types: Record<string, number>; answers: number; correct: number; wrong: number; avg: number | null };
const game = (g: G) =>
	db.insert(schema.gameStats).values({
		id: g.id, hostId: 'u_ala', quizId: g.quizId, ownerId: g.ownerId, quizTitle: g.title,
		startedAt: new Date(g.at), endedAt: new Date(new Date(g.at).getTime() + 600_000), playerCount: g.players,
		questionCount: Object.values(g.types).reduce((a, b) => a + b, 0), questionTypes: g.types,
		answerCount: g.answers, correctCount: g.correct, wrongCount: g.wrong, avgAnswerMs: g.avg
	}).run();

game({ id: 'g1', quizId: 'q_zwierzeta', ownerId: 'u_ala', title: 'Zwierzęta lasu', at: '2026-06-10T10:00:00Z', players: 25, types: { choice: 4, audio: 1, slide: 1 }, answers: 100, correct: 60, wrong: 30, avg: 3000 });
game({ id: 'g2', quizId: 'q_zwierzeta', ownerId: 'u_ala', title: 'Zwierzęta lasu', at: '2026-06-10T15:00:00Z', players: 22, types: { choice: 5 }, answers: 75, correct: 50, wrong: 25, avg: 5000 });
game({ id: 'g3', quizId: 'q_muzyka', ownerId: 'u_bob', title: 'Muzyka filmowa', at: '2026-09-05T18:00:00Z', players: 45, types: { audio: 3, choice: 2 }, answers: 225, correct: 100, wrong: 100, avg: 4000 });
game({ id: 'g4', quizId: 'q_muzyka', ownerId: 'u_bob', title: 'Muzyka filmowa', at: '2026-09-20T18:00:00Z', players: 10, types: { audio: 5 }, answers: 50, correct: 25, wrong: 25, avg: null });
// 22:30 UTC 31.12 = 23:30 w Polsce → jeszcze 2026; 23:30 UTC 31.12 = 0:30 1.01 w Polsce → już 2027.
game({ id: 'g5', quizId: 'q_stary', ownerId: 'u_bob', title: 'Stary quiz', at: '2026-12-31T22:30:00Z', players: 5, types: { choice: 4 }, answers: 20, correct: 10, wrong: 10, avg: 2000 });
game({ id: 'g6', quizId: 'q_stary', ownerId: 'u_bob', title: 'Stary quiz', at: '2026-12-31T23:30:00Z', players: 70, types: { choice: 4 }, answers: 280, correct: 200, wrong: 80, avg: 2500 });

// Quiz „Muzyka filmowa” usunięty po grach – zostaje w liczbach i w top 3.
db.delete(schema.quizzes).where(eq(schema.quizzes.id, 'q_muzyka')).run();
db.insert(schema.quizEvents).values({ quizId: 'q_muzyka', userId: 'u_bob', type: 'deleted', createdAt: new Date('2026-10-01T10:00:00Z') }).run();

ok(warsawDay(new Date('2026-12-31T23:30:00Z')) === '2027-01-01', 'strefa czasu: 23:30 UTC 31.12 → 1.01 w Polsce');
ok(warsawDay(new Date('2026-06-30T22:30:00Z')) === '2026-07-01', 'strefa czasu latem (UTC+2)');

const now = new Date('2026-12-19T12:00:00Z');
const s = yearSummary(2026, now);
ok(s.games === 5 && s.players === 107, `2026: 5 gier i 107 graczy (${s.games}, ${s.players})`);
ok(s.days === 4, `2026: 4 dni z grami (${s.days})`);
ok(s.calendar['2026-12-31']?.players === 5 && !s.calendar['2027-01-01'], 'gra o 23:30 w Polsce 31.12 w 2026, gra po północy nie');
ok(s.record?.players === 45 && s.record.title === 'Muzyka filmowa' && s.record.day === '2026-09-05', `rekordowa gra (${JSON.stringify(s.record)})`);
ok(s.bestDay?.day === '2026-06-10' && s.bestDay.players === 47 && s.bestDay.games === 2, `najlepszy dzień (${JSON.stringify(s.bestDay)})`);
ok(s.quizzesCreated === 3, `quizy stworzone w 2026, także usunięty (${s.quizzesCreated})`);
ok(s.activeAuthors === 3, `aktywni autorzy: tworzący i grani (${s.activeAuthors})`);
ok(s.audioPct === 37.5, `pytania audio bez slajdów: 9 z 24 (${s.audioPct})`);
ok(s.correctPct === 56.3, `poprawne odpowiedzi: 245 z 435 (${s.correctPct})`);
ok(s.avgAnswerMs === 3845, `średni czas ważony liczbą odpowiedzi (${s.avgAnswerMs})`);
ok(s.top.length === 3 && s.top[0].title === 'Muzyka filmowa' && s.top[0].games === 2 && s.top[0].players === 55 && s.top[0].author === 'Bob Próbny', `top 3: usunięty quiz z tytułem i autorem (${JSON.stringify(s.top[0])})`);
ok(s.top[1].title === 'Zwierzęta lasu' && s.top[1].author === 'Ala Testowa' && s.top[2].title === 'Stary quiz', 'top 3: kolejność gry, potem gracze');
ok(s.list.length === 5 && s.list[0].id === 'g5' && s.list[4].id === 'g1', 'lista gier od najnowszej');
ok(s.statsStart === '2026-06-10' && s.today === '2026-12-19', `start statystyk i dzisiaj (${s.statsStart}, ${s.today})`);
ok(!JSON.stringify(s).includes('example.test'), 'bez adresów e-mail w danych strony');
// #289: typy pytań i plakietki autorów do stories.
ok(s.questionTypes?.choice === 15 && s.questionTypes?.audio === 9 && !('slide' in (s.questionTypes ?? {})), `typy pytań bez slajdów (${JSON.stringify(s.questionTypes)})`);
ok(JSON.stringify(s.authors) === JSON.stringify(['Bob P.', 'Ala T.', 'Cyla P.']), `autorzy: „Imię N.”, najaktywniejsi pierwsi (${JSON.stringify(s.authors)})`);
{
	const { shortName } = await import('../src/lib/server/summary.ts');
	ok(shortName('  Anna   Maria Kowalska ') === 'Anna K.' && shortName('Ania') === 'Ania' && shortName('   ') === '' && shortName('żaneta łąka') === 'żaneta Ł.', 'shortName: imię i pierwsza litera nazwiska');
}

const n = yearSummary(2027, now);
ok(n.games === 1 && n.players === 70 && n.calendar['2027-01-01']?.games === 1, '2027: gra z 23:30 UTC 31.12');
ok(n.quizzesCreated === 0 && n.activeAuthors === 1, '2027: bez nowych quizów, autor granego quizu aktywny');

const e = yearSummary(2025, now);
ok(e.games === 0 && e.players === 0 && e.list.length === 0 && e.record === null && e.top.length === 0, '2025: pusty rok');
ok(e.quizzesCreated === 1, '2025: quiz stworzony w tym roku');

ok(JSON.stringify(summaryYears(now)) === '[2027,2026]', `lata z grami plus bieżący (${summaryYears(now)})`);
ok(JSON.stringify(summaryYears(new Date('2028-02-01T12:00:00Z'))) === '[2028,2027,2026]', 'bieżący rok bez gier też na liście');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

// Podsumowanie roku jednego autora (#295): gry poprowadzone i na jego quizach (także prowadzone przez innych),
// quiz usunięty, okres do dnia podsumowania, isActive, lista aktywnych i slajdy w drugiej osobie.
//   npx tsx tests/summary-author.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym, migracje uruchamia db/index.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-summary-author-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const { authorSummary, isActive, activeUsers } = await import('../src/lib/server/summary.ts');
const { slides2026 } = await import('../src/lib/stories/editions/2026/index.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

for (const [id, name] of [['u_ala', 'Ala Testowa'], ['u_bob', 'Bob Próbny'], ['u_cyla', 'Cyla Przykładowa'], ['u_dan', 'Dan Bezczynny']]) {
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name, passwordHash: 'x' }).run();
}
const quiz = (id: string, ownerId: string, title: string, created: string) => {
	db.insert(schema.quizzes).values({ id, ownerId, title, settings: schema.DEFAULT_QUIZ_SETTINGS, createdAt: new Date(created) }).run();
	db.insert(schema.quizEvents).values({ quizId: id, userId: ownerId, type: 'created', createdAt: new Date(created) }).run();
};
quiz('q_ala', 'u_ala', 'Ptaki Polski', '2026-03-01T10:00:00Z');
quiz('q_ala_del', 'u_ala', 'Rzeki świata', '2026-04-01T10:00:00Z');
quiz('q_ala_old', 'u_ala', 'Stary quiz Ali', '2025-05-01T10:00:00Z');
quiz('q_bob', 'u_bob', 'Planety', '2026-02-01T10:00:00Z');
quiz('q_cyla', 'u_cyla', 'Jeszcze nie grany', '2026-11-01T10:00:00Z');

type G = { id: string; quizId: string; ownerId: string; hostId: string; title: string; at: string; players: number; types: Record<string, number>; answers: number; correct: number; wrong: number; avg: number | null };
const game = (g: G) =>
	db.insert(schema.gameStats).values({
		id: g.id, hostId: g.hostId, quizId: g.quizId, ownerId: g.ownerId, quizTitle: g.title,
		startedAt: new Date(g.at), endedAt: new Date(new Date(g.at).getTime() + 600_000), playerCount: g.players,
		questionCount: Object.values(g.types).reduce((a, b) => a + b, 0), questionTypes: g.types,
		answerCount: g.answers, correctCount: g.correct, wrongCount: g.wrong, avgAnswerMs: g.avg
	}).run();

// Ala prowadzi swój quiz, Bob prowadzi quizy Ali, Ala prowadzi quiz Boba.
game({ id: 'a1', quizId: 'q_ala', ownerId: 'u_ala', hostId: 'u_ala', title: 'Ptaki Polski', at: '2026-06-10T10:00:00Z', players: 20, types: { choice: 3, audio: 1, slide: 1 }, answers: 80, correct: 50, wrong: 30, avg: 4000 });
game({ id: 'a2', quizId: 'q_ala', ownerId: 'u_ala', hostId: 'u_bob', title: 'Ptaki Polski', at: '2026-07-01T10:00:00Z', players: 40, types: { audio: 2, choice: 2 }, answers: 160, correct: 100, wrong: 60, avg: 2000 });
game({ id: 'a3', quizId: 'q_ala_del', ownerId: 'u_ala', hostId: 'u_bob', title: 'Rzeki świata', at: '2026-08-01T10:00:00Z', players: 10, types: { choice: 4 }, answers: 40, correct: 20, wrong: 20, avg: null });
game({ id: 'b1', quizId: 'q_bob', ownerId: 'u_bob', hostId: 'u_ala', title: 'Planety', at: '2026-06-10T15:00:00Z', players: 30, types: { choice: 5 }, answers: 150, correct: 75, wrong: 75, avg: 3000 });
game({ id: 'b2', quizId: 'q_bob', ownerId: 'u_bob', hostId: 'u_bob', title: 'Planety', at: '2026-09-01T10:00:00Z', players: 12, types: { choice: 5 }, answers: 60, correct: 30, wrong: 30, avg: 3000 });
// Po dniu podsumowania (19.12) i po północy w Polsce (już 2027).
game({ id: 'a5', quizId: 'q_ala', ownerId: 'u_ala', hostId: 'u_ala', title: 'Ptaki Polski', at: '2026-12-20T10:00:00Z', players: 15, types: { choice: 2 }, answers: 30, correct: 15, wrong: 15, avg: 1000 });
game({ id: 'a6', quizId: 'q_ala', ownerId: 'u_ala', hostId: 'u_ala', title: 'Ptaki Polski', at: '2026-12-31T23:30:00Z', players: 99, types: { choice: 2 }, answers: 30, correct: 15, wrong: 15, avg: 1000 });

// Quiz „Rzeki świata” usunięty po grze – zostaje w liczbach Ali.
db.delete(schema.quizzes).where(eq(schema.quizzes.id, 'q_ala_del')).run();
db.insert(schema.quizEvents).values({ quizId: 'q_ala_del', userId: 'u_ala', type: 'deleted', createdAt: new Date('2026-10-01T10:00:00Z') }).run();

const now = new Date('2026-12-19T12:00:00Z');
const s = authorSummary('u_ala', 2026, now);
ok(!!s && !!s.author, 'Ala: jest podsumowanie');
if (s?.author) {
	const a = s.author;
	ok(s.games === 4 && a.hosted === 2 && a.quizGames === 3 && a.byOthers === 2, `gry: 4 jej, 2 poprowadzone, 3 na jej quizach, 2 prowadzone przez innych (${s.games}, ${a.hosted}, ${a.quizGames}, ${a.byOthers})`);
	ok(s.players === 70, `gracze tylko w grach na jej quizach, także u Boba i na usuniętym quizie (${s.players})`);
	ok(s.days === 3 && a.quizDays === 3 && s.calendar['2026-06-10']?.games === 2 && s.calendar['2026-06-10']?.players === 50, `kalendarz: gry poprowadzone i na jej quizach (${JSON.stringify(s.calendar)})`);
	ok(s.bestDay?.day === '2026-06-10' && s.bestDay.players === 50, `najlepszy dzień (${JSON.stringify(s.bestDay)})`);
	ok(s.record?.players === 40 && s.record.title === 'Ptaki Polski' && s.record.day === '2026-07-01', `rekord: jej quiz prowadzony przez Boba (${JSON.stringify(s.record)})`);
	ok(s.quizzesCreated === 2, `quizy stworzone w 2026, także usunięty (${s.quizzesCreated})`);
	ok(s.audioPct === 25, `audio bez slajdów, tylko jej quizy: 3 z 12 (${s.audioPct})`);
	ok(s.correctPct === 60.7, `poprawne odpowiedzi na jej quizach: 170 z 280 (${s.correctPct})`);
	ok(s.avgAnswerMs === 2667, `średni czas ważony liczbą odpowiedzi (${s.avgAnswerMs})`);
	ok(s.top.length === 2 && s.top[0].title === 'Ptaki Polski' && s.top[0].games === 2 && s.top[0].players === 60, `top: najczęściej grany jej quiz (${JSON.stringify(s.top)})`);
	ok(s.top[1].title === 'Rzeki świata' && s.top.every((q) => q.author === 'Ala Testowa'), 'top: usunięty quiz z tytułem z gry');
	ok(!s.list.some((g) => g.id === 'b2') && !s.calendar['2026-09-01'], 'bez gier Boba na jego quizie');
	ok(!s.list.some((g) => g.id === 'a5' || g.id === 'a6'), 'domyślnie do dziś: bez gier po 19.12 i z 2027');
	ok(a.until === '2026-12-19', `koniec okresu (${a.until})`);
	ok(!JSON.stringify(s).includes('example.test'), 'bez adresów e-mail w danych');
}

const full = authorSummary('u_ala', 2026, now, '2026-12-31');
ok(full?.games === 5 && full.players === 85 && full.author?.until === '2026-12-31', `okres do 31.12: gra z 20.12 jest, gra z 2027 nie (${full?.games}, ${full?.players})`);
const early = authorSummary('u_ala', 2026, now, '2026-06-30');
ok(early?.games === 2 && early.quizzesCreated === 2 && early.record?.players === 20, `okres do 30.06 (${early?.games}, ${early?.quizzesCreated})`);
const past = authorSummary('u_ala', 2025, now);
ok(past?.games === 0 && past.quizzesCreated === 1 && past.author?.until === '2025-12-31', 'poprzedni rok: do 31.12, quiz stworzony w 2025');

ok(authorSummary('u_nikt', 2026, now) === null, 'nieistniejące konto → null');

// ── isActive ──
ok(isActive('u_ala', 2026, now), 'isActive: Ala (tworzy, prowadzi, jej quizy grane)');
ok(isActive('u_bob', 2026, now), 'isActive: Bob');
ok(isActive('u_cyla', 2026, now), 'isActive: Cyla – tylko stworzyła quiz');
ok(!isActive('u_dan', 2026, now), 'isActive: Dan – nic nie robił');
ok(isActive('u_ala', 2025, now) && !isActive('u_bob', 2025, now), 'isActive 2025: tylko Ala (stary quiz)');
ok(!isActive('u_ala', 2027, now), 'isActive 2027: rok jeszcze się nie zaczął (dzisiaj 19.12.2026)');
ok(isActive('u_ala', 2027, new Date('2027-02-01T12:00:00Z')), 'isActive 2027: gra po północy 31.12 w Polsce');
ok(!isActive('', 2026, now) && !isActive('u_ala', 1999, now), 'isActive: puste id i zły rok');

ok(JSON.stringify(activeUsers(2026, now).map((u) => u.name)) === JSON.stringify(['Ala Testowa', 'Bob Próbny', 'Cyla Przykładowa']), `aktywni w 2026 (${JSON.stringify(activeUsers(2026, now))})`);

// ── Slajdy ──
if (s) {
	const sl = slides2026(s, 'pl');
	const ids = sl.map((x) => x.id);
	ok(JSON.stringify(ids) === JSON.stringify(['start', 'players', 'calendar', 'record', 'questions', 'podium', 'time', 'quizzes', 'end']), `slajdy Ali (${ids})`);
	const text = JSON.stringify(sl);
	ok(text.includes('W 2026 roku na Twoich quizach zagrało') && text.includes('W 3 grach, przez 3 dni.'), 'gracze: druga osoba, gry na jej quizach');
	ok(text.includes('2 nowe quizy i 2 gry prowadzone przez Ciebie.') && text.includes('Inni prowadzący użyli Twoich quizów w 2 grach.'), 'slajd „Twoje quizy”');
	ok(!/Poprowadziłeś|Poprowadziłaś|-aś|Za kulisami|wrapped/i.test(text), 'bez form zależnych od płci, bez „za kulisami” i „Wrapped”');
	for (const lang of ['en', 'uk'] as const) ok(slides2026(s, lang).length === sl.length, `${lang}: te same slajdy`);
}
const cyla = authorSummary('u_cyla', 2026, now);
if (cyla) {
	const ids = slides2026(cyla, 'pl').map((x) => x.id);
	ok(JSON.stringify(ids) === JSON.stringify(['start', 'quizzes', 'end']), `tylko nowy quiz: bez graczy, rekordu i kalendarza (${ids})`);
	ok(JSON.stringify(slides2026(cyla, 'pl')).includes('1 nowy quiz.'), 'liczebnik: „1 nowy quiz”');
}
const bob = authorSummary('u_bob', 2026, now);
if (bob) {
	const t = JSON.stringify(slides2026(bob, 'pl'));
	ok(t.includes('3 gry prowadzone przez Ciebie') && t.includes('Inni prowadzący użyli Twoich quizów w 1 grze.'), `Bob: prowadzone gry i jego quiz u Ali`);
}

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

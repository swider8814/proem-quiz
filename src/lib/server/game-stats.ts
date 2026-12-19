// Trwałe, anonimowe statystyki gier i zdarzenia quizów (#283) – dane pod roczne podsumowania.
// Wpisy nie znikają razem z raportem (90 dni) ani z quizem. Bez nicków, wyników i miejsc graczy.
import { eq, sql } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import type { GameReportData } from './db/schema.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Liczby zbiorcze z danych raportu: pozycje według typu, odpowiedzi, średni czas (ważony liczbą odpowiedzi). */
export function statsFromReportData(d: GameReportData) {
	const questionTypes: Record<string, number> = {};
	let answerCount = 0, correctCount = 0, wrongCount = 0, timeSum = 0, timed = 0;
	const questions = d?.questions ?? [];
	for (const q of questions) {
		const answered = Number(q.answered) || 0;
		questionTypes[q.type] = (questionTypes[q.type] ?? 0) + 1;
		answerCount += answered;
		correctCount += Number(q.correct) || 0;
		wrongCount += Number(q.wrong) || 0;
		if (typeof q.avgMs === 'number' && answered > 0) {
			timeSum += q.avgMs * answered;
			timed += answered;
		}
	}
	return {
		teamMode: !!d?.teamMode,
		questionCount: questions.length,
		questionTypes,
		answerCount,
		correctCount,
		wrongCount,
		avgAnswerMs: timed ? Math.round(timeSum / timed) : null
	};
}

type StatsInput = {
	id: string;
	hostId: string | null;
	quizId: string;
	title: string;
	startedAt: Date;
	endedAt: Date;
	playerCount: number;
	data: GameReportData;
};

/** Zapisuje wpis statystyk gry (w transakcji wywołującego). Quiz, motyw i autor – stan z chwili zapisu. */
export function insertGameStats(tx: Tx, r: StatsInput) {
	const quiz = tx
		.select({ ownerId: schema.quizzes.ownerId, locale: schema.quizzes.locale, themeId: schema.quizzes.themeId })
		.from(schema.quizzes)
		.where(eq(schema.quizzes.id, r.quizId))
		.get();
	const themeSlug = quiz?.themeId ? tx.select({ slug: schema.themes.slug }).from(schema.themes).where(eq(schema.themes.id, quiz.themeId)).get()?.slug ?? null : null;
	return tx
		.insert(schema.gameStats)
		.values({
			id: r.id,
			hostId: r.hostId,
			quizId: r.quizId,
			ownerId: quiz?.ownerId ?? null,
			quizTitle: r.title.slice(0, 120),
			locale: quiz?.locale ?? null,
			themeId: quiz?.themeId ?? null,
			themeSlug,
			startedAt: r.startedAt,
			endedAt: r.endedAt,
			playerCount: r.playerCount,
			...statsFromReportData(r.data)
		})
		.onConflictDoNothing()
		.run().changes;
}

/** Zdarzenie quizu: utworzenie (także kopia) albo usunięcie. userId = autor quizu. */
export function recordQuizEvent(tx: Tx, quizId: string, userId: string | null, type: (typeof schema.QUIZ_EVENT_TYPES)[number], at = new Date()) {
	tx.insert(schema.quizEvents).values({ quizId, userId, type, createdAt: at }).run();
}

const BACKFILL_KEY = 'game_stats_backfilled';

/**
 * Jednorazowo przepisuje istniejące raporty do game_stats (id wpisu = id raportu, więc bez duplikatów;
 * motyw, język i autor z bieżącego quizu). Przy każdym starcie dopisuje zdarzenie „created” quizom, które go
 * nie mają (data = quizzes.createdAt) – obejmuje to istniejące quizy i te dodane poza panelem (np. demo z CLI).
 * Idempotentne – wywoływane przy starcie serwera.
 */
export function backfillStats(): { games: number; quizzes: number } {
	return db.transaction((tx) => {
		let games = 0;
		const done = tx.select({ v: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, BACKFILL_KEY)).get();
		if (!done) {
			for (const r of tx.select().from(schema.gameReports).all()) {
				games += insertGameStats(tx, { id: r.id, hostId: r.hostId, quizId: r.quizId, title: r.title, startedAt: r.startedAt, endedAt: r.endedAt, playerCount: r.playerCount, data: r.data });
			}
			tx.insert(schema.appSettings).values({ key: BACKFILL_KEY, value: String(Date.now()) }).onConflictDoNothing().run();
		}
		const quizzes = tx.run(sql`INSERT INTO quiz_events (quiz_id, user_id, type, created_at)
			SELECT q.id, q.owner_id, 'created', q.created_at FROM quizzes q
			WHERE NOT EXISTS (SELECT 1 FROM quiz_events e WHERE e.quiz_id = q.id AND e.type = 'created')`).changes;
		return { games, quizzes };
	});
}

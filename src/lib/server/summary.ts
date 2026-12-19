// Podsumowanie roku dla admina (#287): liczby z trwałych statystyk (game_stats, quiz_events, users – #283).
// Nie korzysta z game_reports (raporty znikają po 90 dniach). Dni i lata w strefie czasu Europe/Warsaw.
import { and, eq, gte, inArray, lt, min } from 'drizzle-orm';
import { db, schema } from './db/index.js';

export const SUMMARY_TZ = 'Europe/Warsaw';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: SUMMARY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Dzień w Polsce jako 'RRRR-MM-DD' (np. gra o 23:30 UTC 31.12 → '…-01-01'). */
export function warsawDay(d: Date | number): string {
	const p = Object.fromEntries(dayFmt.formatToParts(d).map((x) => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day}`;
}

export const warsawYear = (d: Date | number) => Number(warsawDay(d).slice(0, 4));

/** Przedział czasu na pewno obejmujący cały rok w Polsce (z zapasem doby; dokładny podział – warsawYear). */
function yearRange(year: number) {
	return { from: new Date(Date.UTC(year - 1, 11, 31)), to: new Date(Date.UTC(year + 1, 0, 2)) };
}

export const isSummaryYear = (y: number) => Number.isInteger(y) && y >= 2000 && y <= 2100;

/** Lata z grami w statystykach plus bieżący (od najnowszego). */
export function summaryYears(now = new Date()): number[] {
	const years = new Set<number>([warsawYear(now)]);
	for (const r of db.select({ at: schema.gameStats.startedAt }).from(schema.gameStats).all()) years.add(warsawYear(r.at));
	return [...years].sort((a, b) => b - a);
}

export type SummaryDay = { players: number; games: number };
export type SummaryGame = { id: string; day: string; startedAt: number; title: string; players: number };
export type SummaryTopQuiz = { title: string; games: number; players: number; author: string | null };

export type YearSummary = {
	year: number;
	players: number;
	games: number;
	days: number;
	record: { day: string; title: string; players: number } | null;
	bestDay: { day: string; players: number; games: number } | null;
	quizzesCreated: number;
	activeAuthors: number;
	/** Procent pytań audio wśród rozegranych pytań (bez slajdów); null = brak pytań. */
	audioPct: number | null;
	/** Procent poprawnych wśród ocenianych odpowiedzi (poprawne + błędne); null = brak odpowiedzi. */
	correctPct: number | null;
	/** Średni czas odpowiedzi w ms, ważony liczbą odpowiedzi; null = brak danych. */
	avgAnswerMs: number | null;
	/** Rozegrane pytania według typu (bez slajdów), np. { choice: 40, audio: 12 } (#289). */
	questionTypes?: Record<string, number>;
	/** Najaktywniejsi autorzy roku jako „Imię N.” (najwyżej SUMMARY_AUTHORS, tylko skrót nazwiska) (#289). */
	authors?: string[];
	top: SummaryTopQuiz[];
	/** Wszystkie gry roku, od najnowszej. */
	list: SummaryGame[];
	/** Dni z grami: 'RRRR-MM-DD' → gracze i gry. */
	calendar: Record<string, SummaryDay>;
	/** Pierwszy dzień ze statystykami (najstarsza gra w ogóle); wcześniejsze dni w kalendarzu są wyszarzone. */
	statsStart: string | null;
	today: string;
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Ilu autorów (z imienia) pokazujemy w podsumowaniu w formie stories. */
export const SUMMARY_AUTHORS = 16;

/** „Anna Kowalska” → „Anna K.”, „Ania” → „Ania” (imię najwyżej 20 znaków). Pusta nazwa → ''. */
export function shortName(name: string): string {
	const w = String(name ?? '').trim().split(/\s+/).filter(Boolean);
	if (!w.length) return '';
	const first = [...w[0]].slice(0, 20).join('');
	return w.length > 1 ? `${first} ${[...w[w.length - 1]][0].toLocaleUpperCase('pl-PL')}.` : first;
}

export function yearSummary(year: number, now = new Date()): YearSummary {
	const { from, to } = yearRange(year);
	const games = db
		.select()
		.from(schema.gameStats)
		.where(and(gte(schema.gameStats.startedAt, from), lt(schema.gameStats.startedAt, to)))
		.all()
		.filter((g) => warsawYear(g.startedAt) === year)
		.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());

	const created = db
		.select({ quizId: schema.quizEvents.quizId, userId: schema.quizEvents.userId, at: schema.quizEvents.createdAt })
		.from(schema.quizEvents)
		.where(and(eq(schema.quizEvents.type, 'created'), gte(schema.quizEvents.createdAt, from), lt(schema.quizEvents.createdAt, to)))
		.all()
		.filter((e) => warsawYear(e.at) === year);

	const first = db.select({ at: min(schema.gameStats.startedAt) }).from(schema.gameStats).get()?.at;
	// new Date(): działa i dla Date, i dla surowej liczby ms z SQLite.
	const statsStart = first == null ? null : warsawDay(new Date(first as unknown as number | Date));

	const calendar: Record<string, SummaryDay> = {};
	let players = 0, judged = 0, correct = 0, questions = 0, audio = 0, timeSum = 0, timed = 0;
	let record: YearSummary['record'] = null;
	const byQuiz = new Map<string, { quizId: string | null; title: string; ownerId: string | null; games: number; players: number; last: number }>();
	const authors = new Set<string>();
	/** Aktywność autora w roku: rozegrane gry jego quizów + nowe quizy (kolejność plakietek). */
	const activity = new Map<string, number>();
	const types: Record<string, number> = {};

	for (const g of games) {
		const day = warsawDay(g.startedAt);
		const c = (calendar[day] ??= { players: 0, games: 0 });
		c.players += g.playerCount;
		c.games += 1;
		players += g.playerCount;
		if (!record || g.playerCount > record.players) record = { day, title: g.quizTitle, players: g.playerCount };
		correct += g.correctCount;
		judged += g.correctCount + g.wrongCount;
		for (const [type, n] of Object.entries(g.questionTypes ?? {})) {
			if (type === 'slide' || typeof n !== 'number') continue;
			questions += n;
			if (type === 'audio') audio += n;
			types[type] = (types[type] ?? 0) + n;
		}
		if (g.avgAnswerMs != null && g.answerCount > 0) {
			timeSum += g.avgAnswerMs * g.answerCount;
			timed += g.answerCount;
		}
		if (g.ownerId) {
			authors.add(g.ownerId);
			activity.set(g.ownerId, (activity.get(g.ownerId) ?? 0) + 1);
		}
		// Quiz bez id (nie powinno się zdarzyć) liczymy osobno po tytule.
		const key = g.quizId ? `q:${g.quizId}` : `t:${g.quizTitle}`;
		const q = byQuiz.get(key) ?? { quizId: g.quizId, title: g.quizTitle, ownerId: g.ownerId, games: 0, players: 0, last: 0 };
		q.games += 1;
		q.players += g.playerCount;
		if (g.startedAt.getTime() >= q.last) {
			q.last = g.startedAt.getTime();
			q.title = g.quizTitle;
			q.ownerId = g.ownerId ?? q.ownerId;
		}
		byQuiz.set(key, q);
	}
	for (const e of created) {
		if (!e.userId) continue;
		authors.add(e.userId);
		activity.set(e.userId, (activity.get(e.userId) ?? 0) + 1);
	}
	// Plakietki autorów: najaktywniejsi, potem alfabetycznie; konta usunięte pomijamy.
	const authorIds = [...authors];
	const authorNames = authorIds.length
		? db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, authorIds)).all()
		: [];
	const authorList = authorNames
		.map((u) => ({ name: shortName(u.name), n: activity.get(u.id) ?? 0 }))
		.filter((a) => a.name)
		.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'pl'))
		.slice(0, SUMMARY_AUTHORS)
		.map((a) => a.name);

	let bestDay: YearSummary['bestDay'] = null;
	for (const [day, c] of Object.entries(calendar).sort(([a], [b]) => a.localeCompare(b))) {
		if (!bestDay || c.players > bestDay.players) bestDay = { day, ...c };
	}

	const topRaw = [...byQuiz.values()].sort((a, b) => b.games - a.games || b.players - a.players || b.last - a.last).slice(0, 3);
	// Istniejący quiz: bieżący tytuł i autor. Usunięty: tytuł i autor z ostatniej gry (game_stats).
	const quizIds = topRaw.map((q) => q.quizId).filter((id): id is string => !!id);
	const live = new Map(
		(quizIds.length ? db.select({ id: schema.quizzes.id, title: schema.quizzes.title, ownerId: schema.quizzes.ownerId }).from(schema.quizzes).where(inArray(schema.quizzes.id, quizIds)).all() : []).map((q) => [q.id, q])
	);
	const ownerIds = [...new Set(topRaw.map((q) => (q.quizId && live.get(q.quizId)?.ownerId) || q.ownerId).filter((id): id is string => !!id))];
	const names = new Map(
		(ownerIds.length ? db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, ownerIds)).all() : []).map((u) => [u.id, u.name])
	);
	const top = topRaw.map((q) => {
		const cur = q.quizId ? live.get(q.quizId) : undefined;
		const owner = cur?.ownerId ?? q.ownerId;
		return { title: cur?.title ?? q.title, games: q.games, players: q.players, author: owner ? names.get(owner) ?? null : null };
	});

	return {
		year,
		players,
		games: games.length,
		days: Object.keys(calendar).length,
		record,
		bestDay,
		quizzesCreated: created.length,
		activeAuthors: authors.size,
		audioPct: pct(audio, questions),
		correctPct: pct(correct, judged),
		avgAnswerMs: timed ? Math.round(timeSum / timed) : null,
		questionTypes: types,
		authors: authorList,
		top,
		list: games
			.map((g) => ({ id: g.id, day: warsawDay(g.startedAt), startedAt: g.startedAt.getTime(), title: g.quizTitle, players: g.playerCount }))
			.reverse(),
		calendar,
		statsStart,
		today: warsawDay(now)
	};
}

// Belka „Twoje podsumowanie {rok} jest gotowe” w panelu i lista „Twoje podsumowania” w Moim koncie (#297).
// Belka: bieżący rok (czas polski, więc znika sama 1 stycznia), rok opublikowany, przełącznik „Udostępnij autorom” (#302)
// włączony i migawka autora (był aktywny). Admin widzi belkę także bez własnej migawki – z linkiem do podsumowania aplikacji.
// „Obejrzane” i „ukryte” zapisujemy na serwerze (summary_views), więc działają na każdym urządzeniu.
import { and, eq } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { warsawYear } from './summary.js';
import { isPublished, isShared, readSnapshot } from './summary-publish.js';

export type SummaryBanner = { year: number; mine: boolean; seen: boolean; app: boolean; preview?: boolean };

const viewRow = (year: number, userId: string) =>
	db
		.select({ seenAt: schema.summaryViews.seenAt, hiddenAt: schema.summaryViews.hiddenAt })
		.from(schema.summaryViews)
		.where(and(eq(schema.summaryViews.year, year), eq(schema.summaryViews.userId, userId)))
		.get();

/** Belka nad listą quizów albo null (brak podsumowania, rok nieudostępniony, belka schowana). */
export function summaryBanner(user: { id: string; role: string }, now = new Date()): SummaryBanner | null {
	const year = warsawYear(now);
	if (!isPublished(year) || !isShared(year)) return null;
	const mine = !!readSnapshot(year, user.id);
	const app = user.role === 'admin';
	if (!mine && !app) return null;
	const v = viewRow(year, user.id);
	if (v?.hiddenAt) return null;
	return { year, mine, seen: !!v?.seenAt, app };
}

/**
 * Podgląd belki dla admina (#310): /panel?podglad-belki=1 („Obejrzyj”) albo =obejrzane („Obejrzyj ponownie”).
 * Belka bieżącego roku tak, jak zobaczy ją autor – niezależnie od publikacji, przełącznika, migawki i schowania.
 * Niczego nie zapisuje. Inna rola albo inna wartość parametru = null (zwykła belka, bez błędu).
 */
export function previewSummaryBanner(user: { role: string }, param: string | null, now = new Date()): SummaryBanner | null {
	if (user.role !== 'admin' || (param !== '1' && param !== 'obejrzane')) return null;
	return { year: warsawYear(now), mine: true, seen: param === 'obejrzane', app: false, preview: true };
}

function saveView(year: number, userId: string, set: { seenAt?: Date; hiddenAt?: Date }): void {
	db.insert(schema.summaryViews)
		.values({ year, userId, ...set })
		.onConflictDoUpdate({ target: [schema.summaryViews.year, schema.summaryViews.userId], set })
		.run();
}

/** Autor otworzył swoje opublikowane podsumowanie – belka pokaże „Obejrzyj ponownie”. */
export function markSummarySeen(userId: string, year: number, now = new Date()): void {
	if (isPublished(year) && readSnapshot(year, userId)) saveView(year, userId, { seenAt: now });
}

/** Krzyżyk na belce: chowa ją dla tego konta do końca bieżącego roku. false = nie było czego chować. */
export function hideSummaryBanner(user: { id: string; role: string }, now = new Date()): boolean {
	const b = summaryBanner(user, now);
	if (!b) return false;
	saveView(b.year, user.id, { hiddenAt: now });
	return true;
}

/** Lata z opublikowanym i udostępnionym podsumowaniem, w których autor był aktywny (ma migawkę). Od najnowszego. */
export function mySummaryYears(userId: string): number[] {
	const s = schema.summarySnapshots;
	const years = db.selectDistinct({ year: s.year }).from(s).where(eq(s.userId, userId)).all().map((r) => r.year);
	return years.filter((y) => isShared(y) && isPublished(y)).sort((a, b) => b - a);
}

// Przewodniki: zapis „widziane” na koncie (users.seen_tours) i wyłączenie w testach automatycznych.
// Odczyt i zapis są synchroniczne (better-sqlite3), więc dwa równoległe żądania nie gubią sobie zmian.
import { eq } from 'drizzle-orm';
import { db, schema } from './db/index.js';
import { TOUR_IDS, normalizeSeen, type TourId } from '../tour/ids.js';

/** TOURS_DISABLED=1 (ustawia startServer w testach) – przewodniki nie startują, istniejące testy UI nie widzą dymków. */
export const toursEnabled = () => process.env.TOURS_DISABLED !== '1';

export function seenTours(userId: string): TourId[] {
	const row = db.select({ seen: schema.users.seenTours }).from(schema.users).where(eq(schema.users.id, userId)).get();
	return normalizeSeen(row?.seen);
}

/** seen=true – oznacza przewodnik jako widziany; seen=false – reset (przewodnik pokaże się znowu). */
export function setTourSeen(userId: string, id: TourId, seen: boolean): TourId[] {
	const cur = seenTours(userId);
	const next = seen ? TOUR_IDS.filter((t) => t === id || cur.includes(t)) : cur.filter((t) => t !== id);
	db.update(schema.users).set({ seenTours: next }).where(eq(schema.users.id, userId)).run();
	return next;
}

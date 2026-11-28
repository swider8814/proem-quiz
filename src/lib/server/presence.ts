// Kto ma teraz otwarty edytor danego quizu. Edytor co kilkanaście sekund wysyła „jestem” (HTTP, bez
// WebSocketu – Socket.IO obsługuje gry, a edytor nie potrzebuje natychmiastowości). Stan tylko w pamięci:
// restart serwera czyści listę, a edytory uzupełniają ją przy następnym sygnale.

/** Po tylu ms bez sygnału karta znika z listy (uśpiony laptop, zamknięta karta bez pożegnania). */
export const PRESENCE_TTL_MS = 35_000;
const MAX_TABS_PER_QUIZ = 50;

type Tab = { userId: string; name: string; canEdit: boolean; seen: number };
const quizzes = new Map<string, Map<string, Tab>>();
/** Ostatni zapis quizu: kto i jaka wersja – edytor bez zmian może od razu wczytać nowszą wersję. */
const lastSave = new Map<string, { userId: string; name: string; version: number }>();

function prune(quizId: string, now: number) {
	const tabs = quizzes.get(quizId);
	if (!tabs) return;
	for (const [id, t] of tabs) if (now - t.seen > PRESENCE_TTL_MS) tabs.delete(id);
	if (!tabs.size) quizzes.delete(quizId);
}

export function presencePing(quizId: string, tabId: string, user: { id: string; name: string }, canEdit: boolean) {
	const now = Date.now();
	prune(quizId, now);
	let tabs = quizzes.get(quizId);
	if (!tabs) quizzes.set(quizId, (tabs = new Map()));
	if (tabs.has(tabId) || tabs.size < MAX_TABS_PER_QUIZ) tabs.set(tabId, { userId: user.id, name: user.name, canEdit, seen: now });
	const others = [...tabs.entries()]
		.filter(([id]) => id !== tabId)
		.map(([, t]) => ({ name: t.name, me: t.userId === user.id, canEdit: t.canEdit }));
	// Własny zapis (np. „w tle” przy odświeżeniu, inna własna karta) nie jest „nowszą wersją kogoś innego”.
	const ls = lastSave.get(quizId);
	return { others, lastSave: ls ? { name: ls.name, version: ls.version, mine: ls.userId === user.id } : null };
}

export function presenceLeave(quizId: string, tabId: string, userId: string) {
	const tabs = quizzes.get(quizId);
	// Tylko własna karta – cudzego identyfikatora nie da się „wylogować” z listy.
	if (tabs?.get(tabId)?.userId === userId) tabs.delete(tabId);
	prune(quizId, Date.now());
}

export function noteSave(quizId: string, user: { id: string; name: string }, version: number) {
	lastSave.set(quizId, { userId: user.id, name: user.name, version });
	if (lastSave.size > 5000) lastSave.delete(lastSave.keys().next().value!);
}

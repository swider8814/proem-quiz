// Symulator graczy (#162): dane dla strony administratora. Bez importów z aliasów – test (tsx) czyta ten plik wprost.
//
// Klucz odpowiedzi trafia WYŁĄCZNIE do strony symulatora (load() tylko dla administratora). Przez Socket.IO
// gracza nigdy nie płynie – boty łączą się jak telefony i dostają tylko to, co dostaje każdy gracz.
import type { AnswerKey } from '../game/bots.js';

type GameLike = {
	pin: string;
	state: string;
	quiz: {
		title: string;
		settings: { teamMode?: boolean; nicknameMode?: string };
		questions: { type: string; data: Record<string, unknown> }[];
	};
	orderMaps: Map<number, { correct: string[] }>;
	/** Od kiedy gra nie ma żadnego okna prowadzącego (0 = prowadzący jest połączony). */
	hostGoneAt?: number;
	activePlayers(): unknown[];
};
type RegistryLike = { games: Map<string, GameLike>; get(pin: string): GameLike | null; remove(pin: string): void };

function registry(): RegistryLike | null {
	return (globalThis as { __proemQuizGames?: RegistryLike }).__proemQuizGames ?? null;
}

/** Trwające gry (bez zakończonych) – do listy wyboru w symulatorze. */
export function activeGames() {
	const r = registry();
	if (!r) return [];
	return [...r.games.values()]
		.filter((g) => g.state !== 'ended')
		.map((g) => ({
			pin: g.pin,
			title: g.quiz.title,
			state: g.state,
			players: g.activePlayers().length,
			// Pełne minuty bez okna prowadzącego; null = ktoś prowadzi grę (#219).
			hostGoneMin: g.hostGoneAt ? Math.floor((Date.now() - g.hostGoneAt) / 60_000) : null
		}));
}

/**
 * Zakończenie gry z symulatora (#219) – tylko administrator (sprawdza akcja strony). Usuwa grę jak „Zamknij grę”
 * prowadzącego: telefony i okna prowadzącego zostają rozłączone. Zwraca false, gdy takiej gry nie ma.
 */
export function endGame(pin: string): boolean {
	const r = registry();
	if (!r || !/^\d{6}$/.test(pin) || !r.get(pin)) return false;
	r.remove(pin);
	return true;
}

/**
 * Poprawne odpowiedzi dla każdego pytania gry, w kolejności i z tasowaniem TEJ gry
 * (losowa kolejność pytań i odpowiedzi, losowe id elementów w pytaniach „order”).
 */
export function answerKeys(game: GameLike): AnswerKey[] {
	return game.quiz.questions.map((q, i): AnswerKey => {
		const d = q.data ?? {};
		switch (q.type) {
			case 'choice':
			case 'audio':
				return { type: q.type, correct: Array.isArray(d.correct) ? (d.correct as number[]) : [] };
			case 'truefalse':
				return { type: q.type, correct: d.correct === true };
			case 'text':
				return { type: q.type, accepted: Array.isArray(d.accepted) ? (d.accepted as string[]) : [] };
			case 'order':
				return { type: q.type, order: game.orderMaps.get(i)?.correct ?? [] };
			case 'slider':
				return { type: q.type, value: typeof d.correct === 'number' ? d.correct : undefined };
			case 'poll':
				return { type: q.type };
			default:
				return null;
		}
	});
}

/** Wybrana gra dla strony symulatora albo null (brak gry / zakończona). */
export function simulatorGame(pin: string) {
	const game = /^\d{6}$/.test(pin) ? registry()?.get(pin) ?? null : null;
	if (!game || game.state === 'ended') return null;
	return {
		pin: game.pin,
		title: game.quiz.title,
		state: game.state,
		teamMode: !!game.quiz.settings.teamMode,
		keys: answerKeys(game)
	};
}

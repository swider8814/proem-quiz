// Silnik gry na żywo. Cały stan w pamięci procesu; czas i punkty liczy WYŁĄCZNIE serwer.
// Zasada bezpieczeństwa: poprawne odpowiedzi nie opuszczają serwera przed końcem pytania.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { cleanNick, textMatches } from './text.js';
import { isProfane } from './profanity.js';
import { randomNick } from './nicks.js';
import { translit } from './translit.js';

/** Domyślne odliczanie przed pytaniem (gdy quiz nie ma ustawienia). */
export const INTRO_MS = 5000;
/** Domyślny czas na naradę drużyny (s) – jak domyślne `teamTalk` w ustawieniach quizu (src/lib/server/quizzes.ts). */
export const TEAM_TALK_S = 10;
/**
 * Części fazy przed pytaniem (#155): najpierw odliczanie z ustawień quizu (0 … 10 s, pytanie widać),
 * potem – tylko w trybie drużynowym – osobna narada (odpowiedzi widać, odpowiadać jeszcze nie można).
 * Każda część trwa dokładnie tyle, ile ustawiono; ekrany pokazują dwa osobne liczniki.
 */
export const introParts = (settings) => {
	const s = Number(settings?.countdown);
	const countMs = Number.isInteger(s) && s >= 0 && s <= 10 ? s * 1000 : INTRO_MS;
	const t = settings?.teamTalk === undefined || settings?.teamTalk === null ? TEAM_TALK_S : Number(settings.teamTalk);
	const talkMs = settings?.teamMode && Number.isInteger(t) && t > 0 && t <= 30 ? t * 1000 : 0;
	return { countMs, talkMs };
};
/** Cała faza przed pytaniem: odliczanie + narada. */
export const introMs = (settings) => {
	const { countMs, talkMs } = introParts(settings);
	return countMs + talkMs;
};
export const MAX_MEMBERS = 6;
/** Liczba awatarów (jak AVATAR_COUNT w Avatar.svelte). */
export const AVATARS = 24;
/** Pytania bez oceny (ankieta) nie zmieniają punktów ani serii. */
const UNGRADED = new Set(['poll']);
/** Tolerancja suwaka jako część zakresu. */
const SLIDER_MARGIN = { none: 0, low: 0.05, medium: 0.1, high: 0.2 };
const sliderMargin = (d) => (d.max - d.min) * (SLIDER_MARGIN[d.margin] ?? 0);
const GRACE_MS = 600; // opóźnienie sieci przy odpowiedzi tuż przed końcem
const MAX_PLAYERS = 300;
/** Stopniowe odsłanianie obrazka (tylko ekran prowadzącego): typy z odpowiedzią i siatka pól wybrana w pytaniu. */
const IMAGE_REVEAL_TYPES = new Set(['choice', 'truefalse', 'text', 'slider']);
/** Rozmiar siatki (`data.imageRevealGrid`, #144) → kolumny × wiersze. */
export const REVEAL_GRIDS = new Map([
	['small', { cols: 4, rows: 3 }],
	['medium', { cols: 6, rows: 4 }],
	['large', { cols: 8, rows: 6 }]
]);
/** Stare pytania bez pola (i każda nieznana wartość) – siatka 8×6 jak dotąd. */
export const revealGrid = (data) => REVEAL_GRIDS.get(data?.imageRevealGrid) ?? REVEAL_GRIDS.get('large');
/** Czas odsłaniania: czas pytania minus zapas (10%, nie mniej niż 1,5 s) – na końcu obrazek widać w całości. */
export const imageRevealMs = (timeLimitS) => {
	const ms = timeLimitS * 1000;
	return Math.max(0, ms - Math.max(1500, Math.round(ms * 0.1)));
};
const hasImageReveal = (q) => !!q?.imageUrl && q.data?.imageReveal === true && IMAGE_REVEAL_TYPES.has(q.type);
const MAX_GAMES_PER_USER = 3;
/** Najwięcej naraz czekających „Popraw nazwę” (jednorazowych przepustek) w jednej grze. */
const MAX_FIX_PASSES = 50;
const isBool = (v) => typeof v === 'boolean';
/** Ustawienia, które prowadzący może zmienić w poczekalni: klucz → sprawdzenie wartości. */
export const LOBBY_SETTINGS = new Map([
	['teamMode', isBool],
	['teamTalk', (v) => Number.isInteger(v) && v >= 0 && v <= 30],
	['musicLobby', isBool],
	['musicQuestions', isBool],
	['streakBonus', isBool],
	['lateJoin', isBool],
	['shuffleQuestions', isBool],
	['shuffleAnswers', isBool],
	['phoneAnswerText', isBool],
	['playerLanguage', isBool],
	['podiumPlaces', (v) => v === 3 || v === 10] // plansza na koniec gry: tylko podium albo pierwsza dziesiątka
]);
const IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const ENDED_TTL_MS = 15 * 60 * 1000;
/** Porzucona gra: tyle czasu bez żadnego okna prowadzącego (ekran widzów dostaje stan przez to okno) – #219. */
export const HOST_GONE_TTL_MS = 15 * 60 * 1000;
/**
 * Zapas na wypadek braku sygnału `host:winners-shown` (#273): tyle po końcu gry telefony same dostają miejsca.
 * Animacja planszy zwycięzców do 1. miejsca trwa najwyżej kilkanaście sekund.
 */
export const WINNERS_FALLBACK_MS = 45_000;

const sha = (s) => createHash('sha256').update(String(s)).digest();
const shaHex = (s) => createHash('sha256').update(String(s)).digest('hex');
const token = () => randomBytes(24).toString('base64url');
const shortId = () => randomBytes(6).toString('base64url');

/** Porównanie tokenów w stałym czasie. */
export function tokenMatches(hash, candidate) {
	if (typeof candidate !== 'string' || candidate.length > 200) return false;
	return timingSafeEqual(hash, sha(candidate));
}

function shuffle(arr) {
	const a = [...arr];
	for (let i = a.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}

/**
 * Losowa kolejność na start gry (ustawienia quizu):
 *  - pytania: tasujemy tylko pytania, slajdy zostają na swoich miejscach (np. powitanie na początku);
 *  - odpowiedzi ABCD/audio/ankieta: razem z obrazkami, poprawne indeksy przeliczone.
 */
export function shuffled(quiz) {
	let questions = quiz.questions;
	if (quiz.settings?.shuffleQuestions) {
		const pos = questions.map((q, i) => (q.type === 'slide' ? -1 : i)).filter((i) => i >= 0);
		const mixed = shuffle(pos.map((i) => questions[i]));
		questions = [...questions];
		pos.forEach((i, k) => (questions[i] = mixed[k]));
	}
	if (quiz.settings?.shuffleAnswers) {
		questions = questions.map((q) => {
			const d = q.data;
			if (!['choice', 'audio', 'poll'].includes(q.type) || !Array.isArray(d?.answers)) return q;
			const perm = shuffle(d.answers.map((_, i) => i));
			const data = { ...d, answers: perm.map((i) => d.answers[i]) };
			if (Array.isArray(d.images)) data.images = perm.map((i) => d.images[i] ?? null);
			// Opisy obrazków (czytnik ekranu) tą samą permutacją – inaczej opis trafiłby do innego przycisku niż obrazek.
			if (Array.isArray(d.alts)) data.alts = perm.map((i) => d.alts[i] ?? null);
			if (Array.isArray(d.correct)) data.correct = d.correct.map((c) => perm.indexOf(c)).sort((a, b) => a - b);
			return { ...q, data };
		});
	}
	return questions === quiz.questions ? quiz : { ...quiz, questions };
}

/**
 * @typedef {{
 *   id: string, type: 'choice'|'truefalse'|'audio'|'text'|'order'|'poll'|'slider'|'slide', prompt: string,
 *   promptTranslation?: string|null, imageUrl?: string|null, timeLimit: number, multiplier: number, data: any
 * }} QuestionSnap
 * @typedef {{
 *   quizId: string, title: string, locale: 'pl'|'en'|'uk',
 *   settings: { countdown?: number, playerLanguage?: boolean, streakBonus: boolean, nicknameMode: 'random-or-custom'|'random-only'|'custom-only', teamMode: boolean, lateJoin: boolean, phoneAnswerText: boolean },
 *   theme: any, blockedWords: string[], questions: QuestionSnap[]
 * }} QuizSnapshot
 */

export class Game {
	/** @param {QuizSnapshot} quiz @param {string} ownerId */
	constructor(pin, quiz, ownerId, io) {
		this.pin = pin;
		/** Quiz przed tasowaniem – zmiana ustawień w poczekalni (losowa kolejność) tasuje od nowa. */
		this.source = quiz;
		this.quiz = shuffled(quiz);
		this.ownerId = ownerId;
		this.io = io;
		this.hostTokenHash = null;
		/** @type {'lobby'|'intro'|'question'|'reveal'|'leaderboard'|'ended'} */
		this.state = 'lobby';
		this.index = -1;
		this.openedAt = 0;
		this.deadline = 0;
		this.timer = null;
		/** @type {Map<string, any>} */
		this.players = new Map();
		this.bannedDevices = new Set();
		/**
		 * Dołączanie ustawione przez prowadzącego (kłódka): null = według ustawień quizu (poczekalnia otwarta,
		 * po starcie – „dołączanie po starcie”), true / false = prowadzący otworzył / zamknął.
		 */
		this.joinOverride = null;
		/**
		 * „Popraw nazwę”: gracz usunięty bez blokady dostaje jednorazową przepustkę, która pozwala wejść ponownie
		 * także do zamkniętej gry. Klucz = skrót przepustki; tokenKey = skrót starego tokenu gracza (telefon,
		 * który był wtedy offline, dostaje przepustkę przy próbie powrotu starym tokenem).
		 * @type {Map<string, { pass: string, tokenKey: string, nick: string, members: string[] }>}
		 */
		this.fixPasses = new Map();
		this.lastActivity = Date.now();
		/**
		 * Okna prowadzącego połączone z grą i chwila, od której nie ma żadnego (0 = prowadzący jest).
		 * Liczymy od utworzenia gry – gra, do której okno prowadzącego nigdy się nie połączyło, też jest porzucona.
		 */
		this.hostSockets = 0;
		this.hostGoneAt = Date.now();
		this.endedAt = 0;
		/**
		 * Plansza zwycięzców pokazała już 1. miejsce (#273). Do tej chwili telefony po końcu gry nie dostają
		 * miejsca ani rankingu – gracz nie może poznać wyniku wcześniej niż sala.
		 */
		this.winnersRevealed = false;
		this.winnersTimer = null;
		this.startedAt = 0;
		/** Wywoływane raz po zakończeniu rozegranej gry z raportem (zapis do bazy po stronie aplikacji). */
		this.onEnd = null;
		this.reported = false;
		this.buildOrderMaps();
	}

	/** Kolejność elementów w pytaniach "order" – losowe id per gra, żeby id nie zdradzały kolejności. */
	buildOrderMaps() {
		this.orderMaps = new Map();
		// Kolejność znikania pól zasłaniających obrazek – losowana per pytanie w każdej grze (stała po odświeżeniu ekranu).
		// Przebudowywana razem z orderMaps, gdy ustawienia z poczekalni zmienią kolejność pytań (#133).
		this.revealOrders = new Map();
		this.quiz.questions.forEach((q, i) => {
			if (q.type === 'order') {
				const items = q.data.items.map((label) => ({ id: shortId(), label }));
				this.orderMaps.set(i, { correct: items.map((it) => it.id), shuffled: shuffle(items) });
			}
			if (hasImageReveal(q)) {
				const { cols, rows } = revealGrid(q.data);
				this.revealOrders.set(i, { cols, rows, order: shuffle([...Array(cols * rows).keys()]) });
			}
		});
	}

	/**
	 * Zmiana ustawień tej gry z poczekalni (polecenie prowadzącego `host:settings`). Quiz w bazie się nie zmienia.
	 * Dane od klienta są niezaufane: tylko znane klucze i właściwe typy, inaczej całość jest odrzucana.
	 * Tryb drużynowy – tylko w pustej poczekalni (gracze dołączyli formularzem dla innego trybu).
	 * @returns {string|null} kod błędu albo null
	 */
	updateSettings(patch) {
		if (this.state !== 'lobby') return 'invalid-state';
		if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return 'invalid';
		const keys = Object.keys(patch);
		if (keys.length === 0 || keys.length > LOBBY_SETTINGS.size) return 'invalid';
		const next = { ...this.quiz.settings };
		for (const k of keys) {
			const check = LOBBY_SETTINGS.get(k);
			const v = patch[k];
			if (!check || !check(v)) return 'invalid';
			next[k] = v;
		}
		if (next.teamMode !== this.quiz.settings.teamMode && this.activePlayers().length > 0) return 'players-joined';
		const reshuffle = next.shuffleQuestions !== this.quiz.settings.shuffleQuestions || next.shuffleAnswers !== this.quiz.settings.shuffleAnswers;
		this.source = { ...this.source, settings: next };
		if (reshuffle) {
			this.quiz = shuffled(this.source);
			this.buildOrderMaps();
		} else {
			this.quiz = { ...this.quiz, settings: next };
		}
		this.touch();
		this.broadcastAll(); // prowadzący, ekran widzów (przez okno prowadzącego) i telefony w poczekalni
		return null;
	}

	issueHostToken() {
		const t = token();
		this.hostTokenHash = sha(t);
		return t;
	}

	get hostRoom() { return `h:${this.pin}`; }
	get playerRoom() { return `p:${this.pin}`; }
	get question() { return this.quiz.questions[this.index]; }
	touch() { this.lastActivity = Date.now(); }

	/** Połączyło się okno prowadzącego – gra nie jest porzucona. */
	hostJoined() {
		this.hostSockets++;
		this.hostGoneAt = 0;
	}

	/** Rozłączyło się okno prowadzącego; po ostatnim zaczyna się odliczanie do usunięcia gry (sweep). */
	hostLeft() {
		this.hostSockets = Math.max(0, this.hostSockets - 1);
		if (this.hostSockets === 0) this.hostGoneAt = Date.now();
	}

	// ── Gracze ──────────────────────────────────────────────────────────

	takenNicks(exceptId) {
		return new Set([...this.players.values()].filter((p) => p.id !== exceptId && !p.kicked).map((p) => p.nick.toLowerCase()));
	}

	/** Dołączanie otwarte według ustawień quizu (bez kłódki prowadzącego). */
	defaultJoinOpen() {
		return this.state === 'lobby' || !!this.quiz.settings.lateJoin;
	}

	/** Czy nowi gracze mogą teraz dołączyć (kłódka prowadzącego albo ustawienia quizu). */
	joinOpen() {
		if (this.state === 'ended') return false;
		return this.joinOverride ?? this.defaultJoinOpen();
	}

	/**
	 * Kłódka prowadzącego (`host:lock`). Wartość równa domyślnej kasuje ręczne ustawienie – np. otwarcie
	 * w poczekalni nie otwiera gry po starcie, gdy quiz nie pozwala dołączać w trakcie.
	 * @returns {string|null} kod błędu albo null
	 */
	setJoinOpen(open) {
		if (typeof open !== 'boolean') return 'invalid';
		if (this.state === 'ended') return 'invalid-state';
		this.joinOverride = open === this.defaultJoinOpen() ? null : open;
		this.touch();
		this.broadcastLobby();
		return null;
	}

	/** Ważna przepustka „Popraw nazwę” (bez zużywania). */
	fixPass(pass) {
		if (typeof pass !== 'string' || pass.length === 0 || pass.length > 100) return null;
		return this.fixPasses.get(shaHex(pass)) ?? null;
	}

	/** Przepustka dla telefonu, który wraca starym tokenem gracza usuniętego przez „Popraw nazwę”. */
	fixPassForToken(t) {
		if (typeof t !== 'string' || t.length > 200) return null;
		const key = shaHex(t);
		for (const f of this.fixPasses.values()) if (f.tokenKey === key) return f;
		return null;
	}

	/**
	 * Powód odmowy dołączenia albo null. Ważna przepustka „Popraw nazwę” omija kłódkę i „gra już trwa”.
	 * @returns {string|null}
	 */
	joinBlock(pass) {
		if (this.state === 'ended') return 'game-ended';
		if (this.fixPass(pass) || this.joinOpen()) return null;
		// Po starcie bez kłódki prowadzącego (quiz nie pozwala dołączać w trakcie) – dotychczasowy komunikat.
		return this.joinOverride === null && this.state !== 'lobby' ? 'started' : 'locked';
	}

	/**
	 * Sprawdzenie nicka i członków drużyny (dołączanie i zmiana nazwy przez prowadzącego).
	 * @returns {{ error: string } | { nick: string, members: string[] }}
	 */
	checkNames({ nick, random, members, avatar = null, byHost = false }, exceptId = null) {
		let finalNick;
		const mode = this.quiz.settings.nicknameMode;
		// „Tylko własny”: gracz musi wpisać imię/nick – prośba o losowy jest ignorowana (sprawdzamy wpisany).
		// Tryb „tylko losowe nicki” dotyczy graczy – prowadzący poprawiający nazwę może ją wpisać (byHost).
		if (!byHost && (mode === 'random-only' || (random && mode !== 'custom-only'))) {
			finalNick = randomNick(this.quiz.locale, this.takenNicks(exceptId), avatar);
		} else {
			const typed = cleanNick(nick);
			finalNick = this.readableNick(typed);
			if (finalNick.length < 2) return { error: 'nick-short' };
			if (isProfane(typed, this.quiz.blockedWords) || isProfane(finalNick, this.quiz.blockedWords)) return { error: 'nick-blocked' };
			if (this.takenNicks(exceptId).has(finalNick.toLowerCase())) return { error: 'nick-taken' };
		}
		// Drużyna: opcjonalne imiona członków (tylko w trybie drużynowym), te same zasady co nicki.
		let team = [];
		if (this.quiz.settings.teamMode && Array.isArray(members)) {
			const typedTeam = members.slice(0, 20).map(cleanNick).filter((m) => m.length > 0).slice(0, MAX_MEMBERS);
			team = typedTeam.map((m) => this.readableNick(m));
			if ([...typedTeam, ...team].some((m) => isProfane(m, this.quiz.blockedWords))) return { error: 'nick-blocked' };
		}
		return { nick: finalNick, members: team };
	}

	/** @returns {{ error: string } | { player: any, token: string }} */
	addPlayer({ nick, random, deviceId, members, avatar, pass }) {
		const block = this.joinBlock(pass);
		if (block) return { error: block };
		if (deviceId && this.bannedDevices.has(deviceId)) return { error: 'removed' };
		const active = [...this.players.values()].filter((p) => !p.kicked).length;
		if (active >= MAX_PLAYERS) return { error: 'full' };

		// Najpierw awatar (wybrany albo wylosowany), potem losowy nick z jego zwierzęciem (#198).
		const av = this.avatarFor(avatar);
		const names = this.checkNames({ nick, random, members, avatar: av });
		if ('error' in names) return names;
		const finalNick = names.nick;
		const team = names.members;
		// Przepustka zużyta dopiero po udanym dołączeniu (literówka w nowej nazwie nie odbiera prawa powrotu).
		if (this.fixPass(pass)) this.fixPasses.delete(shaHex(pass));
		const t = token();
		const player = {
			id: shortId(),
			tokenHash: sha(t),
			deviceId: typeof deviceId === 'string' ? deviceId.slice(0, 64) : null,
			nick: finalNick,
			members: team,
			avatar: av,
			score: 0,
			streak: 0,
			totalTime: 0,
			answers: new Map(), // index -> { value, correct, points, elapsed }
			socketId: null,
			connected: false,
			kicked: false,
			joinedAt: Date.now()
		};
		this.players.set(player.id, player);
		this.touch();
		return { player, token: t };
	}

	/**
	 * Awatar gracza: wybrany (poprawny numer) albo wylosowany; null, gdy quiz ma wyłączone awatary.
	 * @param {unknown} avatar
	 * @returns {number|null}
	 */
	avatarFor(avatar) {
		if (this.quiz.settings.avatars === false) return null;
		return Number.isInteger(avatar) && avatar >= 0 && avatar < AVATARS ? avatar : randomInt(AVATARS);
	}

	/**
	 * Nick do pokazania na sali: w quizie po polsku / angielsku cyrylica → łacina (prowadzący musi go przeczytać),
	 * w quizie po ukraińsku bez zmian. Ponowne cleanNick – transliteracja wydłuża tekst (Щ → Shch), limit 20 znaków.
	 * @param {string} s nick po cleanNick
	 */
	readableNick(s) {
		return this.quiz.locale === 'uk' ? s : cleanNick(translit(s));
	}

	findByToken(t) {
		for (const p of this.players.values()) if (!p.kicked && tokenMatches(p.tokenHash, t)) return p;
		return null;
	}

	/**
	 * Definitywne wyjście (wyrzucenie albo „Opuść grę”): rekord i historia odpowiedzi są usuwane z pamięci.
	 * Limit 300 dotyczy aktywnych graczy – bez tego wielokrotna wymiana składu zostawiała w `players`
	 * coraz więcej rekordów, a każdy przegląd mapy obciążał proces obsługujący wszystkie gry.
	 * Zwykła utrata sieci NIE usuwa gracza (wraca tokenem). Blokada urządzenia zostaje w `bannedDevices`.
	 */
	removePlayer(p) {
		p.kicked = true; // dla referencji trzymanych jeszcze przez trwające handlery
		p.connected = false;
		p.socketId = null;
		this.players.delete(p.id);
	}

	/**
	 * Usunięcie gracza przez prowadzącego.
	 *  - 'ban' – urządzenie nie dołączy ponownie (np. nieodpowiedni nick);
	 *  - 'fix' – „Popraw nazwę”: bez blokady, telefon dostaje jednorazową przepustkę do ponownego dołączenia
	 *    (działa też przy zamkniętym dołączaniu). Punkty przepadają – w trakcie gry lepiej zmienić nazwę.
	 */
	kick(playerId, mode = 'ban') {
		const p = this.players.get(playerId);
		if (!p || p.kicked) return false;
		let fix = null;
		if (mode === 'fix') {
			const pass = token();
			fix = { pass, tokenKey: p.tokenHash.toString('hex'), nick: p.nick, members: p.members ?? [] };
			if (this.fixPasses.size >= MAX_FIX_PASSES) this.fixPasses.delete(this.fixPasses.keys().next().value);
			this.fixPasses.set(shaHex(pass), fix);
		} else if (p.deviceId) this.bannedDevices.add(p.deviceId);
		if (p.socketId) {
			const s = this.io.sockets.get(p.socketId);
			s?.emit('kicked', fix ? { fix: true, pass: fix.pass, nick: fix.nick, members: fix.members } : undefined);
			s?.leave(this.playerRoom);
			s?.disconnect(true);
		}
		this.removePlayer(p);
		this.broadcastLobby();
		// Wyrzucenie w trakcie pytania: jeśli pozostali już odpowiedzieli, nie czekamy do końca czasu.
		if (this.state === 'question') {
			const answered = this.answeredCount();
			this.io.to(this.hostRoom).emit('answers', { count: answered, total: this.connectedCount() });
			const waitingFor = this.activePlayers().filter((x) => x.connected || x.answers.has(this.index)).length;
			if (waitingFor > 0 && answered >= waitingFor) this.closeQuestion();
		}
		return true;
	}

	/**
	 * Zmiana nazwy przez prowadzącego (literówka) – punkty zostają. Te same zasady co przy dołączaniu.
	 * @returns {string|null} kod błędu albo null
	 */
	renameTo(playerId, { nick, members }) {
		const p = this.players.get(playerId);
		if (!p || p.kicked) return 'not-found';
		if (typeof nick !== 'string') return 'invalid';
		const names = this.checkNames({ nick, members: Array.isArray(members) ? members : p.members, byHost: true }, p.id);
		if ('error' in names) return names.error;
		p.nick = names.nick;
		if (this.quiz.settings.teamMode) p.members = names.members;
		this.touch();
		this.sendPlayerState(p);
		this.broadcastLobby();
		return null;
	}

	renameRandom(playerId) {
		const p = this.players.get(playerId);
		if (!p || p.kicked) return false;
		p.nick = randomNick(this.quiz.locale, this.takenNicks(p.id), p.avatar);
		this.sendPlayerState(p);
		this.broadcastLobby();
		return true;
	}

	activePlayers() {
		return [...this.players.values()].filter((p) => !p.kicked);
	}

	// ── Przebieg gry ────────────────────────────────────────────────────

	/** Wywołanie z timera – wyjątek nie może zatrzymać procesu. */
	safely(fn) {
		try {
			fn();
		} catch (err) {
			console.error(`[game ${this.pin}]`, err);
		}
	}

	clearTimer() {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}

	/** Polecenie "dalej" od prowadzącego. */
	next() {
		this.touch();
		switch (this.state) {
			case 'lobby':
				if (this.activePlayers().length === 0) return 'no-players';
				return this.startQuestion(0);
			case 'reveal':
				// Po ostatnim pytaniu od razu zwycięzcy – pośrednia tablica zepsułaby zaskoczenie.
				if (this.index + 1 >= this.quiz.questions.length) return this.end();
				this.state = 'leaderboard';
				this.boardShown = true;
				this.broadcastAll();
				return null;
			case 'leaderboard':
				return this.index + 1 < this.quiz.questions.length ? this.startQuestion(this.index + 1) : this.end();
			case 'question':
				if (this.question.type === 'slide') return this.index + 1 < this.quiz.questions.length ? this.startQuestion(this.index + 1) : this.end();
				return this.closeQuestion();
			default:
				return 'invalid-state';
		}
	}

	startQuestion(i) {
		this.clearTimer();
		this.index = i;
		// Ranking sprzed pytania – tablica wyników animuje przesunięcia graczy ze starych miejsc na nowe.
		this.prevRanks = new Map(this.ranking().map((r) => [r.id, { rank: r.rank, score: r.score }]));
		// Telefon gracza porównuje miejsce tylko z rankingiem, który gracze już widzieli (nie przy pierwszym pytaniu).
		this.prevRanksShown = !!this.boardShown;
		if (!this.startedAt) this.startedAt = Date.now();
		// Slajd: bez odliczania i bez czasu – wisi, aż prowadzący przejdzie dalej.
		if (this.question.type === 'slide') {
			this.state = 'question';
			this.openedAt = Date.now();
			this.deadline = null;
			this.broadcastAll();
			return null;
		}
		const { countMs, talkMs } = introParts(this.quiz.settings);
		const ms = countMs + talkMs;
		if (ms === 0) {
			this.openQuestion();
			return null;
		}
		this.state = 'intro';
		const now = Date.now();
		this.introEnds = now + ms;
		// Początek narady (null = bez narady). Ekrany przełączają się same w tej chwili – bez dodatkowego rozesłania stanu.
		this.talkFrom = talkMs > 0 ? now + countMs : null;
		this.broadcastAll();
		this.timer = setTimeout(() => this.safely(() => this.openQuestion()), ms);
		return null;
	}

	openQuestion() {
		this.state = 'question';
		this.openedAt = Date.now();
		this.deadline = this.openedAt + this.question.timeLimit * 1000;
		this.broadcastAll();
		this.timer = setTimeout(() => this.safely(() => this.closeQuestion()), this.deadline - Date.now() + GRACE_MS);
	}

	closeQuestion() {
		if (this.state !== 'question') return 'invalid-state';
		if (this.question.type === 'slide') return 'invalid-state';
		this.clearTimer();
		// Brak odpowiedzi = seria przerwana (ankieta się nie liczy).
		if (!UNGRADED.has(this.question.type)) for (const p of this.activePlayers()) if (!p.answers.has(this.index)) p.streak = 0;
		this.state = 'reveal';
		this.broadcastAll();
		return null;
	}

	end() {
		this.clearTimer();
		// Ponowne „Zakończ” po końcu gry nie może znów ukryć miejsc ani przesunąć zapasowego odsłonięcia.
		if (this.state !== 'ended') {
			this.winnersRevealed = false;
			this.clearWinnersTimer();
			this.winnersTimer = setTimeout(() => this.safely(() => this.revealWinners()), WINNERS_FALLBACK_MS);
			this.winnersTimer.unref?.();
		}
		this.state = 'ended';
		this.endedAt = Date.now();
		this.broadcastAll();
		if (this.onEnd && this.startedAt && !this.reported) {
			this.reported = true;
			this.safely(() => this.onEnd(this.report()));
		}
		return null;
	}

	clearWinnersTimer() {
		if (this.winnersTimer) clearTimeout(this.winnersTimer);
		this.winnersTimer = null;
	}

	/**
	 * Plansza zwycięzców pokazała 1. miejsce (`host:winners-shown`) albo minął czas zapasowy – telefony dostają
	 * miejsca i ranking. Tylko po końcu gry; powtórne wywołanie nic nie robi.
	 * @returns {string|null} kod błędu albo null
	 */
	revealWinners() {
		if (this.state !== 'ended') return 'invalid-state';
		this.clearWinnersTimer();
		if (this.winnersRevealed) return null;
		this.winnersRevealed = true;
		this.touch();
		const idx = this.rankingIndex();
		for (const p of this.activePlayers()) this.sendPlayerState(p, idx);
		return null;
	}

	/** Raport: wyniki graczy (tylko nicki) i trudność rozegranych pytań. */
	/** Podsumowanie na ekran podium: gracze, pytania, % dobrych odpowiedzi, najtrudniejsze pytanie. */
	summary() {
		const r = this.report().data;
		const scored = r.questions.map((q, i) => ({ ...q, n: i + 1 })).filter((q) => q.type !== 'poll' && q.type !== 'slide');
		const answered = scored.reduce((s, q) => s + q.answered, 0);
		const correct = scored.reduce((s, q) => s + q.correct, 0);
		const withAnswers = scored.filter((q) => q.answered > 0);
		const hardest = withAnswers.length > 1 ? withAnswers.reduce((a, b) => (b.correct / b.answered < a.correct / a.answered ? b : a)) : null;
		return {
			players: r.players.length,
			questions: r.questions.length,
			correctPct: answered ? Math.round((100 * correct) / answered) : null,
			hardest: hardest ? { n: hardest.n, prompt: String(hardest.prompt ?? '').slice(0, 70), pct: Math.round((100 * hardest.correct) / hardest.answered) } : null
		};
	}

	report() {
		const played = this.quiz.questions.slice(0, this.index + 1);
		const active = this.activePlayers();
		const questions = played.map((q, i) => {
			const ans = active.map((p) => p.answers.get(i)).filter(Boolean);
			const times = ans.map((a) => a.elapsed);
			return {
				prompt: q.prompt,
				type: q.type,
				answered: ans.length,
				correct: ans.filter((a) => a.correct === true).length,
				wrong: ans.filter((a) => a.correct === false).length,
				avgMs: times.length ? Math.round(times.reduce((x, y) => x + y, 0) / times.length) : null
			};
		});
		// Dane dzieci: w raporcie tylko nick, miejsce i punkty. Bez imion członków drużyn i bez przebiegu
		// odpowiedzi poszczególnych graczy – statystyki pytań wyżej są wyłącznie zbiorcze.
		const players = this.ranking().map((r) => ({ nick: r.nick, score: r.score, rank: r.rank }));
		return {
			quizId: this.quiz.quizId,
			title: this.quiz.title,
			startedAt: this.startedAt,
			endedAt: this.endedAt,
			data: { teamMode: !!this.quiz.settings.teamMode, questions, players }
		};
	}

	// ── Odpowiedzi ──────────────────────────────────────────────────────

	/** @returns {{ ok: true } | { error: string }} */
	submitAnswer(player, payload) {
		if (this.state !== 'question') return { error: 'closed' };
		if (this.question.type === 'slide') return { error: 'invalid' };
		if (!payload || !Number.isInteger(payload.index) || payload.index !== this.index) return { error: 'stale' };
		if (player.answers.has(this.index)) return { error: 'already' };
		const now = Date.now();
		if (now > this.deadline + GRACE_MS) return { error: 'closed' };

		const q = this.question;
		const check = this.evaluate(q, payload);
		if (!check) return { error: 'invalid' };

		const elapsed = Math.min(Math.max(now - this.openedAt, 0), q.timeLimit * 1000);
		let points = 0;
		if (check.fraction > 0) {
			const speed = 1 - 0.5 * (elapsed / (q.timeLimit * 1000));
			points = Math.round(1000 * speed * check.fraction) * q.multiplier;
		}
		const ungraded = UNGRADED.has(q.type);
		const correct = ungraded ? null : (check.correct ?? check.fraction === 1);
		const before = { score: player.score, streak: player.streak };
		if (correct) player.streak += 1;
		else if (!ungraded) player.streak = 0;
		if (ungraded) points = 0;
		let bonus = 0;
		if (correct && this.quiz.settings.streakBonus && player.streak >= 3 && q.multiplier > 0) {
			bonus = Math.min(100 * (player.streak - 2), 500);
		}
		player.answers.set(this.index, { value: check.value, correct, points: points + bonus, bonus, elapsed, before });
		player.score += points + bonus;
		// Czas rozstrzyga remisy – ankieta (bez oceny) nie może go zmieniać (review Codexa).
		if (!ungraded) player.totalTime += elapsed;
		this.touch();

		const answered = this.answeredCount();
		this.io.to(this.hostRoom).emit('answers', { count: answered, total: this.connectedCount() });
		// Wszyscy obecni odpowiedzieli -> nie czekamy do końca czasu.
		const waitingFor = this.activePlayers().filter((p) => p.connected || p.answers.has(this.index)).length;
		if (answered >= waitingFor) this.closeQuestion();
		return { ok: true };
	}

	/** Walidacja + ocena. Zwraca null przy niepoprawnym formacie. */
	evaluate(q, payload) {
		const d = q.data;
		switch (q.type) {
			case 'choice':
			case 'audio': {
				const c = payload.choice;
				if (!Number.isInteger(c) || c < 0 || c >= d.answers.length) return null;
				return { value: c, fraction: d.correct.includes(c) ? 1 : 0 };
			}
			case 'truefalse': {
				if (typeof payload.choice !== 'boolean') return null;
				return { value: payload.choice, fraction: payload.choice === d.correct ? 1 : 0 };
			}
			case 'text': {
				if (typeof payload.text !== 'string') return null;
				const text = payload.text.slice(0, 80);
				return { value: text, fraction: textMatches(text, d.accepted, d.typoTolerance ?? 0) ? 1 : 0 };
			}
			case 'order': {
				const map = this.orderMaps.get(this.index);
				const order = payload.order;
				if (!Array.isArray(order) || order.length !== map.correct.length) return null;
				if (!order.every((id) => typeof id === 'string' && id.length <= 20)) return null;
				if (new Set(order).size !== order.length || !order.every((id) => map.correct.includes(id))) return null;
				const good = order.filter((id, i) => map.correct[i] === id).length;
				const fraction = good === order.length ? 1 : d.partialCredit ? good / order.length : 0;
				return { value: order, fraction };
			}
			case 'poll': {
				const c = payload.choice;
				if (!Number.isInteger(c) || c < 0 || c >= d.answers.length) return null;
				return { value: c, fraction: 0 };
			}
			case 'slider': {
				const v = payload.value;
				if (typeof v !== 'number' || !Number.isFinite(v) || v < d.min || v > d.max) return null;
				// Tylko wartości na kroku suwaka (jak w interfejsie), z tolerancją na zaokrąglenia (review Codexa).
				const steps = (v - d.min) / d.step;
				if (Math.abs(steps - Math.round(steps)) > 1e-6) return null;
				// Punkty: dokładnie = pełne; w granicach tolerancji – od 50% do 100% zależnie od odległości.
				const dist = Math.abs(v - d.correct);
				const margin = sliderMargin(d);
				const eps = d.step / 1000;
				if (dist <= eps) return { value: v, fraction: 1, correct: true };
				if (margin > 0 && dist <= margin + eps) return { value: v, fraction: 1 - 0.5 * Math.min(1, dist / margin), correct: true };
				return { value: v, fraction: 0, correct: false };
			}
		}
		return null;
	}

	answeredCount() {
		return this.activePlayers().filter((p) => p.answers.has(this.index)).length;
	}
	connectedCount() {
		return this.activePlayers().filter((p) => p.connected).length;
	}

	// ── Widoki stanu (co kto widzi) ─────────────────────────────────────

	/**
	 * Wiersz rankingu dla telefonu gracza: bez identyfikatorów i bez imion członków drużyn
	 * (dane dzieci – na cudzy telefon trafia tylko nick, awatar, wynik i miejsce). Własna drużyna
	 * ma swoich członków w `me.members`; prowadzący widzi pełny ranking w osobnym widoku.
	 */
	publicRow(r, p) {
		return { nick: r.nick, avatar: r.avatar, score: r.score, rank: r.rank, ...(r.id === p.id ? { me: true } : {}) };
	}

	/** Pełny ranking na telefon gracza (po zakończeniu gry, na żądanie „Pokaż wszystkich”). */
	fullRanking(p) {
		return this.ranking()
			.slice(0, MAX_PLAYERS)
			.map((r) => this.publicRow(r, p));
	}

	ranking() {
		return this.activePlayers()
			.sort((a, b) => b.score - a.score || a.totalTime - b.totalTime || a.joinedAt - b.joinedAt)
			.map((p, i) => ({ id: p.id, nick: p.nick, avatar: p.avatar, score: p.score, rank: i + 1, ...(p.members?.length ? { members: p.members } : {}) }));
	}

	/** Pliki, które gracze widzą w bieżącym pytaniu (obrazki odpowiedzi) – trasa /game-media udostępnia tylko je. */
	currentPublicMedia() {
		if (!['intro', 'question', 'reveal'].includes(this.state)) return [];
		const imgs = this.question?.data?.images;
		return Array.isArray(imgs) ? imgs.filter((x) => typeof x === 'string') : [];
	}

	/** Pytanie BEZ poprawnych odpowiedzi. forHost = pełna treść; dla gracza – tylko to, czego potrzebuje. */
	publicQuestion(forHost) {
		const q = this.question;
		if (!q) return null;
		const base = {
			index: this.index,
			total: this.quiz.questions.length,
			type: q.type,
			timeLimit: q.timeLimit,
			// Ankieta i slajd nigdy nie dają punktów – plakietka ×2/×0 byłaby myląca (review Codexa), więc jak ×1.
			multiplier: q.type === 'poll' || q.type === 'slide' ? 1 : q.multiplier,
			prompt: q.prompt,
			promptTranslation: q.promptTranslation ?? null
		};
		const d = q.data;
		// Tekst odpowiedzi na telefonie – zależnie od ustawienia quizu (prowadzący zawsze widzi).
		if ((q.type === 'choice' || q.type === 'audio') && (forHost || this.quiz.settings.phoneAnswerText)) base.answers = d.answers;
		if ((q.type === 'choice' || q.type === 'audio') && !base.answers) base.answerCount = d.answers.length;
		// Obrazki odpowiedzi: zawsze (to one są odpowiedzią), przez trasę gry dostępną z PIN-em.
		if (q.type === 'choice' && Array.isArray(d.images) && d.images.some(Boolean)) {
			base.answerImages = d.images.map((id) => (id ? `/game-media/${this.pin}/${id}` : null));
			if (Array.isArray(d.alts) && d.alts.some(Boolean)) base.answerAlts = d.alts.map((a) => a || null); // opis obrazka dla czytnika ekranu
		}
		if (q.type === 'order') base.items = this.orderMaps.get(this.index).shuffled;
		if (q.type === 'truefalse' && d.thumbs) base.thumbs = true;
		if (q.type === 'poll') {
			if (forHost || this.quiz.settings.phoneAnswerText) base.answers = d.answers;
			else base.answerCount = d.answers.length;
			if (Array.isArray(d.images) && d.images.some(Boolean)) {
				base.answerImages = d.images.map((id) => (id ? `/game-media/${this.pin}/${id}` : null));
				if (Array.isArray(d.alts) && d.alts.some(Boolean)) base.answerAlts = d.alts.map((a) => a || null);
			}
		}
		if (q.type === 'slider') base.slider = { min: d.min, max: d.max, step: d.step, unit: d.unit ?? '', unitPosition: d.unitPosition ?? 'after-space' };
		if (q.type === 'slide') base.text = d.text ?? '';
		const reveal = this.revealOrders.get(this.index);
		// Telefon dostaje tylko informację „patrz na ekran” – obrazek widzi wyłącznie prowadzący.
		if (reveal && !forHost) base.lookAtImage = true;
		if (forHost) {
			base.imageUrl = q.imageUrl ?? null;
			if (reveal) base.imageReveal = { cols: reveal.cols, rows: reveal.rows, order: reveal.order, durationMs: imageRevealMs(q.timeLimit) };
			if (q.type === 'audio') {
				base.audio = { url: d.clipUrl, loop: !!d.loop, revealUrl: d.revealUrl ?? null };
			}
		}
		return base;
	}

	/** Poprawna odpowiedź – tylko po zamknięciu pytania. */
	solution() {
		const q = this.question;
		const d = q.data;
		const s = this.baseSolution(q, d);
		// Wyjaśnienie poprawnej odpowiedzi (#126) – tylko razem z rozwiązaniem, czyli w fazie reveal.
		if (s && q.type !== 'poll' && typeof d.explanation === 'string' && d.explanation) {
			s.explanation = d.explanation;
			s.explanationTranslation = typeof d.explanationTranslation === 'string' && d.explanationTranslation ? d.explanationTranslation : null;
		}
		return s;
	}

	baseSolution(q, d) {
		switch (q.type) {
			case 'choice':
			case 'audio': return { correct: d.correct };
			case 'truefalse': return { correct: d.correct };
			case 'text': return { accepted: d.accepted };
			case 'order': return { order: this.orderMaps.get(this.index).correct };
			case 'poll': return {};
			case 'slider': return { value: d.correct, margin: sliderMargin(d), unit: d.unit ?? '', unitPosition: d.unitPosition ?? 'after-space' };
		}
	}

	distribution() {
		const q = this.question;
		const answers = this.activePlayers().map((p) => p.answers.get(this.index)).filter(Boolean);
		if (q.type === 'choice' || q.type === 'audio') {
			const counts = q.data.answers.map(() => 0);
			for (const a of answers) counts[a.value]++;
			return { counts };
		}
		if (q.type === 'truefalse') {
			return { counts: [answers.filter((a) => a.value === true).length, answers.filter((a) => a.value === false).length] };
		}
		if (q.type === 'poll') {
			const counts = q.data.answers.map(() => 0);
			for (const a of answers) counts[a.value]++;
			return { counts };
		}
		if (q.type === 'slider') {
			const vals = answers.map((a) => a.value);
			const avg = vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null;
			return { correct: answers.filter((a) => a.correct).length, wrong: answers.filter((a) => !a.correct).length, average: avg === null ? null : Math.round(avg * 100) / 100 };
		}
		return { correct: answers.filter((a) => a.correct).length, wrong: answers.filter((a) => !a.correct).length };
	}

	hostView() {
		const v = {
			pin: this.pin,
			state: this.state,
			title: this.quiz.title,
			locale: this.quiz.locale,
			theme: this.quiz.theme,
			settings: this.quiz.settings,
			totalQuestions: this.quiz.questions.length,
			players: this.state === 'lobby' ? this.activePlayers().map((p) => ({ id: p.id, nick: p.nick, avatar: p.avatar, connected: p.connected, ...(p.members?.length ? { members: p.members } : {}) })) : undefined,
			playerCount: this.activePlayers().length,
			joinOpen: this.joinOpen(),
			now: Date.now()
		};
		if (['intro', 'question', 'reveal'].includes(this.state)) {
			v.question = this.publicQuestion(true);
			v.deadline = this.state === 'question' ? this.deadline : null;
			if (this.state === 'intro') {
				v.introEnds = this.introEnds;
				v.talkFrom = this.talkFrom ?? null;
			}
			v.answered = this.answeredCount();
		}
		if (this.state === 'reveal') {
			v.solution = this.solution();
			v.distribution = this.distribution();
		}
		if (this.state === 'leaderboard' || this.state === 'ended') {
			// Poprzednie miejsca tylko wtedy, gdy sala widziała już jakiś ranking – po pierwszym pytaniu „poprzednie
			// miejsca” to kolejność dołączenia, więc strzałki awansu („↑ 54”) i zielone paski nie miałyby sensu.
			const prev = this.prevRanksShown ? (this.prevRanks ?? new Map()) : new Map();
			v.ranking = this.ranking()
				.slice(0, 10) // między pytaniami i na podium: pierwsza dziesiątka
				.map((r) => {
					const pr = prev.get(r.id);
					return pr ? { ...r, prevRank: pr.rank, prevScore: pr.score } : r;
				});
		}
		if (this.state === 'ended') v.summary = (this.cachedSummary ??= this.summary());
		// Pełna tabela tylko dla okna prowadzącego (panel boczny), nie trafia na ekran widzów.
		if (this.state !== 'lobby') {
			const conn = new Map(this.activePlayers().map((p) => [p.id, p.connected]));
			v.standings = this.ranking().slice(0, MAX_PLAYERS).map((r) => ({ ...r, connected: conn.get(r.id) ?? false }));
		}
		return v;
	}

	/** Ranking i pozycje graczy – liczone RAZ na rozesłanie stanu, a nie osobno dla każdego telefonu. */
	rankingIndex() {
		const ranking = this.ranking();
		return { ranking, pos: new Map(ranking.map((r, i) => [r.id, i])) };
	}

	playerView(p, idx = null) {
		const v = {
			pin: this.pin,
			state: this.state,
			title: this.quiz.title,
			locale: this.quiz.locale,
			theme: this.quiz.theme,
			teamMode: this.quiz.settings.teamMode,
			playerLanguage: this.quiz.settings.playerLanguage !== false,
			me: { id: p.id, nick: p.nick, avatar: p.avatar, score: p.score, streak: p.streak, members: p.members ?? [] },
			now: Date.now()
		};
		if (this.state === 'intro' || this.state === 'question') {
			// Do końca pytania gracz widzi wynik sprzed odpowiedzi – inaczej punkty zdradzałyby poprawność
			// (np. po ponownym połączeniu albo zmianie nicka).
			const current = p.answers.get(this.index);
			if (current) v.me = { ...v.me, score: current.before.score, streak: current.before.streak };
			v.question = this.publicQuestion(false);
			v.deadline = this.state === 'question' ? this.deadline : null;
			if (this.state === 'intro') {
				v.introEnds = this.introEnds;
				v.talkFrom = this.talkFrom ?? null;
			}
			v.answered = p.answers.has(this.index);
		}
		// Miejsce po ostatnim pytaniu gracz poznaje razem z salą – z planszy zwycięzców (#273). Do tej chwili telefon
		// nie dostaje miejsca ani rankingu: ani w wynikach ostatniego pytania, ani po końcu gry (także po ponownym połączeniu).
		const lastReveal = this.state === 'reveal' && this.index + 1 >= this.quiz.questions.length;
		const winnersPending = this.state === 'ended' && !this.winnersRevealed;
		if (winnersPending) {
			v.winnersPending = true;
			// Wynik sprzed ostatniego pytania – suma po nim nie może podpowiadać miejsca przed planszą.
			const last = p.answers.get(this.index);
			if (last) v.me = { ...v.me, score: last.before.score };
		}
		if ((this.state === 'reveal' || this.state === 'leaderboard' || this.state === 'ended') && !lastReveal && !winnersPending) {
			// Przy 300 graczach zamknięcie pytania to 300 widoków – sortowanie i wyszukiwanie tylko raz (rankingIndex).
			const { ranking, pos } = idx ?? this.rankingIndex();
			const at = pos.get(p.id);
			const mine = at === undefined ? undefined : ranking[at];
			v.rank = mine?.rank ?? null;
			v.players = ranking.length;
			const ahead = mine && mine.rank > 1 ? ranking[mine.rank - 2] : null;
			v.behindBy = ahead ? ahead.score - p.score : 0;
			if (this.state === 'leaderboard' && this.prevRanksShown && mine) {
				// Tylko własne poprzednie miejsce (zmiana miejsca na telefonie); gracz spoza poprzedniego rankingu – nic.
				const pr = this.prevRanks?.get(p.id);
				if (pr) v.prevRank = pr.rank;
			}
			if (this.state === 'ended') {
				// Telefon na koniec: pierwsza trójka + „Twoje okolice” (2 osoby nad i 2 pod graczem).
				v.top = ranking.slice(0, 3).map((r) => this.publicRow(r, p));
				v.around = mine ? ranking.slice(Math.max(0, mine.rank - 3), mine.rank + 2).map((r) => this.publicRow(r, p)) : [];
			}
		}
		if (this.state === 'reveal') {
			const a = p.answers.get(this.index);
			v.result = a ? { correct: a.correct, points: a.points, bonus: a.bonus } : { correct: false, points: 0, bonus: 0, missed: true };
			if (this.question.type === 'poll') v.result = { poll: true, voted: !!a, correct: null, points: 0, bonus: 0 };
			if (this.question.type === 'slider' && a) v.result = { ...v.result, value: a.value };
			v.question = this.publicQuestion(false);
			v.solution = this.solution();
			// Tekst poprawnej odpowiedzi dla telefonu („Dobra odpowiedź: …”) – także gdy quiz nie pokazuje
			// odpowiedzi na telefonie w trakcie pytania. Tylko tutaj, w fazie reveal.
			const q = this.question;
			if (q.type === 'choice' || q.type === 'audio') {
				const d = q.data;
				v.solution.labels = d.correct.map((i) => d.answers?.[i] || d.alts?.[i] || '').filter((x) => typeof x === 'string' && x);
			}
		}
		return v;
	}

	sendPlayerState(p, idx = null) {
		if (p.socketId) this.io.sockets.get(p.socketId)?.emit('state', this.playerView(p, idx));
	}

	/** Odświeżenie widoku prowadzącego najwyżej raz na sekundę (np. fala rozłączeń przy 300 graczach). */
	hostSoon() {
		if (this.hostTimer) return;
		this.hostTimer = setTimeout(() => {
			this.hostTimer = null;
			this.safely(() => this.broadcastLobby());
		}, 1000);
	}

	broadcastLobby() {
		this.io.to(this.hostRoom).emit('state', this.hostView());
	}

	broadcastAll() {
		this.io.to(this.hostRoom).emit('state', this.hostView());
		const idx = ['reveal', 'leaderboard', 'ended'].includes(this.state) ? this.rankingIndex() : null;
		for (const p of this.activePlayers()) this.sendPlayerState(p, idx);
	}

	dispose() {
		this.clearTimer();
		this.clearWinnersTimer();
		if (this.hostTimer) clearTimeout(this.hostTimer);
		this.hostTimer = null;
		this.io.in(this.playerRoom).disconnectSockets(true);
		this.io.in(this.hostRoom).disconnectSockets(true);
	}
}

// ── Rejestr gier ─────────────────────────────────────────────────────────

export class GameRegistry {
	constructor() {
		/** @type {Map<string, Game>} */
		this.games = new Map();
		this.io = null; // ustawiane w realtime.js
		/** Czas bez okna prowadzącego, po którym sweep() usuwa grę (testy go skracają). */
		this.hostGoneTtl = HOST_GONE_TTL_MS;
		setInterval(() => this.sweep(), 60_000).unref();
	}

	newPin() {
		for (let i = 0; i < 100; i++) {
			const pin = String(randomInt(100000, 1000000));
			if (!this.games.has(pin)) return pin;
		}
		throw new Error('Brak wolnych PIN-ów');
	}

	/** @param {QuizSnapshot} quiz */
	create(quiz, ownerId, opts = {}) {
		if (!this.io) throw new Error('Serwer gry nie jest uruchomiony');
		const mine = [...this.games.values()].filter((g) => g.ownerId === ownerId && g.state !== 'ended');
		// Najstarsza gra tego prowadzącego jest zamykana, gdy przekroczy limit.
		if (mine.length >= MAX_GAMES_PER_USER) {
			const oldest = mine.sort((a, b) => a.lastActivity - b.lastActivity)[0];
			this.remove(oldest.pin);
		}
		const game = new Game(this.newPin(), quiz, ownerId, this.io);
		if (typeof opts.onEnd === 'function') game.onEnd = opts.onEnd;
		this.games.set(game.pin, game);
		return { pin: game.pin, hostToken: game.issueHostToken() };
	}

	get(pin) {
		return typeof pin === 'string' ? this.games.get(pin) ?? null : null;
	}

	remove(pin) {
		const g = this.games.get(pin);
		if (g) {
			g.dispose();
			this.games.delete(pin);
		}
	}

	sweep() {
		const now = Date.now();
		for (const g of this.games.values()) {
			const abandoned = g.hostGoneAt > 0 && now - g.hostGoneAt > this.hostGoneTtl;
			if ((g.state === 'ended' && now - g.endedAt > ENDED_TTL_MS) || now - g.lastActivity > IDLE_TTL_MS || abandoned) {
				this.remove(g.pin);
			}
		}
	}
}

/** Jeden rejestr na proces – wspólny dla SvelteKit i Socket.IO. */
export function registry() {
	globalThis.__proemQuizGames ??= new GameRegistry();
	return globalThis.__proemQuizGames;
}

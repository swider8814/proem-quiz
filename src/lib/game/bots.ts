// Symulator graczy (#162): boty łączą się przez zwykły Socket.IO, tą samą drogą co telefony
// (`check` → `join` → `answer`, po rozłączeniu `rejoin`). Działa w przeglądarce administratora
// (strona /panel/simulator) i w teście (tests/simulator.test.ts) – bez zależności od SvelteKit.
//
// Poprawne odpowiedzi (`keys`) strona dostaje z serwera przy ładowaniu (tylko administrator).
// Boty nie dostają przez socket nic ponad to, co dostaje każdy telefon.
import type { Socket } from 'socket.io-client';

export type AnswerKey = {
	type: string;
	correct?: number[] | boolean;
	accepted?: string[];
	order?: string[];
	value?: number;
} | null;

/** Timery do wstrzyknięcia – w przeglądarce oparte na Web Workerze (karta w tle nie spowalnia botów). */
export type Timers = { set(fn: () => void, ms: number): unknown; clear(id: unknown): void };

export type BotStatus = 'waiting' | 'connecting' | 'lobby' | 'playing' | 'answered' | 'offline' | 'failed' | 'done' | 'stopped';
export type BotResult = 'pending' | 'correct' | 'wrong' | 'poll' | 'skipped';
/** Ostatnie nieplanowane rozłączenie bota: powód z Socket.IO, szczegóły, stan gry i czas (ms). */
export type BotDisconnect = { reason: string; details: string; state: string; at: number };
export type BotRow = {
	id: number;
	nick: string;
	status: BotStatus;
	last: { q: number; result: BotResult } | null;
	rejoined: boolean;
	disconnect: BotDisconnect | null;
};
export type SimSnapshot = {
	running: boolean;
	total: number;
	joined: number;
	connected: number;
	answered: number;
	question: number | null;
	state: string | null;
	errors: Record<string, number>;
	bots: BotRow[];
};

export type SimOptions = {
	pin: string;
	count: number;
	/** Nowe połączenie z przestrzenią /game (bez automatycznego wznawiania – powroty robi symulator). */
	connect: () => Socket;
	/** Aktualny klucz odpowiedzi (może się zmienić, gdy prowadzący przetasuje pytania w poczekalni). */
	keys?: () => AnswerKey[] | null;
	timers?: Timers;
	random?: () => number;
	/** W jakim czasie dołączają wszystkie boty (ms). */
	joinSpreadMs?: number;
	/** Szansa, że bot nie odpowie na pytanie. */
	skipChance?: number;
	/** Gra wyszła z poczekalni – strona może odświeżyć klucz odpowiedzi. */
	onLeaveLobby?: () => void;
};

export const MAX_BOTS = 300;
export const DEFAULT_BOTS = 50;

type Q = {
	index: number;
	total: number;
	type: string;
	timeLimit: number;
	answers?: string[];
	answerCount?: number;
	items?: { id: string }[];
	slider?: { min: number; max: number; step: number };
};

// Fikcyjne nicki. Pierwszy celowo nie przechodzi filtra wulgaryzmów (serwer ma odpowiedzieć „nick-blocked”),
// cyrylica sprawdza transliterację na ekranie widzów.
export const BLOCKED_NICK = 'Dupa';
const CYRILLIC = ['Сонечко', 'Їжачок', 'Зайчик'];
const OWN = ['Pingwin', 'Bałwanek', 'Sopelek', 'Renifer', 'Piernik', 'Gwiazdka', 'Śnieżynka', 'Choinka', 'Sanki', 'Bombka'];
const MEMBERS = ['Ala', 'Ola', 'Jaś', 'Staś', 'Zosia', 'Kuba'];

/** Nick, o który bot prosi przy dołączaniu: null = losowy z serwera. */
export function botNick(i: number): string | null {
	if (i === 0) return BLOCKED_NICK;
	if (i >= 1 && i <= CYRILLIC.length) return CYRILLIC[i - 1];
	if (i % 3 === 0) return null;
	return `${OWN[i % OWN.length]} ${i}`;
}

const pick = <T>(arr: T[], rnd: () => number): T => arr[Math.floor(rnd() * arr.length) % arr.length];

/**
 * Odpowiedź bota na pytanie w formacie zdarzenia `answer`. `good` – bot chce trafić (o ile zna klucz).
 * Zwraca null, gdy na pytanie nie da się odpowiedzieć (slajd, brak danych).
 */
export function pickAnswer(q: Q, key: AnswerKey, good: boolean, rnd: () => number = Math.random): Record<string, unknown> | null {
	const base = { index: q.index };
	switch (q.type) {
		case 'choice':
		case 'audio':
		case 'poll': {
			const n = q.answers?.length ?? q.answerCount ?? 0;
			if (n < 1) return null;
			const all = [...Array(n).keys()];
			const correct = q.type !== 'poll' && key && Array.isArray(key.correct) ? key.correct.filter((c) => c >= 0 && c < n) : [];
			if (!correct.length) return { ...base, choice: pick(all, rnd) };
			const wrong = all.filter((c) => !correct.includes(c));
			return { ...base, choice: good || !wrong.length ? pick(correct, rnd) : pick(wrong, rnd) };
		}
		case 'truefalse': {
			const c = key && typeof key.correct === 'boolean' ? key.correct : null;
			return { ...base, choice: c === null ? rnd() < 0.5 : good ? c : !c };
		}
		case 'text': {
			const a = key?.accepted?.find((x) => typeof x === 'string' && x.trim());
			return { ...base, text: good && a ? a : 'Nie wiem' };
		}
		case 'order': {
			const ids = (q.items ?? []).map((it) => it.id);
			if (!ids.length) return null;
			const right = key?.order;
			if (good && right && right.length === ids.length && right.every((id) => ids.includes(id))) return { ...base, order: [...right] };
			const mixed = [...ids];
			for (let i = mixed.length - 1; i > 0; i--) {
				const j = Math.floor(rnd() * (i + 1));
				[mixed[i], mixed[j]] = [mixed[j], mixed[i]];
			}
			if (right && mixed.length > 1 && mixed.every((id, i) => right[i] === id)) [mixed[0], mixed[1]] = [mixed[1], mixed[0]];
			return { ...base, order: mixed };
		}
		case 'slider': {
			const s = q.slider;
			if (!s || !(s.step > 0) || s.max < s.min) return null;
			if (good && typeof key?.value === 'number' && key.value >= s.min && key.value <= s.max) return { ...base, value: key.value };
			const steps = Math.floor((s.max - s.min) / s.step + 1e-9);
			const k = Math.floor(rnd() * (steps + 1));
			return { ...base, value: Number((s.min + k * s.step).toFixed(10)) };
		}
	}
	return null;
}

type Bot = {
	id: number;
	nick: string;
	status: BotStatus;
	skill: number;
	socket: Socket | null;
	token: string | null;
	offset: number;
	plannedFor: number;
	/** Indeks pytania, które bot widzi jako otwarte (-1 = żadne). */
	openIdx: number;
	answeredIdx: number;
	last: { q: number; result: BotResult } | null;
	dropper: boolean;
	dropAt: number;
	dropped: boolean;
	rejoined: boolean;
	disconnect: BotDisconnect | null;
	/** Trwa automatyczny powrót po nieplanowanym rozłączeniu. */
	reconnecting: boolean;
};

/** Po tylu nieudanych próbach powrotu bot dostaje status „błąd”. */
export const MAX_REJOIN_ATTEMPTS = 5;

/** Szczegóły rozłączenia z Socket.IO (Error albo { description, context }) jako krótki tekst. */
function describeDetails(d: unknown): string {
	if (!d || typeof d !== 'object') return '';
	if (d instanceof Error) return d.message.slice(0, 120);
	const { description, context } = d as { description?: unknown; context?: unknown };
	const parts: string[] = [];
	if (typeof description === 'string' || typeof description === 'number') parts.push(String(description));
	else if (description instanceof Error) parts.push(description.message);
	// W przeglądarce `context` to CloseEvent z kodem zamknięcia WebSocketu (np. 1006).
	const code = context && typeof context === 'object' ? (context as { code?: unknown }).code : undefined;
	if (typeof code === 'number') parts.push(`code ${code}`);
	return parts.join(', ').slice(0, 120);
}

export function createSimulator(opts: SimOptions) {
	const count = Math.max(1, Math.min(MAX_BOTS, Math.floor(opts.count) || DEFAULT_BOTS));
	const rnd = opts.random ?? Math.random;
	const timers: Timers = opts.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };
	const spread = opts.joinSpreadMs ?? Math.min(15_000, Math.max(3000, count * 120));
	const skipChance = opts.skipChance ?? 0.1;
	const errors: Record<string, number> = {};
	const pending = new Set<unknown>();
	let running = false;
	let leftLobby = false;
	let question: number | null = null;
	let state: string | null = null;

	const bots: Bot[] = Array.from({ length: count }, (_, i) => ({
		id: i,
		nick: botNick(i) ?? '',
		status: 'waiting',
		skill: 0.3 + rnd() * 0.6, // trafia w 30–90% pytań
		socket: null,
		token: null,
		offset: 0,
		plannedFor: -1,
		openIdx: -1,
		answeredIdx: -1,
		last: null,
		// Co dwudziesty bot (od 10 botów) rozłączy się raz w trakcie gry i wróci przez `rejoin`.
		dropper: count >= 10 && i % 20 === 5,
		dropAt: -1,
		dropped: false,
		rejoined: false,
		disconnect: null,
		reconnecting: false
	}));

	const fail = (key: string) => (errors[key] = (errors[key] ?? 0) + 1);
	const later = (fn: () => void, ms: number) => {
		const id: unknown = timers.set(() => {
			pending.delete(id);
			if (running) fn();
		}, Math.max(0, ms));
		pending.add(id);
	};
	const ask = (s: Socket, event: string, arg: unknown): Promise<Record<string, unknown>> =>
		new Promise((resolve) => {
			s.timeout(10_000).emit(event, arg, (err: unknown, res: unknown) => {
				resolve(err ? { error: 'timeout' } : res && typeof res === 'object' ? (res as Record<string, unknown>) : { error: 'invalid' });
			});
		});
	const errOf = (r: Record<string, unknown>) => (typeof r.error === 'string' ? r.error : 'unknown');

	/** Nowe połączenie bota; resolve(true) po połączeniu, false przy błędzie. */
	function open(bot: Bot): Promise<Socket | null> {
		const s = opts.connect();
		bot.socket = s;
		s.on('state', (st: Record<string, unknown>) => {
			try {
				onState(bot, st);
			} catch {
				fail('client');
			}
		});
		s.on('disconnect', (reason: unknown, details?: unknown) => {
			// Celowe rozłączenia (drop(), stop(), nieudane dołączenie) najpierw odpinają gniazdo albo zatrzymują symulator.
			if (bot.socket !== s || !running) return;
			bot.status = 'offline';
			const why = typeof reason === 'string' ? reason.slice(0, 40) : 'unknown';
			if (why === 'io client disconnect') return;
			const at = state ?? '-';
			bot.disconnect = { reason: why, details: describeDetails(details), state: at, at: Date.now() };
			fail(`disconnect:${why}@${at}`);
			// Jak telefon: po zerwaniu połączenia bot wraca sam. Rozłączenie przez serwer (usunięcie gracza,
			// zastąpienie połączenia, koniec gry) jest celowe – wtedy telefon też nie łączy się ponownie.
			if (why !== 'io server disconnect' && bot.token && !bot.reconnecting) reconnect(bot, 0);
		});
		return new Promise((resolve) => {
			s.once('connect', () => resolve(s));
			s.once('connect_error', (e: Error) => {
				fail(e?.message || 'connect-error');
				s.close();
				resolve(null);
			});
		});
	}

	async function join(bot: Bot) {
		bot.status = 'connecting';
		const s = await open(bot);
		if (!s || !running) return s ? void s.close() : void (bot.status = 'failed');
		const info = await ask(s, 'check', { pin: opts.pin });
		if (!info.ok) {
			fail(errOf(info));
			bot.status = 'failed';
			return void s.close();
		}
		const mode = info.nicknameMode;
		const teamMode = info.teamMode === true;
		let wanted: string | null = mode === 'random-only' ? null : botNick(bot.id) ?? (mode === 'custom-only' ? `Bot ${bot.id + 1}` : null);
		const members = teamMode ? Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(MEMBERS, rnd)) : undefined;
		for (let attempt = 0; attempt < 3 && running; attempt++) {
			const res = await ask(s, 'join', {
				pin: opts.pin,
				nick: wanted ?? '',
				random: wanted === null,
				deviceId: `sim-${opts.pin}-${bot.id}-${Math.floor(rnd() * 1e9).toString(36)}`,
				teamMode,
				...(members ? { members } : {})
			});
			if (res.ok) {
				bot.token = typeof res.token === 'string' ? res.token : null;
				if (bot.status === 'connecting') bot.status = 'lobby';
				return;
			}
			const err = errOf(res);
			fail(err); // także oczekiwane „nick-blocked” – widać, że filtr zadziałał
			if (err === 'nick-blocked') wanted = mode === 'custom-only' ? `Bot ${bot.id + 1}` : null;
			else if (err === 'nick-taken' && wanted) wanted = `${wanted} ${bot.id + 1}`.slice(0, 30);
			else break;
		}
		bot.status = 'failed';
		s.close();
	}

	function onState(bot: Bot, st: Record<string, unknown>) {
		if (typeof st.now === 'number') bot.offset = st.now - Date.now();
		const me = st.me as { nick?: string } | undefined;
		if (me && typeof me.nick === 'string') bot.nick = me.nick;
		const s = String(st.state ?? '');
		const q = st.question as Q | undefined;
		state = s;
		bot.openIdx = s === 'question' && q && Number.isInteger(q.index) ? q.index : -1;
		if (s !== 'lobby' && !leftLobby) {
			leftLobby = true;
			opts.onLeaveLobby?.();
		}
		if (s === 'lobby') bot.status = 'lobby';
		else if (s === 'ended') bot.status = 'done';
		else if (bot.status !== 'answered' || (q && q.index !== bot.answeredIdx)) bot.status = 'playing';

		if (q && Number.isInteger(q.index)) {
			question = Math.max(question ?? -1, q.index);
			if (bot.dropper && bot.dropAt < 0) bot.dropAt = Math.floor(rnd() * Math.max(1, (q.total ?? 1) - 1));
		}
		if (s === 'question' && q && st.answered !== true && bot.plannedFor !== q.index) plan(bot, q, st);
		if (s === 'reveal' && q) {
			const r = st.result as { correct?: boolean | null; poll?: boolean; missed?: boolean } | undefined;
			if (bot.last?.q === q.index && bot.last.result === 'pending') {
				bot.last = { q: q.index, result: r?.poll ? 'poll' : r?.missed ? 'skipped' : r?.correct ? 'correct' : 'wrong' };
			} else if (!bot.last || bot.last.q !== q.index) bot.last = { q: q.index, result: 'skipped' };
			if (bot.dropper && !bot.dropped && !bot.reconnecting && bot.dropAt <= q.index) drop(bot);
		}
	}

	function plan(bot: Bot, q: Q, st: Record<string, unknown>) {
		bot.plannedFor = q.index;
		if (q.type === 'slide') return;
		if (rnd() < skipChance) return; // część graczy nie odpowiada wcale
		const deadline = typeof st.deadline === 'number' ? st.deadline : null;
		const left = deadline ? deadline - (Date.now() + bot.offset) : q.timeLimit * 1000;
		const window = Math.max(0, left - 800);
		const delay = Math.min(window, 300 + rnd() * window * 0.85);
		const s = bot.socket;
		later(async () => {
			if (!s || bot.socket !== s || !s.connected) return;
			// Prowadzący mógł zamknąć pytanie wcześniej („dalej”) – wtedy bot już nie odpowiada.
			if (bot.openIdx !== q.index) return;
			const keys = opts.keys?.() ?? null;
			const payload = pickAnswer(q, keys?.[q.index] ?? null, rnd() < bot.skill, rnd);
			if (!payload) return;
			bot.last = { q: q.index, result: 'pending' };
			const res = await ask(s, 'answer', payload);
			if (res.ok) {
				bot.answeredIdx = q.index;
				if (bot.status === 'playing') bot.status = 'answered';
				return;
			}
			const err = errOf(res);
			if (bot.last?.q === q.index && bot.last.result === 'pending') bot.last = { q: q.index, result: 'skipped' };
			// Odpowiedź w drodze, gdy pytanie się zamknęło – to nie błąd serwera ani bota.
			if ((err === 'closed' || err === 'stale') && bot.openIdx !== q.index) return;
			fail(`answer:${err}`);
		}, delay);
	}

	/** Rozłączenie w trakcie gry i powrót po kilku sekundach przez `rejoin` (jak telefon po blokadzie ekranu). */
	function drop(bot: Bot) {
		bot.dropped = true;
		const s = bot.socket;
		bot.socket = null;
		s?.close();
		bot.status = 'offline';
		later(async () => {
			const n = await open(bot);
			if (!n || !running) return void n?.close();
			const res = await ask(n, 'rejoin', { pin: opts.pin, token: bot.token });
			if (res.ok) bot.rejoined = true;
			else {
				fail(`rejoin:${errOf(res)}`);
				bot.status = 'failed';
			}
		}, 2000 + rnd() * 3000);
	}

	/**
	 * Powrót po nieplanowanym rozłączeniu: nowe połączenie i `rejoin` tokenem. Pierwsza próba po 0,5–3 s
	 * (żeby boty nie wracały naraz), kolejne z rosnącym odstępem, po MAX_REJOIN_ATTEMPTS – „błąd”.
	 * Timery idą przez `later`, więc `stop()` przerywa powrót.
	 */
	function reconnect(bot: Bot, attempt: number) {
		bot.reconnecting = true;
		const delay = attempt === 0 ? 500 + rnd() * 2500 : Math.min(30_000, 1000 * 2 ** attempt) + rnd() * 1000;
		const retry = (s: Socket | null) => {
			if (s) {
				if (bot.socket === s) bot.socket = null; // odpięte – zamknięcie nie uruchomi drugiego powrotu
				s.close();
			}
			if (!running) return;
			if (attempt + 1 >= MAX_REJOIN_ATTEMPTS) {
				bot.reconnecting = false;
				bot.status = 'failed';
				return;
			}
			bot.status = 'offline';
			reconnect(bot, attempt + 1);
		};
		later(async () => {
			bot.status = 'connecting';
			const s = await open(bot);
			if (!running) return void s?.close();
			if (!s) return retry(null);
			// Odpowiedź na bieżące pytanie zaplanowana na starym gnieździe przepadła – po powrocie bot planuje ją od nowa
			// (serwer w stanie mówi, czy odpowiedź już doszła).
			bot.plannedFor = -1;
			const res = await ask(s, 'rejoin', { pin: opts.pin, token: bot.token });
			if (!running) return void s.close();
			if (bot.socket !== s) {
				// Gniazdo zastąpione w międzyczasie – ten powrót jest nieaktualny.
				bot.reconnecting = false;
				return void s.close();
			}
			if (res.ok) {
				bot.reconnecting = false;
				bot.rejoined = true;
				fail('rejoin:ok');
				if (bot.status === 'connecting') bot.status = 'playing';
				return;
			}
			const err = errOf(res);
			fail(`rejoin:${err}`);
			// Serwer nie zna już tego gracza (usunięty, gra skończona) – kolejne próby nic nie dadzą,
			// a nieudane powroty liczą się do limitu na adres IP wspólnego dla wszystkich botów.
			if (err === 'no-session') {
				bot.reconnecting = false;
				bot.status = 'failed';
				bot.socket = null;
				return void s.close();
			}
			retry(s);
		}, delay);
	}

	return {
		count,
		start() {
			if (running) return;
			running = true;
			for (const bot of bots) later(() => void join(bot), rnd() * spread);
		},
		stop() {
			running = false;
			for (const id of pending) timers.clear(id);
			pending.clear();
			for (const bot of bots) {
				bot.socket?.close();
				bot.socket = null;
				if (bot.status !== 'failed') bot.status = 'stopped';
			}
		},
		snapshot(): SimSnapshot {
			return {
				running,
				total: count,
				joined: bots.filter((b) => b.token).length,
				connected: bots.filter((b) => b.socket?.connected && b.token).length,
				answered: question === null ? 0 : bots.filter((b) => b.answeredIdx === question).length,
				question,
				state,
				errors: { ...errors },
				bots: bots.map((b) => ({ id: b.id, nick: b.nick || '…', status: b.status, last: b.last, rejoined: b.rejoined, disconnect: b.disconnect }))
			};
		}
	};
}

export type Simulator = ReturnType<typeof createSimulator>;

// Dźwięk stories (#309): muzyka w pętli i ciche efekty (slajd, tyknięcie licznika, fanfara w finale).
// Bez Svelte, żeby dało się to sprawdzić w teście jednostkowym (tests/stories-sound.test.ts) z podstawionym środowiskiem.
// Głośność przez Web Audio (GainNode): na iOS HTMLAudioElement.volume jest tylko do odczytu, więc wyciszanie
// i płynne zatrzymanie w pauzie inaczej by nie działały. Każdy błąd (brak pliku, blokada odtwarzania) kończy się ciszą.

/** Adresy plików dźwięków wydania (np. /sounds/podsumowanie-2026/music.mp3). Każdy opcjonalny. */
export type StorySounds = { music?: string; slide?: string; tick?: string; finale?: string };
export type StoryEffect = 'slide' | 'tick' | 'finale';

export const MUSIC_VOLUME = 0.5;
export const FX_VOLUME = 0.35;
const FADE_IN = 1;
const FADE_OUT = 0.6;
const DUCK = 0.3;
/** Przytrzymanie slajdu: dźwięk szybko cichnie i staje, a po puszczeniu wraca od tego samego miejsca. */
const HOLD = 0.12;
const RESUME = 0.3;

/** Klucz w localStorage: wybór wyciszenia wspólny dla wszystkich podsumowań na tym urządzeniu. */
export const MUTE_KEY = 'pq-stories-muted';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const browserStorage = (): StorageLike | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** Zapamiętane wyciszenie; brak dostępu do localStorage (np. Safari z zablokowanymi danymi) = dźwięk włączony. */
export function readMuted(storage: () => StorageLike | null = browserStorage): boolean {
	try {
		return storage()?.getItem(MUTE_KEY) === '1';
	} catch {
		return false;
	}
}

export function writeMuted(muted: boolean, storage: () => StorageLike | null = browserStorage): void {
	try {
		const s = storage();
		if (muted) s?.setItem(MUTE_KEY, '1');
		else s?.removeItem(MUTE_KEY);
	} catch {
		/* bez zapamiętania – wybór działa do zamknięcia strony */
	}
}

/**
 * Tyknięcie licznika dla slajdu o numerze index. Stories montuje treść wszystkich slajdów naraz (ukryte liczą dalej),
 * więc tyknięcie gra tylko wtedy, gdy ten slajd jest bieżący.
 */
export function slideTick(index: number, current: () => number, play: () => void): () => void {
	return () => {
		if (index === current()) play();
	};
}

// Minimalne typy tego, czego używamy z przeglądarki (test podstawia własne obiekty).
type ParamLike = { value: number; cancelScheduledValues(t: number): unknown; setValueAtTime(v: number, t: number): unknown; linearRampToValueAtTime(v: number, t: number): unknown };
type NodeLike = { connect(n: unknown): unknown };
type GainLike = NodeLike & { gain: ParamLike };
type MusicLike = { loop: boolean; preload: string; paused: boolean; play(): Promise<void> | void; pause(): void };
type SourceLike = NodeLike & { buffer: unknown; start(): void; stop?(): void; onended?: (() => void) | null };
export type ContextLike = {
	currentTime: number;
	destination: unknown;
	createGain(): GainLike;
	createMediaElementSource(el: never): NodeLike;
	createBufferSource(): SourceLike;
	decodeAudioData(data: ArrayBuffer): Promise<unknown>;
	resume?(): Promise<void>;
	suspend?(): Promise<void>;
	close?(): Promise<void>;
};
export type SoundEnv = {
	context: () => ContextLike | null;
	audio: (src: string) => MusicLike;
	load: (url: string) => Promise<ArrayBuffer>;
	later: (fn: () => void, ms: number) => void;
};

function browserEnv(): SoundEnv {
	return {
		context: () => {
			const w = globalThis as unknown as { AudioContext?: new () => ContextLike; webkitAudioContext?: new () => ContextLike };
			const C = w.AudioContext ?? w.webkitAudioContext;
			return C ? new C() : null;
		},
		audio: (src) => new Audio(src),
		load: (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))),
		later: (fn, ms) => void setTimeout(fn, ms)
	};
}

export type StorySound = {
	/** Wywołać w obsłudze gestu (dotknięcie, klik, klawisz): pierwszy gest uruchamia dźwięk (iOS blokuje autoodtwarzanie). */
	unlock(): void;
	setMuted(m: boolean): void;
	/** Przytrzymanie slajdu: muzyka i efekty (np. fanfara) stają, puszczenie wznawia je od tego samego miejsca. */
	hold(h: boolean): void;
	/** Karta ukryta: muzyka stoi. */
	setHidden(h: boolean): void;
	play(e: StoryEffect): void;
	/** Wyjście ze stories: muzyka płynnie cichnie i staje. */
	stop(): void;
};

/** Bez sounds (albo bez żadnego pliku) – nic nie tworzy i nic nie gra. */
export function createStorySound(sounds: StorySounds | undefined, muted: boolean, env: SoundEnv = browserEnv()): StorySound {
	const on = !!sounds && Object.values(sounds).some((v) => typeof v === 'string' && v !== '');
	let started = false, stopped = false, held = false, hidden = false;
	let ctx: ContextLike | null = null;
	let fx: GainLike | null = null, mg: GainLike | null = null;
	let music: MusicLike | null = null;
	/** Ile razy muzyka miała stanąć – opóźnione pause() po wyciszeniu sprawdza, czy nikt jej w międzyczasie nie wznowił. */
	let gen = 0;
	/** Jak gen, dla przytrzymania: opóźnione suspend() nie zatrzyma dźwięku, jeśli w międzyczasie puszczono slajd. */
	let holdGen = 0;
	const buffers = new Map<StoryEffect, unknown>();
	/** Efekty, które jeszcze grają (np. fanfara) – wyciszenie, ukrycie karty i zamknięcie zatrzymują je od razu. */
	const active = new Set<SourceLike>();
	function stopEffects() {
		for (const s of active) {
			try {
				s.stop?.();
			} catch {
				/* już stoi */
			}
		}
		active.clear();
	}

	const ramp = (g: GainLike, v: number, s: number) => {
		if (!ctx) return;
		const t = ctx.currentTime, p = g.gain;
		p.cancelScheduledValues(t);
		p.setValueAtTime(p.value, t);
		p.linearRampToValueAtTime(v, t + s);
	};
	const want = () => !!music && !muted && !hidden && !stopped && !held;

	function syncMusic(fade = FADE_OUT, fadeIn = FADE_IN) {
		if (!music || !mg) return;
		try {
			if (want()) {
				gen++;
				if (music.paused) {
					mg.gain.value = 0;
					void Promise.resolve(music.play()).catch(() => {});
					ramp(mg, MUSIC_VOLUME, fadeIn);
				} else ramp(mg, MUSIC_VOLUME, DUCK);
			} else if (!music.paused) {
				const my = ++gen;
				if (hidden) {
					music.pause();
					return;
				}
				ramp(mg, 0, fade);
				env.later(() => {
					if (my === gen && !want()) music?.pause();
				}, fade * 1000 + 50);
			}
		} catch {
			/* cisza */
		}
	}

	return {
		unlock() {
			if (!on || stopped) return;
			if (started) {
				if (!held) void ctx?.resume?.().catch(() => {});
				return;
			}
			started = true;
			try {
				ctx = env.context();
				if (!ctx) return;
				void ctx.resume?.().catch(() => {});
				fx = ctx.createGain();
				fx.gain.value = FX_VOLUME;
				fx.connect(ctx.destination);
				if (sounds?.music) {
					music = env.audio(sounds.music);
					music.loop = true;
					music.preload = 'auto';
					mg = ctx.createGain();
					mg.gain.value = 0;
					mg.connect(ctx.destination);
					ctx.createMediaElementSource(music as never).connect(mg);
					syncMusic();
				}
				for (const k of ['slide', 'tick', 'finale'] as const) {
					const url = sounds?.[k];
					if (!url) continue;
					const c = ctx;
					env.load(url).then((ab) => c.decodeAudioData(ab)).then((b) => void buffers.set(k, b), () => {});
				}
			} catch {
				/* cisza */
			}
		},
		setMuted(m) {
			muted = m;
			if (m) stopEffects();
			syncMusic(DUCK);
		},
		hold(h) {
			if (h === held) return;
			held = h;
			const my = ++holdGen;
			if (h) {
				if (fx) ramp(fx, 0, HOLD);
				syncMusic(HOLD);
				// Po wyciszeniu wstrzymujemy cały AudioContext: grająca fanfara stoi i po puszczeniu gra dalej.
				env.later(() => {
					if (my === holdGen && held && !stopped) void ctx?.suspend?.().catch(() => {});
				}, HOLD * 1000 + 60);
			} else {
				if (!stopped) void ctx?.resume?.().catch(() => {});
				if (fx) ramp(fx, FX_VOLUME, HOLD);
				syncMusic(FADE_OUT, RESUME);
			}
		},
		setHidden(h) {
			hidden = h;
			if (h) stopEffects();
			if (!h && !held) void ctx?.resume?.().catch(() => {});
			syncMusic();
		},
		play(e) {
			const b = buffers.get(e);
			if (!ctx || !fx || !b || muted || hidden || stopped) return;
			try {
				const s = ctx.createBufferSource();
				s.buffer = b;
				s.connect(fx);
				s.onended = () => void active.delete(s);
				s.start();
				active.add(s);
			} catch {
				/* cisza */
			}
		},
		stop() {
			if (stopped) return;
			stopped = true;
			stopEffects();
			syncMusic();
			const c = ctx;
			if (c) env.later(() => void c.close?.().catch(() => {}), FADE_OUT * 1000 + 200);
		}
	};
}

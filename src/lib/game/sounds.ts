// Dźwięki gry: wbudowane nagrania z /static/sounds (prawa po stronie fundacji) albo własny plik quizu.

// ── Dźwięk na podium ─────────────────────────────────────────────────────
export type PodiumSound = 'fanfare' | 'triumph' | 'drumroll' | 'custom' | 'none';
export const BUILTIN_PODIUM: PodiumSound[] = ['fanfare', 'triumph', 'drumroll'];

const podiumFile = (kind: PodiumSound) => `/sounds/podium-${kind}.mp3`;

/**
 * Gra dźwięk podium. firstAt – chwila pokazania zwycięzcy (ms od teraz).
 * Werble zaczynają od razu (narastają do zwycięzcy), fanfary i własny plik – w chwili zwycięzcy.
 */
/** Po ilu ms od pokazania podium zaczyna się jego dźwięk (werble od razu, fanfara z 1. miejscem). */
export const podiumStartIn = (kind: PodiumSound, firstAt: number) => (kind === 'none' ? Infinity : kind === 'drumroll' ? 0 : firstAt);

export function playPodium(kind: PodiumSound, opts: { firstAt: number; url?: string | null }): () => void {
	if (kind === 'none') return () => {};
	const url = kind === 'custom' ? opts.url : podiumFile(kind);
	if (!url) return playPodium('fanfare', opts);
	const a = new Audio(url);
	a.preload = 'auto';
	a.volume = 0.9;
	const startIn = podiumStartIn(kind, opts.firstAt);
	const timer = setTimeout(() => a.play().catch(() => {}), startIn);
	return () => {
		clearTimeout(timer);
		a.pause();
	};
}

// ── Muzyka w tle (cały quiz w pętli) ─────────────────────────────────────
export type MusicKind = 'lounge' | 'elevator' | 'background' | 'onhold' | 'christmas' | 'custom' | 'none' | 'calm' | 'upbeat';
export const BUILTIN_MUSIC = ['lounge', 'elevator', 'background', 'onhold', 'christmas'] as const;

/** Dawne nazwy (muzyka z syntezatora) → nagrania. */
export const musicKind = (k: MusicKind | undefined): MusicKind => (k === 'calm' ? 'background' : k === 'upbeat' ? 'lounge' : (k ?? 'background'));

/** Muzyka w pętli: wbudowane nagranie albo własny plik. Ta sama muzyka nie startuje od nowa. */
export class Music {
	private audio: HTMLAudioElement | null = null;
	private current = '';
	private fade: ReturnType<typeof setInterval> | null = null;
	private fadingOut = false;
	private pausing = false;
	/** Wstrzymana celowo (pause/fadeOut) – resume() po kliknięciu jej nie wznawia, tylko play(). */
	private held = false;

	play(kind: MusicKind, url?: string | null, volume = 1) {
		const k = musicKind(kind);
		const src = k === 'custom' ? url : k === 'none' ? null : `/sounds/music-${k}.mp3`;
		const id = src ?? '';
		const target = 0.45 * volume;
		if (this.current === id && this.audio) {
			if (this.fade) clearInterval(this.fade);
			this.fade = null;
			this.fadingOut = false;
			this.pausing = false;
			this.held = false;
			this.audio.volume = target;
			if (this.audio.paused) this.audio.play().catch(() => {});
			return;
		}
		this.stop();
		if (!src) return;
		this.current = id;
		this.audio = new Audio(src);
		this.audio.loop = true;
		this.audio.volume = target;
		this.audio.play().catch(() => {});
	}

	/** Przeglądarka wstrzymuje dźwięk do pierwszego kliknięcia na stronie – wznawiamy wtedy. */
	resume() {
		if (this.held || this.pausing || this.fadingOut) return; // wyciszona przyciskiem / pytanie z muzyką (review Codexa)
		if (this.audio?.paused) this.audio.play().catch(() => {});
	}

	/** Pauza z łagodnym wyciszeniem; play() tej samej muzyki wznawia od tego miejsca. */
	pause(ms = 400) {
		const a = this.audio;
		if (!a || a.paused) return;
		if (this.pausing || this.fadingOut) return; // kolejne stany gry nie zaczynają wyciszania od nowa
		this.pausing = true;
		this.ramp(a, ms, () => {
			this.pausing = false;
			this.held = true;
			a.pause();
		});
	}

	/** Łagodne wyciszenie do zera, potem stop() – np. przy przejściu na podium (bez urwania w pół taktu). */
	fadeOut(ms = 1500) {
		const a = this.audio;
		if (!a || a.paused) return this.stop();
		if (this.fadingOut) return; // kolejne stany „ended” nie zaczynają wyciszania od nowa
		this.fadingOut = true;
		this.ramp(a, ms, () => this.stop());
	}

	/**
	 * Głośność do zera w ciągu `ms`, liczona z faktycznie upływającego czasu: w karcie w tle przeglądarka
	 * wywołuje setInterval rzadziej (ok. raz na sekundę), a stały krok wydłużałby wyciszanie wielokrotnie
	 * (review Codexa). Najpóźniej ok. 1 s po czasie wyciszenie i tak się kończy.
	 */
	private ramp(a: HTMLAudioElement, ms: number, done: () => void) {
		if (this.fade) clearInterval(this.fade);
		const v0 = a.volume;
		const t0 = performance.now();
		this.fade = setInterval(() => {
			const k = (performance.now() - t0) / ms;
			if (k >= 1 || v0 * (1 - k) <= 0.01) {
				if (this.fade) clearInterval(this.fade);
				this.fade = null;
				done();
				return;
			}
			a.volume = v0 * (1 - k);
		}, 40);
	}

	stop() {
		if (this.fade) clearInterval(this.fade);
		this.fade = null;
		this.fadingOut = false;
		this.pausing = false;
		this.held = false;
		this.current = '';
		if (this.audio) {
			this.audio.pause();
			this.audio = null;
		}
	}
}

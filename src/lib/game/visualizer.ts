/*
 * Słupki przy odtwarzaniu fragmentu piosenki (#156): wysokości z prawdziwego dźwięku (Web Audio, AnalyserNode).
 * Czyste funkcje (widmo → wysokości, sprawdzenie komunikatu z kanału) są niezależne od przeglądarki – testy w Node.
 * Gdy Web Audio nie działa (brak, błąd, wstrzymany kontekst), element audio gra jak dotąd, a słupki mają animację CSS.
 */

/** Liczba słupków na ekranie (tyle, ile było w animacji CSS). */
export const EQ_BARS = 24;
/** Rozmiar FFT analizatora: 128 pasm widma. */
export const FFT_SIZE = 256;

/**
 * Granice pasm (indeksy w widmie) dla `bars` słupków: od basu po lewej do wysokich po prawej, rozłożone
 * logarytmicznie (jak słyszy ucho), każde co najmniej jedno pasmo. Pomijamy składową stałą (indeks 0)
 * i najwyższe ~30% widma, gdzie w muzyce prawie nic nie ma.
 */
export function bandEdges(bins: number, bars: number): number[] {
	const lo = 1;
	const hi = Math.max(lo + 1, Math.min(bins, Math.round(bins * 0.7)));
	const edges = [lo];
	for (let i = 1; i <= bars; i++) {
		const log = Math.round(lo * Math.pow(hi / lo, i / bars));
		edges.push(Math.min(hi, Math.max(edges[i - 1] + 1, log)));
	}
	return edges;
}

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0);

/**
 * Widmo z `getByteFrequencyData` (0–255 na pasmo) → wysokości słupków 0–1.
 * Wysokie tony są w muzyce cichsze, więc prawe słupki dostają lekkie wzmocnienie. Z `prev` (poprzednia klatka)
 * słupek szybko rośnie i wolniej opada – ruch jest płynny, bez migotania.
 */
export function barLevels(spectrum: ArrayLike<number>, bars: number, prev?: readonly number[] | null): number[] {
	const n = spectrum.length;
	const out: number[] = [];
	if (!n || bars <= 0) return Array.from({ length: Math.max(0, bars) }, () => 0);
	const edges = bandEdges(n, bars);
	for (let i = 0; i < bars; i++) {
		const a = Math.min(edges[i], n - 1);
		const b = Math.max(a + 1, Math.min(edges[i + 1], n));
		let sum = 0;
		for (let k = a; k < b; k++) sum += Number(spectrum[k]) || 0;
		const tilt = 1 + 0.4 * (bars > 1 ? i / (bars - 1) : 0);
		let v = clamp01((sum / (b - a) / 255) * tilt);
		const p = prev?.[i];
		if (typeof p === 'number' && Number.isFinite(p)) v = p + (v - p) * (v > p ? 0.7 : 0.2);
		out.push(clamp01(v));
	}
	return out;
}

/** Wysokości do wysłania na ekran widzów: liczby całkowite 0–100 (krótki komunikat). */
export const packLevels = (levels: readonly number[]): number[] => levels.map((v) => Math.round(clamp01(v) * 100));

/** Komunikat z kanału (ekran widzów) → wysokości 0–1 albo null, gdy dane są niepoprawne. */
export function unpackLevels(data: unknown, bars: number): number[] | null {
	if (!Array.isArray(data) || data.length !== bars) return null;
	const out: number[] = [];
	for (const v of data) {
		if (typeof v !== 'number' || !Number.isFinite(v)) return null;
		out.push(clamp01(v / 100));
	}
	return out;
}

type AudioCtxCtor = new () => AudioContext;

/**
 * Jeden AudioContext i jeden analizator na okno prowadzącego. Każdy element audio dostaje źródło
 * (createMediaElementSource) najwyżej raz – i tylko gdy kontekst gra. Podłączony element gra przez
 * Web Audio, więc w kontekście wstrzymanym (iOS przed dotknięciem) byłby cichy – wtedy go nie podłączamy.
 */
export class ClipAnalyser {
	private ctx: AudioContext | null = null;
	private analyser: AnalyserNode | null = null;
	private data: Uint8Array<ArrayBuffer> | null = null;
	private prev: number[] | null = null;
	private failed = false;
	private sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
	private refused = new WeakSet<HTMLMediaElement>();
	/** Kontekst przestał grać (np. iOS przerwał dźwięk) – prowadzący odłącza element, żeby dźwięk nie zamilkł. */
	onStop: (() => void) | null = null;

	/** Wspólny AudioContext (tworzony raz); null, gdy Web Audio nie działa. */
	context(): AudioContext | null {
		if (this.ctx || this.failed) return this.ctx;
		try {
			const g = globalThis as unknown as { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
			const AC = g.AudioContext ?? g.webkitAudioContext;
			if (!AC) throw new Error('no Web Audio');
			// iPhone / iPad: Web Audio domyślnie milknie w trybie cichym, a zwykły <audio> gra. Fragment piosenki
			// podłączony do analizatora byłby wtedy cichy – sesja „playback” jak w odtwarzaczu (Safari 16.4+).
			try {
				const session = (globalThis.navigator as unknown as { audioSession?: { type: string } } | undefined)?.audioSession;
				if (session && session.type !== 'playback') session.type = 'playback';
			} catch {
				/* starsza przeglądarka – bez zmian */
			}
			const ctx = new AC();
			const an = ctx.createAnalyser();
			an.fftSize = FFT_SIZE;
			an.smoothingTimeConstant = 0.6;
			an.minDecibels = -85;
			an.maxDecibels = -15;
			an.connect(ctx.destination);
			ctx.onstatechange = () => {
				if (ctx.state !== 'running') this.onStop?.();
			};
			this.ctx = ctx;
			this.analyser = an;
			this.data = new Uint8Array(an.frequencyBinCount);
		} catch {
			this.failed = true;
			this.ctx = null;
		}
		return this.ctx;
	}

	running(): boolean {
		return this.ctx?.state === 'running';
	}

	/** Przy geście użytkownika: tworzy albo wznawia kontekst. Nigdy nie rzuca. */
	resume(): Promise<void> {
		const ctx = this.context();
		if (!ctx || ctx.state === 'running') return Promise.resolve();
		try {
			return ctx.resume().catch(() => {});
		} catch {
			return Promise.resolve();
		}
	}

	isAttached(el: HTMLMediaElement): boolean {
		return this.sources.has(el);
	}

	/** Podłącza element do analizatora (tylko gdy kontekst gra). true = słupki mogą pokazywać dźwięk. */
	attach(el: HTMLMediaElement): boolean {
		if (this.sources.has(el)) return this.running();
		if (this.refused.has(el) || !this.running() || !this.ctx || !this.analyser) return false;
		try {
			// Plik z innej domeny bez CORS dałby w Web Audio ciszę – zostaje zwykłe odtwarzanie.
			if (new URL(el.currentSrc || el.src, location.href).origin !== location.origin) throw new Error('cross-origin');
			const src = this.ctx.createMediaElementSource(el);
			src.connect(this.analyser);
			this.sources.set(el, src);
			this.prev = null;
			return true;
		} catch {
			this.refused.add(el);
			return false;
		}
	}

	/** Odłącza źródło elementu, który już nie będzie grał (nowy fragment). */
	release(el: HTMLMediaElement | null) {
		const src = el && this.sources.get(el);
		if (!src) return;
		try {
			src.disconnect();
		} catch {
			/* już odłączone */
		}
	}

	/**
	 * Koniec gry (demontaż widoku prowadzącego): zamyka kontekst, żeby nie trzymał zasobów audio.
	 * Bez wywołania onStop (to nie przerwa dźwięku) i bez tworzenia nowego kontekstu później. Nigdy nie rzuca.
	 */
	close() {
		const ctx = this.ctx;
		this.failed = true;
		this.onStop = null;
		this.ctx = null;
		this.analyser = null;
		this.data = null;
		this.prev = null;
		if (!ctx) return;
		ctx.onstatechange = null;
		try {
			void ctx.close().catch(() => {});
		} catch {
			/* już zamknięty */
		}
	}

	/** Bieżące wysokości słupków albo null, gdy analizator nie gra. */
	levels(bars: number): number[] | null {
		if (!this.running() || !this.analyser || !this.data) return null;
		this.analyser.getByteFrequencyData(this.data);
		this.prev = barLevels(this.data, bars, this.prev);
		return this.prev;
	}
}

// Kontrakt między silnikiem stories (wspólnym dla wszystkich lat) a wydaniem roku (editions/<rok>/).
// Dane podsumowania (YearSummary z summary.ts) tylko się rozszerzają – nowe pola opcjonalne,
// żeby stare wydania działały z nowszymi danymi.
import type { Component } from 'svelte';
import type { YearSummary } from '#lib/server/summary.js';
import type { PanelLang } from '#lib/i18n/panel.js';
import type { StorySounds } from './sound.js';

/** Jeden slajd – to, czego potrzebuje silnik. Wydanie dokłada własne pola (treść, teksty). */
export type StorySlide = {
	id: string;
	/** Nazwa slajdu dla czytnika ekranu. */
	label: string;
	/** Tło slajdu i kolor tekstu (paski postępu i górny pasek też w tym kolorze). */
	bg: string;
	fg: string;
	/** Dwie rozmyte plamy w tle wokół slajdu (na dużym ekranie). */
	blobs: [string, string];
	/** Czas na slajdzie w ms; 0 = bez auto-przejścia (np. start i finał). */
	duration: number;
};

/** Co silnik daje treści slajdu. */
export type StoryApi = {
	/** Przejście do slajdu o numerze i (od 0). */
	go: (i: number) => void;
	/** Slajd zatrzymany (przycisk, spacja, przytrzymanie). Reaktywne – efekty w JS (np. liczniki) też mają stanąć. */
	readonly paused: boolean;
	/** Tyknięcie odliczanej liczby (cisza, gdy wydanie nie ma dźwięków albo są wyciszone). Ile razy na sekundę – pilnuje treść slajdu. */
	tick: () => void;
};

export type StoryLabels = {
	region: string;
	roledescription: string;
	prev: string;
	next: string;
	pause: string;
	resume: string;
	close: string;
	mute: string;
	unmute: string;
};

/** Wydanie roku: slajdy z danych i komponent, który rysuje jeden slajd. */
export type Edition<S extends StorySlide = StorySlide> = {
	/** Pierwszy rok tego wydania. */
	year: number;
	slides: (summary: YearSummary, lang: PanelLang) => S[];
	/** Ładowany dopiero na stronie stories (rejestr da się zaimportować bez kompilatora Svelte, np. w testach). */
	component: () => Promise<{ default: Component<{ slide: S; api: StoryApi }> }>;
	/** Muzyka i efekty tego wydania (#309). Bez tego pola stories grają bez dźwięku. */
	sounds?: StorySounds;
};

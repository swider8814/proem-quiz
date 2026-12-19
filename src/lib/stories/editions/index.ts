// Rejestr wydań podsumowania w formie stories: rok → wydanie. Każdy rok może mieć własny wygląd, a stare
// podsumowania zawsze wyglądają jak w dniu publikacji. Rok bez własnego wydania używa ostatniego wcześniejszego
// (rok sprzed pierwszego wydania – najstarszego). Nowe wydanie: katalog editions/<rok>/ i wpis na liście poniżej.
import type { Edition, StorySlide } from '../engine/types.js';
import edition2026 from './2026/index.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- każde wydanie ma własny typ slajdu
export const EDITIONS: Edition<any>[] = [edition2026];

export function editionFor(year: number): Edition<StorySlide> {
	const sorted = [...EDITIONS].sort((a, b) => a.year - b.year);
	let found = sorted[0];
	for (const e of sorted) if (e.year <= year) found = e;
	return found;
}

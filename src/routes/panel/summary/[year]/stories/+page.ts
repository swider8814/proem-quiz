import type { PageLoad } from './$types';
import { editionFor } from '#lib/stories/editions/index.js';

// Komponent slajdów z wydania dla tego roku (rejestr: src/lib/stories/editions/index.ts). Rok bez gier – bez slajdów.
export const load: PageLoad = async ({ data }) => {
	const Slide = data.summary.games > 0 ? (await editionFor(data.summary.year).component()).default : null;
	return { ...data, Slide };
};

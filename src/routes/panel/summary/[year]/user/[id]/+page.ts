import type { PageLoad } from './$types';
import { editionFor } from '#lib/stories/editions/index.js';

// Slajdy z wydania zapisanego przy publikacji (albo dla tego roku); autor bez aktywności w roku – bez slajdów.
export const load: PageLoad = async ({ data }) => {
	const Slide = data.active ? (await editionFor(data.edition).component()).default : null;
	return { ...data, Slide };
};

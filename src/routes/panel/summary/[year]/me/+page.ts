import type { PageLoad } from './$types';
import { editionFor } from '#lib/stories/editions/index.js';

// Slajdy z wydania dla tego roku; autor bez aktywności w roku – bez slajdów.
export const load: PageLoad = async ({ data }) => {
	const Slide = data.active ? (await editionFor(data.summary.year).component()).default : null;
	return { ...data, Slide };
};

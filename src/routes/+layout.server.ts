import type { LayoutServerLoad } from './$types';
import { analyticsScopes } from '#lib/server/analytics.js';

// analytics: zakresy kodu statystyk – layout przeładowuje stronę przy przejściu przez granicę zakresu (#282).
export const load: LayoutServerLoad = ({ locals }) => ({ lang: locals.lang, analytics: analyticsScopes() });

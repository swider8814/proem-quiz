// Identyfikatory przewodników (dymków dla nowych osób). Wspólne dla serwera (zapis „widziane” na koncie)
// i przeglądarki. Nowy przewodnik = nowy identyfikator tutaj; endpoint przyjmuje tylko te z listy.
export const TOUR_IDS = ['panel', 'editor', 'host'] as const;
export type TourId = (typeof TOUR_IDS)[number];

export const isTourId = (v: unknown): v is TourId => typeof v === 'string' && (TOUR_IDS as readonly string[]).includes(v);

/** Kroki przewodnika „panel” po kolei – wartości atrybutu data-tour na liście quizów i w menu (teksty: panelDict().tour.panel). */
export const PANEL_TOUR = ['quizzes', 'create', 'help'] as const;

/** Kroki przewodnika „editor” po kolei – wartości data-tour w edytorze quizu (teksty: panelDict().tour.editor). */
export const EDITOR_TOUR = ['questions', 'type', 'time', 'start'] as const;

/** Kroki przewodnika „host” po kolei – wartości data-tour w poczekalni gry (teksty: panelDict().tour.host). */
export const HOST_TOUR = ['pin', 'screen', 'settings'] as const;

/** Lista „widziane” z bazy albo od klienta: tylko znane identyfikatory, bez powtórzeń, w stałej kolejności. */
export const normalizeSeen = (v: unknown): TourId[] => (Array.isArray(v) ? TOUR_IDS.filter((id) => v.includes(id)) : []);

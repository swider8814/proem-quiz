/**
 * Nazwa motywu do wyświetlenia w panelu. Wbudowane motywy (rozpoznawane po id) mają nazwę w języku panelu,
 * ale tylko dopóki w bazie jest ich domyślna polska nazwa. Motyw własny albo przemianowany przez admina
 * pokazuje nazwę z bazy bez zmian.
 */
type Lang = 'pl' | 'en' | 'uk';

const BUILTIN: Record<string, Record<Lang, string>> = {
	theme_proem: { pl: 'Plakatowy', en: 'Poster', uk: 'Плакатний' },
	theme_proem_vivid: { pl: 'Kolorowy', en: 'Vivid', uk: 'Яскравий' },
	theme_proem_calm: { pl: 'Jasny', en: 'Light', uk: 'Світлий' },
	theme_proem_christmas: { pl: 'Święta Bożego Narodzenia', en: 'Christmas', uk: 'Різдво' }
};

export function themeLabel(theme: { id: string; name: string }, lang: unknown): string {
	const names = Object.prototype.hasOwnProperty.call(BUILTIN, theme.id) ? BUILTIN[theme.id] : undefined;
	if (!names || theme.name !== names.pl) return theme.name;
	return lang === 'en' || lang === 'uk' ? names[lang] : names.pl;
}

/** Porównanie do sortowania list motywów po wyświetlanej nazwie. */
export const compareThemeLabels = (lang: unknown) => {
	const collator = new Intl.Collator(lang === 'en' || lang === 'uk' ? lang : 'pl');
	return (a: { id: string; name: string }, b: { id: string; name: string }) => collator.compare(themeLabel(a, lang), themeLabel(b, lang));
};

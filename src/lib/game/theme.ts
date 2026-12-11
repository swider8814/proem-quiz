export type GameTheme = {
	name?: string;
	style: 'poster' | 'vivid' | 'calm';
	colors: { background: string; surface: string; text: string; accent: string; answers: string[] };
	headingFont?: string;
	logoUrl?: string | null;
	logoDarkUrl?: string | null;
	decor?: 'none' | 'snow';
} | null;

const HEX = /^#[0-9a-fA-F]{3,8}$/;

// Tylko czcionki dołączone do aplikacji (żadnych dowolnych wartości z bazy w CSS).
const FONT_FAMILIES: Record<string, string> = {
	Archivo: "'Archivo Variable', 'Inter Variable', system-ui, sans-serif",
	Montserrat: "'Montserrat Variable', system-ui, sans-serif",
	'Plus Jakarta Sans': "'Plus Jakarta Sans Variable', 'Inter Variable', system-ui, sans-serif",
	Inter: "'Inter Variable', system-ui, sans-serif"
};
const safe = (c: string | undefined, fallback: string) => (c && HEX.test(c) ? c : fallback);

/** Zmienne CSS z motywu. Tylko kolory w formacie #hex (żadnego dowolnego CSS z bazy). */
export function themeVars(theme: GameTheme): string {
	if (!theme) return '';
	const c = theme.colors;
	const a = c.answers ?? [];
	const font = FONT_FAMILIES[theme.headingFont ?? ''];
	const tileVars = [0, 1, 2, 3].flatMap((i) => {
		const t = tileText(theme, i);
		return t ? [`--a${i}-text:${t}`] : [];
	});
	return [
		...(font ? [`--font:${font}`] : []),
		`--bg:${safe(c.background, '#dff1ff')}`,
		`--surface:${safe(c.surface, '#ffffff')}`,
		`--text:${safe(c.text, '#111111')}`,
		`--accent:${safe(c.accent, '#ffc93c')}`,
		`--a0:${safe(a[0], '#ff5d8f')}`,
		`--a1:${safe(a[1], '#3d7bff')}`,
		`--a2:${safe(a[2], '#ffc93c')}`,
		`--a3:${safe(a[3], '#2ec27e')}`,
		// Obramowanie aktywnego elementu (#202): czarne, a na ciemnym tle gry / ciemnej karcie białe.
		`--focus:${isDark(c.background) ? '#ffffff' : '#111111'}`,
		`--focus-card:${isDark(c.surface) ? '#ffffff' : '#111111'}`,
		...tileVars
	].join(';');
}

export const styleOf = (theme: GameTheme) => theme?.style ?? 'poster';

const DEFAULT_ANSWERS = ['#ff5d8f', '#3d7bff', '#ffc93c', '#2ec27e'];

/**
 * Kolor napisu i kształtu na kafelku odpowiedzi i (styl C, A – kafel w kolorze odpowiedzi; w stylu B kafel ma
 * kolor karty, więc undefined = zostaje --tile-text). Domyślny kolor stylu (A biały, C ciemny), dopóki ma kontrast
 * ≥ 3:1 (duży, pogrubiony tekst – WCAG 1.4.3); inaczej ciemny lub biały – ten, który kontrastuje mocniej
 * (np. żółty kafel w motywie kolorowym i świątecznym: ciemny napis jak w motywie Proem).
 */
export function tileText(theme: GameTheme, i: number): string | undefined {
	if (!theme || theme.style === 'calm') return undefined;
	const bg = safe(theme.colors.answers?.[i], DEFAULT_ANSWERS[i] ?? DEFAULT_ANSWERS[0]);
	const text = theme.style === 'vivid' ? '#ffffff' : '#111111';
	if (contrast(text, bg) >= 3) return text;
	return contrast('#111111', bg) >= contrast('#ffffff', bg) ? '#111111' : '#ffffff';
}

/**
 * Kolor kształtu na kaflu: w stylu C i A kolor napisu kafla (currentColor – patrz tileText), w stylu B ciemny.
 * Kształty występują tylko wewnątrz .g-tile.
 */
export const shapeColor = (style: string) => (style === 'calm' ? '#111111' : 'currentColor');

/** Względna luminancja WCAG koloru #hex (0–1); nieprawidłowy kolor = null. */
function luminance(hex: string | undefined): number | null {
	if (!hex || !HEX.test(hex)) return null;
	let h = hex.slice(1);
	if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((x) => x + x).join('');
	const [r, g, b] = [0, 2, 4].map((i) => {
		const v = parseInt(h.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Czy kolor #hex jest ciemny (względna luminancja WCAG < 0,4). */
export function isDark(hex: string | undefined): boolean {
	const l = luminance(hex);
	return l !== null && l < 0.4;
}

/** Współczynnik kontrastu WCAG dwóch kolorów #hex (1–21). */
export function contrast(a: string, b: string): number {
	const [la, lb] = [luminance(a) ?? 1, luminance(b) ?? 1];
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Kolor napisu na powierzchni „Karta / pole” (np. pigułka wyboru języka), gdy tekst motywu jest dobrany
 * do tła gry (styl kolorowy: biały). undefined = tekst motywu jest czytelny na tej powierzchni.
 */
export function textOnSurface(theme: GameTheme): string | undefined {
	const surface = theme?.colors.surface ?? '#ffffff';
	const text = theme?.colors.text ?? '#111111';
	// Tekst motywu, jeśli jest czytelny (WCAG AA 4,5:1); inaczej ten z dwóch zapasowych, który kontrastuje mocniej
	// (porównanie kontrastu, a nie progu „ciemny/jasny” – review Codexa: szara karta #888 z tekstem #111).
	if (contrast(text, surface) >= 4.5) return undefined;
	// Zapasowe po kolei (granat jak w kartach, biel, czerń) – pierwszy z progiem 4,5:1; przy szarej karcie
	// granat i biel mogą go nie osiągnąć, czerń tak (review Codexa). Gdy żaden – najmocniej kontrastujący.
	const fallback = ['#1d1236', '#ffffff', '#000000'];
	return fallback.find((c) => contrast(c, surface) >= 4.5) ?? fallback.reduce((x, y) => (contrast(y, surface) > contrast(x, surface) ? y : x));
}

/** Logo na tło gry: na ciemnym tle wersja „na ciemne tło”, gdy jest; inaczej zwykła. */
export function logoFor(theme: GameTheme): string | null {
	if (!theme) return null;
	if (theme.logoDarkUrl && isDark(theme.colors?.background)) return theme.logoDarkUrl;
	return theme.logoUrl ?? null;
}

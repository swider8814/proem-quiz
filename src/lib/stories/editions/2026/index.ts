// Wydanie 2026 podsumowania w formie stories: slajdy, kolory, ikony i teksty (PL/EN/UK) tego roku.
// Wygląd wzorowany na prototypie docs/design/podsumowanie-roku-prototyp.html. Tego wydania nie zmieniamy po publikacji –
// nowy wygląd = nowy katalog editions/<rok>/ i wpis w editions/index.ts.
import type { YearSummary } from '#lib/server/summary.js';
import type { PanelLang } from '#lib/i18n/panel.js';
import type { Edition, StorySlide } from '../../engine/types.js';

export const NAVY = '#1b1f3b';
export const GOLD = '#f5b700';
export const BLUE = '#1b4fb8';

/** Tytuł z wyróżnionym fragmentem (np. rokiem). */
export type Parts = Array<string | { em: string }>;
export type GiantName = 'circle-help' | 'star' | 'graduation-cap';
export type Edge = 'br' | 'tr' | 'bl' | 'r';

type Common = StorySlide & { icon: GiantName; edge: Edge; locale: string; tick: string };
export type Slide2026 =
	| (Common & { kind: 'start'; lead: string; title: Parts; sub: string; go: string })
	| (Common & { kind: 'players'; lead: string; value: number; unit: string; sentence: string })
	| (Common & { kind: 'end'; lead: string; title: Parts; again: string });

const plPlural = (n: number, one: string, few: string, many: string) => {
	if (n === 1) return one;
	const d = n % 10, h = n % 100;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};
const ukPlural = (n: number, one: string, few: string, many: string) => {
	const d = n % 10, h = n % 100;
	if (d === 1 && h !== 11) return one;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};

type Texts = {
	locale: string;
	labels: { start: string; players: string; end: string };
	start: { lead: string; title: (y: string) => Parts; sub: (y: string) => string; go: string; tick: string };
	players: {
		lead: (y: string, n: number) => string;
		unit: (n: number) => string;
		sentence: (g: string, gn: number, d: string, dn: number) => string;
		tick: (p: string, pn: number, g: string, gn: number, d: string, dn: number) => string;
	};
	end: { lead: string; title: (y: string) => Parts; again: string; tick: string };
};

const THANKS = 'dziękujemy · thank you · дякуємо · ';

export const TEXTS: Record<PanelLang, Texts> = {
	pl: {
		locale: 'pl-PL',
		labels: { start: 'Początek', players: 'Gracze', end: 'Koniec' },
		start: {
			lead: 'Proem Quiz',
			title: (y) => ['Podsumowanie roku ', { em: y }],
			sub: (y) => `Gry, gracze i quizy z ${y} roku w kilku slajdach.`,
			go: 'Zaczynamy',
			tick: 'pytanie · odpowiedź · punkty · podium · zagadka · '
		},
		players: {
			lead: (y, n) => `W ${y} roku ${n === 1 ? 'zagrał' : 'zagrało'}`,
			unit: (n) => plPlural(n, 'gracz.', 'graczy.', 'graczy.'),
			sentence: (g, gn, d, dn) => `W ${g} ${plPlural(gn, 'grze', 'grach', 'grach')}, przez ${d} ${plPlural(dn, 'dzień', 'dni', 'dni')}.`,
			tick: (p, pn, g, gn, d, dn) =>
				`${p} ${plPlural(pn, 'gracz', 'graczy', 'graczy')} · ${g} ${plPlural(gn, 'gra', 'gry', 'gier')} · ${d} ${plPlural(dn, 'dzień', 'dni', 'dni')} · `
		},
		end: { lead: 'Dziękujemy za wspólne granie.', title: (y) => ['Do zobaczenia w ', { em: y }, '.'], again: 'Jeszcze raz', tick: THANKS }
	},
	en: {
		locale: 'en-GB',
		labels: { start: 'Start', players: 'Players', end: 'The end' },
		start: {
			lead: 'Proem Quiz',
			title: (y) => ['Year in review ', { em: y }],
			sub: (y) => `Games, players and quizzes from ${y} in a few slides.`,
			go: "Let's start",
			tick: 'question · answer · points · podium · puzzle · '
		},
		players: {
			lead: (y) => `In ${y}, quizzes were played by`,
			unit: (n) => (n === 1 ? 'player.' : 'players.'),
			sentence: (g, gn, d, dn) => `In ${g} ${gn === 1 ? 'game' : 'games'}, over ${d} ${dn === 1 ? 'day' : 'days'}.`,
			tick: (p, pn, g, gn, d, dn) => `${p} ${pn === 1 ? 'player' : 'players'} · ${g} ${gn === 1 ? 'game' : 'games'} · ${d} ${dn === 1 ? 'day' : 'days'} · `
		},
		end: { lead: 'Thank you for playing with us.', title: (y) => ['See you in ', { em: y }, '.'], again: 'Watch again', tick: THANKS }
	},
	uk: {
		locale: 'uk-UA',
		labels: { start: 'Початок', players: 'Гравці', end: 'Кінець' },
		start: {
			lead: 'Proem Quiz',
			title: (y) => ['Підсумок року ', { em: y }],
			sub: (y) => `Ігри, гравці й вікторини ${y} року в кількох слайдах.`,
			go: 'Почнімо',
			tick: 'питання · відповідь · бали · подіум · загадка · '
		},
		players: {
			lead: (y, n) => `У ${y} році ${ukPlural(n, 'зіграв', 'зіграли', 'зіграли')}`,
			unit: (n) => ukPlural(n, 'гравець.', 'гравці.', 'гравців.'),
			sentence: (g, gn, d, dn) => `У ${g} ${ukPlural(gn, 'грі', 'іграх', 'іграх')}, за ${d} ${ukPlural(dn, 'день', 'дні', 'днів')}.`,
			tick: (p, pn, g, gn, d, dn) =>
				`${p} ${ukPlural(pn, 'гравець', 'гравці', 'гравців')} · ${g} ${ukPlural(gn, 'гра', 'гри', 'ігор')} · ${d} ${ukPlural(dn, 'день', 'дні', 'днів')} · `
		},
		end: { lead: 'Дякуємо, що грали з нами.', title: (y) => ['До зустрічі в ', { em: y }, ' році.'], again: 'Ще раз', tick: THANKS }
	}
};

export function slides2026(s: YearSummary, lang: PanelLang): Slide2026[] {
	const t = TEXTS[lang] ?? TEXTS.pl;
	const num = (n: number) => n.toLocaleString(t.locale);
	const year = String(s.year);
	const players = s.players ?? 0, games = s.games ?? 0, days = s.days ?? 0;
	return [
		{
			kind: 'start', id: 'start', label: t.labels.start, bg: NAVY, fg: '#ffffff', blobs: [BLUE, GOLD], duration: 0,
			icon: 'circle-help', edge: 'br', locale: t.locale, tick: t.start.tick,
			lead: t.start.lead, title: t.start.title(year), sub: t.start.sub(year), go: t.start.go
		},
		{
			kind: 'players', id: 'players', label: t.labels.players, bg: GOLD, fg: NAVY, blobs: ['#ff8a00', NAVY], duration: 5000,
			icon: 'star', edge: 'tr', locale: t.locale,
			tick: t.players.tick(num(players), players, num(games), games, num(days), days),
			lead: t.players.lead(year, players), value: players, unit: t.players.unit(players),
			sentence: t.players.sentence(num(games), games, num(days), days)
		},
		{
			kind: 'end', id: 'end', label: t.labels.end, bg: NAVY, fg: '#ffffff', blobs: [GOLD, BLUE], duration: 0,
			icon: 'graduation-cap', edge: 'br', locale: t.locale, tick: t.end.tick,
			lead: t.end.lead, title: t.end.title(String(s.year + 1)), again: t.end.again
		}
	];
}

const edition: Edition<Slide2026> = {
	year: 2026,
	slides: slides2026,
	component: () => import('./Slide.svelte')
};
export default edition;

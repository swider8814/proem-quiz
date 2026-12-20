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
export type GiantName = 'circle-help' | 'star' | 'graduation-cap' | 'book' | 'trophy' | 'music' | 'timer' | 'pencil';
export type Edge = 'br' | 'tr' | 'bl' | 'r';

/** Miesiąc w kalendarzu: przesunięcie pierwszego dnia (pon. = 0) i dni: -1 = bez gier, k ≥ 0 = k-ty dzień z grami (kolejność zapalania). */
export type CalMonth = { name: string; offset: number; cells: number[]; best: number };
export type PodiumStep = { place: number; title: string; players: string; h: number };
export type Chip = { initials: string; name: string };

type Common = StorySlide & { icon: GiantName; edge: Edge; locale: string; tick: string };
export type Slide2026 =
	| (Common & { kind: 'start'; lead: string; title: Parts; sub: string; go: string })
	| (Common & { kind: 'players'; lead: string; value: number; unit: string; sentence: string })
	| (Common & { kind: 'calendar'; lead: string; title: Parts; big: boolean; months: CalMonth[]; lit: number; weekdays: string[]; note: string })
	| (Common & { kind: 'record'; lead: string; value: number; unit: string; dots: number; per: string; sentence: string })
	| (Common & { kind: 'questions'; lead: string; squares: boolean[]; per: string; title: Parts; sentence: string })
	| (Common & { kind: 'podium'; lead: string; title: string; steps: PodiumStep[] })
	| (Common & { kind: 'time'; lead: string; seconds: number | null; unit: string; title: string; pct: number | null })
	/** moreAt[k] = dopisek „i jeszcze X”, gdy widać k pierwszych plakietek (Slide.svelte chowa te, które się nie mieszczą). */
	| (Common & { kind: 'authors'; lead: string; title: string; chips: Chip[]; more: string; moreAt: string[]; note: string })
	| (Common & { kind: 'end'; lead: string; title: Parts; again: string });

/** Najwięcej kropek (rekord) i kwadratów (pytania); przy większej liczbie jedna kropka/kwadrat = kilka. */
export const MAX_DOTS = 100;
export const MAX_SQUARES = 120;

/** Ile rzeczy na jeden znak i ile znaków, żeby zmieścić n rzeczy w najwyżej max znakach. */
export function scale(n: number, max: number): { per: number; count: number } {
	const v = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
	const per = Math.max(1, Math.ceil(v / Math.max(1, max)));
	return { per, count: Math.ceil(v / per) };
}

/** hits wyróżnionych znaków rozłożonych równo wśród count (np. pytania audio w siatce). */
export function spread(count: number, hits: number): boolean[] {
	const h = Math.min(count, Math.max(0, Math.round(hits)));
	return Array.from({ length: count }, (_, i) => Math.floor(((i + 1) * h) / count) > Math.floor((i * h) / count));
}

/** Udział audio → sformułowanie: każde, prawie każde, większość, co n-te (2–10) albo kilka (podajemy liczbę). */
export type Share = { k: 'all' } | { k: 'almost' } | { k: 'most' } | { k: 'every'; n: number } | { k: 'few' };
export function audioShare(audio: number, total: number): Share | null {
	if (!(total > 0) || !(audio > 0)) return null;
	if (audio >= total) return { k: 'all' };
	const p = audio / total;
	if (p >= 0.9) return { k: 'almost' };
	if (p > 0.6) return { k: 'most' };
	const n = Math.round(1 / p);
	return n <= 10 ? { k: 'every', n } : { k: 'few' };
}

/** Podium w kolejności 2–1–3 (tylko miejsca, które są). */
export function podium<T>(top: T[]): Array<{ place: number; item: T }> {
	return [2, 1, 3].filter((p) => p <= top.length).map((p) => ({ place: p, item: top[p - 1] }));
}

/** „Anna K.” → „AK”, „Ania” → „A”. */
export function initials(name: string): string {
	return name
		.split(/\s+/)
		.map((w) => [...w.replace(/[^\p{L}\p{N}]/gu, '')][0] ?? '')
		.filter(Boolean)
		.slice(0, 2)
		.join('')
		.toLocaleUpperCase();
}

const QTYPES = ['choice', 'truefalse', 'text', 'order', 'poll', 'slider'] as const;
type QType = (typeof QTYPES)[number];

export const plPlural = (n: number, one: string, few: string, many: string) => {
	if (n === 1) return one;
	const d = n % 10, h = n % 100;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};
export const ukPlural = (n: number, one: string, few: string, many: string) => {
	const d = n % 10, h = n % 100;
	if (d === 1 && h !== 11) return one;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};

type Texts = {
	locale: string;
	labels: { start: string; players: string; calendar: string; record: string; questions: string; podium: string; time: string; authors: string; end: string };
	calendar: {
		lead: (y: string) => string;
		title: (d: string, dn: number, first: string) => string;
		weekdays: string[];
		note: (date: string, p: string, pn: number, g: string, gn: number) => string;
	};
	record: { lead: string; unit: (n: number) => string; per: (p: string, pn: number) => string; sentence: (date: string, title: string) => string };
	questions: {
		lead: (q: string, qn: number) => string;
		share: (s: Share, a: string, an: number) => Parts;
		audio: (a: string, an: number) => string;
		types: Record<QType, string>;
		top: (name: string) => Parts;
		topCount: (x: string, q: string, qn: number) => string;
		only: string;
		per: (p: string, pn: number) => string;
	};
	podium: { lead: (n: number) => string; title: string; players: (p: string, pn: number) => string };
	time: { lead: string; leadCorrect: string; unit: string; correct: (pct: string) => string };
	authors: { lead: string; title: (a: string, an: number, q: string, qn: number) => string; more: (x: string, xn: number) => string; note: string };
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
		labels: { start: 'Początek', players: 'Gracze', calendar: 'Kalendarz', record: 'Rekord', questions: 'Pytania', podium: 'Podium', time: 'Czas i poprawne odpowiedzi', authors: 'Autorzy', end: 'Koniec' },
		calendar: {
			lead: (y) => `Kalendarz ${y}`,
			title: (d, dn, first) => `${d} ${plPlural(dn, 'dzień', 'dni', 'dni')} z grami. Zaczęliśmy ${first}.`,
			weekdays: ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'],
			note: (date, p, pn, g, gn) => `Najlepszy dzień: ${date}, ${p} ${plPlural(pn, 'osoba', 'osoby', 'osób')} w ${g} ${plPlural(gn, 'grze', 'grach', 'grach')}.`
		},
		record: {
			lead: 'Rekordowa gra',
			unit: (n) => plPlural(n, 'gracz naraz', 'graczy naraz', 'graczy naraz'),
			per: (p, pn) => `1 kropka = ${p} ${plPlural(pn, 'gracz', 'graczy', 'graczy')}`,
			sentence: (date, title) => `${date}, quiz „${title}”.`
		},
		questions: {
			lead: (q, qn) => `${q} ${plPlural(qn, 'pytanie', 'pytania', 'pytań')} w grach`,
			share: (s, a, an) => {
				const ord = ['', '', 'drugim', 'trzecim', 'czwartym', 'piątym', 'szóstym', 'siódmym', 'ósmym', 'dziewiątym', 'dziesiątym'];
				const head = s.k === 'all' ? 'W każdym' : s.k === 'almost' ? 'W prawie każdym' : s.k === 'most' ? 'W większości' : s.k === 'every' ? `W co ${ord[s.n]}` : `W ${a} ${plPlural(an, 'pytaniu', 'pytaniach', 'pytaniach')}`;
				return [`${head} `, { em: 'grała muzyka.' }];
			},
			audio: (a, an) => `To ${a} ${plPlural(an, 'pytanie', 'pytania', 'pytań')} audio.`,
			types: { choice: 'wybór ABCD', truefalse: 'prawda / fałsz', text: 'wpisywana odpowiedź', order: 'układanie w kolejności', poll: 'ankieta', slider: 'suwak' },
			top: (name) => ['Najczęściej: ', { em: `${name}.` }],
			topCount: (x, q, qn) => `To ${x} z ${q} ${plPlural(qn, 'pytania', 'pytań', 'pytań')}.`,
			only: 'Innych pytań nie było.',
			per: (p, pn) => `1 kwadrat = ${p} ${plPlural(pn, 'pytanie', 'pytania', 'pytań')}`
		},
		podium: {
			lead: (n) => (n === 1 ? 'Najczęściej grany quiz' : 'Najczęściej grane quizy'),
			title: 'Podium roku.',
			players: (p, pn) => `${p} ${plPlural(pn, 'gracz', 'graczy', 'graczy')}`
		},
		time: { lead: 'Średni czas odpowiedzi', leadCorrect: 'Poprawne odpowiedzi', unit: 's', correct: (pct) => `${pct} odpowiedzi było poprawnych.` },
		authors: {
			lead: 'Za kulisami',
			title: (a, an, q, qn) =>
				`${a} ${plPlural(an, 'autor', 'autorów', 'autorów')}` + (qn > 0 ? ` i ${q} ${plPlural(qn, 'nowy quiz', 'nowe quizy', 'nowych quizów')}.` : '.'),
			more: (x, xn) => `i jeszcze ${x} ${plPlural(xn, 'osoba', 'osoby', 'osób')}`,
			note: 'Dziękujemy. Bez Was nie byłoby w co grać.'
		},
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
		labels: { start: 'Start', players: 'Players', calendar: 'Calendar', record: 'Record', questions: 'Questions', podium: 'Podium', time: 'Time and correct answers', authors: 'Authors', end: 'The end' },
		calendar: {
			lead: (y) => `Calendar ${y}`,
			title: (d, dn, first) => `${d} ${dn === 1 ? 'day' : 'days'} with games. We started on ${first}.`,
			weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
			note: (date, p, pn, g, gn) => `Best day: ${date}, ${p} ${pn === 1 ? 'person' : 'people'} in ${g} ${gn === 1 ? 'game' : 'games'}.`
		},
		record: {
			lead: 'Record game',
			unit: (n) => (n === 1 ? 'player at once' : 'players at once'),
			per: (p, pn) => `1 dot = ${p} ${pn === 1 ? 'player' : 'players'}`,
			sentence: (date, title) => `${date}, “${title}”.`
		},
		questions: {
			lead: (q, qn) => `${q} ${qn === 1 ? 'question' : 'questions'} in games`,
			share: (s, a, an) => {
				const ord = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
				const head = s.k === 'all' ? 'Every one' : s.k === 'almost' ? 'Almost every one' : s.k === 'most' ? 'Most of them' : s.k === 'every' ? `Every ${ord[s.n]} one` : `${a} ${an === 1 ? 'question' : 'questions'}`;
				return [`${head} `, { em: 'had music.' }];
			},
			audio: (a, an) => `That's ${a} audio ${an === 1 ? 'question' : 'questions'}.`,
			types: { choice: 'multiple choice', truefalse: 'true / false', text: 'typed answer', order: 'put in order', poll: 'poll', slider: 'slider' },
			top: (name) => ['Most often: ', { em: `${name}.` }],
			topCount: (x, q, qn) => `That's ${x} of ${q} ${qn === 1 ? 'question' : 'questions'}.`,
			only: 'There were no other questions.',
			per: (p, pn) => `1 square = ${p} ${pn === 1 ? 'question' : 'questions'}`
		},
		podium: {
			lead: (n) => (n === 1 ? 'Most played quiz' : 'Most played quizzes'),
			title: 'Podium of the year.',
			players: (p, pn) => `${p} ${pn === 1 ? 'player' : 'players'}`
		},
		time: { lead: 'Average answer time', leadCorrect: 'Correct answers', unit: 's', correct: (pct) => `${pct} of answers were correct.` },
		authors: {
			lead: 'Behind the scenes',
			title: (a, an, q, qn) => `${a} ${an === 1 ? 'author' : 'authors'}` + (qn > 0 ? ` and ${q} new ${qn === 1 ? 'quiz' : 'quizzes'}.` : '.'),
			more: (x) => `and ${x} more`,
			note: 'Thank you. Without you there would be nothing to play.'
		},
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
		labels: { start: 'Початок', players: 'Гравці', calendar: 'Календар', record: 'Рекорд', questions: 'Питання', podium: 'Подіум', time: 'Час і правильні відповіді', authors: 'Автори', end: 'Кінець' },
		calendar: {
			lead: (y) => `Календар ${y}`,
			title: (d, dn, first) => `${d} ${ukPlural(dn, 'день', 'дні', 'днів')} з іграми. Почали ${first}.`,
			weekdays: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],
			note: (date, p, pn, g, gn) => `Найкращий день: ${date}, ${p} ${ukPlural(pn, 'особа', 'особи', 'осіб')} у ${g} ${ukPlural(gn, 'грі', 'іграх', 'іграх')}.`
		},
		record: {
			lead: 'Рекордна гра',
			unit: (n) => ukPlural(n, 'гравець одночасно', 'гравці одночасно', 'гравців одночасно'),
			per: (p, pn) => `1 крапка = ${p} ${ukPlural(pn, 'гравець', 'гравці', 'гравців')}`,
			sentence: (date, title) => `${date}, вікторина «${title}».`
		},
		questions: {
			lead: (q, qn) => `${q} ${ukPlural(qn, 'питання', 'питання', 'питань')} в іграх`,
			share: (s, a, an) => {
				const ord = ['', '', 'другому', 'третьому', 'четвертому', 'п’ятому', 'шостому', 'сьомому', 'восьмому', 'дев’ятому', 'десятому'];
				const head = s.k === 'all' ? 'У кожному' : s.k === 'almost' ? 'Майже в кожному' : s.k === 'most' ? 'У більшості' : s.k === 'every' ? `У кожному ${ord[s.n]}` : `У ${a} ${ukPlural(an, 'питанні', 'питаннях', 'питаннях')}`;
				return [`${head} `, { em: 'звучала музика.' }];
			},
			audio: (a, an) => `Це ${a} ${ukPlural(an, 'аудіопитання', 'аудіопитання', 'аудіопитань')}.`,
			types: { choice: 'вибір ABCD', truefalse: 'правда / неправда', text: 'введена відповідь', order: 'розстав по порядку', poll: 'опитування', slider: 'повзунок' },
			top: (name) => ['Найчастіше: ', { em: `${name}.` }],
			topCount: (x, q, qn) => `Це ${x} з ${q} ${ukPlural(qn, 'питання', 'питань', 'питань')}.`,
			only: 'Інших питань не було.',
			per: (p, pn) => `1 квадрат = ${p} ${ukPlural(pn, 'питання', 'питання', 'питань')}`
		},
		podium: {
			lead: (n) => (n === 1 ? 'Найпопулярніша вікторина' : 'Найпопулярніші вікторини'),
			title: 'Подіум року.',
			players: (p, pn) => `${p} ${ukPlural(pn, 'гравець', 'гравці', 'гравців')}`
		},
		time: { lead: 'Середній час відповіді', leadCorrect: 'Правильні відповіді', unit: 'с', correct: (pct) => `${pct} відповідей були правильними.` },
		authors: {
			lead: 'За лаштунками',
			title: (a, an, q, qn) =>
				`${a} ${ukPlural(an, 'автор', 'автори', 'авторів')}` + (qn > 0 ? ` і ${q} ${ukPlural(qn, 'нова вікторина', 'нові вікторини', 'нових вікторин')}.` : '.'),
			more: (x, xn) => `і ще ${x} ${ukPlural(xn, 'особа', 'особи', 'осіб')}`,
			note: 'Дякуємо. Без вас не було б у що грати.'
		},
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

/** Podsumowanie jednego autora (#295): teksty w drugiej osobie, bez form zależnych od płci. */
type AuthorTexts = {
	start: { title: (y: string) => Parts; sub: (y: string) => string };
	playersLead: (y: string, n: number) => string;
	calendarTitle: (d: string, dn: number, first: string) => string;
	recordLead: string;
	questionsLead: (q: string, qn: number) => string;
	podium: { lead: (n: number) => string; title: string };
	quizzes: {
		label: string;
		lead: string;
		created: (q: string, qn: number) => string;
		hosted: (h: string, hn: number) => string;
		played: (g: string, gn: number) => string;
		and: string;
		byOthers: (o: string, on: number) => string;
		note: string;
	};
};

export const AUTHOR_TEXTS: Record<PanelLang, AuthorTexts> = {
	pl: {
		start: { title: (y) => ['Twój rok ', { em: y }], sub: (y) => `Twoje gry, gracze i quizy z ${y} roku w kilku slajdach.` },
		playersLead: (y, n) => `W ${y} roku na Twoich quizach ${n === 1 ? 'zagrał' : 'zagrało'}`,
		calendarTitle: (d, dn, first) => `${d} ${plPlural(dn, 'dzień', 'dni', 'dni')} z Twoimi grami. Pierwsza gra: ${first}.`,
		recordLead: 'Rekordowa gra na Twoim quizie',
		questionsLead: (q, qn) => `${q} ${plPlural(qn, 'pytanie', 'pytania', 'pytań')} w grach na Twoich quizach`,
		podium: { lead: (n) => (n === 1 ? 'Twój najczęściej grany quiz' : 'Twoje najczęściej grane quizy'), title: 'Twoje podium roku.' },
		quizzes: {
			label: 'Twoje quizy',
			lead: 'Twoje quizy',
			created: (q, qn) => `${q} ${plPlural(qn, 'nowy quiz', 'nowe quizy', 'nowych quizów')}`,
			hosted: (h, hn) => `${h} ${plPlural(hn, 'gra prowadzona', 'gry prowadzone', 'gier prowadzonych')} przez Ciebie`,
			played: (g, gn) => `${g} ${plPlural(gn, 'gra', 'gry', 'gier')} na Twoich quizach`,
			and: ' i ',
			byOthers: (o, on) => `Inni prowadzący użyli Twoich quizów w ${o} ${plPlural(on, 'grze', 'grach', 'grach')}.`,
			note: 'Dziękujemy. Bez Ciebie nie byłoby w co grać.'
		}
	},
	en: {
		start: { title: (y) => ['Your year ', { em: y }], sub: (y) => `Your games, players and quizzes from ${y} in a few slides.` },
		playersLead: (y) => `In ${y}, your quizzes were played by`,
		calendarTitle: (d, dn, first) => `${d} ${dn === 1 ? 'day' : 'days'} with your games. First game: ${first}.`,
		recordLead: 'Record game on your quiz',
		questionsLead: (q, qn) => `${q} ${qn === 1 ? 'question' : 'questions'} in games on your quizzes`,
		podium: { lead: (n) => (n === 1 ? 'Your most played quiz' : 'Your most played quizzes'), title: 'Your podium of the year.' },
		quizzes: {
			label: 'Your quizzes',
			lead: 'Your quizzes',
			created: (q, qn) => `${q} new ${qn === 1 ? 'quiz' : 'quizzes'}`,
			hosted: (h, hn) => `${h} ${hn === 1 ? 'game' : 'games'} hosted by you`,
			played: (g, gn) => `${g} ${gn === 1 ? 'game' : 'games'} on your quizzes`,
			and: ' and ',
			byOthers: (o, on) => `Other hosts used your quizzes in ${o} ${on === 1 ? 'game' : 'games'}.`,
			note: 'Thank you. Without you there would be nothing to play.'
		}
	},
	uk: {
		start: { title: (y) => ['Ваш рік ', { em: y }], sub: (y) => `Ваші ігри, гравці й вікторини ${y} року в кількох слайдах.` },
		playersLead: (y, n) => `У ${y} році у ваші вікторини ${ukPlural(n, 'зіграв', 'зіграли', 'зіграли')}`,
		calendarTitle: (d, dn, first) => `${d} ${ukPlural(dn, 'день', 'дні', 'днів')} з вашими іграми. Перша гра: ${first}.`,
		recordLead: 'Рекордна гра у вашу вікторину',
		questionsLead: (q, qn) => `${q} ${ukPlural(qn, 'питання', 'питання', 'питань')} в іграх у ваші вікторини`,
		podium: { lead: (n) => (n === 1 ? 'Ваша найпопулярніша вікторина' : 'Ваші найпопулярніші вікторини'), title: 'Ваш подіум року.' },
		quizzes: {
			label: 'Ваші вікторини',
			lead: 'Ваші вікторини',
			created: (q, qn) => `${q} ${ukPlural(qn, 'нова вікторина', 'нові вікторини', 'нових вікторин')}`,
			hosted: (h, hn) => `${h} ${ukPlural(hn, 'гра, проведена вами', 'гри, проведені вами', 'ігор, проведених вами')}`,
			played: (g, gn) => `${g} ${ukPlural(gn, 'гра', 'гри', 'ігор')} у ваші вікторини`,
			and: ' і ',
			byOthers: (o, on) => `Інші ведучі використали ваші вікторини в ${o} ${ukPlural(on, 'грі', 'іграх', 'іграх')}.`,
			note: 'Дякуємо. Без вас не було б у що грати.'
		}
	}
};

export function slides2026(s: YearSummary, lang: PanelLang): Slide2026[] {
	const t = TEXTS[lang] ?? TEXTS.pl;
	// Podsumowanie jednego autora: te same slajdy, teksty w drugiej osobie, „za kulisami” → „Twoje quizy”.
	const me = s.author;
	const at = AUTHOR_TEXTS[lang] ?? AUTHOR_TEXTS.pl;
	const num = (n: number) => n.toLocaleString(t.locale);
	const year = String(s.year);
	const players = s.players ?? 0, games = s.games ?? 0, days = s.days ?? 0;
	const date = (day: string) =>
		new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
			Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))
		);
	const middle: Slide2026[] = [];

	// ── Kalendarz: jeden miesiąc z grami → pełna siatka z numerami dni; kilka → 12 małych miesięcy ──
	const dayKeys = Object.keys(s.calendar ?? {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k.startsWith(`${year}-`)).sort();
	if (dayKeys.length) {
		const lit = new Map(dayKeys.map((k, i) => [k, i]));
		const months = [...new Set(dayKeys.map((k) => Number(k.slice(5, 7)) - 1))];
		const big = months.length === 1;
		const monthFmt = new Intl.DateTimeFormat(t.locale, big ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' });
		const build = (m: number): CalMonth => {
			const n = new Date(Date.UTC(s.year, m + 1, 0)).getUTCDate();
			const key = (d: number) => `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
			const bd = s.bestDay?.day ?? '';
			return {
				name: monthFmt.format(Date.UTC(s.year, m, 1)),
				offset: (new Date(Date.UTC(s.year, m, 1)).getUTCDay() + 6) % 7,
				cells: Array.from({ length: n }, (_, i) => lit.get(key(i + 1)) ?? -1),
				best: bd.startsWith(key(1).slice(0, 8)) ? Number(bd.slice(8, 10)) - 1 : -1
			};
		};
		const list = big ? [build(months[0])] : Array.from({ length: 12 }, (_, m) => build(m));
		const cap = (x: string) => x.charAt(0).toLocaleUpperCase(t.locale) + x.slice(1);
		const best = s.bestDay;
		middle.push({
			kind: 'calendar', id: 'calendar', label: t.labels.calendar, bg: '#ffffff', fg: NAVY, blobs: [GOLD, '#c9cde0'], duration: 5500,
			icon: 'book', edge: 'r', locale: t.locale, tick: '',
			lead: big ? cap(list[0].name) : t.calendar.lead(year),
			title: [(me ? at.calendarTitle : t.calendar.title)(num(dayKeys.length), dayKeys.length, date(dayKeys[0]))],
			big, months: list, lit: dayKeys.length, weekdays: t.calendar.weekdays,
			note: best ? t.calendar.note(date(best.day), num(best.players), best.players, num(best.games), best.games) : ''
		});
	}

	// ── Rekord: kropki (najwyżej MAX_DOTS) ──
	if (s.record && s.record.players > 0) {
		const r = s.record;
		const { per, count } = scale(r.players, MAX_DOTS);
		middle.push({
			kind: 'record', id: 'record', label: t.labels.record, bg: BLUE, fg: '#ffffff', blobs: [NAVY, '#4f8bff'], duration: 5000,
			icon: 'trophy', edge: 'bl', locale: t.locale, tick: '',
			lead: me ? at.recordLead : t.record.lead, value: r.players, unit: t.record.unit(r.players), dots: count,
			per: per > 1 ? t.record.per(num(per), per) : '',
			sentence: t.record.sentence(date(r.day), r.title)
		});
	}

	// ── Pytania: kwadraty (najwyżej MAX_SQUARES); audio rozbłyska, bez audio – najczęstszy typ ──
	const qt = s.questionTypes ?? {};
	const qCount = (k: string) => (typeof qt[k] === 'number' && qt[k] > 0 ? Math.floor(qt[k]) : 0);
	const audio = qCount('audio');
	const total = audio + QTYPES.reduce((a, k) => a + qCount(k), 0);
	if (total > 0) {
		const sq = scale(total, MAX_SQUARES);
		const share = audioShare(audio, total);
		const topType = QTYPES.reduce<QType>((a, k) => (qCount(k) > qCount(a) ? k : a), QTYPES[0]);
		const hits = share ? audio : qCount(topType);
		middle.push({
			kind: 'questions', id: 'questions', label: t.labels.questions, bg: NAVY, fg: '#ffffff', blobs: [GOLD, BLUE], duration: 5500,
			icon: share ? 'music' : 'circle-help', edge: 'br', locale: t.locale, tick: '',
			lead: (me ? at.questionsLead : t.questions.lead)(num(total), total),
			squares: spread(sq.count, Math.max(1, Math.round(hits / sq.per))),
			per: sq.per > 1 ? t.questions.per(num(sq.per), sq.per) : '',
			title: share ? t.questions.share(share, num(audio), audio) : t.questions.top(t.questions.types[topType]),
			sentence: share
				? t.questions.audio(num(audio), audio)
				: hits >= total ? t.questions.only : t.questions.topCount(num(hits), num(total), total)
		});
	}

	// ── Podium: 2–1–3, tylko tyle quizów, ile jest ──
	const top = (s.top ?? []).slice(0, 3);
	if (top.length) {
		const H: Record<number, number> = { 1: 1, 2: 0.66, 3: 0.42 };
		middle.push({
			kind: 'podium', id: 'podium', label: t.labels.podium, bg: GOLD, fg: NAVY, blobs: ['#ffffff', '#ff8a00'], duration: 5500,
			icon: 'star', edge: 'tr', locale: t.locale, tick: '',
			lead: (me ? at.podium : t.podium).lead(top.length), title: (me ? at.podium : t.podium).title,
			steps: podium(top).map(({ place, item }) => ({ place, title: item.title, players: t.podium.players(num(item.players), item.players), h: H[place] }))
		});
	}

	// ── Czas odpowiedzi i poprawne odpowiedzi ──
	const seconds = s.avgAnswerMs != null && s.avgAnswerMs >= 0 ? Math.round(s.avgAnswerMs / 100) / 10 : null;
	const pct = s.correctPct != null ? Math.max(0, Math.min(100, Math.round(s.correctPct))) : null;
	if (seconds != null || pct != null) {
		middle.push({
			kind: 'time', id: 'time', label: t.labels.time, bg: '#ffffff', fg: NAVY, blobs: [BLUE, GOLD], duration: 5000,
			icon: 'timer', edge: 'bl', locale: t.locale, tick: '',
			lead: seconds != null ? t.time.lead : t.time.leadCorrect, seconds, unit: t.time.unit,
			title: pct != null ? t.time.correct(`${num(pct)}%`) : '', pct
		});
	}

	// ── Autorzy: plakietki (najwyżej tyle, ile przyszło z serwera) i „i jeszcze X” ──
	const authors = s.activeAuthors ?? 0;
	if (me) {
		// Autor: zamiast „za kulisami” – jego nowe quizy i gry (ten sam wygląd slajdu, bez plakietek).
		const q = at.quizzes;
		const created = s.quizzesCreated ?? 0, hosted = me.hosted ?? 0, played = me.quizGames ?? 0, others = me.byOthers ?? 0;
		const parts = [created > 0 ? q.created(num(created), created) : '', hosted > 0 ? q.hosted(num(hosted), hosted) : ''].filter(Boolean);
		if (!parts.length && played > 0) parts.push(q.played(num(played), played));
		if (parts.length) {
			middle.push({
				kind: 'authors', id: 'quizzes', label: q.label, bg: '#eef0f6', fg: NAVY, blobs: [GOLD, BLUE], duration: 5500,
				icon: 'pencil', edge: 'r', locale: t.locale, tick: '',
				lead: q.lead, title: `${parts.join(q.and)}.`, chips: [], more: '', moreAt: [''],
				note: others > 0 ? q.byOthers(num(others), others) : q.note
			});
		}
	} else if (authors > 0) {
		const names = (s.authors ?? []).filter((n) => typeof n === 'string' && n.trim()).slice(0, 16);
		const moreAt = names.length
			? Array.from({ length: names.length + 1 }, (_, k) => {
					const rest = Math.max(0, authors - k);
					return rest > 0 ? t.authors.more(num(rest), rest) : '';
				})
			: [''];
		const quizzes = s.quizzesCreated ?? 0;
		middle.push({
			kind: 'authors', id: 'authors', label: t.labels.authors, bg: '#eef0f6', fg: NAVY, blobs: [GOLD, BLUE], duration: 5500,
			icon: 'pencil', edge: 'r', locale: t.locale, tick: '',
			lead: t.authors.lead, title: t.authors.title(num(authors), authors, num(quizzes), quizzes),
			chips: names.map((name) => ({ name, initials: initials(name) })),
			more: moreAt[names.length] ?? '',
			moreAt,
			note: t.authors.note
		});
	}

	// Autor: gracze, gry i dni tylko z gier na jego quizach; bez takich gier (np. tylko tworzył quizy) – bez slajdu graczy.
	const pg = me ? (me.quizGames ?? 0) : games, pd = me ? (me.quizDays ?? 0) : days;
	const playersSlide: Slide2026[] =
		me && players <= 0
			? []
			: [
					{
						kind: 'players', id: 'players', label: t.labels.players, bg: GOLD, fg: NAVY, blobs: ['#ff8a00', NAVY], duration: 5000,
						icon: 'star', edge: 'tr', locale: t.locale,
						tick: t.players.tick(num(players), players, num(pg), pg, num(pd), pd),
						lead: (me ? at.playersLead : t.players.lead)(year, players), value: players, unit: t.players.unit(players),
						sentence: t.players.sentence(num(pg), pg, num(pd), pd)
					}
				];

	return [
		{
			kind: 'start', id: 'start', label: t.labels.start, bg: NAVY, fg: '#ffffff', blobs: [BLUE, GOLD], duration: 0,
			icon: 'circle-help', edge: 'br', locale: t.locale, tick: t.start.tick,
			lead: t.start.lead, title: (me ? at.start : t.start).title(year), sub: (me ? at.start : t.start).sub(year), go: t.start.go
		},
		...playersSlide,
		...middle,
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
	component: () => import('./Slide.svelte'),
	// Muzyka i efekty tego wydania (#309, źródła: static/sounds/ZRODLA.txt); fanfara wspólna z podium gry.
	sounds: {
		music: '/sounds/podsumowanie-2026/music.mp3',
		slide: '/sounds/podsumowanie-2026/slide.mp3',
		tick: '/sounds/podsumowanie-2026/tick.mp3',
		finale: '/sounds/podium-fanfare.mp3'
	}
};
export default edition;

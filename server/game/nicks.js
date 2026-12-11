import { randomInt } from 'node:crypto';

// Losowy nick: przymiotnik + zwierzę z awatara gracza (#198).
// ANIMALS[i] = zwierzę z awatara nr i (kolejność jak w src/lib/game/avatar-art.ts, AVATARS = 24 w engine.js).
// Rodzaj gramatyczny: m – męski, f – żeński, n – nijaki (w PL i UK przymiotnik ma formę pasującą do zwierzęcia).
// Ukraińskie nazwy i formy – do sprawdzenia przez osobę z Ukrainy (#198).
export const ANIMALS = [
	{ pl: ['Kot', 'm'], en: 'Cat', uk: ['Кіт', 'm'] },
	{ pl: ['Piesek', 'm'], en: 'Dog', uk: ['Песик', 'm'] },
	{ pl: ['Miś', 'm'], en: 'Bear', uk: ['Ведмедик', 'm'] },
	{ pl: ['Królik', 'm'], en: 'Rabbit', uk: ['Кролик', 'm'] },
	{ pl: ['Lis', 'm'], en: 'Fox', uk: ['Лис', 'm'] },
	{ pl: ['Sowa', 'f'], en: 'Owl', uk: ['Сова', 'f'] },
	{ pl: ['Pingwin', 'm'], en: 'Penguin', uk: ['Пінгвін', 'm'] },
	{ pl: ['Żabka', 'f'], en: 'Frog', uk: ['Жабка', 'f'] },
	{ pl: ['Świnka', 'f'], en: 'Piglet', uk: ['Свинка', 'f'] },
	{ pl: ['Lew', 'm'], en: 'Lion', uk: ['Лев', 'm'] },
	{ pl: ['Myszka', 'f'], en: 'Mouse', uk: ['Мишка', 'f'] },
	{ pl: ['Kurczaczek', 'm'], en: 'Chick', uk: ['Курчатко', 'n'] },
	{ pl: ['Panda', 'f'], en: 'Panda', uk: ['Панда', 'f'] },
	{ pl: ['Koala', 'f'], en: 'Koala', uk: ['Коала', 'm'] },
	{ pl: ['Tygrys', 'm'], en: 'Tiger', uk: ['Тигр', 'm'] },
	{ pl: ['Krówka', 'f'], en: 'Cow', uk: ['Корівка', 'f'] },
	{ pl: ['Owieczka', 'f'], en: 'Sheep', uk: ['Овечка', 'f'] },
	{ pl: ['Jeż', 'm'], en: 'Hedgehog', uk: ['Їжак', 'm'] },
	{ pl: ['Wiewiórka', 'f'], en: 'Squirrel', uk: ['Білочка', 'f'] },
	{ pl: ['Szop', 'm'], en: 'Raccoon', uk: ['Єнот', 'm'] },
	{ pl: ['Małpka', 'f'], en: 'Monkey', uk: ['Мавпочка', 'f'] },
	{ pl: ['Słoń', 'm'], en: 'Elephant', uk: ['Слон', 'm'] },
	{ pl: ['Wilk', 'm'], en: 'Wolf', uk: ['Вовк', 'm'] },
	{ pl: ['Kaczuszka', 'f'], en: 'Duck', uk: ['Качечка', 'f'] }
];

// Przymiotniki: PL [m, f], UK [m, f, n], EN bez odmiany.
export const ADJECTIVES = {
	pl: [
		['Szybki', 'Szybka'], ['Wesoły', 'Wesoła'], ['Dzielny', 'Dzielna'], ['Mądry', 'Mądra'], ['Sprytny', 'Sprytna'],
		['Bystry', 'Bystra'], ['Odważny', 'Odważna'], ['Radosny', 'Radosna'], ['Skoczny', 'Skoczna'], ['Cichy', 'Cicha'],
		['Zwinny', 'Zwinna'], ['Pogodny', 'Pogodna'], ['Złoty', 'Złota'], ['Kolorowy', 'Kolorowa'], ['Uśmiechnięty', 'Uśmiechnięta'],
		['Ciekawski', 'Ciekawska'], ['Pomysłowy', 'Pomysłowa'], ['Silny', 'Silna'], ['Spokojny', 'Spokojna'], ['Wspaniały', 'Wspaniała']
	],
	en: ['Swift', 'Happy', 'Brave', 'Clever', 'Smart', 'Bright', 'Bold', 'Jolly', 'Bouncy', 'Quiet', 'Nimble', 'Sunny', 'Golden', 'Colourful', 'Smiling', 'Curious', 'Witty', 'Strong', 'Calm', 'Mighty'],
	uk: [
		['Швидкий', 'Швидка', 'Швидке'], ['Веселий', 'Весела', 'Веселе'], ['Хоробрий', 'Хоробра', 'Хоробре'], ['Мудрий', 'Мудра', 'Мудре'],
		['Спритний', 'Спритна', 'Спритне'], ['Кмітливий', 'Кмітлива', 'Кмітливе'], ['Відважний', 'Відважна', 'Відважне'],
		['Радісний', 'Радісна', 'Радісне'], ['Стрибучий', 'Стрибуча', 'Стрибуче'], ['Тихий', 'Тиха', 'Тихе'], ['Моторний', 'Моторна', 'Моторне'],
		['Сонячний', 'Сонячна', 'Сонячне'], ['Золотий', 'Золота', 'Золоте'], ['Яскравий', 'Яскрава', 'Яскраве'],
		['Усміхнений', 'Усміхнена', 'Усміхнене'], ['Допитливий', 'Допитлива', 'Допитливе'], ['Винахідливий', 'Винахідлива', 'Винахідливе'],
		['Сильний', 'Сильна', 'Сильне'], ['Спокійний', 'Спокійна', 'Спокійне'], ['Чудовий', 'Чудова', 'Чудове']
	]
};

/** Limit długości nicka (jak cleanNick w text.js) – podpowiedź wraca z telefonu jako wpisany nick i nie może zostać ucięta. */
const MAX_NICK = 20;
const GENDER = { m: 0, f: 1, n: 2 };

const langOf = (locale) => (Object.hasOwn(ADJECTIVES, locale) ? locale : 'pl');
const isAvatar = (a) => Number.isInteger(a) && a >= 0 && a < ANIMALS.length;

/** Nick z przymiotnika nr `adj` w formie pasującej do zwierzęcia z awatara `avatar` (bez sprawdzania długości). */
export function nickFor(locale, avatar, adj) {
	const lang = langOf(locale);
	const animal = ANIMALS[avatar][lang];
	const [name, gender] = typeof animal === 'string' ? [animal, 'm'] : animal;
	const a = ADJECTIVES[lang][adj];
	return `${typeof a === 'string' ? a : a[GENDER[gender]]} ${name}`;
}

/** Numer przymiotnika z wcześniejszej podpowiedzi (z liczbą na końcu albo bez) albo -1. */
function adjectiveOf(lang, prev) {
	const base = prev.replace(/ \d+$/, '');
	for (let k = 0; k < ADJECTIVES[lang].length; k++) {
		for (let a = 0; a < ANIMALS.length; a++) if (nickFor(lang, a, k) === base) return k;
	}
	return -1;
}

/**
 * Losowy nick ze zwierzęciem z awatara gracza; bez awatara (awatary wyłączone) – dowolne zwierzę.
 * Najpierw wolne przymiotniki dla tego zwierzęcia, gdy się skończą – liczba na końcu („Wesoła Kaczuszka 42”).
 * `prev` – poprzednia podpowiedź po zmianie awatara: jeśli się da, zostaje ten sam przymiotnik w nowej formie.
 * @param {'pl'|'en'|'uk'} locale
 * @param {Set<string>} taken nicki już w grze (małymi literami)
 * @param {number|null} [avatar] numer awatara gracza
 * @param {string|null} [prev] poprzednia podpowiedź
 */
export function randomNick(locale, taken, avatar = null, prev = null) {
	const lang = langOf(locale);
	const animals = isAvatar(avatar) ? [avatar] : ANIMALS.map((_, i) => i);
	const fits = (n, extra = 0) => n.length + extra <= MAX_NICK;
	const free = (n) => !taken.has(n.toLowerCase());

	if (isAvatar(avatar) && typeof prev === 'string' && prev.length <= 40) {
		const k = adjectiveOf(lang, prev);
		const same = k >= 0 ? nickFor(lang, avatar, k) : '';
		if (same && fits(same) && free(same)) return same;
	}

	const all = animals.flatMap((a) => ADJECTIVES[lang].map((_, k) => nickFor(lang, a, k)));
	const open = all.filter((n) => fits(n) && free(n));
	if (open.length > 0) return open[randomInt(open.length)];

	// Wszystkie przymiotniki zajęte: liczba 10–99 na końcu (tylko krótsze nicki, żeby zmieścić się w limicie).
	const short = all.filter((n) => fits(n, 3));
	let nick = '';
	for (let i = 0; i < 50; i++) {
		nick = `${short[randomInt(short.length)]} ${randomInt(10, 100)}`;
		if (free(nick)) return nick;
	}
	return nick;
}

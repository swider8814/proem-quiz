// Wydanie 2026 podsumowania w formie stories – pozostałe slajdy (#289): kolejność, sformułowania i odmiana liczebników
// (0, 1, 2, 5, 12, 22…), skalowanie kropek i kwadratów, podium przy 1–2 quizach, kalendarz z jednym i wieloma miesiącami.
//   node tests/run-unit.mjs stories-2026.test.ts
// Dane fikcyjne.
const { ok, finish } = await import('./_helpers.mjs');
const m = await import('../src/lib/stories/editions/2026/index.ts');
const { slides2026, scale, spread, audioShare, podium, initials, plPlural, ukPlural, MAX_DOTS, MAX_SQUARES } = m;
type YearSummary = import('../src/lib/server/summary.ts').YearSummary;
type S = ReturnType<typeof slides2026>[number];

const base = (over: Partial<YearSummary>): YearSummary => ({
	year: 2026, players: 0, games: 0, days: 0, record: null, bestDay: null, quizzesCreated: 0, activeAuthors: 0,
	audioPct: null, correctPct: null, avgAnswerMs: null, top: [], list: [], calendar: {}, statsStart: null, today: '2026-12-19',
	...over
});
const strings = (v: unknown, out: string[] = []): string[] => {
	if (typeof v === 'string') out.push(v);
	else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
	else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
	return out;
};
const text = (s: S | undefined) => strings(s).join(' | ');
const flat = (p: Array<string | { em: string }>) => p.map((x) => (typeof x === 'string' ? x : x.em)).join('');
const get = <K extends S['kind']>(list: S[], kind: K) => list.find((x) => x.kind === kind) as Extract<S, { kind: K }> | undefined;

// ── Odmiana liczebników ──
const pl = (n: number) => plPlural(n, 'gra', 'gry', 'gier');
ok([0, 1, 2, 4, 5, 12, 14, 21, 22, 25, 102, 112, 122].map((n) => `${n} ${pl(n)}`).join(', ') ===
	'0 gier, 1 gra, 2 gry, 4 gry, 5 gier, 12 gier, 14 gier, 21 gier, 22 gry, 25 gier, 102 gry, 112 gier, 122 gry', 'pl: gra/gry/gier');
ok([1, 2, 5, 22].map((n) => plPlural(n, 'osoba', 'osoby', 'osób')).join(',') === 'osoba,osoby,osób,osoby', 'pl: osoba/osoby/osób');
ok([0, 1, 2, 5, 11, 21, 22, 25].map((n) => ukPlural(n, 'гра', 'гри', 'ігор')).join(',') === 'ігор,гра,гри,ігор,ігор,гра,гри,ігор', 'uk: гра/гри/ігор');

// ── Skalowanie kropek i kwadratów ──
ok(JSON.stringify(scale(0, 100)) === '{"per":1,"count":0}', 'scale: 0 → brak znaków');
ok(JSON.stringify(scale(64, 100)) === '{"per":1,"count":64}', 'scale: 64 graczy → 64 kropki');
ok(JSON.stringify(scale(100, 100)) === '{"per":1,"count":100}', 'scale: dokładnie limit');
ok(JSON.stringify(scale(101, 100)) === '{"per":2,"count":51}', 'scale: 101 → 1 kropka = 2 graczy');
ok(JSON.stringify(scale(1275, 100)) === '{"per":13,"count":99}', 'scale: 1275 → 1 kropka = 13 graczy');
ok(scale(1e6, MAX_SQUARES).count <= MAX_SQUARES && scale(NaN, 10).count === 0, 'scale: nigdy ponad limit, NaN → 0');
const sp = spread(10, 2);
ok(sp.length === 10 && sp.filter(Boolean).length === 2 && sp[4] && sp[9], `spread: 2 z 10 równo (${sp.map(Number).join('')})`);
ok(spread(5, 9).every(Boolean) && spread(5, 0).every((x) => !x), 'spread: granice');

// ── Sformułowanie udziału audio ──
const share = (a: number, t: number) => JSON.stringify(audioShare(a, t));
ok(share(0, 10) === 'null' && share(3, 0) === 'null', 'audio: brak → null (slajd o typach)');
ok(share(10, 10) === '{"k":"all"}' && share(19, 20) === '{"k":"almost"}' && share(7, 10) === '{"k":"most"}', 'audio: każde / prawie każde / większość');
ok(share(31, 148) === '{"k":"every","n":5}' && share(5, 10) === '{"k":"every","n":2}' && share(1, 10) === '{"k":"every","n":10}', 'audio: co piąte, co drugie, co dziesiąte');
ok(share(1, 50) === '{"k":"few"}', 'audio: rzadko → liczba pytań');

// ── Podium ──
const t3 = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
ok(podium(t3).map((x) => `${x.place}${x.item.title}`).join(' ') === '2B 1A 3C', 'podium: 2–1–3');
ok(podium(t3.slice(0, 2)).map((x) => x.place).join('') === '21', 'podium: 2 quizy');
ok(podium(t3.slice(0, 1)).map((x) => x.place).join('') === '1', 'podium: 1 quiz');
ok(podium([]).length === 0, 'podium: brak quizów');
ok(initials('Anna K.') === 'AK' && initials('Ania') === 'A' && initials('Łucja Ś.') === 'ŁŚ', 'inicjały');

// ── Pełne dane: kolejność slajdów i liczby z danych ──
const full = base({
	players: 287, games: 9, days: 8, record: { day: '2026-12-16', title: 'Quiz o planetach', players: 64 },
	bestDay: { day: '2026-12-16', players: 102, games: 2 }, quizzesCreated: 23, activeAuthors: 20, audioPct: 20.9, correctPct: 64.2, avgAnswerMs: 6840,
	questionTypes: { choice: 100, audio: 31, truefalse: 17 },
	authors: ['Anna K.', 'Jan N.', 'Ola M.'],
	top: [
		{ title: 'Quiz o planetach', games: 3, players: 118, author: null },
		{ title: 'Quiz o rzekach', games: 2, players: 72, author: null },
		{ title: 'Quiz o ptakach', games: 1, players: 41, author: null }
	],
	calendar: Object.fromEntries([16, 17, 18, 19, 20, 21, 22, 23].map((d) => [`2026-12-${d}`, { players: d === 16 ? 102 : 20, games: d === 16 ? 2 : 1 }]))
});
const s = slides2026(full, 'pl');
ok(s.map((x) => x.kind).join(',') === 'start,players,calendar,record,questions,podium,time,authors,end', `kolejność slajdów (${s.map((x) => x.kind)})`);

const cal = get(s, 'calendar')!;
ok(cal.big && cal.months.length === 1 && cal.months[0].cells.length === 31, 'kalendarz: jeden miesiąc → pełna siatka grudnia');
ok(cal.months[0].offset === 1, 'kalendarz: 1.12.2026 to wtorek');
ok(cal.lead === 'Grudzień 2026', `kalendarz: nagłówek miesiąca (${cal.lead})`);
ok(text(cal).includes('8 dni z grami. Zaczęliśmy 16 grudnia.'), `kalendarz: liczba dni i pierwsza gra (${text(cal)})`);
ok(cal.note === 'Najlepszy dzień: 16 grudnia, 102 osoby w 2 grach.', `kalendarz: najlepszy dzień (${cal.note})`);
ok(cal.months[0].best === 15 && cal.months[0].cells[15] === 0 && cal.months[0].cells[0] === -1 && cal.lit === 8, 'kalendarz: dni z grami po kolei, najlepszy dzień');

const rec = get(s, 'record')!;
ok(rec.value === 64 && rec.dots === 64 && rec.per === '' && rec.unit === 'graczy naraz', 'rekord: 64 kropki bez podpisu');
ok(rec.sentence === '16 grudnia, quiz „Quiz o planetach”.', `rekord: data i quiz (${rec.sentence})`);
const big = get(slides2026(base({ players: 1275, games: 1, days: 1, record: { day: '2026-03-20', title: 'Q', players: 1275 } }), 'pl'), 'record')!;
ok(big.dots <= MAX_DOTS && big.per === '1 kropka = 13 graczy', `rekord: 1275 graczy → ${big.dots} kropek, „${big.per}”`);

const q = get(s, 'questions')!;
ok(q.lead === '148 pytań w grach' && q.squares.length === 74 && q.per === '1 kwadrat = 2 pytania', `pytania: 148 pytań → 74 kwadraty (${q.squares.length}, ${q.per})`);
ok(q.squares.filter(Boolean).length === 16, 'pytania: 31 pytań audio → 16 kwadratów');
ok(flat(q.title) === 'W co piątym grała muzyka.' && q.sentence === 'To 31 pytań audio.', `pytania: sformułowanie (${flat(q.title)})`);
const small = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { audio: 3, choice: 9 } }), 'pl'), 'questions')!;
ok(small.squares.length === 12 && small.per === '' && small.squares.filter(Boolean).length === 3 && flat(small.title) === 'W co czwartym grała muzyka.', 'pytania: 12 pytań → 12 kwadratów, co czwarte');
ok(q.icon === 'music', 'pytania: ikona nuty przy audio');
const many = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { choice: 1000, audio: 500 } }), 'pl'), 'questions')!;
ok(many.squares.length <= MAX_SQUARES && many.per === '1 kwadrat = 13 pytań', `pytania: dużo → ${many.squares.length} kwadratów, „${many.per}”`);
const noAudio = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { choice: 12, truefalse: 2, slide: 4 } }), 'pl'), 'questions')!;
ok(flat(noAudio.title) === 'Najczęściej: wybór ABCD.' && noAudio.sentence === 'To 12 z 14 pytań.' && noAudio.icon !== 'music', `bez audio: slajd o typach (${flat(noAudio.title)})`);
ok(noAudio.squares.filter(Boolean).length === 12, 'bez audio: wyróżnione pytania najczęstszego typu');
const one = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { audio: 1 } }), 'pl'), 'questions')!;
ok(one.lead === '1 pytanie w grach' && flat(one.title) === 'W każdym grała muzyka.' && one.sentence === 'To 1 pytanie audio.', `1 pytanie audio (${flat(one.title)})`);
const two = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { audio: 2, choice: 20 } }), 'pl'), 'questions')!;
ok(two.lead === '22 pytania w grach' && flat(two.title) === 'W 2 pytaniach grała muzyka.' && two.sentence === 'To 2 pytania audio.', `22 pytania, 2 audio (${flat(two.title)})`);
const five = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { audio: 5, choice: 495 } }), 'pl'), 'questions')!;
ok(flat(five.title) === 'W 5 pytaniach grała muzyka.' && five.sentence === 'To 5 pytań audio.', `rzadkie audio – liczba (${flat(five.title)})`);
const only = get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { poll: 4 } }), 'pl'), 'questions')!;
ok(flat(only.title) === 'Najczęściej: ankieta.' && only.sentence === 'Innych pytań nie było.', 'bez audio, jeden typ');
ok(!get(slides2026(base({ players: 5, games: 1, days: 1, questionTypes: { slide: 3 } }), 'pl'), 'questions'), 'same slajdy → bez slajdu pytań');

const pod = get(s, 'podium')!;
ok(pod.steps.map((x) => x.place).join('') === '213' && pod.steps[1].title === 'Quiz o planetach' && pod.steps[1].players === '118 graczy', 'podium: 2–1–3 z liczbą graczy');
ok(pod.steps[1].h > pod.steps[0].h && pod.steps[0].h > pod.steps[2].h, 'podium: 1. miejsce najwyższe');
const pod1 = get(slides2026(base({ players: 5, games: 1, days: 1, top: [{ title: 'Jedyny', games: 1, players: 1, author: null }] }), 'pl'), 'podium')!;
ok(pod1.steps.length === 1 && pod1.lead === 'Najczęściej grany quiz' && pod1.steps[0].players === '1 gracz', 'podium: 1 quiz');
const pod2 = get(slides2026(base({ players: 5, games: 2, days: 1, top: full.top.slice(0, 2) }), 'en'), 'podium')!;
ok(pod2.steps.map((x) => x.place).join('') === '21' && pod2.lead === 'Most played quizzes', 'podium: 2 quizy');

const time = get(s, 'time')!;
ok(time.seconds === 6.8 && time.pct === 64 && time.title === '64% odpowiedzi było poprawnych.', `czas i poprawne (${time.seconds}, ${time.title})`);
const onlyPct = get(slides2026(base({ players: 5, games: 1, days: 1, correctPct: 50 }), 'pl'), 'time')!;
ok(onlyPct.seconds === null && onlyPct.lead === 'Poprawne odpowiedzi', 'czas: bez czasu – tylko poprawne');

const au = get(s, 'authors')!;
ok(au.title === '20 autorów i 23 nowe quizy.' && au.chips.length === 3 && au.chips[0].initials === 'AK' && au.more === 'i jeszcze 17 osób', `autorzy (${text(au)})`);
const au1 = get(slides2026(base({ players: 5, games: 1, days: 1, activeAuthors: 1, quizzesCreated: 1, authors: ['Ola M.'] }), 'pl'), 'authors')!;
ok(au1.title === '1 autor i 1 nowy quiz.' && au1.more === '', `autorzy: 1 (${au1.title})`);
const au0 = get(slides2026(base({ players: 5, games: 1, days: 1, activeAuthors: 2, quizzesCreated: 0, authors: Array(20).fill('Ola M.') }), 'pl'), 'authors')!;
// Dopisek dla każdej liczby widocznych plakietek (Slide.svelte chowa te, które nie mieszczą się na slajdzie).
ok(au.moreAt.length === 4 && au.moreAt[3] === au.more && au.moreAt[1] === 'i jeszcze 19 osób' && au.moreAt[0] === 'i jeszcze 20 osób', `autorzy: dopisek przy schowanych plakietkach (${au.moreAt.join(' | ')})`);
ok(au1.moreAt.join('|') === 'i jeszcze 1 osoba|', `autorzy: 1 – dopisek, gdy plakietka się nie zmieści (${au1.moreAt.join(' | ')})`);
ok(au0.title === '2 autorów.' && au0.chips.length === 16,`autorzy: bez nowych quizów, najwyżej 16 plakietek (${au0.title})`);

// ── Wiele miesięcy: 12 małych miesięcy ──
const multi = get(slides2026(base({ players: 50, games: 3, days: 3, calendar: { '2026-03-03': { players: 10, games: 1 }, '2026-05-20': { players: 30, games: 1 }, '2026-11-30': { players: 10, games: 1 } }, bestDay: { day: '2026-05-20', players: 30, games: 1 } }), 'pl'), 'calendar')!;
ok(!multi.big && multi.months.length === 12 && multi.lead === 'Kalendarz 2026', 'kalendarz: wiele miesięcy → 12 małych');
ok(multi.months[4].best === 19 && multi.months[2].cells[2] === 0 && multi.months[10].cells[29] === 2, 'kalendarz: dni i najlepszy dzień w małych miesiącach');
ok(multi.months[1].cells.length === 28 && text(multi).includes('3 dni z grami. Zaczęliśmy 3 marca.'), 'kalendarz: luty 2026 ma 28 dni, pierwsza gra');
ok(multi.note === 'Najlepszy dzień: 20 maja, 30 osób w 1 grze.', `kalendarz: 1 gra (${multi.note})`);

// ── Jedna gra (minimalne dane) ──
const single = slides2026(base({ players: 1, games: 1, days: 1, record: { day: '2026-07-01', title: 'Q', players: 1 }, bestDay: { day: '2026-07-01', players: 1, games: 1 }, calendar: { '2026-07-01': { players: 1, games: 1 } } }), 'pl');
ok(text(get(single, 'calendar')).includes('1 dzień z grami.') && get(single, 'calendar')!.note === 'Najlepszy dzień: 1 lipca, 1 osoba w 1 grze.', 'jedna gra: kalendarz w liczbie pojedynczej');
ok(get(single, 'record')!.unit === 'gracz naraz' && get(single, 'record')!.dots === 1, 'jedna gra: rekord 1 gracz');

// ── EN i UK ──
const en = slides2026(full, 'en'), uk = slides2026(full, 'uk');
ok(flat(get(en, 'questions')!.title) === 'Every fifth one had music.' && get(en, 'calendar')!.note === 'Best day: 16 December, 102 people in 2 games.', `en (${get(en, 'calendar')!.note})`);
ok(flat(get(uk, 'questions')!.title) === 'У кожному п’ятому звучала музика.' && get(uk, 'calendar')!.note === 'Найкращий день: 16 грудня, 102 особи у 2 іграх.', `uk (${get(uk, 'calendar')!.note})`);
ok(get(uk, 'authors')!.title === '20 авторів і 23 нові вікторини.' && get(uk, 'record')!.unit === 'гравці одночасно', `uk: autorzy i rekord (${get(uk, 'authors')!.title})`);
for (const lang of ['pl', 'en', 'uk'] as const) {
	const t = strings(slides2026(full, lang)).join(' | ');
	ok(!/undefined|NaN|\[object|null/.test(t) && !/wrapped/i.test(t), `${lang}: bez „undefined”, „NaN”, „null” i „Wrapped”`);
}

process.exit(finish() ? 1 : 0);

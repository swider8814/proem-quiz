// Podsumowanie w formie stories (#288): każde wydanie z rejestru buduje slajdy z przykładowych danych
// we wszystkich językach panelu (pętla po rejestrze – nowe wydanie jest objęte automatycznie) i wybór wydania dla roku.
// Rysowanie slajdów (Svelte) sprawdzają tests/summary-stories.test.mjs (HTML z serwera) i summary-stories.e2e.mjs (Chrome).
//   node tests/run-unit.mjs stories-editions.test.ts
const { ok, finish } = await import('./_helpers.mjs');
const { EDITIONS, editionFor } = await import('../src/lib/stories/editions/index.ts');
type YearSummary = import('../src/lib/server/summary.ts').YearSummary;

const LANGS = ['pl', 'en', 'uk'] as const;
const base = (over: Partial<YearSummary>): YearSummary => ({
	year: 2026, players: 0, games: 0, days: 0, record: null, bestDay: null, quizzesCreated: 0, activeAuthors: 0,
	audioPct: null, correctPct: null, avgAnswerMs: null, top: [], list: [], calendar: {}, statsStart: null, today: '2026-12-19',
	...over
});
// Dane fikcyjne.
const samples: Record<string, YearSummary> = {
	typowy: base({
		players: 287, games: 9, days: 8, record: { day: '2026-12-16', title: 'Quiz o planetach', players: 64 },
		bestDay: { day: '2026-12-16', players: 102, games: 2 }, quizzesCreated: 23, activeAuthors: 11, audioPct: 20.9, correctPct: 64, avgAnswerMs: 6800,
		top: [{ title: 'Quiz o planetach', games: 3, players: 118, author: 'Autor Testowy' }],
		calendar: { '2026-12-16': { players: 102, games: 2 } }, statsStart: '2026-12-16'
	}),
	jeden: base({ year: 2031, players: 1, games: 1, days: 1 }),
	duży: base({ year: 2027, players: 123456, games: 1234, days: 300 })
};

const strings = (v: unknown, out: string[] = []): string[] => {
	if (typeof v === 'string') out.push(v);
	else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
	else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
	return out;
};

ok(EDITIONS.length > 0, 'rejestr ma co najmniej jedno wydanie');
ok(new Set(EDITIONS.map((e) => e.year)).size === EDITIONS.length, 'każdy rok ma najwyżej jedno wydanie');

for (const ed of EDITIONS) {
	ok(typeof ed.component === 'function', `wydanie ${ed.year}: komponent slajdu`);
	for (const lang of LANGS) {
		for (const [name, s] of Object.entries(samples)) {
			const tag = `wydanie ${ed.year}, ${lang}, ${name}`;
			let slides: ReturnType<typeof ed.slides> = [];
			try {
				slides = ed.slides(s, lang);
			} catch (e) {
				ok(false, `${tag}: wyjątek ${e}`);
				continue;
			}
			ok(slides.length >= 2, `${tag}: są slajdy (${slides.length})`);
			ok(new Set(slides.map((x) => x.id)).size === slides.length, `${tag}: id slajdów bez powtórzeń`);
			ok(slides.every((x) => typeof x.label === 'string' && x.label.trim() !== ''), `${tag}: każdy slajd ma nazwę dla czytnika`);
			ok(slides.every((x) => Number.isFinite(x.duration) && x.duration >= 0), `${tag}: czas slajdu ≥ 0`);
			ok(slides.every((x) => [x.bg, x.fg, ...x.blobs].every((c) => /^#[0-9a-f]{6}$/i.test(c))), `${tag}: kolory slajdów`);
			const text = strings(slides).join(' | ');
			ok(!/undefined|NaN|\[object|null/.test(text), `${tag}: bez „undefined”, „NaN” i „null” w tekstach`);
			ok(!/wrapped/i.test(text), `${tag}: bez nazwy „Wrapped”`);
			ok(text.includes(String(s.year)), `${tag}: rok w tekstach`);
		}
	}
	// Kontrakt danych tylko się rozszerza: wydanie nie może wymagać pól spoza YearSummary z dnia publikacji.
	ok(ed.slides(base({ year: ed.year, players: 5, games: 1, days: 1 }), 'pl').length > 0, `wydanie ${ed.year}: działa na minimalnych danych`);
}

// Wybór wydania: rok bez własnego – ostatnie wcześniejsze; rok sprzed pierwszego – najstarsze.
const years = EDITIONS.map((e) => e.year).sort((a, b) => a - b);
for (const y of years) ok(editionFor(y).year === y, `rok ${y} → własne wydanie`);
ok(editionFor(years[0] - 1).year === years[0], 'rok sprzed pierwszego wydania → najstarsze');
ok(editionFor(years[years.length - 1] + 5).year === years[years.length - 1], 'późniejszy rok bez wydania → ostatnie');
ok(editionFor(2026).year === 2026, 'rok 2026 → wydanie 2026');

// Wydanie 2026: odmiana liczby graczy i rok w finale.
{
	const pl = editionFor(2026).slides(samples.typowy, 'pl');
	const t = strings(pl).join(' | ');
	ok(t.includes('W 2026 roku zagrało') && t.includes('graczy.') && t.includes('W 9 grach, przez 8 dni.'), '2026 pl: slajd graczy');
	ok(t.includes('2027') && t.includes('Do zobaczenia w'), '2026 pl: finał z kolejnym rokiem');
	const one = strings(editionFor(2026).slides(samples.jeden, 'pl')).join(' | ');
	ok(one.includes('zagrał') && one.includes('gracz.') && one.includes('W 1 grze, przez 1 dzień.'), '2026 pl: liczba pojedyncza');
	const uk = strings(editionFor(2026).slides(samples.typowy, 'uk')).join(' | ');
	ok(uk.includes('гравців.') && uk.includes('У 9 іграх, за 8 днів.'), '2026 uk: odmiana');
}

process.exit(finish() ? 1 : 0);

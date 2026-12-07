// Słupki przy odtwarzaniu audio (#156): widmo z analizatora → wysokości słupków.
//   npx tsx tests/visualizer.test.ts
import { ClipAnalyser, EQ_BARS, FFT_SIZE, bandEdges, barLevels, packLevels, unpackLevels } from '../src/lib/game/visualizer.ts';

let failed = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) failed++; };

const BINS = FFT_SIZE / 2;
const spectrum = (fill: (k: number) => number) => Uint8Array.from({ length: BINS }, (_, k) => fill(k));

// Granice pasm: rosnące, każde pasmo ma co najmniej jeden indeks, bez składowej stałej
const e = bandEdges(BINS, EQ_BARS);
ok(e.length === EQ_BARS + 1, `granic jest o jedną więcej niż słupków (${e.length})`);
ok(e.every((v, i) => i === 0 || v > e[i - 1]), `granice rosną: ${e.join(',')}`);
ok(e[0] === 1 && e[EQ_BARS] <= BINS, 'pomija indeks 0 i nie wychodzi poza widmo');
ok(e[EQ_BARS] - e[EQ_BARS - 1] > e[1] - e[0], 'rozkład logarytmiczny: pasma wysokich tonów szersze niż basu');
const tiny = bandEdges(8, EQ_BARS);
ok(tiny.every((v, i) => i === 0 || v >= tiny[i - 1]), 'małe widmo (mniej pasm niż słupków) – granice się nie cofają');

// Cisza = niskie słupki
const silent = barLevels(spectrum(() => 0), EQ_BARS);
ok(silent.length === EQ_BARS && silent.every((v) => v === 0), 'cisza → wszystkie słupki na zero');

// Bas po lewej, wysokie po prawej
const bass = barLevels(spectrum((k) => (k <= 3 ? 255 : 0)), EQ_BARS);
ok(bass[0] > 0.9 && bass[EQ_BARS - 1] === 0, `bas → wysoki lewy słupek, prawy zero (${bass[0].toFixed(2)} / ${bass[EQ_BARS - 1]})`);
const high = barLevels(spectrum((k) => (k >= 70 ? 255 : 0)), EQ_BARS);
ok(high[EQ_BARS - 1] > 0.9 && high[0] === 0, 'wysokie tony → wysoki prawy słupek, lewy zero');

// Głośna muzyka w całym paśmie: wszystkie wysoko, ale nie ponad 1
const loud = barLevels(spectrum(() => 255), EQ_BARS);
ok(loud.every((v) => v > 0.9 && v <= 1), 'pełne widmo → wszystkie słupki wysoko, maksymalnie 1');
// Ton w środku pasma: słupki różnią się między sobą
const tone = barLevels(spectrum((k) => Math.max(0, 255 - Math.abs(k - 10) * 60)), EQ_BARS);
ok(Math.max(...tone) - Math.min(...tone) > 0.5, 'pojedynczy ton → słupki różnej wysokości');

// Wygładzanie: szybko rośnie, wolniej opada, bez skoków
const up = barLevels(spectrum(() => 255), EQ_BARS, silent);
ok(up[0] > 0.5 && up[0] < 1, `narastanie wygładzone (${up[0].toFixed(2)})`);
const down = barLevels(spectrum(() => 0), EQ_BARS, loud);
ok(down[0] > 0.6 && down[0] < loud[0], `opadanie wolniejsze (${down[0].toFixed(2)})`);
let fall = loud;
for (let i = 0; i < 60; i++) fall = barLevels(spectrum(() => 0), EQ_BARS, fall);
ok(fall.every((v) => v < 0.01), 'po ok. sekundzie ciszy słupki opadają prawie do zera');
const bad = barLevels(spectrum(() => 128), EQ_BARS, [NaN, Infinity]);
ok(bad.every((v) => Number.isFinite(v) && v >= 0 && v <= 1), 'niepoprawne poprzednie wartości nie psują wyniku');
ok(barLevels([], EQ_BARS).length === EQ_BARS, 'puste widmo → tyle samo słupków, na zero');

// Komunikat na ekran widzów: tam i z powrotem, z odrzuceniem złych danych
const packed = packLevels(tone);
ok(packed.every((v) => Number.isInteger(v) && v >= 0 && v <= 100), 'wysokości w komunikacie: liczby całkowite 0–100');
const back = unpackLevels(packed, EQ_BARS);
ok(!!back && back.every((v, i) => Math.abs(v - tone[i]) <= 0.006), 'ekran widzów odtwarza te same wysokości');
ok(unpackLevels(null, EQ_BARS) === null, 'brak wysokości → null (animacja CSS)');
ok(unpackLevels(packed.slice(1), EQ_BARS) === null, 'zła liczba słupków → null');
ok(unpackLevels([...packed.slice(1), '50'], EQ_BARS) === null, 'tekst zamiast liczby → null');
ok(unpackLevels([...packed.slice(1), { valueOf: () => 5 }], EQ_BARS) === null, 'obiekt zamiast liczby → null');
ok(unpackLevels([...packed.slice(1), NaN], EQ_BARS) === null, 'NaN → null');
const clamped = unpackLevels([...packed.slice(1), 5000], EQ_BARS);
ok(clamped?.[EQ_BARS - 1] === 1, 'za duża wartość przycięta do 1');

// Koniec gry: analizator zamyka swój AudioContext i nie tworzy nowego (kolejne gry bez przeładowania strony)
{
	let created = 0;
	let closed = 0;
	class FakeCtx {
		state = 'suspended';
		destination = {};
		onstatechange: (() => void) | null = null;
		constructor() { created++; }
		createAnalyser() { return { connect() {}, frequencyBinCount: BINS }; }
		resume() { this.state = 'running'; this.onstatechange?.(); return Promise.resolve(); }
		close() { closed++; this.state = 'closed'; this.onstatechange?.(); return Promise.resolve(); }
	}
	const g = globalThis as unknown as { AudioContext?: unknown };
	const saved = g.AudioContext;
	g.AudioContext = FakeCtx;
	try {
		const viz = new ClipAnalyser();
		let stops = 0;
		viz.onStop = () => stops++;
		await viz.resume();
		ok(created === 1 && viz.running(), 'gest prowadzącego tworzy i wznawia kontekst');
		viz.close();
		ok(closed === 1, 'close() zamyka kontekst');
		ok(stops === 0, 'zamknięcie kontekstu nie wywołuje onStop (to nie przerwa dźwięku)');
		ok(!viz.running() && viz.levels(EQ_BARS) === null, 'po zamknięciu analizator nie gra');
		await viz.resume();
		ok(viz.context() === null && created === 1, 'po zamknięciu gest nie tworzy nowego kontekstu');
		viz.close();
		ok(closed === 1, 'ponowne close() nic nie robi i nie rzuca');
		new ClipAnalyser().close();
		ok(created === 1, 'close() bez kontekstu (quiz bez audio, brak gestu) nie tworzy kontekstu');
	} finally {
		g.AudioContext = saved;
	}
}

process.exit(failed ? 1 : 0);

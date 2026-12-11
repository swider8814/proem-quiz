// Ekran gracza (#202): podgląd wysłanej odpowiedzi – właściwy kafelek / tekst / wartość dla każdego typu pytania,
// bez żadnej informacji o poprawności (liczony tylko z wyboru gracza). Do tego nowe teksty w PL/EN/UK
// i kolor obramowania aktywnego elementu dopasowany do motywu.
//   npx tsx tests/sent-answer.test.ts
import { sentAnswer } from '../src/lib/game/sent.ts';
import { t } from '../src/lib/game/i18n.ts';
import { themeVars } from '../src/lib/game/theme.ts';
import { finish, ok } from './_helpers.mjs';

const pl = t('pl');
const num = (n: number) => n.toLocaleString('pl-PL');
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Wybór (także audio): kafelek w kolorze i z kształtem wybranej odpowiedzi + jej tekst.
const choice = { type: 'choice', answers: ['Nazaret', 'Betlejem', 'Jerozolima', 'Kana'] };
ok(eq(sentAnswer(choice, { choice: 1 }, pl, num), { kind: 'tile', i: 1, label: 'Betlejem' }), 'wybór: kafelek 1 „Betlejem”');
ok(eq(sentAnswer({ ...choice, type: 'audio' }, { choice: 3 }, pl, num), { kind: 'tile', i: 3, label: 'Kana' }), 'audio: kafelek 3 „Kana”');
// Odpowiedzi tylko na ekranie prowadzącego: litera jak w nazwie kafelka dla czytnika ekranu.
ok(eq(sentAnswer({ type: 'choice' }, { choice: 2 }, pl, num), { kind: 'tile', i: 2, label: 'C' }), 'wybór bez tekstów: litera C');
// Obrazki: opis obrazka i sam obrazek.
const pics = { type: 'choice', answerImages: ['/m/a.webp', '/m/b.webp'], answerAlts: ['bałwanek', 'choinka'] };
ok(eq(sentAnswer(pics, { choice: 1 }, pl, num), { kind: 'tile', i: 1, label: 'choinka', image: '/m/b.webp' }), 'obrazki: opis i obrazek');

// Prawda / fałsz: prawda = a1, fałsz = a0, kciuk przy `thumbs`.
ok(eq(sentAnswer({ type: 'truefalse' }, { choice: true }, pl, num), { kind: 'tile', i: 1, label: 'Prawda' }), 'prawda: kafelek a1');
ok(eq(sentAnswer({ type: 'truefalse' }, { choice: false }, pl, num), { kind: 'tile', i: 0, label: 'Fałsz' }), 'fałsz: kafelek a0');
ok(eq(sentAnswer({ type: 'truefalse', thumbs: true }, { choice: true }, pl, num), { kind: 'tile', i: 1, label: 'Prawda', thumb: 'up' }), 'kciuki: kciuk w górę');
ok(eq(sentAnswer({ type: 'truefalse', thumbs: true }, { choice: false }, pl, num), { kind: 'tile', i: 0, label: 'Fałsz', thumb: 'down' }), 'kciuki: kciuk w dół');

// Ankieta: jak wybór.
ok(eq(sentAnswer({ type: 'poll', answers: ['Cicha noc', 'Lulajże'] }, { choice: 0 }, pl, num), { kind: 'tile', i: 0, label: 'Cicha noc' }), 'ankieta: wybrany głos');

// Tekst i suwak: wpisany tekst / wartość z jednostką.
ok(eq(sentAnswer({ type: 'text' }, { text: 'śnieg' }, pl, num), { kind: 'value', label: 'śnieg' }), 'tekst: wpisany tekst');
const slider = { type: 'slider', slider: { unit: 'dni', unitPosition: 'after-space' } };
ok(eq(sentAnswer(slider, { value: 50 }, pl, num), { kind: 'value', label: '50 dni' }), 'suwak: wartość z jednostką');
ok(eq(sentAnswer({ type: 'slider', slider: { unit: '$', unitPosition: 'before' } }, { value: 1200 }, t('en'), (n) => n.toLocaleString('en-GB')), { kind: 'value', label: '$1,200' }), 'suwak: jednostka przed liczbą');

// Kolejność: bez listy, tylko „Kolejność wysłana!”.
ok(eq(sentAnswer({ type: 'order' }, { order: ['a', 'b'] }, pl, num), { kind: 'order' }), 'kolejność: tylko potwierdzenie');

// Nieprawidłowe dane i slajd: nic.
ok(sentAnswer({ type: 'choice', answers: ['A'] }, { choice: true }, pl, num) === null, 'wybór z wartością logiczną: brak podglądu');
ok(sentAnswer({ type: 'slider', slider: { unit: '' } }, { value: Number.NaN }, pl, num) === null, 'suwak z NaN: brak podglądu');
ok(sentAnswer({ type: 'slide' }, {}, pl, num) === null, 'slajd: brak podglądu');

// Przed reveal telefon nie pokazuje poprawności: podgląd ma tylko pola z wyboru gracza.
const allowed = new Set(['kind', 'i', 'label', 'image', 'thumb']);
for (const [q, p] of [[choice, { choice: 1 }], [{ type: 'truefalse', thumbs: true }, { choice: true }], [{ type: 'text' }, { text: 'x' }], [slider, { value: 3 }]] as const) {
	const s = sentAnswer(q, p, pl, num) ?? {};
	ok(Object.keys(s).every((k) => allowed.has(k)) && !/correct|solution|points/i.test(JSON.stringify(s)), `podgląd ${q.type}: bez informacji o poprawności`);
}

// Teksty w trzech językach.
for (const [loc, d] of Object.entries({ pl, en: t('en'), uk: t('uk') })) {
	for (const k of ['seenByHost', 'seenByHostTeam', 'orderSent', 'pollResults', 'noVote', 'moveSlider'] as const) ok(typeof d[k] === 'string' && d[k].length > 0, `${loc}: ${k}`);
	ok(!('voteCounted' in d), `${loc}: bez starego „Twój głos jest policzony”`);
}
ok(pl.pollResults === 'Wyniki ankiety są na ekranie' && pl.moveSlider === 'Przesuń suwak' && pl.seenByHost === 'Tak widzi Cię prowadzący', 'PL: teksty z #202');
ok(t('en').moveSlider === 'Move the slider' && t('uk').moveSlider === 'Пересуньте повзунок', 'EN/UK: podpowiedź suwaka');

// Obramowanie aktywnego elementu: czarne na jasnym tle, białe na ciemnym (tło gry i karta osobno).
const theme = (background: string, surface: string) => ({ style: 'vivid' as const, colors: { background, surface, text: '#ffffff', accent: '#ffc93c', answers: [] } });
ok(themeVars(theme('#dff1ff', '#ffffff')).includes('--focus:#111111') && themeVars(theme('#dff1ff', '#ffffff')).includes('--focus-card:#111111'), 'jasny motyw: czarne obramowanie');
ok(themeVars(theme('#1b1f3b', '#ffffff')).includes('--focus:#ffffff') && themeVars(theme('#1b1f3b', '#ffffff')).includes('--focus-card:#111111'), 'ciemne tło, jasna karta: białe na tle, czarne na karcie');

process.exit(finish() ? 1 : 0);

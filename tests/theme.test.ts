// Wybór logo do tła gry.   npx tsx tests/theme.test.ts
import { contrast, isDark, logoFor, textOnSurface } from '../src/lib/game/theme.ts';
import { AVATAR_ART } from '../src/lib/game/avatar-art.ts';

let failed = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) failed++; };
const t = (background: string, logoDarkUrl: string | null = '/media/ciemne') => ({
	style: 'poster' as const,
	colors: { background, surface: '#fff', text: '#111', accent: '#fc0', answers: [] },
	logoUrl: '/media/jasne',
	logoDarkUrl
});
ok(isDark('#2c1d63') && isDark('#000') && isDark('#1b1f3b'), 'ciemne tła rozpoznane (fiolet Proem, czerń, granat)');
ok(!isDark('#dff1ff') && !isDark('#ffffff') && !isDark('#ffc93c'), 'jasne tła rozpoznane (błękit, biel, żółty)');
ok(!isDark('url(x)') && !isDark(undefined), 'nieprawidłowy kolor = jasny (bez wyjątku)');
ok(logoFor(t('#2c1d63')) === '/media/ciemne', 'ciemne tło → logo na ciemne tło');
ok(logoFor(t('#dff1ff')) === '/media/jasne', 'jasne tło → logo na jasne tło');
ok(logoFor(t('#2c1d63', null)) === '/media/jasne', 'ciemne tło bez drugiego logo → zwykłe logo');
ok(logoFor(null) === null, 'brak motywu → brak logo');
// Napis na pigułce języka (tło „Karta / pole”) – nigdy w kolorze tła pigułki
const s = (surface: string, text: string) => ({ style: 'vivid' as const, colors: { background: '#2a1a5e', surface, text, accent: '#fc0', answers: [] } });
ok(textOnSurface(s('#ffffff', '#ffffff')) === '#1d1236', 'styl kolorowy: biały tekst na białej pigułce → ciemny napis');
ok(textOnSurface(s('#1d1236', '#ffffff')) === undefined, 'ciemna karta i biały tekst → zostaje tekst motywu');
ok(textOnSurface(s('#1d1236', '#111111')) === '#ffffff', 'ciemna karta i ciemny tekst → biały napis');
ok(textOnSurface(s('#ffffff', '#111111')) === undefined && textOnSurface(null) === undefined, 'jasna karta i ciemny tekst → tekst motywu');
ok(textOnSurface(s('#888888', '#111111')) === undefined, 'szara karta #888 i tekst #111 (kontrast 5,3:1) → zostaje tekst motywu (review Codexa)');
ok(textOnSurface(s('#7c7c7c', '#777777')) === '#000000', 'szara karta #7c7c7c i szary tekst → czerń (granat i biel poniżej 4,5:1)');
// Każda karta: wybrany kolor ma co najmniej 4,5:1, o ile to w ogóle możliwe (review Codexa: #7c7c7c)
let worst = 21;
for (let v = 0; v < 256; v += 3) {
	const hex = '#' + v.toString(16).padStart(2, '0').repeat(3);
	const c = textOnSurface(s(hex, hex)) ?? hex;
	worst = Math.min(worst, contrast(c, hex));
}
ok(worst >= 4.5, `napis na każdej szarej karcie ma kontrast ≥ 4,5:1 (najgorszy ${worst.toFixed(2)}:1)`);
// Rysunki postaci: tyle, ile losuje serwer (AVATARS w engine.js), bez skryptów i odnośników.
ok(AVATAR_ART.length === 24 && AVATAR_ART.every((a) => a.includes('class="eyes"') && !/<script|href|on\w+=/i.test(a)), 'postacie: 24 rysunki z oczami, bez skryptów i odnośników');
if (failed) { console.log(`\n${failed} błędów`); process.exit(1); }
console.log('\nWszystko OK');

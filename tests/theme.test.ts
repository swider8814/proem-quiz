// Wybór logo do tła gry.   npx tsx tests/theme.test.ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast, isDark, logoFor, shapeColor, textOnSurface, themeVars, tileText } from '../src/lib/game/theme.ts';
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
// Kafelki odpowiedzi (zgłoszenie #93): czytelny napis i kształt na każdym kaflu wszystkich motywów z migracji.
const drizzleDir = fileURLToPath(new URL('../drizzle/', import.meta.url));
const sql = readdirSync(drizzleDir).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(join(drizzleDir, f), 'utf8')).join('\n');
const seeded = [...sql.matchAll(/'(poster|vivid|calm)'[\s\S]{0,40}?'(\{"background"[^']*\})'/g)].map((m) => ({ style: m[1] as 'poster' | 'vivid' | 'calm', colors: JSON.parse(m[2]) }));
ok(seeded.length >= 4, `motywy z migracji znalezione (${seeded.length})`);
const presets = { poster: ['#ff5d8f', '#3d7bff', '#ffc93c', '#2ec27e'], vivid: ['#e21b3c', '#1368ce', '#d89e00', '#26890c'], calm: ['#d7263d', '#1f4fd1', '#b26b00', '#1b7a3a'] };
const all = [...seeded, ...Object.entries(presets).map(([style, answers]) => ({ style: style as 'poster' | 'vivid' | 'calm', colors: { background: '#2a1a5e', surface: '#ffffff', text: '#ffffff', accent: '#fc0', answers } }))];
let tileWorst = 21;
for (const th of all) {
	for (let i = 0; i < 4; i++) {
		const bg = th.colors.answers[i];
		// Styl B: kafel w kolorze karty z napisem --tile-text (#17203a), biała litera na znaczku w kolorze odpowiedzi
		const c = th.style === 'calm' ? Math.min(contrast('#17203a', th.colors.surface), contrast('#ffffff', bg)) : contrast(tileText(th, i)!, bg);
		tileWorst = Math.min(tileWorst, c);
		if (th.style !== 'calm') ok(themeVars(th).includes(`--a${i}-text:${tileText(th, i)}`), `themeVars ustawia kolor napisu kafla ${i} (${th.style} ${bg})`);
	}
}
ok(tileWorst >= 3, `napis na każdym kaflu odpowiedzi ma kontrast ≥ 3:1 (najgorszy ${tileWorst.toFixed(2)}:1)`);
const vividTheme = seeded.find((x) => x.colors.answers[2] === '#d89e00' && x.style === 'vivid')!;
const xmasTheme = seeded.find((x) => x.colors.answers[2] === '#c98a00')!;
for (const [name, th] of [['kolorowy', vividTheme], ['świąteczny', xmasTheme]] as const) {
	ok(!!th, `motyw ${name} znaleziony w migracjach`);
	if (!th) continue;
	ok(tileText(th, 2) === '#111111' && contrast('#111111', th.colors.answers[2]) >= 4.5, `motyw ${name}: ciemny napis na żółtym kaflu, kontrast ${contrast('#111111', th.colors.answers[2]).toFixed(2)}:1 ≥ 4,5:1`);
	ok([0, 1, 3].every((i) => tileText(th, i) === '#ffffff'), `motyw ${name}: pozostałe kafle bez zmian (biały napis)`);
}
ok(tileText(null, 2) === undefined && tileText({ style: 'calm', colors: { background: '#fff', surface: '#fff', text: '#111', accent: '#fc0', answers: [] } }, 2) === undefined, 'styl B i brak motywu: bez nadpisania koloru kafla');
ok(shapeColor('vivid') === 'currentColor' && shapeColor('poster') === 'currentColor' && shapeColor('calm') === '#111111', 'kształt w kolorze napisu kafla (style C, A); styl B bez zmian');
ok(tileText({ style: 'vivid', colors: { background: '#000', surface: '#fff', text: '#fff', accent: '#fc0', answers: ['url(x)'] } }, 0) === '#111111', 'nieprawidłowy kolor kafla → domyślny (#ff5d8f, ciemny napis), bez wyjątku');
// Rysunki postaci: tyle, ile losuje serwer (AVATARS w engine.js), bez skryptów i odnośników.
ok(AVATAR_ART.length === 24 && AVATAR_ART.every((a) => a.includes('class="eyes"') && !/<script|href|on\w+=/i.test(a)), 'postacie: 24 rysunki z oczami, bez skryptów i odnośników');
if (failed) { console.log(`\n${failed} błędów`); process.exit(1); }
console.log('\nWszystko OK');

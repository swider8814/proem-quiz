// Siatka odsłaniania obrazka (#149): obrazek pionowy – kolumny i wiersze zamienione, ta sama liczba pól.
//   npx tsx tests/image-reveal.test.ts
import { REVEAL_GRIDS } from '../src/lib/editor/model.ts';
import { revealLayout } from '../src/lib/game/reveal.ts';
import { finish, ok } from './_helpers.mjs';

for (const [name, { cols, rows }] of Object.entries(REVEAL_GRIDS)) {
	const portrait = revealLayout(cols, rows, 1080, 1920);
	ok(portrait.cols === rows && portrait.rows === cols, `${name}: obrazek 9:16 → siatka ${rows}×${cols} (${portrait.cols}×${portrait.rows})`);
	ok(portrait.cols * portrait.rows === cols * rows, `${name}: obrazek pionowy – ta sama liczba pól`);
	const wide = revealLayout(cols, rows, 1920, 1080);
	ok(wide.cols === cols && wide.rows === rows, `${name}: obrazek 16:9 bez zmian`);
	const square = revealLayout(cols, rows, 800, 800);
	ok(square.cols === cols && square.rows === rows, `${name}: obrazek kwadratowy bez zmian`);
	const unknown = revealLayout(cols, rows, 0, 0);
	ok(unknown.cols === cols && unknown.rows === rows, `${name}: brak wymiarów (błąd wczytania) – bez zmian`);
}
const tall = revealLayout(8, 6, 1080, 1920);
ok(Math.abs(Math.log(1920 / tall.rows / (1080 / tall.cols))) < Math.abs(Math.log(1920 / 6 / (1080 / 8))), 'obrazek 9:16: pola bliżej kwadratu niż przy siatce 8×6');
process.exit(finish() ? 1 : 0);

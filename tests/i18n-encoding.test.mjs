// Tłumaczenia i Pomoc bez znaku zastępczego U+FFFD (ślad po przeciętym znaku wielobajtowym, zob. #260).
//   node tests/i18n-encoding.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let fails = 0;
const ok = (c, m) => { process.stderr.write(`${c ? '✔' : '✘'} ${m}\n`); if (!c) fails++; };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = path.join(root, 'src/lib/i18n');
const files = fs.readdirSync(i18nDir, { recursive: true })
	.map((f) => path.join(i18nDir, String(f)))
	.filter((f) => fs.statSync(f).isFile());
files.push(path.join(root, 'src/lib/help/content.ts'));

ok(files.length > 1, `sprawdzane pliki: ${files.length}`);
for (const file of files) {
	const rel = path.relative(root, file);
	const lines = fs.readFileSync(file, 'utf8').split('\n');
	const bad = lines.flatMap((line, i) => (line.includes('�') ? [i + 1] : []));
	ok(bad.length === 0, `${rel}: bez U+FFFD${bad.length ? ` (linie: ${bad.join(', ')})` : ''}`);
}

process.stderr.write(fails ? `\n${fails} BŁĘDÓW\n` : '\nWszystko OK\n');
process.exit(fails ? 1 : 0);

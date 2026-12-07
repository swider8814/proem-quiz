// Runnery testów: każdy plik tests/*.test.{mjs,ts} należy do dokładnie jednej grupy (unit albo e2e),
// a npm test nie gubi żadnego testu z dawnej, ręcznej listy w package.json.
//   node tests/test-runners.test.mjs
import fs from 'node:fs';
import { finish, ok } from './_helpers.mjs';
import { E2E_TESTS } from './run-e2e.mjs';
import { groups, testDirFiles, unitTests } from './run-unit.mjs';

const files = testDirFiles();
const g = groups(files);

// Każdy plik testu w dokładnie jednej grupie.
const testFiles = files.filter((f) => /\.test\./.test(f));
for (const f of testFiles) {
	const n = Number(g.unit.includes(f)) + Number(g.e2e.includes(f));
	ok(n === 1, `${f}: w dokładnie jednej grupie (unit albo e2e)`);
}
ok(g.other.length === 0, `brak plików testów poza grupami (${g.other.join(', ') || '–'})`);
for (const f of E2E_TESTS) ok(files.includes(f), `test e2e z listy istnieje: ${f}`);
ok(new Set(E2E_TESTS).size === E2E_TESTS.length, 'lista e2e bez powtórzeń');

// Pozostałe pliki w tests/ to pomocnicze (_*), runnery (run-*) albo testy UI (*.e2e.mjs).
for (const f of files.filter((f) => !/\.test\./.test(f))) {
	ok(/^_/.test(f) || /^run-.*\.mjs$/.test(f) || /\.e2e\.mjs$/.test(f), `${f}: plik pomocniczy, runner albo test UI`);
}

// Dawna lista `npm test` z package.json – wszystkie nadal w grupie unit.
const before = [
	'profanity.test.mjs', 'net.test.mjs', 'engine.test.mjs', 'realtime-security.test.mjs', 'media-sweep.test.ts',
	'restore-guard.test.ts', 'gif-budget.test.ts', 'login-race.test.ts', 'totp-setup-race.test.ts', 'slider.test.ts',
	'resume.test.ts', 'theme.test.ts', 'deploy-files.test.mjs', 'firewall.test.mjs', 'hints.test.mjs', 'translit.test.mjs',
	'forms-enhance.test.mjs', 'help.test.ts', 'initials.test.ts', 'music-fade.test.ts', 'image-reveal.test.ts', 'autonomy.test.mjs'
];
const unit = unitTests();
for (const f of before) ok(unit.includes(f), `npm test nadal uruchamia ${f}`);
ok(unit.includes('test-runners.test.mjs'), 'npm test uruchamia też ten test');
ok(unit.join() === [...unit].sort().join(), 'kolejność alfabetyczna');

// Grupowanie na sztucznej liście: nowy test trafia do unit, plik z innym rozszerzeniem jest wykryty.
const fake = groups(['x.test.ts', 'a.test.mjs', 'e2e-auth.test.mjs', 'zgubiony.test.js', '_helpers.mjs', 'game-ui.e2e.mjs']);
ok(fake.unit.join() === 'a.test.mjs,x.test.ts', `nowe pliki .test.ts/.test.mjs trafiają do unit (${fake.unit.join()})`);
ok(fake.e2e.join() === 'e2e-auth.test.mjs', 'test z listy e2e nie trafia do unit');
ok(fake.other.join() === 'zgubiony.test.js', 'plik testu spoza obu grup jest wykryty');

// package.json wskazuje runnery (lista testów nie wraca do package.json).
const scripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;
ok(scripts.test === 'node tests/run-unit.mjs', 'npm test = node tests/run-unit.mjs');
ok(scripts['test:e2e'] === 'node tests/run-e2e.mjs', 'npm run test:e2e = node tests/run-e2e.mjs');

process.exit(finish() ? 1 : 0);

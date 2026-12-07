// Testy jednostkowe i Socket.IO: wszystkie tests/*.test.mjs (node) i tests/*.test.ts (tsx) poza listą
// z tests/run-e2e.mjs. Nowy test wystarczy dodać do katalogu – bez dopisywania do package.json.
// Kolejność alfabetyczna, każdy plik w osobnym procesie.
//   node tests/run-unit.mjs [plik…]   np. node tests/run-unit.mjs hints.test.mjs slider.test.ts
import fs from 'node:fs';
import { isMain, pick, runFiles, testsDir } from './_runner.mjs';
import { E2E_TESTS } from './run-e2e.mjs';

export const TEST_FILE = /\.test\.(mjs|ts)$/;

/** Dzieli nazwy plików na grupy: unit, e2e i pliki testów spoza obu grup (np. *.test.js). */
export function groups(names, e2e = E2E_TESTS) {
	const sorted = [...names].sort();
	return {
		unit: sorted.filter((f) => TEST_FILE.test(f) && !e2e.includes(f)),
		e2e: e2e.filter((f) => names.includes(f)),
		other: sorted.filter((f) => /\.test\./.test(f) && !TEST_FILE.test(f))
	};
}

/** Pliki w katalogu tests/ (bez podkatalogów). */
export const testDirFiles = () =>
	fs
		.readdirSync(testsDir, { withFileTypes: true })
		.filter((d) => d.isFile())
		.map((d) => d.name);

export const unitTests = () => groups(testDirFiles()).unit;

if (isMain(import.meta.url)) {
	process.exit(runFiles(pick(unitTests(), process.argv.slice(2)), 'Testy jednostkowe'));
}

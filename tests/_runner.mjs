// Wspólny kod runnerów tests/run-unit.mjs i tests/run-e2e.mjs: każdy plik w osobnym procesie,
// na końcu podsumowanie i kod wyjścia ≠ 0, jeśli którykolwiek test nie przeszedł.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const testsDir = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.dirname(testsDir);

/** Czy moduł o tym import.meta.url został uruchomiony bezpośrednio (`node tests/…`). */
export const isMain = (url) => !!process.argv[1] && url === pathToFileURL(path.resolve(process.argv[1])).href;

/** Pliki *.ts przez tsx (jak dotąd w package.json), *.mjs przez node. */
function command(file) {
	const full = path.join(testsDir, file);
	if (!file.endsWith('.ts')) return [process.execPath, [full]];
	const local = path.join(rootDir, 'node_modules', '.bin', 'tsx');
	return [fs.existsSync(local) ? local : 'tsx', [full]];
}

/** Uruchamia pliki po kolei (cwd = katalog repo) i zwraca kod wyjścia. */
export function runFiles(files, label) {
	const failed = [];
	for (const f of files) {
		const t = Date.now();
		process.stdout.write(`\n━━ ${f}\n`);
		const [bin, args] = command(f);
		const r = spawnSync(bin, args, { cwd: rootDir, stdio: 'inherit', env: process.env });
		const good = r.status === 0 && !r.error;
		if (r.error) process.stdout.write(`${r.error.message}\n`);
		process.stdout.write(`━━ ${f}: ${good ? 'OK' : 'BŁĄD'} (${Math.round((Date.now() - t) / 1000)} s)\n`);
		if (!good) failed.push(f);
	}
	console.log(`\n${label} – liczba plików: ${files.length}, nieudane: ${failed.length}`);
	if (failed.length) console.log(`NIEUDANE: ${failed.join(', ')}`);
	return failed.length ? 1 : 0;
}

/** Wybiera z listy pliki podane w argumentach (nazwa albo ścieżka tests/<nazwa>). */
export function pick(all, args) {
	if (!args.length) return all;
	const names = args.map((a) => path.basename(a));
	const unknown = names.filter((n) => !all.includes(n));
	if (unknown.length) {
		console.error(`Nieznane pliki testów: ${unknown.join(', ')}\nDostępne: ${all.join(', ')}`);
		process.exit(2);
	}
	return names;
}

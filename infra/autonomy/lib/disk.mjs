// Miejsce na dysku i sprzątanie po biegach (katalogi z node_modules i buildem mają kilkaset MB).
import { statfsSync, readdirSync, statSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { run, cleanEnv } from './sh.mjs';

export const GB = 1024 ** 3;

export function freeBytes(path) {
	const s = statfsSync(path);
	return Number(s.bavail) * Number(s.bsize);
}

/** Tylko bezpośrednie katalogi biegów: <root>/issue-<N>-<znacznik> i <root>/pr-<N>-<rodzaj>-<znacznik> (poprawki PR-ów). */
export function runDirsIn(root) {
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true })
		.filter((d) => d.isDirectory() && /^(?:issue|pr)-\d+-[\w-]+$/.test(d.name))
		.map((d) => join(resolve(root), d.name));
}

/** Katalogi biegów starsze niż `days` dni (po czasie modyfikacji). */
export function olderThan(dirs, days, now = Date.now()) {
	return dirs.filter((d) => now - statSync(d).mtimeMs > days * 864e5);
}

/** Usuwa katalog piaskownicy jako jej użytkownik (pliki należą do proem-test). */
export async function removeSandboxDir(cfg, dir) {
	const root = resolve(cfg.sandboxRoot);
	if (!/^(?:issue|pr)-\d+-/.test(resolve(dir).slice(root.length + 1)) || !resolve(dir).startsWith(`${root}/`)) throw new Error(`Odmowa usunięcia spoza piaskownicy: ${dir}`);
	const r = await run('rm', ['-rf', '--one-file-system', resolve(dir)], { env: cleanEnv('/tmp'), asUser: cfg.sandboxUser });
	return r.code === 0;
}

/** Prywatny katalog biegu workera: zostają logi i raport, kasujemy kopię publikacji i HOME. */
export function trimPrivateRun(runDir) {
	for (const sub of ['publish', 'home']) rmSync(join(runDir, sub), { recursive: true, force: true });
}

/**
 * Sprzątanie przed biegiem (pod blokadą supervisora, więc żaden bieg nie trwa):
 * wszystkie pozostałości piaskownicy (np. po awarii) i logi starsze niż keepLogsDays.
 * Zwraca liczbę usuniętych katalogów.
 */
export async function cleanup(cfg) {
	let removed = 0;
	for (const d of runDirsIn(cfg.sandboxRoot)) if (await removeSandboxDir(cfg, d)) removed++;
	for (const d of runDirsIn(cfg.workRoot)) trimPrivateRun(d);
	for (const d of olderThan(runDirsIn(cfg.workRoot), cfg.cleanup.keepLogsDays)) {
		rmSync(d, { recursive: true, force: true });
		removed++;
	}
	return removed;
}

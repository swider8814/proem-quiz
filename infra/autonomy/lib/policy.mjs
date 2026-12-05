// Polityka zmian: które ścieżki automat może scalić sam, a które zawsze wymagają człowieka.
// Czyste funkcje (bez I/O) – testy: tests/autonomy-policy.test.mjs.

/** Glob → RegExp. Obsługuje `**` (dowolne katalogi), `*` (w obrębie segmentu) i `?`. */
export function globToRegExp(glob) {
	let re = '';
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === '*') {
			if (glob[i + 1] === '*') {
				// `**/` = zero lub więcej katalogów; `**` na końcu = wszystko
				if (glob[i + 2] === '/') {
					re += '(?:.*/)?';
					i += 2;
				} else {
					re += '.*';
					i += 1;
				}
			} else re += '[^/]*';
		} else if (c === '?') re += '[^/]';
		else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	}
	return new RegExp(`^${re}$`);
}

export function matchesAny(path, globs) {
	return (globs ?? []).some((g) => globToRegExp(g).test(path));
}

/**
 * Normalizuje wynik `git diff --name-status -M --summary` albo listę plików z API GitHuba
 * do postaci [{ status, path, previous?, modeChange? }].
 */
export function parseNameStatus(text) {
	const out = [];
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		const parts = line.split('\t');
		const status = parts[0];
		if (/^[RC]/.test(status)) out.push({ status: status[0], previous: parts[1], path: parts[2] });
		else out.push({ status: status[0], path: parts[1] });
	}
	return out;
}

/**
 * Ocena zestawu zmian.
 * - `protected`: ścieżki chronione (zawsze człowiek), także nazwa sprzed zmiany nazwy.
 * - `outside`: ścieżki spoza listy auto-merge.
 * - `modeChanges`: zmiany trybu pliku (np. +x) – też do człowieka.
 * `autoMerge` = true tylko, gdy nic z powyższych nie wystąpiło i lista zmian nie jest pusta.
 */
export function classifyChanges(changes, policy, { modeChanges = [] } = {}) {
	const protectedHits = [];
	const outside = [];
	for (const ch of changes) {
		for (const p of [ch.path, ch.previous].filter(Boolean)) {
			if (matchesAny(p, policy.protectedPaths)) protectedHits.push(p);
			else if (!matchesAny(p, policy.autoMergePaths)) outside.push(p);
		}
	}
	const reasons = [];
	if (changes.length === 0) reasons.push('brak zmian');
	if (protectedHits.length) reasons.push(`ścieżki chronione: ${[...new Set(protectedHits)].join(', ')}`);
	if (outside.length) reasons.push(`poza listą auto-merge: ${[...new Set(outside)].join(', ')}`);
	if (modeChanges.length) reasons.push(`zmiana trybu pliku: ${modeChanges.join(', ')}`);
	return {
		autoMerge: reasons.length === 0,
		protected: [...new Set(protectedHits)],
		outside: [...new Set(outside)],
		reasons
	};
}

/** Zmiany trybu z `git diff --summary` („ mode change 100644 => 100755 path”). */
export function parseModeChanges(summary) {
	return summary
		.split('\n')
		.map((l) => l.match(/^\s*mode change \d+ => \d+ (.+)$/))
		.filter(Boolean)
		.map((m) => m[1]);
}

/** Ścieżki z odpowiedzi GET /pulls/N/files (status renamed ma previous_filename). */
export function changesFromPullFiles(files) {
	return files.map((f) => ({
		status: f.status,
		path: f.filename,
		previous: f.previous_filename
	}));
}

/**
 * Zmiany trybu dla zmienionych ścieżek na podstawie drzew Gita (GET /git/trees/{sha}?recursive=1).
 * Zwraca ścieżki, których tryb różni się od bazy albo – dla nowych plików – nie jest zwykłym 100644
 * (plik wykonywalny, dowiązanie symboliczne, submoduł).
 */
export function modeChangesFromTrees(changes, baseTree, headTree) {
	const mode = (tree) => new Map(tree.filter((e) => e.type !== 'tree').map((e) => [e.path, e.mode]));
	const base = mode(baseTree);
	const head = mode(headTree);
	const out = [];
	for (const ch of changes) {
		const h = head.get(ch.path);
		if (!h) continue; // usunięty plik
		const b = base.get(ch.previous ?? ch.path);
		if (b ? b !== h : h !== '100644') out.push(ch.path);
	}
	return out;
}

/** Etykieta roli z issue → nazwa roli z konfiguracji ról. */
export function roleOf(labels, roles) {
	const names = labels.map((l) => (typeof l === 'string' ? l : l.name));
	return Object.entries(roles).find(([, r]) => names.includes(r.label))?.[0] ?? null;
}

// Publikacja przetestowanej łatki jako gałęzi PR-a (#192).
//
// Bieg supervisora trwa kilkanaście minut. Jeśli w tym czasie `main` się przesunie, gałąź założona na starej bazie
// różni się od aktualnego `main` także cudzymi zmianami – a gdy wśród nich są pliki `.github/workflows/`, GitHub
// odrzuca push bota („without `workflows` permission”), choć koder workflow nie ruszał. Dlatego gałąź zakładamy
// na AKTUALNYM `main`, a łatkę przenosimy na niego (najpierw zwykłe `git apply`, potem `--3way`). Bot nie dostaje
// uprawnienia `workflows` – CI to ścieżka chroniona.
import { run, must } from './sh.mjs';

export class PublishConflict extends Error {}

/**
 * Zakłada `branch` na `mainSha` (aktualny main) i nakłada `patch` przetestowany na `base`.
 * Rzuca PublishConflict, gdy łatka nie wchodzi czysto na nowy main, i Error, gdy zestaw zmienionych plików
 * różni się od przetestowanego (`testedNs` = `git diff --cached --name-status -M base` z piaskownicy).
 * Zwraca { pubBase, moved }.
 */
export async function prepareBranch({ dir, branch, base, mainSha, patch, testedNs, opts = {} }) {
	const git = (args, o = {}) => run('git', ['-C', dir, ...args], { ...opts, ...o });
	const moved = mainSha !== base;
	await must('git', ['-C', dir, 'checkout', '--quiet', '-b', branch, mainSha], opts);
	let applied = await git(['apply', '--index', '--whitespace=nowarn', '-'], { input: patch });
	if (applied.code !== 0 && moved) {
		// Obiekty z `base` są potrzebne do scalenia trójstronnego; płytki klon main może ich nie mieć.
		await git(['fetch', '--quiet', '--no-tags', '--depth', '1', 'origin', base]);
		await git(['reset', '--quiet', '--hard', mainSha]);
		applied = await git(['apply', '--3way', '--index', '--whitespace=nowarn', '-'], { input: patch });
		const unmerged = (await git(['diff', '--name-only', '--diff-filter=U'])).stdout.split('\n').filter(Boolean);
		if (applied.code !== 0 || unmerged.length) {
			const files = unmerged.length ? unmerged : conflictFilesFrom(applied.stderr);
			throw new PublishConflict(
				`Zmiany z tego biegu nie dają się czysto nałożyć na aktualny \`main\` (${mainSha.slice(0, 7)}; testy szły na ${base.slice(0, 7)}) – w międzyczasie ktoś zmienił te same miejsca.` +
					(files.length ? `\nPliki z konfliktem:\n${files.map((f) => `- ${f}`).join('\n')}` : `\n${tail(applied.stderr)}`) +
					'\nNajprościej nadać `automation:ready` jeszcze raz – nowy bieg zacznie od aktualnego `main`.'
			);
		}
	}
	if (applied.code !== 0) throw new Error(`git apply → kod ${applied.code}: ${tail(applied.stderr)}`);
	const ns = (await must('git', ['-C', dir, 'diff', '--cached', '--name-status', '-M', mainSha], opts)).stdout;
	if (ns !== testedNs) throw new Error(`Zestaw zmian w checkoutcie publikacji różni się od przetestowanego – przerywam.${moved ? ` (main przesunął się z ${base.slice(0, 7)} na ${mainSha.slice(0, 7)})` : ''}`);
	return { pubBase: mainSha, moved };
}

/** Pliki wskazane przez `git apply` w komunikatach o niepowodzeniu (bez powtórzeń). */
export function conflictFilesFrom(stderr) {
	const re = [/^error: patch failed: (.+?):\d+$/gm, /^Applied patch to '(.+)' with conflicts\.$/gm, /^error: (.+?): (?:already exists|does not exist) in (?:index|working directory)$/gm];
	return [...new Set(re.flatMap((r) => [...String(stderr).matchAll(r)].map((m) => m[1])))];
}

const tail = (s, lines = 8) => String(s).trim().split('\n').slice(-lines).join('\n');

/** Czytelny powód odrzuconego pusha (ostatnie linie stderr gita; sekrety już zamaskowane przez run()). */
export function pushFailureReason(stderr, branch, logFile) {
	const text = String(stderr ?? '');
	const wf = text.match(/refusing to allow a GitHub App to create or update workflow `([^`]+)`/);
	if (wf) {
		return (
			`GitHub odrzucił push gałęzi ${branch}: gałąź różni się od aktualnego \`main\` plikiem workflow \`${wf[1]}\`, ` +
			'a bot nie ma (i nie powinien mieć) uprawnienia `workflows`. Zwykle znaczy to, że w trakcie biegu ktoś zmienił CI na `main`. ' +
			`Nadaj zgłoszeniu \`automation:ready\` jeszcze raz – nowy bieg zacznie od aktualnego \`main\`.\n\n\`\`\`\n${tail(text)}\n\`\`\`\nLog: ${logFile}`
		);
	}
	return `Push gałęzi ${branch} odrzucony:\n\n\`\`\`\n${tail(text) || '(brak komunikatu gita)'}\n\`\`\`\nLog: ${logFile}`;
}

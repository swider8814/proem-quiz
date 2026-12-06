#!/usr/bin/env node
// Supervisor: bierze JEDNO zatwierdzone zgłoszenie (etykieta automation:ready nadana przez właściciela),
// uruchamia kodera Claude w świeżym checkoutcie bez tokenów, testuje wynik i publikuje PR.
//
//   node infra/autonomy/supervisor/run-once.mjs [--issue N]          # tylko odczyt: co by zrobił
//   node infra/autonomy/supervisor/run-once.mjs [--issue N] --apply  # wykonanie
//
// Uruchamiaj z ZAUFANEGO checkoutu `main` (cfg.trustedCheckout), nie z gałęzi roboczej.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, readEnvFile, State, acquireLock, isPaused } from '../lib/config.mjs';
import { GitHub } from '../lib/github.mjs';
import { run, must, cleanEnv } from '../lib/sh.mjs';
import { classifyChanges, parseNameStatus, parseModeChanges } from '../lib/policy.mjs';
import { cleanup, freeBytes, removeSandboxDir, trimPrivateRun, GB } from '../lib/disk.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply');
const ONLY = argv.includes('--issue') ? Number(argv[argv.indexOf('--issue') + 1]) : null;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function main() {
	const cfg = loadConfig();
	cfg.allowedLabelers ??= [cfg.repo.split('/')[0]];
	const state = new State(cfg.stateDir);
	const release = acquireLock(cfg.stateDir, 'supervisor');
	if (!release) return log('Inny bieg supervisora trwa – kończę.');
	try {
		await once(cfg, state);
	} finally {
		release();
	}
}

async function once(cfg, state) {
	const gh = new GitHub(cfg);
	const L = cfg.labels;
	log(`Tryb: ${APPLY ? 'WYKONANIE (--apply)' : 'tylko odczyt'}${ONLY ? `, zgłoszenie #${ONLY}` : ''}`);

	if (isPaused(cfg, 'supervisor')) return log('SUPERVISOR_PAUSE – nie przydzielam nowych zadań.');
	if (state.monthCost() >= cfg.budgets.pauseAt) {
		return log(`Budżet: ${state.monthCost()} USD w tym miesiącu ≥ próg ${cfg.budgets.pauseAt} – pauza.`);
	}

	// Sprzątanie i miejsce na dysku – pełny dysk psuł testy (diskFull / ENOSPC w npm ci).
	if (APPLY) {
		const n = await cleanup(cfg);
		if (n) log(`Sprzątanie: usunięto ${n} katalog(ów) po wcześniejszych biegach.`);
	}
	const free = freeBytes(existsSync(cfg.sandboxRoot) ? cfg.sandboxRoot : '/');
	if (free < cfg.cleanup.minFreeGb * GB) {
		return log(`Za mało miejsca na dysku: ${(free / GB).toFixed(1)} GB < ${cfg.cleanup.minFreeGb} GB – nie biorę zadań (df -h).`);
	}

	// Przerwane biegi: etykieta „running” bez żywej blokady (trzymamy ją my) = przerwana dzierżawa.
	const running = await gh.all(gh.r(`/issues?state=open&labels=${encodeURIComponent(L.running)}`));
	for (const it of running.filter((i) => !i.pull_request)) {
		log(`#${it.number}: przerwana dzierżawa (etykieta ${L.running} bez trwającego biegu).`);
		if (APPLY) await toHuman(gh, state, cfg, it.number, 'Poprzedni bieg został przerwany (restart lub awaria). Sprawdź stan i nadaj ponownie `automation:ready`.');
	}

	const role = cfg.roles.code;
	const q = `/issues?state=open&sort=created&direction=asc&labels=${encodeURIComponent(`${L.ready},${role.label}`)}`;
	let issues = (await gh.all(gh.r(q))).filter((i) => !i.pull_request);
	if (ONLY) issues = issues.filter((i) => i.number === ONLY);

	for (const it of issues) {
		const names = it.labels.map((l) => l.name);
		if (names.includes(L.needsHuman) || names.includes(L.running)) continue;
		const why = await disqualify(gh, cfg, state, it);
		if (why) {
			log(`#${it.number} pominięte: ${why}`);
			continue;
		}
		log(`#${it.number} kwalifikuje się: „${it.title}” (etykieta ${L.ready} od ${cfg.allowedLabelers.join('/')}, rola code).`);
		if (!APPLY) return log('Tryb tylko do odczytu – nic nie zmieniam. Dodaj --apply, żeby wykonać.');
		return work(cfg, state, gh, it);
	}
	log(ONLY ? `#${ONLY} nie kwalifikuje się albo nie istnieje.` : 'Brak zgłoszeń do wzięcia.');
}

async function disqualify(gh, cfg, state, it) {
	const events = await gh.all(gh.r(`/issues/${it.number}/events`));
	const lab = events.filter((e) => e.event === 'labeled' && e.label?.name === cfg.labels.ready).at(-1);
	if (!lab || !cfg.allowedLabelers.includes(lab.actor?.login)) {
		return `etykietę ${cfg.labels.ready} nadał ${lab?.actor?.login ?? 'nieznany'}, a nie właściciel`;
	}
	if ((state.data.attempts[it.number] ?? 0) >= cfg.maxAutoAttempts) return `wyczerpane próby (${cfg.maxAutoAttempts})`;
	const owner = cfg.repo.split('/')[0];
	const prs = await gh.api('GET', gh.r(`/pulls?state=open&head=${owner}:${cfg.branchPrefix}${it.number}`));
	if (prs.length) return `ma już otwarty PR #${prs[0].number} (obsługuje go Opiekun PR)`;
	return null;
}

async function toHuman(gh, state, cfg, issue, reason) {
	await gh.removeLabel(issue, cfg.labels.running);
	await gh.removeLabel(issue, cfg.labels.ready);
	await gh.addLabels(issue, [cfg.labels.needsHuman]);
	if (state.once(`issue:${issue}:human:${reason.slice(0, 60)}`)) {
		await gh.comment(issue, `🛑 Automat zatrzymał się i oddaje zgłoszenie człowiekowi.\n\n${reason}`);
	}
}

export const isUiRun = (t) => t.join(' ') === 'npm run test:ui';

/**
 * Nieudane pliki UI – tylko z końcowego podsumowania tests/run-ui.mjs („NIEUDANE: a, b”).
 * Brak podsumowania (zestaw przerwany: limit czasu, sygnał, zawieszony test) = [] → bez powtórki,
 * wynik zostaje błędem. Lista musi zgadzać się z liniami „━━ plik: BŁĄD”.
 */
export function failedUiFiles(stdout) {
	const text = String(stdout);
	const summary = text.match(/^NIEUDANE: (.+)$/m);
	if (!summary) return [];
	const listed = summary[1].split(',').map((f) => f.trim()).filter(Boolean);
	const marked = [...text.matchAll(/^━━ (\S+\.e2e\.mjs): BŁĄD/gm)].map((m) => m[1]);
	const same = listed.length === marked.length && listed.every((f) => marked.includes(f));
	return same && listed.every((f) => /^[\w.-]+\.e2e\.mjs$/.test(f)) ? listed : [];
}

function fill(tpl, vars) {
	return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

async function work(cfg, state, gh, it) {
	const N = it.number;
	const stamp = new Date().toISOString().replace(/[:.]/g, '-');
	// Prywatny katalog workera (raport, logi, publikacja) i osobny katalog piaskownicy (kod, Claude, testy).
	const runDir = join(cfg.workRoot, `issue-${N}-${stamp}`);
	const boxDir = join(cfg.sandboxRoot, `issue-${N}-${stamp}`);
	const dirs = { work: join(boxDir, 'work'), home: join(boxDir, 'home'), testHome: join(boxDir, 'test-home'), tmp: join(boxDir, 'tmp'), pub: join(runDir, 'publish'), privHome: join(runDir, 'home') };
	mkdirSync(dirs.privHome, { recursive: true, mode: 0o700 });
	const box = cfg.sandboxUser;
	if (!box && !cfg.allowNoSandbox) throw new Error('Brak sandboxUser w konfiguracji – odmawiam uruchomienia kodu kodera jako worker.');
	const logFile = join(runDir, 'run.log');
	const report = { issue: N, title: it.title, startedAt: new Date().toISOString(), runDir, steps: [] };
	const step = (name, data) => {
		report.steps.push({ name, at: new Date().toISOString(), ...data });
		writeFileSync(join(runDir, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
		log(`• ${name}`, data ? JSON.stringify(data) : '');
	};

	state.update((d) => {
		d.attempts[N] = (d.attempts[N] ?? 0) + 1;
		d.leases[N] = { runDir, pid: process.pid, at: report.startedAt };
	});
	await gh.addLabels(N, [cfg.labels.running]);
	await gh.removeLabel(N, cfg.labels.ready);

	try {
		// 1. Bazowe SHA i świeży checkout (repo publiczne – bez tokenu).
		const base = (await gh.api('GET', gh.r(`/commits/${cfg.baseBranch}`))).sha;
		report.baseSha = base;
		const url = `https://github.com/${cfg.repo}.git`;
		const gitEnv = cleanEnv(dirs.home, { TMPDIR: dirs.tmp });
		const sb = { env: gitEnv, asUser: box };
		await must('mkdir', ['-p', '-m', '0750', dirs.work, dirs.home, dirs.testHome, dirs.tmp], sb);
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '50', url, dirs.work], { ...sb, log: logFile });
		await must('git', ['-C', dirs.work, 'checkout', '--quiet', '--detach', base], { ...sb, log: logFile });
		step('checkout', { base });

		// 2. Koder Claude: tylko narzędzia plikowe, klucz API jako jedyny sekret w środowisku.
		const tpl = readFileSync(join(here, '../prompts/coder.md'), 'utf8');
		const task = fill(tpl, {
			BASE_SHA: base,
			ISSUE: String(N),
			TITLE: it.title.replace(/===/g, '= = ='),
			BODY: (it.body ?? '').replace(/===/g, '= = =').slice(0, 20000)
		});
		writeFileSync(join(runDir, 'task.md'), task, { mode: 0o600 });
		const apiKey = readEnvFile(cfg.anthropicEnvPath).ANTHROPIC_API_KEY;
		if (!apiKey) throw new Error(`Brak ANTHROPIC_API_KEY w ${cfg.anthropicEnvPath}`);
		const args = [...cfg.claude.args];
		const help = await run(cfg.claude.bin, ['--help'], { env: cleanEnv(dirs.privHome) });
		if (help.stdout.includes('--max-budget-usd')) args.push('--max-budget-usd', String(cfg.budgets.perRun));
		const c = await run(cfg.claude.bin, args, {
			cwd: dirs.work,
			env: cleanEnv(dirs.home, { ANTHROPIC_API_KEY: apiKey, TMPDIR: dirs.tmp }),
			asUser: box,
			input: task,
			timeoutMs: cfg.claude.timeoutMinutes * 60_000,
			log: join(runDir, 'claude.log'),
			secretValues: [apiKey]
		});
		let result = {};
		try {
			result = JSON.parse(c.stdout);
		} catch {}
		const cost = Number(result.total_cost_usd ?? result.cost_usd ?? 0);
		state.addCost(cost);
		report.costUsd = cost;
		step('claude', { code: c.code, costUsd: cost, turns: result.num_turns, isError: !!result.is_error, seconds: Math.round(c.ms / 1000) });
		if (c.code !== 0 || result.is_error) throw new Error(`Claude zakończył się błędem (kod ${c.code}). Log: ${join(runDir, 'claude.log')}`);
		const handoff = String(result.result ?? '').slice(0, 6000);
		writeFileSync(join(runDir, 'handoff.md'), handoff, { mode: 0o600 });

		// 3. Rzeczywisty diff (z nowymi plikami, zmianą nazw i trybu).
		await must('git', ['-C', dirs.work, 'add', '-A'], sb);
		const ns = (await must('git', ['-C', dirs.work, 'diff', '--cached', '--name-status', '-M', base], sb)).stdout;
		const summary = (await must('git', ['-C', dirs.work, 'diff', '--cached', '--summary', base], sb)).stdout;
		const changes = parseNameStatus(ns);
		const verdict = classifyChanges(changes, cfg, { modeChanges: parseModeChanges(summary) });
		step('diff', { files: changes.map((x) => x.path), autoMerge: verdict.autoMerge, reasons: verdict.reasons });
		if (!changes.length) throw new Error(`Koder nie wprowadził zmian. Jego podsumowanie:\n\n${handoff}`);
		const ws = await run('git', ['-C', dirs.work, 'diff', '--cached', '--check', base], sb);
		if (ws.code !== 0) throw new Error(`git diff --check zgłasza błędy białych znaków:\n${ws.stdout.slice(0, 1500)}`);
		const patch = (await must('git', ['-C', dirs.work, 'diff', '--cached', '--binary', base], sb)).stdout;
		writeFileSync(join(runDir, 'change.patch'), patch, { mode: 0o600 });

		// 4. Testy na tym samym drzewie – bez tokenów i bez klucza API.
		const testEnv = cleanEnv(dirs.testHome, {
			TMPDIR: dirs.tmp,
			npm_config_cache: cfg.npmCache,
			...(cfg.chromePath ? { CHROME_PATH: cfg.chromePath } : {})
		});
		const results = [];
		for (const t of cfg.tests) {
			const opts = { cwd: dirs.work, env: testEnv, asUser: box, log: join(runDir, 'tests.log'), timeoutMs: 40 * 60_000 };
			let r = await run(t[0], t.slice(1), opts);
			const entry = { cmd: t.join(' '), code: r.code, seconds: Math.round(r.ms / 1000) };
			// Testy UI bywają niestabilne pod obciążeniem VM: każdy nieudany plik powtarzamy RAZ, osobno.
			// Przejście za drugim razem = „niestabilny” (jawnie w raporcie i opisie PR-a), nie ukryty sukces.
			const failedUi = isUiRun(t) && r.code !== 0 ? failedUiFiles(r.stdout) : [];
			if (failedUi.length) {
				const retried = [];
				for (const f of failedUi) {
					const rr = await run('npm', ['run', 'test:ui', '--', f], opts);
					retried.push({ file: f, code: rr.code });
				}
				entry.retried = retried;
				if (retried.every((x) => x.code === 0)) {
					entry.code = 0;
					entry.flaky = failedUi;
					r = { ...r, code: 0 };
				}
			}
			results.push(entry);
			if (r.code !== 0) {
				step('tests', { results });
				const tail = (r.stdout + r.stderr).split('\n').filter((l) => /✘|Error|error/.test(l)).slice(-15).join('\n');
				throw new Error(`Testy nie przeszły: \`${t.join(' ')}\` (kod ${r.code}).\n\n\`\`\`\n${tail}\n\`\`\``);
			}
		}
		step('tests', { results });

		// 5. Publikacja z osobnego checkoutu – jedyne miejsce z tokenem (przez env, nie argumenty).
		const bot = await gh.botLogin();
		const botUser = await gh.api('GET', `/users/${encodeURIComponent(bot)}`);
		const authEnv = cleanEnv(dirs.privHome, {
			GIT_CONFIG_COUNT: '1',
			GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
			GIT_CONFIG_VALUE_0: await gh.gitAuthHeader(),
			GIT_AUTHOR_NAME: bot,
			GIT_AUTHOR_EMAIL: `${botUser.id}+${bot}@users.noreply.github.com`,
			GIT_COMMITTER_NAME: bot,
			GIT_COMMITTER_EMAIL: `${botUser.id}+${bot}@users.noreply.github.com`
		});
		const secret = [gh.token];
		const branch = `${cfg.branchPrefix}${N}`;
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '50', url, dirs.pub], { env: authEnv, log: logFile, secretValues: secret });
		await must('git', ['-C', dirs.pub, 'checkout', '--quiet', '-b', branch, base], { env: authEnv, log: logFile });
		await must('git', ['-C', dirs.pub, 'apply', '--index', '--whitespace=nowarn', '-'], { env: authEnv, input: patch, log: logFile });
		const pubNs = (await must('git', ['-C', dirs.pub, 'diff', '--cached', '--name-status', '-M', base], { env: authEnv })).stdout;
		if (pubNs !== ns) throw new Error('Zestaw zmian w checkoutcie publikacji różni się od przetestowanego – przerywam.');
		await must('git', ['-C', dirs.pub, 'commit', '--quiet', '-m', `${it.title} (#${N})`, '-m', `Automatyzacja: zgłoszenie #${N}, baza ${base.slice(0, 7)}.`], { env: authEnv, log: logFile });
		const head = (await must('git', ['-C', dirs.pub, 'rev-parse', 'HEAD'], { env: authEnv })).stdout.trim();
		const push = await run('git', ['-C', dirs.pub, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], { env: authEnv, log: logFile, secretValues: secret });
		if (push.code !== 0) throw new Error(`Push gałęzi ${branch} nie powiódł się (może już istnieje?). Log: ${logFile}`);
		step('push', { branch, head });

		const body = [
			`Closes #${N}`,
			'',
			'## Podsumowanie kodera',
			handoff || '_(brak)_',
			'',
			'## Automatyzacja',
			`- Baza: \`${base.slice(0, 7)}\`, commit: \`${head.slice(0, 7)}\``,
			`- Testy lokalne: ${results.map((r) => `\`${r.cmd}\` ✓`).join(', ')}`,
			...results.filter((r) => r.flaky).map((r) => `- ⚠️ Niestabilne (przeszły dopiero przy powtórce): ${r.flaky.map((f) => `\`${f}\``).join(', ')}`),
			`- Koszt Claude: ${cost.toFixed(2)} USD`,
			`- Auto-merge: ${verdict.autoMerge ? 'dozwolony przez politykę' : `**wymaga człowieka** – ${verdict.reasons.join('; ')}`}`
		].join('\n');
		const pr = await gh.api('POST', gh.r('/pulls'), { title: `${it.title} (#${N})`, head: branch, base: cfg.baseBranch, body });
		step('pr', { number: pr.number, url: pr.html_url });

		// 6. Prośba o review Codexa – zaufana kopia skryptu, tylko numer PR jako argument.
		const reviewUrl = await requestCodexReview(cfg, state, gh, pr.number, pr.head.sha, dirs.privHome);
		step('codex-request', { url: reviewUrl });

		state.update((d) => {
			d.published[N] = { pr: pr.number, branch, head, base, costUsd: cost, at: new Date().toISOString() };
			delete d.leases[N];
		});
		await gh.removeLabel(N, cfg.labels.running);
		await gh.comment(N, `🤖 PR gotowy: #${pr.number}. Testy lokalne przeszły, poproszono Codexa o review. Dalej prowadzi go Opiekun PR.`);
		report.finishedAt = new Date().toISOString();
		step('done', { pr: pr.number });
	} catch (e) {
		step('error', { message: String(e.message ?? e).slice(0, 2000) });
		state.update((d) => {
			delete d.leases[N];
		});
		await toHuman(gh, state, cfg, N, `${String(e.message ?? e).slice(0, 3000)}\n\nLogi biegu na workerze: \`${runDir}\``);
		process.exitCode = 1;
	} finally {
		// Piaskownica (checkout, node_modules, build) zawsze do usunięcia; logi i raport zostają w runDir.
		await removeSandboxDir(cfg, boxDir).catch(() => {});
		trimPrivateRun(runDir);
	}
}

/** Idempotentnie: klucz = PR + head SHA zapisany w stanie (jedna prośba na SHA). */
export async function requestCodexReview(cfg, state, gh, pr, sha, home, { force = false } = {}) {
	const key = `${pr}:${sha}`;
	if (!force && state.data.reviewRequests[key]) return state.data.reviewRequests[key].url;
	// Brak wpisu w stanie = nowa prośba. Daty commitów nie wiążą komentarza z SHA
	// (commit mógł powstać przed prośbą o poprzedni head), więc niczego nie „odzyskujemy” z historii.
	const script = join(cfg.trustedCheckout, 'scripts/codex-review.sh');
	if (!existsSync(script)) throw new Error(`Brak zaufanego skryptu ${script}`);
	// Token właściciela (Codex obsługuje tylko konta połączone z Codexem); bez niego – token aplikacji,
	// na który Codex odpowie prośbą o konto, a Opiekun odda PR człowiekowi.
	let token = null;
	try {
		token = readEnvFile(cfg.codexRequesterEnvPath).CODEX_REQUEST_TOKEN || null;
	} catch {}
	token ??= await gh.installationToken();
	const r = await run('bash', [script, String(pr)], {
		env: cleanEnv(home, { GH_TOKEN: token }),
		secretValues: [token, gh.token]
	});
	if (r.code !== 0) throw new Error(`codex-review.sh → kod ${r.code}: ${r.stderr.slice(-300)}`);
	const url = r.stdout.trim();
	state.update((d) => {
		d.reviewRequests[key] = { url, at: new Date().toISOString() };
	});
	return url;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main().catch((e) => {
		console.error(e.message ?? e);
		process.exit(1);
	});
}

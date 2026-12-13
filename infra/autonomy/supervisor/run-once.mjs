#!/usr/bin/env node
// Supervisor: bierze JEDNO zatwierdzone zgłoszenie (etykieta automation:ready nadana przez właściciela),
// uruchamia kodera Claude w świeżym checkoutcie bez tokenów, testuje wynik i publikuje PR.
//
//   node infra/autonomy/supervisor/run-once.mjs [--issue N]          # tylko odczyt: co by zrobił
//   node infra/autonomy/supervisor/run-once.mjs [--issue N] --apply  # wykonanie
//   node infra/autonomy/supervisor/run-once.mjs --reset-attempts N   # wyzeruj licznik prób zgłoszenia N
//
// Uruchamiaj z ZAUFANEGO checkoutu `main` (cfg.trustedCheckout), nie z gałęzi roboczej.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { loadConfig, readEnvFile, State, acquireLock, isPaused, watchdog } from '../lib/config.mjs';
import { GitHub } from '../lib/github.mjs';
import { run, must, cleanEnv } from '../lib/sh.mjs';
import { classifyChanges, parseNameStatus, parseModeChanges } from '../lib/policy.mjs';
import { cleanup, freeBytes, removeSandboxDir, trimPrivateRun, GB } from '../lib/disk.mjs';
import { prepareBranch, pushFailureReason, PublishConflict } from '../lib/publish.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply');
const ONLY = argv.includes('--issue') ? Number(argv[argv.indexOf('--issue') + 1]) : null;
const RESET = argv.includes('--reset-attempts') ? Number(argv[argv.indexOf('--reset-attempts') + 1]) : null;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function main() {
	const cfg = loadConfig();
	cfg.allowedLabelers ??= [cfg.repo.split('/')[0]];
	const state = new State(cfg.stateDir);
	if (argv.includes('--reset-attempts')) {
		if (!Number.isInteger(RESET) || RESET <= 0) throw new Error('Użycie: --reset-attempts <numer zgłoszenia>');
		const before = state.resetAttempts(RESET);
		return log(`#${RESET}: licznik prób ${before} → 0. Nadaj \`${cfg.labels.ready}\`, jeśli zgłoszenie nie ma tej etykiety.`);
	}
	// Bezpiecznik: zawieszony bieg nie może trzymać blokady w nieskończoność.
	watchdog(240, log);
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

	// Najpierw poprawki istniejących PR-ów (zlecone przez Opiekuna) – najstarsza pierwsza.
	const jobs = Object.entries(state.data.fixQueue).sort((a, b) => Date.parse(a[1].at) - Date.parse(b[1].at));
	if (jobs.length && !ONLY) {
		const [pr, job] = jobs[0];
		// Dzierżawa bez trwającego biegu (blokadę supervisora trzymamy my) = poprawka przerwana restartem lub awarią.
		// Nie ponawiamy jej po cichu – inaczej każdy restart uruchamiałby płatnego kodera poza limitem rund (review Codexa).
		if (state.data.leases[`pr-${pr}`]) {
			log(`PR #${pr}: przerwana poprawka „${job.kind}” – oddaję człowiekowi.`);
			if (!APPLY) return;
			state.update((d) => {
				delete d.fixQueue[pr];
				delete d.leases[`pr-${pr}`];
				d.fixLog.push({ pr: Number(pr), kind: job.kind, ok: false, note: 'przerwana (restart lub awaria)', at: new Date().toISOString() });
			});
			await gh.addLabels(Number(pr), [cfg.labels.needsHuman]);
			if (state.once(`pr:${pr}:${job.sha}:fix-interrupted`)) await gh.comment(Number(pr), `🛑 Automatyczna poprawka „${job.kind}” została przerwana (restart lub awaria workera). Sprawdź PR; żeby automat spróbował ponownie, zdejmij etykietę \`${cfg.labels.needsHuman}\`.`);
			return;
		}
		log(`Poprawka PR #${pr}: „${job.kind}” dla ${job.sha.slice(0, 7)} (runda ${job.round ?? 1}).`);
		if (!APPLY) return log('Tryb tylko do odczytu – nic nie zmieniam.');
		return fixPr(cfg, state, gh, Number(pr), job);
	}

	// Mniej konfliktów: nowe zgłoszenie dopiero, gdy otwartych PR-ów automatu jest mniej niż maxOpenPrs.
	const openPrs = (await gh.all(gh.r('/pulls?state=open'))).filter((p) => p.head.ref.startsWith(cfg.branchPrefix) && p.head.repo?.full_name === cfg.repo);
	if (!ONLY && openPrs.length >= cfg.maxOpenPrs) {
		return log(`Otwartych PR-ów automatu: ${openPrs.length} (limit ${cfg.maxOpenPrs}) – czekam z nowym zgłoszeniem.`);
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
			// Wcześniej zgłoszenie z wyczerpanymi próbami wisiało po cichu z etykietą ready (Supervisor pomijał je co 3 min).
			if (APPLY && why === exhaustedReason(cfg)) await exhaustedToHuman(gh, state, cfg, it.number);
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
	if ((state.data.attempts[it.number] ?? 0) >= cfg.maxAutoAttempts) return exhaustedReason(cfg);
	const owner = cfg.repo.split('/')[0];
	const prs = await gh.api('GET', gh.r(`/pulls?state=open&head=${owner}:${cfg.branchPrefix}${it.number}`));
	if (prs.length) return `ma już otwarty PR #${prs[0].number} (obsługuje go Opiekun PR)`;
	return null;
}

export const exhaustedReason = (cfg) => `wyczerpane próby (${cfg.maxAutoAttempts})`;

/** Zgłoszenie z etykietą ready, ale bez prób: raz do człowieka, z poleceniem wyzerowania licznika. */
async function exhaustedToHuman(gh, state, cfg, issue) {
	await toHuman(
		gh,
		state,
		cfg,
		issue,
		`Zgłoszenie ma etykietę \`${cfg.labels.ready}\`, ale wykorzystało już ${cfg.maxAutoAttempts} próby automatu, więc Supervisor go nie weźmie.\n\n` +
			'Jeśli ma spróbować jeszcze raz, na workerze (jako `worker`):\n\n' +
			`\`\`\`\ncd ~/trusted && node infra/autonomy/supervisor/run-once.mjs --reset-attempts ${issue}\n\`\`\`\n\n` +
			`potem zdejmij \`${cfg.labels.needsHuman}\` i nadaj \`${cfg.labels.ready}\`.`
	);
}

/**
 * Klucz komentarza „oddaję człowiekowi”: jeden na próbę i powód. Wcześniej kluczem było 60 pierwszych znaków powodu,
 * więc po ponownym nadaniu `automation:ready` ta sama porażka (np. „git apply … → kod 1”) nie dostawała już komentarza
 * i zgłoszenie po cichu wracało do człowieka. W obrębie jednej próby powtórne wywołanie nadal nie duplikuje komentarza.
 */
export const humanNoticeKey = (issue, attempt, reason) =>
	`issue:${issue}:try:${attempt ?? 0}:human:${createHash('sha256').update(String(reason)).digest('hex').slice(0, 16)}`;

async function toHuman(gh, state, cfg, issue, reason) {
	await gh.removeLabel(issue, cfg.labels.running);
	await gh.removeLabel(issue, cfg.labels.ready);
	await gh.addLabels(issue, [cfg.labels.needsHuman]);
	if (state.once(humanNoticeKey(issue, state.data.attempts[issue], reason))) {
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

/** Błąd testów z fragmentem logu (dla kodera przy ponownej próbie i dla człowieka w komentarzu). */
class TestFailure extends Error {
	constructor(cmd, code, tail) {
		super(`Testy nie przeszły: \`${cmd}\` (kod ${code}).\n\n\`\`\`\n${tail}\n\`\`\``);
		this.tail = tail;
	}
}

/**
 * Najważniejsze linie z wyjścia testów: błędy, „waiting for …” z Playwrighta i miejsce w pliku testu
 * (żeby z komentarza było widać, na jaki element czekał test – bez logowania na workera).
 */
export function failureTail(out, max = 25) {
	const lines = String(out).split('\n');
	const keep = lines.filter((l) => /✘|Error|error|waiting for|^\s+at .*\.(?:e2e\.)?m?[jt]s:\d+|BŁĄD|NIEUDANE/.test(l));
	return keep.slice(-max).join('\n').slice(0, 4000);
}

/** Piaskownica i katalog prywatny dla jednego biegu (zgłoszenie albo poprawka PR-a). */
function prepareRun(cfg, label) {
	const stamp = new Date().toISOString().replace(/[:.]/g, '-');
	const runDir = join(cfg.workRoot, `${label}-${stamp}`);
	const boxDir = join(cfg.sandboxRoot, `${label}-${stamp}`);
	const dirs = { work: join(boxDir, 'work'), home: join(boxDir, 'home'), testHome: join(boxDir, 'test-home'), tmp: join(boxDir, 'tmp'), pub: join(runDir, 'publish'), privHome: join(runDir, 'home') };
	mkdirSync(dirs.privHome, { recursive: true, mode: 0o700 });
	const box = cfg.sandboxUser;
	if (!box && !cfg.allowNoSandbox) throw new Error('Brak sandboxUser w konfiguracji – odmawiam uruchomienia kodu kodera jako worker.');
	const logFile = join(runDir, 'run.log');
	const report = { label, startedAt: new Date().toISOString(), runDir, steps: [] };
	const step = (name, data) => {
		report.steps.push({ name, at: new Date().toISOString(), ...data });
		writeFileSync(join(runDir, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
		log(`• ${name}`, data ? JSON.stringify(data) : '');
	};
	const gitEnv = cleanEnv(dirs.home, { TMPDIR: dirs.tmp });
	return { runDir, boxDir, dirs, box, logFile, report, step, sb: { env: gitEnv, asUser: box } };
}

/** Koder Claude w piaskownicy: tylko narzędzia plikowe, klucz API jako jedyny sekret. Zwraca podsumowanie. */
async function runCoder(cfg, state, R, task, name) {
	const { dirs, runDir, box, step } = R;
	writeFileSync(join(runDir, `${name}.md`), task, { mode: 0o600 });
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
		log: join(runDir, `${name}.log`),
		secretValues: [apiKey]
	});
	let result = {};
	try {
		result = JSON.parse(c.stdout);
	} catch {}
	const cost = Number(result.total_cost_usd ?? result.cost_usd ?? 0);
	state.addCost(cost);
	R.report.costUsd = (R.report.costUsd ?? 0) + cost;
	step(name, { code: c.code, costUsd: cost, turns: result.num_turns, isError: !!result.is_error, seconds: Math.round(c.ms / 1000) });
	if (c.code !== 0 || result.is_error) throw new Error(`Claude zakończył się błędem (kod ${c.code}). Log: ${join(runDir, `${name}.log`)}`);
	return String(result.result ?? '').slice(0, 6000);
}

/** Zestaw zmian względem `base` (z nowymi plikami, zmianą nazw i trybu) + łatka binarna. */
async function stageDiff(cfg, R, base, { whitespace = true, conflictFiles = [] } = {}) {
	const { dirs, sb, runDir, step } = R;
	await must('git', ['-C', dirs.work, 'add', '-A'], sb);
	const ns = (await must('git', ['-C', dirs.work, 'diff', '--cached', '--name-status', '-M', base], sb)).stdout;
	const summary = (await must('git', ['-C', dirs.work, 'diff', '--cached', '--summary', base], sb)).stdout;
	const changes = parseNameStatus(ns);
	const verdict = classifyChanges(changes, cfg, { modeChanges: parseModeChanges(summary) });
	step('diff', { files: changes.length, autoMerge: verdict.autoMerge, reasons: verdict.reasons.map((r) => r.slice(0, 300)) });
	if (changes.length && whitespace) {
		const ws = await run('git', ['-C', dirs.work, 'diff', '--cached', '--check', base], sb);
		if (ws.code !== 0) throw new Error(`git diff --check zgłasza błędy białych znaków lub znaczniki konfliktu:\n${ws.stdout.slice(0, 1500)}`);
	}
	// Po merge'u main różnica obejmuje też cudze zmiany z main (ich białe znaki nie są nasze) – sprawdzamy
	// tylko, czy w plikach z konfliktem nie zostały znaczniki <<<<<<< / >>>>>>>.
	if (conflictFiles.length) {
		const g = await run('git', ['-C', dirs.work, 'grep', '-n', '-I', '-E', '^(<{7}|>{7})( |$)', '--', ...conflictFiles], sb);
		if (g.code === 0) throw new Error(`W plikach zostały znaczniki konfliktu:\n${g.stdout.slice(0, 1500)}`);
	}
	const patch = changes.length ? (await must('git', ['-C', dirs.work, 'diff', '--cached', '--binary', base], sb)).stdout : '';
	writeFileSync(join(runDir, 'change.patch'), patch, { mode: 0o600 });
	return { ns, changes, verdict, patch };
}

/** Pełny zestaw testów na tym samym drzewie – bez tokenów i bez klucza API. Rzuca TestFailure. */
async function runTests(cfg, R) {
	const { dirs, runDir, box, step } = R;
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
			throw new TestFailure(t.join(' '), r.code, failureTail(r.stdout + '\n' + r.stderr));
		}
	}
	step('tests', { results });
	return results;
}

/** Testy, a po porażce – do maxTestFixes razy koder dostaje log błędu i poprawia; potem nowe testy. */
async function testWithFixes(cfg, state, R, base, staged, context, diffOpts = {}) {
	for (let attempt = 0; ; attempt++) {
		try {
			return { results: await runTests(cfg, R), staged };
		} catch (e) {
			if (!(e instanceof TestFailure) || attempt >= cfg.fixes.maxTestFixes) throw e;
			const task = fill(readFileSync(join(here, '../prompts/fixer.md'), 'utf8'), {
				BASE_SHA: base,
				KIND: 'testy',
				CONTEXT: context,
				INPUT: `Testy nie przeszły. Fragment logu:\n\n${e.tail.replace(/===/g, '= = =')}`
			});
			await runCoder(cfg, state, R, task, `coder-tests-${attempt + 1}`);
			staged = await stageDiff(cfg, R, base, diffOpts);
			if (!staged.changes.length) throw new Error('Po poprawce testów nie ma żadnych zmian względem bazy.');
		}
	}
}

/** Token i tożsamość bota do publikacji (jedyne miejsce z tokenem; przez env, nie argumenty). */
async function publishEnv(gh, R) {
	const bot = await gh.botLogin();
	const botUser = await gh.api('GET', `/users/${encodeURIComponent(bot)}`);
	const email = `${botUser.id}+${bot}@users.noreply.github.com`;
	const authEnv = cleanEnv(R.dirs.privHome, {
		GIT_CONFIG_COUNT: '1',
		GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
		GIT_CONFIG_VALUE_0: await gh.gitAuthHeader(),
		GIT_AUTHOR_NAME: bot,
		GIT_AUTHOR_EMAIL: email,
		GIT_COMMITTER_NAME: bot,
		GIT_COMMITTER_EMAIL: email
	});
	return { authEnv, secret: [gh.token] };
}

async function work(cfg, state, gh, it) {
	const N = it.number;
	const R = prepareRun(cfg, `issue-${N}`);
	const { runDir, boxDir, dirs, logFile, step, sb } = R;
	R.report.issue = N;
	R.report.title = it.title;

	state.update((d) => {
		d.attempts[N] = (d.attempts[N] ?? 0) + 1;
		d.leases[N] = { runDir, pid: process.pid, at: R.report.startedAt };
	});
	await gh.addLabels(N, [cfg.labels.running]);
	await gh.removeLabel(N, cfg.labels.ready);

	try {
		// 1. Bazowe SHA i świeży checkout (repo publiczne – bez tokenu).
		const base = (await gh.api('GET', gh.r(`/commits/${cfg.baseBranch}`))).sha;
		R.report.baseSha = base;
		const url = `https://github.com/${cfg.repo}.git`;
		await must('mkdir', ['-p', '-m', '0750', dirs.work, dirs.home, dirs.testHome, dirs.tmp], sb);
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '50', url, dirs.work], { ...sb, log: logFile });
		await must('git', ['-C', dirs.work, 'checkout', '--quiet', '--detach', base], { ...sb, log: logFile });
		step('checkout', { base });

		// 2. Koder Claude.
		const tpl = readFileSync(join(here, '../prompts/coder.md'), 'utf8');
		const task = fill(tpl, {
			BASE_SHA: base,
			ISSUE: String(N),
			TITLE: it.title.replace(/===/g, '= = ='),
			BODY: (it.body ?? '').replace(/===/g, '= = =').slice(0, 20000)
		});
		const handoff = await runCoder(cfg, state, R, task, 'claude');
		writeFileSync(join(runDir, 'handoff.md'), handoff, { mode: 0o600 });

		// 3. Diff i testy (po porażce testów koder ma jeszcze maxTestFixes prób – #142).
		let staged = await stageDiff(cfg, R, base);
		if (!staged.changes.length) throw new Error(`Koder nie wprowadził zmian. Jego podsumowanie:\n\n${handoff}`);
		const context = `Zgłoszenie #${N}: ${it.title}\n\n${(it.body ?? '').replace(/===/g, '= = =').slice(0, 8000)}`;
		const tested = await testWithFixes(cfg, state, R, base, staged, context);
		staged = tested.staged;
		const results = tested.results;
		const { ns, verdict, patch } = staged;

		// 4. Publikacja z osobnego checkoutu – gałąź na AKTUALNYM main, nie na bazie sprzed biegu (#192).
		const { authEnv, secret } = await publishEnv(gh, R);
		const branch = `${cfg.branchPrefix}${N}`;
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '50', '--branch', cfg.baseBranch, url, dirs.pub], { env: authEnv, log: logFile, secretValues: secret });
		const mainSha = (await must('git', ['-C', dirs.pub, 'rev-parse', 'HEAD'], { env: authEnv })).stdout.trim();
		const { pubBase, moved } = await prepareBranch({ dir: dirs.pub, branch, base, mainSha, patch, testedNs: ns, opts: { env: authEnv, log: logFile, secretValues: secret } });
		step('publish-base', { base, pubBase, moved });
		const baseNote = moved ? `testy na ${base.slice(0, 7)}, gałąź na ${pubBase.slice(0, 7)}` : `baza ${base.slice(0, 7)}`;
		await must('git', ['-C', dirs.pub, 'commit', '--quiet', '-m', `${it.title} (#${N})`, '-m', `Automatyzacja: zgłoszenie #${N}, ${baseNote}.`], { env: authEnv, log: logFile });
		const head = (await must('git', ['-C', dirs.pub, 'rev-parse', 'HEAD'], { env: authEnv })).stdout.trim();
		const push = await run('git', ['-C', dirs.pub, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], { env: authEnv, log: logFile, secretValues: secret });
		if (push.code !== 0) throw new Error(pushFailureReason(push.stderr, branch, logFile));
		step('push', { branch, head });

		const cost = R.report.costUsd ?? 0;
		const body = [
			`Closes #${N}`,
			'',
			'## Podsumowanie kodera',
			handoff || '_(brak)_',
			'',
			'## Automatyzacja',
			moved
				? `- Testowane na \`${base.slice(0, 7)}\`, opublikowane na aktualnym \`${cfg.baseBranch}\` \`${pubBase.slice(0, 7)}\` (main przesunął się w trakcie biegu – pełne CI na PR-ze sprawdza wersję po przeniesieniu), commit: \`${head.slice(0, 7)}\``
				: `- Baza: \`${base.slice(0, 7)}\`, commit: \`${head.slice(0, 7)}\``,
			`- Testy lokalne: ${results.map((r) => `\`${r.cmd}\` ✓`).join(', ')}`,
			...results.filter((r) => r.flaky).map((r) => `- ⚠️ Niestabilne (przeszły dopiero przy powtórce): ${r.flaky.map((f) => `\`${f}\``).join(', ')}`),
			...(R.report.steps.some((x) => x.name.startsWith('coder-tests-')) ? ['- 🔁 Pierwsza wersja nie przeszła testów – koder poprawił ją na podstawie logu.'] : []),
			`- Koszt Claude: ${cost.toFixed(2)} USD`,
			`- Auto-merge: ${verdict.autoMerge ? 'dozwolony przez politykę' : `**wymaga człowieka** – ${verdict.reasons.join('; ')}`}`
		].join('\n');
		const pr = await gh.api('POST', gh.r('/pulls'), { title: `${it.title} (#${N})`, head: branch, base: cfg.baseBranch, body });
		step('pr', { number: pr.number, url: pr.html_url });

		// 5. Prośba o review Codexa – zaufana kopia skryptu, tylko numer PR jako argument.
		const reviewUrl = await requestCodexReview(cfg, state, gh, pr.number, pr.head.sha, dirs.privHome);
		step('codex-request', { url: reviewUrl });

		state.update((d) => {
			d.published[N] = { pr: pr.number, branch, head, base, pubBase, costUsd: cost, at: new Date().toISOString() };
			delete d.leases[N];
		});
		await gh.removeLabel(N, cfg.labels.running);
		await gh.comment(N, `🤖 PR gotowy: #${pr.number}. Testy lokalne przeszły, poproszono Codexa o review. Dalej prowadzi go Opiekun PR.`);
		R.report.finishedAt = new Date().toISOString();
		step('done', { pr: pr.number });
	} catch (e) {
		step('error', { message: String(e.message ?? e).slice(0, 2000) });
		state.update((d) => {
			delete d.leases[N];
		});
		// Konflikt łatki z main, który przesunął się w trakcie biegu, to nie porażka zadania – próba wraca
		// (inaczej dwa takie konflikty blokowały zgłoszenie mimo poprawnego kodu, 13.12).
		const refunded = e instanceof PublishConflict;
		if (refunded) state.refundAttempt(N);
		const note = refunded ? '\n\nTa próba nie została policzona (konflikt z nowszym `main`, nie błąd zadania).' : '';
		await toHuman(gh, state, cfg, N, `${String(e.message ?? e).slice(0, 3000)}${note}\n\nLogi biegu na workerze: \`${runDir}\``);
		process.exitCode = 1;
	} finally {
		// Piaskownica (checkout, node_modules, build) zawsze do usunięcia; logi i raport zostają w runDir.
		await removeSandboxDir(cfg, boxDir).catch(() => {});
		trimPrivateRun(runDir);
	}
}

/** Etykieta, która blokuje automatyczną poprawkę PR-a (wstrzymany lub przejęty przez człowieka), albo null. */
export function fixBlockedBy(labelNames, labels) {
	return [labels.hold, labels.needsHuman].find((l) => labelNames.includes(l)) ?? null;
}

/** Treść dla kodera przy uwagach Codexa (dane modelu w wydzielonym bloku). */
export function findingsText(findings) {
	return findings.map((f, i) => `### Uwaga ${i + 1}${f.p1 ? ' (P1)' : ''}: ${f.path}${f.line ? `:${f.line}` : ''}\n${f.body.replace(/===/g, '= = =')}`).join('\n\n');
}

/**
 * Poprawka istniejącego PR-a automatu (zlecona przez Opiekuna w state.fixQueue):
 * - refresh: merge `main` do gałęzi PR-a (zwykły merge, bez force-push); konflikty rozwiązuje koder,
 * - codex: koder poprawia uwagi Codexa do tego SHA.
 * Potem pełne testy, nowy commit na tej samej gałęzi (fast-forward) i nowa prośba o review.
 */
async function fixPr(cfg, state, gh, N, job) {
	const R = prepareRun(cfg, `pr-${N}-${job.kind}`);
	const { runDir, boxDir, dirs, logFile, step, sb } = R;
	const done = (ok, note) =>
		state.update((d) => {
			delete d.fixQueue[N];
			delete d.leases[`pr-${N}`];
			d.fixLog.push({ pr: N, kind: job.kind, ok, note: note?.slice(0, 200), at: new Date().toISOString() });
		});
	state.update((d) => (d.leases[`pr-${N}`] = { runDir, pid: process.pid, at: R.report.startedAt }));
	try {
		const pr = await gh.api('GET', gh.r(`/pulls/${N}`));
		if (pr.state !== 'open') return done(false, 'PR zamknięty');
		// Wstrzymany albo przejęty przez człowieka po zleceniu poprawki – nie ruszamy gałęzi (review Codexa).
		const blocked = fixBlockedBy((pr.labels ?? []).map((l) => l.name), cfg.labels);
		if (blocked) return done(false, `PR ma etykietę ${blocked} – poprawka anulowana`);
		if (pr.head.sha !== job.sha) return done(false, `head zmienił się (${pr.head.sha.slice(0, 7)}) – Opiekun oceni PR od nowa`);
		const branch = pr.head.ref;
		const prHead = job.sha;
		const url = `https://github.com/${cfg.repo}.git`;
		await must('mkdir', ['-p', '-m', '0750', dirs.work, dirs.home, dirs.testHome, dirs.tmp], sb);
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '200', '--branch', branch, url, dirs.work], { ...sb, log: logFile });
		await must('git', ['-C', dirs.work, 'fetch', '--quiet', '--no-tags', '--depth', '200', 'origin', `+refs/heads/${cfg.baseBranch}:refs/remotes/origin/${cfg.baseBranch}`], { ...sb, log: logFile });
		const head = (await must('git', ['-C', dirs.work, 'rev-parse', 'HEAD'], sb)).stdout.trim();
		if (head !== prHead) throw new Error(`Gałąź ${branch} ma inny head (${head.slice(0, 7)}) niż oceniany przez Opiekuna.`);
		const mainSha = (await must('git', ['-C', dirs.work, 'rev-parse', `origin/${cfg.baseBranch}`], sb)).stdout.trim();
		step('checkout', { branch, prHead, mainSha });

		const issueNo = Number(branch.slice(cfg.branchPrefix.length)) || null;
		const context = `PR #${N}: ${pr.title}${issueNo ? ` (zgłoszenie #${issueNo})` : ''}\n\n${String(pr.body ?? '').replace(/===/g, '= = =').slice(0, 6000)}`;
		const fixer = readFileSync(join(here, '../prompts/fixer.md'), 'utf8');
		let parents = [prHead];
		let handoff = '';
		if (job.kind === 'refresh') {
			const m = await run('git', ['-C', dirs.work, '-c', 'user.name=proem-merge', '-c', 'user.email=merge@invalid', 'merge', '--no-commit', '--no-ff', `origin/${cfg.baseBranch}`], { ...sb, log: logFile });
			const conflicted = (await must('git', ['-C', dirs.work, 'diff', '--name-only', '--diff-filter=U'], sb)).stdout.split('\n').filter(Boolean);
			if (m.code !== 0 && !conflicted.length) throw new Error(`git merge ${cfg.baseBranch} nie powiódł się bez konfliktów do rozwiązania (np. brak wspólnej historii). Log: ${logFile}`);
			step('merge', { conflicted });
			R.conflicted = conflicted;
			if (conflicted.length) {
				handoff = await runCoder(cfg, state, R, fill(fixer, {
					BASE_SHA: mainSha,
					KIND: 'konflikt',
					CONTEXT: context,
					INPUT: `Do gałęzi PR-a scalono aktualny \`${cfg.baseBranch}\`. Konflikty (znaczniki <<<<<<< ======= >>>>>>>) są w plikach:\n${conflicted.map((f) => `- ${f}`).join('\n')}`
				}), 'coder-refresh');
			}
			parents = [prHead, mainSha];
		} else if (job.kind === 'codex') {
			handoff = await runCoder(cfg, state, R, fill(fixer, {
				BASE_SHA: prHead,
				KIND: 'uwagi Codexa',
				CONTEXT: context,
				INPUT: findingsText(job.findings ?? [])
			}), 'coder-codex');
		} else throw new Error(`Nieznany rodzaj poprawki: ${job.kind}`);

		const diffOpts = job.kind === 'refresh' ? { whitespace: false, conflictFiles: R.conflicted ?? [] } : {};
		let staged = await stageDiff(cfg, R, prHead, diffOpts);
		if (!staged.changes.length) {
			throw new Error(job.kind === 'codex'
				? `Koder nie wprowadził zmian – uznał uwagi za nietrafione albo niewykonalne. Jego uzasadnienie:\n\n${handoff}`
				: 'Po scaleniu main nie ma żadnych zmian względem PR-a.');
		}
		const tested = await testWithFixes(cfg, state, R, prHead, staged, context, diffOpts);
		staged = tested.staged;

		// Publikacja: drzewo przetestowane w piaskownicy jako nowy commit na gałęzi PR-a (rodzice: head PR-a
		// i – przy odświeżeniu – main). Push bez force: gdyby ktoś zmienił gałąź w międzyczasie, odrzuci go GitHub.
		const { authEnv, secret } = await publishEnv(gh, R);
		const env = { env: authEnv, log: logFile };
		await must('git', ['clone', '--quiet', '--no-tags', '--depth', '200', '--branch', branch, url, dirs.pub], { ...env, secretValues: secret });
		await must('git', ['-C', dirs.pub, 'fetch', '--quiet', '--no-tags', '--depth', '200', 'origin', `+refs/heads/${cfg.baseBranch}:refs/remotes/origin/${cfg.baseBranch}`], { ...env, secretValues: secret });
		const pubHead = (await must('git', ['-C', dirs.pub, 'rev-parse', 'HEAD'], { env: authEnv })).stdout.trim();
		if (pubHead !== prHead) throw new Error('Gałąź PR-a zmieniła się w trakcie poprawki – przerywam.');
		await must('git', ['-C', dirs.pub, 'apply', '--index', '--whitespace=nowarn', '-'], { ...env, input: staged.patch });
		const pubNs = (await must('git', ['-C', dirs.pub, 'diff', '--cached', '--name-status', '-M', prHead], { env: authEnv })).stdout;
		if (pubNs !== staged.ns) throw new Error('Zestaw zmian w checkoutcie publikacji różni się od przetestowanego – przerywam.');
		const tree = (await must('git', ['-C', dirs.pub, 'write-tree'], { env: authEnv })).stdout.trim();
		const msg = job.kind === 'refresh' ? `Merge ${cfg.baseBranch} do ${branch} (automat, #${N})` : `Poprawki do uwag Codexa (automat, #${N})`;
		const commit = (await must('git', ['-C', dirs.pub, 'commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', msg], { env: authEnv })).stdout.trim();
		const push = await run('git', ['-C', dirs.pub, 'push', '--quiet', 'origin', `${commit}:refs/heads/${branch}`], { ...env, secretValues: secret });
		if (push.code !== 0) throw new Error(pushFailureReason(push.stderr, branch, logFile));
		step('push', { branch, commit });

		const reviewUrl = await requestCodexReview(cfg, state, gh, N, commit, dirs.privHome);
		step('codex-request', { url: reviewUrl });
		const what = job.kind === 'refresh' ? `Scalono aktualny \`${cfg.baseBranch}\`${handoff ? ' i rozwiązano konflikty' : ''}` : 'Poprawiono uwagi Codexa';
		await gh.comment(N, `🔧 ${what} (\`${commit.slice(0, 7)}\`). Pełne testy przeszły, poproszono Codexa o nowe review.${handoff ? `\n\n<details><summary>Podsumowanie kodera</summary>\n\n${handoff}\n\n</details>` : ''}`);
		done(true);
		step('done', { commit });
	} catch (e) {
		const message = String(e.message ?? e).slice(0, 3000);
		step('error', { message: message.slice(0, 2000) });
		done(false, message.split('\n')[0]);
		await gh.addLabels(N, [cfg.labels.needsHuman]);
		if (state.once(`pr:${N}:${job.sha}:fix-failed-${job.kind}`)) {
			await gh.comment(N, `🛑 Automatyczna poprawka „${job.kind}” nie powiodła się – przejmij PR.\n\n${message}\n\nLogi biegu na workerze: \`${runDir}\``);
		}
		process.exitCode = 1;
	} finally {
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

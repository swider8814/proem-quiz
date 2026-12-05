#!/usr/bin/env node
// Opiekun PR: deterministycznie ocenia otwarte PR-y automatu na AKTUALNYM head SHA
// (wymagane checki, review Codexa dla tego SHA, polityka ścieżek, konflikty) i scala gotowe.
//
//   node infra/autonomy/keeper/run-once.mjs           # tylko odczyt: decyzja dla każdego PR-a
//   node infra/autonomy/keeper/run-once.mjs --apply   # prośby o review, etykiety, merge
import { fileURLToPath } from 'node:url';
import { loadConfig, State, acquireLock, isPaused } from '../lib/config.mjs';
import { GitHub } from '../lib/github.mjs';
import { classifyChanges, changesFromPullFiles, modeChangesFromTrees } from '../lib/policy.mjs';
import { requestCodexReview } from '../supervisor/run-once.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const APPLY = process.argv.includes('--apply');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Stan wymaganych checków dla SHA: ok | red | pending (+ szczegóły). */
export function checksVerdict(checkRuns, required) {
	const detail = {};
	for (const name of required) {
		const runs = checkRuns.filter((c) => c.name === name).sort((a, b) => Date.parse(b.started_at ?? 0) - Date.parse(a.started_at ?? 0));
		const r = runs[0];
		if (!r) detail[name] = 'brak';
		else if (r.status !== 'completed') detail[name] = 'w toku';
		else detail[name] = r.conclusion;
	}
	const vals = Object.values(detail);
	const verdict = vals.every((v) => v === 'success')
		? 'ok'
		: vals.some((v) => ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure'].includes(v))
			? 'red'
			: 'pending';
	return { verdict, detail };
}

/**
 * Plan ponowienia prośby o review (limit Codexa albo brak odpowiedzi).
 * retry: { count, firstAt } | undefined; zwraca { action: 'retry' | 'wait' | 'give-up', nextAt? }.
 * Kolejna prośba po retryMinutes[count] (ostatnia wartość powtarzana), aż minie retryForHours od pierwszej porażki.
 */
export function codexRetryPlan(retry, requestedAt, codex, now = Date.now()) {
	const count = retry?.count ?? 0;
	const firstAt = Date.parse(retry?.firstAt ?? new Date(now).toISOString());
	if (now - firstAt > codex.retryForHours * 3_600_000) return { action: 'give-up' };
	const delays = codex.retryMinutes;
	const delay = delays[Math.min(count, delays.length - 1)] * 60_000;
	const nextAt = Date.parse(requestedAt) + delay;
	return now >= nextAt ? { action: 'retry' } : { action: 'wait', nextAt };
}

/** Ustrukturyzowany stan z komentarza-podsumowania Codexa: <!-- codex-review-state:v1 {...} --> */
export function parseCodexState(body) {
	const m = String(body ?? '').match(/codex-review-state:v1\s+(\{.*?\})\s*-->/s);
	if (!m) return null;
	try {
		return JSON.parse(m[1]);
	} catch {
		return null;
	}
}

/**
 * Stan review Codexa dla `sha` po prośbie z chwili `requestedAt` (ISO): clean | findings | limit | pending.
 * 1) Komentarz-podsumowanie Codexa (edytowany w miejscu) z `commit_sha` = sprawdzany head – źródło główne.
 * 2) Zapasowo: uwagi w kodzie po prośbie = findings; tekst „bez uwag” po prośbie = clean.
 */
export function codexVerdict({ issueComments, reviews, reviewComments }, codex, requestedAt, sha) {
	const after = (d) => Date.parse(d) >= Date.parse(requestedAt);
	const mine = (u) => u?.login === codex.login;
	// Apostrof typograficzny (’) i zwykły (') traktujemy tak samo.
	const norm = (s) => String(s ?? '').replace(/[\u2018\u2019]/g, "'");
	const lower = (s) => s.toLowerCase();

	for (const c of issueComments.filter((c) => mine(c.user))) {
		const st = parseCodexState(c.body)?.code_review;
		if (!st || !sha || st.commit_sha !== sha) continue;
		if (st.has_any_findings === true || st.has_unresolved_findings === true) return 'findings';
		if (st.has_any_findings === false && !['running', 'queued', 'pending'].includes(st.status)) return 'clean';
		if (lower(norm(c.body)).includes(lower(codex.limitPattern))) return 'limit';
		return 'pending';
	}

	// Zapasowo: tylko review i uwagi jawnie przypięte do tego SHA (commit_id). Komentarze bez SHA
	// nie zatwierdzają niczego – co najwyżej sygnalizują limit użycia po naszej prośbie.
	if (issueComments.some((c) => mine(c.user) && after(c.updated_at ?? c.created_at) && lower(norm(c.body)).includes(lower(codex.limitPattern)))) {
		return 'limit';
	}
	if (
		codex.notConnectedPattern &&
		issueComments.some((c) => mine(c.user) && after(c.updated_at ?? c.created_at) && lower(norm(c.body)).includes(lower(codex.notConnectedPattern)))
	) {
		return 'not-connected';
	}
	if (!sha) return 'pending';
	const rv = reviews.filter((r) => mine(r.user) && r.commit_id === sha);
	const rc = reviewComments.filter((c) => mine(c.user) && (c.commit_id === sha || c.original_commit_id === sha));
	if (rc.length) return 'findings';
	if (rv.some((r) => norm(r.body).includes(norm(codex.cleanPattern)))) return 'clean';
	return 'pending';
}

async function main() {
	const cfg = loadConfig();
	const state = new State(cfg.stateDir);
	const release = acquireLock(cfg.stateDir, 'keeper');
	if (!release) return log('Inny bieg Opiekuna trwa – kończę.');
	try {
		await once(cfg, state);
	} finally {
		release();
	}
}

async function once(cfg, state) {
	const gh = new GitHub(cfg);
	const bot = await gh.botLogin();
	const mergePaused = isPaused(cfg, 'merge');
	log(`Tryb: ${APPLY ? 'WYKONANIE (--apply)' : 'tylko odczyt'}${mergePaused ? ', MERGE_PAUSE: bez scalania' : ''}`);
	const prs = (await gh.all(gh.r('/pulls?state=open&sort=created&direction=asc'))).filter(
		(p) => p.head.ref.startsWith(cfg.branchPrefix) && p.user.login === bot && p.head.repo?.full_name === cfg.repo
	);
	if (!prs.length) return log('Brak otwartych PR-ów automatu.');
	for (const p of prs) {
		try {
			await handle(cfg, state, gh, p, mergePaused);
		} catch (e) {
			log(`#${p.number}: błąd – ${e.message}`);
			process.exitCode = 1;
		}
	}
}

async function toHuman(cfg, state, gh, pr, sha, kind, text) {
	log(`#${pr} → człowiek (${kind}): ${text.split('\n')[0]}`);
	if (!APPLY) return;
	await gh.addLabels(pr, [cfg.labels.needsHuman]);
	if (state.once(`pr:${pr}:${sha}:${kind}`)) await gh.comment(pr, `🛑 Opiekun PR (\`${sha.slice(0, 7)}\`): ${text}`);
}

async function handle(cfg, state, gh, p, mergePaused) {
	const N = p.number;
	const labels = p.labels.map((l) => l.name);
	if (labels.includes(cfg.labels.hold)) return log(`#${N}: ${cfg.labels.hold} – pomijam.`);
	if (labels.includes(cfg.labels.needsHuman)) return log(`#${N}: czeka na człowieka – pomijam.`);

	// Zawsze świeży odczyt: SHA, mergeable, pliki.
	const pr = await gh.api('GET', gh.r(`/pulls/${N}`));
	const sha = pr.head.sha;
	if (pr.base.ref !== cfg.baseBranch) return toHuman(cfg, state, gh, N, sha, 'base', `PR celuje w \`${pr.base.ref}\`, nie w \`${cfg.baseBranch}\`.`);

	const files = await gh.all(gh.r(`/pulls/${N}/files`));
	const changes = changesFromPullFiles(files);
	// Tryby plików liczone na aktualnym SHA (lista plików PR-a ich nie zawiera).
	const [baseTree, headTree] = await Promise.all(
		[pr.base.sha, sha].map((s) => gh.api('GET', gh.r(`/git/trees/${s}?recursive=1`)))
	);
	if (baseTree.truncated || headTree.truncated) return toHuman(cfg, state, gh, N, sha, 'tree', 'drzewo repo zbyt duże, by sprawdzić tryby plików.');
	const policy = classifyChanges(changes, cfg, { modeChanges: modeChangesFromTrees(changes, baseTree.tree, headTree.tree) });
	if (!policy.autoMerge) return toHuman(cfg, state, gh, N, sha, 'policy', `polityka nie pozwala scalić automatycznie – ${policy.reasons.join('; ')}.`);

	const checks = checksVerdict(await gh.all(gh.r(`/commits/${sha}/check-runs`)), cfg.requiredChecks);
	if (checks.verdict === 'red') return toHuman(cfg, state, gh, N, sha, 'red-ci', `czerwone CI: ${JSON.stringify(checks.detail)}.`);

	// Review Codexa dla TEGO SHA (po rebase/poprawce – nowa prośba).
	const key = `${N}:${sha}`;
	let req = state.data.reviewRequests[key];
	if (!req) {
		if (!APPLY) return log(`#${N}: brak prośby o review dla ${sha.slice(0, 7)} – z --apply wyślę ją.`);
		await requestCodexReview(cfg, state, gh, N, sha, mkdtempSync(join(tmpdir(), 'keeper-')));
		req = state.data.reviewRequests[key];
		return log(`#${N}: poproszono Codexa o review ${sha.slice(0, 7)}.`);
	}
	const codex = codexVerdict(
		{
			issueComments: await gh.all(gh.r(`/issues/${N}/comments`)),
			reviews: await gh.all(gh.r(`/pulls/${N}/reviews`)),
			reviewComments: await gh.all(gh.r(`/pulls/${N}/comments`))
		},
		cfg.codex,
		req.at,
		sha
	);
	// Limit Codexa albo brak odpowiedzi: czekamy i ponawiamy prośbę z coraz dłuższą przerwą, do skutku
	// (maks. retryForHours od pierwszej porażki) – dopiero potem człowiek.
	const waited = (Date.now() - Date.parse(req.at)) / 60_000;
	if (codex === 'limit' || (codex === 'pending' && waited > cfg.codex.waitMinutes)) {
		const why = codex === 'limit' ? 'limit użycia Codexa' : `brak odpowiedzi Codexa po ${Math.round(waited)} min`;
		// Początek okna zapisany przy PIERWSZYM wykryciu porażki – limit 24 h liczy się od niej,
		// także gdy worker był wyłączony między biegami (review Codexa #106).
		// W trybie tylko do odczytu niczego nie zapisujemy – plan z istniejącego albo tymczasowego wpisu.
		const fresh = { count: 0, firstAt: new Date().toISOString(), lastReason: why };
		const retry = APPLY ? state.update((d) => (d.codexRetries[key] ??= fresh)) : (state.data.codexRetries[key] ?? fresh);
		const plan = codexRetryPlan(retry, req.at, cfg.codex);
		if (plan.action === 'give-up') {
			return toHuman(cfg, state, gh, N, sha, 'codex-retry-exhausted', `${why}; ponawiałem prośbę o review przez ${cfg.codex.retryForHours} h bez skutku. Wyślij \`@codex review\` ręcznie albo odbierz PR sam.`);
		}
		if (plan.action === 'wait') {
			return log(`#${N}: ${why} – kolejna prośba o review o ${new Date(plan.nextAt).toISOString().slice(11, 16)} UTC (próba ${(retry?.count ?? 0) + 1}).`);
		}
		if (!APPLY) return log(`#${N}: ${why} – z --apply ponowię prośbę o review.`);
		await requestCodexReview(cfg, state, gh, N, sha, mkdtempSync(join(tmpdir(), 'keeper-')), { force: true });
		state.update((d) => {
			const r = d.codexRetries[key];
			d.codexRetries[key] = { ...r, count: r.count + 1, lastReason: why };
		});
		return log(`#${N}: ${why} – ponowiono prośbę o review (próba ${(retry?.count ?? 0) + 1}).`);
	}
	if (codex === 'not-connected') {
		return toHuman(cfg, state, gh, N, sha, 'codex-account', 'Codex nie przyjął prośby: autor komentarza nie ma konta połączonego z Codexem. Sprawdź token w `codexRequesterEnvPath` (doctor) albo wyślij `@codex review` ręcznie.');
	}
	if (codex === 'findings') return toHuman(cfg, state, gh, N, sha, 'codex-findings', 'Codex zgłosił uwagi. Na tym etapie poprawki prowadzi człowiek.');
	if (codex === 'pending') {
		return log(`#${N}: czekam na Codexa (${Math.round(waited)}/${cfg.codex.waitMinutes} min), CI: ${checks.verdict}.`);
	}

	if (checks.verdict !== 'ok') return log(`#${N}: Codex OK, CI ${checks.verdict} ${JSON.stringify(checks.detail)}.`);
	if (pr.mergeable === null) return log(`#${N}: GitHub jeszcze liczy możliwość scalenia.`);
	if (!pr.mergeable) return toHuman(cfg, state, gh, N, sha, 'conflict', `konflikt z \`${cfg.baseBranch}\` (${pr.mergeable_state}).`);

	log(`#${N}: GOTOWY – CI ok, Codex bez uwag dla ${sha.slice(0, 7)}, polityka ok.`);
	if (!APPLY) return;
	if (mergePaused) return log(`#${N}: MERGE_PAUSE – nie scalam.`);
	const m = await gh.api('PUT', gh.r(`/pulls/${N}/merge`), { merge_method: cfg.mergeMethod, sha });
	state.update((d) => {
		d.notices[`merged:${N}`] = { sha, mergeSha: m.sha, at: new Date().toISOString() };
	});
	log(`#${N}: scalono (${cfg.mergeMethod}) → ${m.sha.slice(0, 7)}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main().catch((e) => {
		console.error(e.message ?? e);
		process.exit(1);
	});
}

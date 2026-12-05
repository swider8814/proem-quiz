#!/usr/bin/env node
// Sprawdzenie workera przed pierwszym biegiem: konfiguracja, klucz, GitHub App, narzędzia.
//   node infra/autonomy/doctor.mjs                  # tylko odczyt
//   node infra/autonomy/doctor.mjs --create-labels  # dodatkowo zakłada brakujące etykiety
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, readEnvFile } from './lib/config.mjs';
import { GitHub } from './lib/github.mjs';
import { run, cleanEnv } from './lib/sh.mjs';

const CREATE = process.argv.includes('--create-labels');
let failed = 0;
const ok = (m) => console.log(`✔ ${m}`);
const bad = (m) => {
	failed++;
	console.log(`✘ ${m}`);
};
const warn = (m) => console.log(`! ${m}`);

const LABELS = {
	'automation:ready': '0e8a16',
	'automation:running': '1d76db',
	'automation:needs-human': 'b60205',
	'keeper:hold': 'fbca04',
	'role:code': '5319e7',
	'role:qa': '5319e7',
	'role:design': '5319e7',
	'role:write': '5319e7',
	'role:review-docs': '5319e7'
};

async function main() {
	let cfg;
	try {
		cfg = loadConfig();
		ok(`konfiguracja: ${cfg.configPath}`);
	} catch (e) {
		return bad(e.message);
	}

	for (const [name, p] of [['klucz GitHub App', cfg.privateKeyPath], ['klucz Claude API', cfg.anthropicEnvPath]]) {
		if (!existsSync(p)) {
			bad(`${name}: brak pliku ${p}`);
			continue;
		}
		const mode = statSync(p).mode & 0o777;
		mode & 0o077 ? bad(`${name}: uprawnienia ${mode.toString(8)} – ustaw chmod 600 ${p}`) : ok(`${name}: ${p} (600)`);
	}
	try {
		readEnvFile(cfg.anthropicEnvPath).ANTHROPIC_API_KEY ? ok('ANTHROPIC_API_KEY obecny') : bad('ANTHROPIC_API_KEY pusty');
	} catch {}

	const gh = new GitHub(cfg);
	try {
		const app = await gh.app();
		ok(`GitHub App: ${app.slug} (id ${app.id})`);
		await gh.installationToken();
		ok('token instalacji: wydany (ważny 1 h, nie zapisywany)');
		const repo = await gh.api('GET', gh.r(''));
		ok(`repo: ${repo.full_name}, domyślna gałąź ${repo.default_branch}`);
		const perms = gh.permissions;
		const want = { contents: 'write', pull_requests: 'write', issues: 'write', checks: 'read', actions: 'read' };
		for (const [k, v] of Object.entries(want)) {
			perms[k] === v || (v === 'read' && perms[k] === 'write') ? ok(`uprawnienie ${k}: ${perms[k]}`) : warn(`uprawnienie ${k}: ${perms[k] ?? 'brak'} (oczekiwane ${v})`);
		}
		for (const k of ['workflows', 'administration']) perms[k] ? bad(`uprawnienie ${k}: ${perms[k]} – aplikacja nie powinna go mieć`) : ok(`brak uprawnienia ${k}`);

		const rules = await gh.api('GET', gh.r(`/rules/branches/${cfg.baseBranch}`)).catch(() => []);
		const types = rules.map((r) => r.type);
		for (const t of ['pull_request', 'required_status_checks', 'non_fast_forward']) {
			types.includes(t) ? ok(`ruleset main: ${t}`) : bad(`ruleset main: brak reguły ${t}`);
		}
		const req = rules.find((r) => r.type === 'required_status_checks')?.parameters?.required_status_checks?.map((c) => c.context) ?? [];
		for (const c of cfg.requiredChecks) req.includes(c) ? ok(`wymagany check: ${c}`) : bad(`wymagany check ${c} nie jest ustawiony w rulesecie`);

		const have = new Set((await gh.all(gh.r('/labels'))).map((l) => l.name));
		for (const [name, color] of Object.entries(LABELS)) {
			if (have.has(name)) ok(`etykieta ${name}`);
			else if (CREATE) {
				await gh.api('POST', gh.r('/labels'), { name, color });
				ok(`etykieta ${name}: utworzona`);
			} else bad(`etykieta ${name}: brak (uruchom z --create-labels)`);
		}
	} catch (e) {
		bad(`GitHub: ${e.message}`);
	}

	const env = cleanEnv(process.env.HOME);
	for (const [cmd, args] of [['node', ['--version']], ['git', ['--version']], ['gh', ['--version']], ['ffmpeg', ['-version']], [cfg.claude.bin, ['--version']]]) {
		const r = await run(cmd, args, { env });
		r.code === 0 ? ok(`${cmd}: ${r.stdout.split('\n')[0]}`) : bad(`${cmd}: niedostępny`);
	}
	const help = (await run(cfg.claude.bin, ['--help'], { env })).stdout;
	for (const flag of cfg.claude.args.filter((a) => a.startsWith('--'))) {
		help.includes(flag) ? ok(`claude obsługuje ${flag}`) : bad(`claude nie zna flagi ${flag} – popraw claude.args w konfiguracji`);
	}
	help.includes('--max-budget-usd') ? ok('claude: limit kosztu na bieg (--max-budget-usd)') : warn('claude bez --max-budget-usd – limit tylko przez budżet miesięczny');

	if (cfg.chromePath && existsSync(cfg.chromePath)) ok(`Chromium: ${cfg.chromePath}`);
	else bad(`chromePath nie wskazuje przeglądarki: ${cfg.chromePath}`);

	const tc = cfg.trustedCheckout;
	if (!existsSync(join(tc, 'scripts/codex-review.sh'))) bad(`zaufany checkout: brak ${tc}/scripts/codex-review.sh`);
	else {
		const st = await run('git', ['-C', tc, 'status', '--porcelain'], { env });
		const br = (await run('git', ['-C', tc, 'rev-parse', '--abbrev-ref', 'HEAD'], { env })).stdout.trim();
		st.stdout.trim() ? bad(`zaufany checkout ma lokalne zmiany: ${tc}`) : ok(`zaufany checkout czysty (${tc}, ${br})`);
	}

	console.log(failed ? `\n${failed} problem(y) – popraw przed pierwszym biegiem.` : '\nWszystko gotowe.');
	process.exitCode = failed ? 1 : 0;
}

main();

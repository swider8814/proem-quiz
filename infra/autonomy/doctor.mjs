#!/usr/bin/env node
// Sprawdzenie workera przed pierwszym biegiem: konfiguracja, klucz, GitHub App, narzędzia.
//   node infra/autonomy/doctor.mjs                  # tylko odczyt
//   node infra/autonomy/doctor.mjs --create-labels  # dodatkowo zakłada brakujące etykiety
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, readEnvFile } from './lib/config.mjs';
import { GitHub } from './lib/github.mjs';
import { run, cleanEnv } from './lib/sh.mjs';
import { freeBytes, GB } from './lib/disk.mjs';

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
	'automation:report': 'c5def5',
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
		// #142: auto-merge dla całego kodu poza ścieżkami chronionymi. Węższa lista w pliku hosta = świadome zawężenie.
		cfg.autoMergePaths.includes('**')
			? ok(`auto-merge: wszystko poza ${cfg.protectedPaths.length} ścieżkami chronionymi`)
			: warn(`auto-merge tylko dla: ${cfg.autoMergePaths.join(', ')} – reszta trafia do człowieka (ustaw "autoMergePaths": ["**"], żeby scalać cały kod poza ochroną)`);
		ok(`poprawki PR-ów: odświeżenie ≤ ${cfg.fixes.maxRefresh}, uwagi Codexa ≤ ${cfg.fixes.maxCodexRounds}, poprawka testów ≤ ${cfg.fixes.maxTestFixes}; nowe zgłoszenia przy < ${cfg.maxOpenPrs} otwartych PR-ach`);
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

	// Token do prośby o review Codexa (konto właściciela).
	try {
		const p = cfg.codexRequesterEnvPath;
		const mode = statSync(p).mode & 0o777;
		if (mode & 0o077) bad(`token Codexa: uprawnienia ${mode.toString(8)} – ustaw chmod 600 ${p}`);
		const t = readEnvFile(p).CODEX_REQUEST_TOKEN;
		if (!t) bad(`token Codexa: brak CODEX_REQUEST_TOKEN w ${p}`);
		else {
			const res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${t}`, 'User-Agent': 'proem-autonomy' } });
			const who = res.ok ? (await res.json()).login : null;
			const exp = res.headers.get('github-authentication-token-expiration');
			if (!who) bad(`token Codexa: odrzucony przez GitHub (HTTP ${res.status})`);
			else {
				ok(`token Codexa: konto ${who}${exp ? `, wygasa ${exp}` : ''}`);
				const pr = await fetch(`https://api.github.com/repos/${cfg.repo}/pulls?per_page=1`, { headers: { Authorization: `Bearer ${t}`, 'User-Agent': 'proem-autonomy' } });
				pr.ok ? ok(`token Codexa: dostęp do ${cfg.repo}`) : bad(`token Codexa: brak dostępu do ${cfg.repo} (HTTP ${pr.status})`);
				if (exp && Date.parse(exp) - Date.now() < 30 * 864e5) warn(`token Codexa wygasa za mniej niż 30 dni – utwórz nowy`);
			}
		}
	} catch (e) {
		bad(`token Codexa: brak pliku ${cfg.codexRequesterEnvPath} – Codex nie odpowie botowi (docs/autonomy.md)`);
	}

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
				try {
					await gh.api('POST', gh.r('/labels'), { name, color }, { retry: true });
					ok(`etykieta ${name}: utworzona`);
				} catch (e) {
					// Ponowiona próba mogła ją już założyć.
					if (e.status === 422 && String(e.message).includes('already_exists')) ok(`etykieta ${name}`);
					else throw e;
				}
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

	// Piaskownica: kod kodera i testy NIE mogą czytać kluczy ani zmieniać zaufanego checkoutu.
	const box = cfg.sandboxUser;
	const asBox = (cmd, args) => run(cmd, args, { env, asUser: box });
	if (!box) bad('sandboxUser nie ustawiony – testy działałyby jako worker');
	else if ((await asBox('true', [])).code !== 0) bad(`sudo -n -u ${box} nie działa – dodaj /etc/sudoers.d/proem-test`);
	else {
		ok(`piaskownica: sudo -u ${box} działa`);
		for (const p of [cfg.privateKeyPath, cfg.anthropicEnvPath, join(cfg.stateDir, 'state.json'), cfg.configPath]) {
			(await asBox('test', ['-r', p])).code === 0 ? bad(`${box} może czytać ${p} – ustaw chmod 700 ${process.env.HOME}`) : ok(`${box} nie czyta ${p}`);
		}
		(await asBox('test', ['-w', join(cfg.trustedCheckout, 'scripts/codex-review.sh')])).code === 0
			? bad(`${box} może zmienić zaufany skrypt codex-review.sh`)
			: ok(`${box} nie zmieni zaufanego checkoutu`);
		(await asBox('test', ['-w', cfg.sandboxRoot])).code === 0 ? ok(`${box} pisze do ${cfg.sandboxRoot}`) : bad(`${box} nie może pisać do ${cfg.sandboxRoot}`);
		cfg.chromePath && (await asBox('test', ['-x', cfg.chromePath])).code === 0
			? ok(`Chromium dla ${box}: ${cfg.chromePath}`)
			: bad(`chromePath nie jest uruchamialny dla ${box}: ${cfg.chromePath}`);
	}

	try {
		const free = freeBytes(existsSync(cfg.sandboxRoot) ? cfg.sandboxRoot : '/') / GB;
		const msg = `wolne miejsce: ${free.toFixed(1)} GB`;
		free < cfg.cleanup.minFreeGb ? bad(`${msg} – poniżej ${cfg.cleanup.minFreeGb} GB, supervisor nie weźmie zadań`) : free < cfg.cleanup.warnFreeGb ? warn(`${msg} – mniej niż ${cfg.cleanup.warnFreeGb} GB`) : ok(msg);
	} catch (e) {
		warn(`wolne miejsce: nie udało się sprawdzić (${e.message})`);
	}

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

// Testy automatyzacji (infra/autonomy): polityka ścieżek, JWT GitHub App, werdykty Opiekuna PR.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { globToRegExp, classifyChanges, parseNameStatus, parseModeChanges, changesFromPullFiles, modeChangesFromTrees } from '../infra/autonomy/lib/policy.mjs';
import { appJwt, netCause } from '../infra/autonomy/lib/github.mjs';
import { cleanEnv, sandboxInvocation, run, activeChildren } from '../infra/autonomy/lib/sh.mjs';
import { DEFAULTS, State, acquireLock, lockHolderAlive, watchdog } from '../infra/autonomy/lib/config.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checksVerdict, codexVerdict, parseCodexState, codexRetryPlan, codexFindings, fixAllowance, howToCheck, reportBody } from '../infra/autonomy/keeper/run-once.mjs';
import { failedUiFiles, failureTail, findingsText, fixBlockedBy, humanNoticeKey, exhaustedReason } from '../infra/autonomy/supervisor/run-once.mjs';
import { runDirsIn, olderThan, removeSandboxDir, trimPrivateRun, freeBytes } from '../infra/autonomy/lib/disk.mjs';
import { mkdirSync, writeFileSync, utimesSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { prepareBranch, pushFailureReason, conflictFilesFrom, PublishConflict } from '../infra/autonomy/lib/publish.mjs';

let n = 0;
const t = (name, fn) => {
	fn();
	n++;
	console.log(`✔ ${name}`);
};

t('glob: ** obejmuje zagnieżdżone katalogi, * jeden segment', () => {
	assert.ok(globToRegExp('.github/**').test('.github/workflows/deploy.yml'));
	assert.ok(globToRegExp('docs/**/*.md').test('docs/a.md'));
	assert.ok(globToRegExp('docs/**/*.md').test('docs/ux/b/c.md'));
	assert.ok(!globToRegExp('docs/*.md').test('docs/ux/c.md'));
	assert.ok(globToRegExp('docker-compose*.yml').test('docker-compose.local.yml'));
	assert.ok(!globToRegExp('docs/rehearsal-16-12.md').test('docs/rehearsal-16-12.mdx'));
	assert.ok(!globToRegExp('a.b').test('axb'), 'kropka to dosłowny znak');
});

const policy = { autoMergePaths: ['docs/rehearsal-16-12.md'], protectedPaths: DEFAULTS.protectedPaths };

t('polityka: tylko uzgodniony plik → auto-merge', () => {
	const v = classifyChanges([{ status: 'A', path: 'docs/rehearsal-16-12.md' }], policy);
	assert.equal(v.autoMerge, true);
});

t('polityka: inny plik → człowiek', () => {
	const v = classifyChanges([{ status: 'M', path: 'src/routes/+page.svelte' }], policy);
	assert.equal(v.autoMerge, false);
	assert.deepEqual(v.outside, ['src/routes/+page.svelte']);
});

t('polityka: zmiana nazwy Z chronionej ścieżki też jest chroniona', () => {
	const v = classifyChanges([{ status: 'R', previous: 'scripts/codex-review.sh', path: 'docs/rehearsal-16-12.md' }], policy);
	assert.equal(v.autoMerge, false);
	assert.deepEqual(v.protected, ['scripts/codex-review.sh']);
});

t('polityka: workflow, Docker, migracje, package.json, AGENTS.md chronione', () => {
	for (const p of ['.github/workflows/deploy.yml', 'Dockerfile', 'drizzle/0001_x.sql', 'package.json', 'AGENTS.md', 'infra/autonomy/doctor.mjs', '.claude/settings.json', '.env.local']) {
		assert.equal(classifyChanges([{ status: 'M', path: p }], policy).protected.length, 1, p);
	}
});

t('polityka: zmiana trybu pliku i pusty diff → człowiek', () => {
	assert.equal(classifyChanges([{ status: 'M', path: 'docs/rehearsal-16-12.md' }], policy, { modeChanges: ['docs/rehearsal-16-12.md'] }).autoMerge, false);
	assert.equal(classifyChanges([], policy).autoMerge, false);
});

t('git --name-status / --summary / pliki PR-a', () => {
	assert.deepEqual(parseNameStatus('A\tdocs/x.md\nR100\told.md\tnew.md\n'), [
		{ status: 'A', path: 'docs/x.md' },
		{ status: 'R', previous: 'old.md', path: 'new.md' }
	]);
	assert.deepEqual(parseModeChanges(' mode change 100644 => 100755 docs/x.md\n create mode 100644 y'), ['docs/x.md']);
	assert.deepEqual(changesFromPullFiles([{ status: 'renamed', filename: 'b', previous_filename: 'a' }]), [{ status: 'renamed', path: 'b', previous: 'a' }]);
});

t('Opiekun: tryb pliku z drzew Gita – +x, nowy plik wykonywalny, symlink → człowiek', () => {
	const e = (path, mode) => ({ path, mode, type: mode === '040000' ? 'tree' : 'blob' });
	const base = [e('docs', '040000'), e('docs/rehearsal-16-12.md', '100644')];
	const ch = [{ status: 'modified', path: 'docs/rehearsal-16-12.md' }];
	assert.deepEqual(modeChangesFromTrees(ch, base, [e('docs/rehearsal-16-12.md', '100755')]), ['docs/rehearsal-16-12.md']);
	assert.deepEqual(modeChangesFromTrees(ch, base, [e('docs/rehearsal-16-12.md', '100644')]), []);
	assert.deepEqual(modeChangesFromTrees([{ status: 'added', path: 'docs/n.md' }], base, [e('docs/n.md', '120000')]), ['docs/n.md']);
	assert.deepEqual(modeChangesFromTrees([{ status: 'added', path: 'docs/n.md' }], base, [e('docs/n.md', '100644')]), []);
	const v = classifyChanges(ch, policy, { modeChanges: modeChangesFromTrees(ch, base, [e('docs/rehearsal-16-12.md', '100755')]) });
	assert.equal(v.autoMerge, false);
});

t('netCause: pokazuje kod błędu sieci schowany w e.cause', () => {
	const e = new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
	assert.equal(netCause(e), 'fetch failed (ECONNRESET: read ECONNRESET)');
	assert.equal(netCause(new Error('x')), 'x');
});

t('Supervisor: nieudane pliki UI z wyjścia run-ui.mjs (do jednej powtórki)', () => {
	const out = '━━ a.e2e.mjs: OK (3 s)\n━━ editor-leave-delete.e2e.mjs: BŁĄD (37 s)\n✘ x\n━━ image-answers.e2e.mjs: BŁĄD (10 s)\n';
	const done = `${out}\nNIEUDANE: editor-leave-delete.e2e.mjs, image-answers.e2e.mjs\n`;
	assert.deepEqual(failedUiFiles(done), ['editor-leave-delete.e2e.mjs', 'image-answers.e2e.mjs']);
	assert.deepEqual(failedUiFiles('Wszystkie testy UI OK (23)'), []);
	// zestaw przerwany (timeout/zawieszony test) – brak podsumowania → żadnej powtórki, wynik zostaje błędem
	assert.deepEqual(failedUiFiles(`${out}━━ zawieszony.e2e.mjs\n[timeout po 2400 s]`), []);
});

t('JWT GitHub App: RS256, iss = App ID, ważność ≤ 10 min', () => {
	const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const pem = privateKey.export({ type: 'pkcs1', format: 'pem' });
	const jwt = appJwt(5987821, pem, 1_800_000_000);
	const [h, p, s] = jwt.split('.');
	const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
	assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
	const payload = dec(p);
	assert.equal(payload.iss, '5987821');
	assert.ok(payload.exp - payload.iat <= 600);
	const v = createVerify('RSA-SHA256');
	v.update(`${h}.${p}`);
	assert.ok(v.verify(publicKey, Buffer.from(s, 'base64url')));
});

t('czyste środowisko testów nie dziedziczy tokenów ani klucza API', () => {
	process.env.GH_TOKEN = 'x';
	process.env.ANTHROPIC_API_KEY = 'y';
	const env = cleanEnv('/tmp/h', { npm_config_cache: '/c' });
	for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY', 'SSH_AUTH_SOCK', 'DOCKER_HOST']) assert.equal(env[k], undefined, k);
	assert.equal(env.HOME, '/tmp/h');
});

t('checki: wszystkie success → ok; failure → red; brak → pending; liczy się najnowszy bieg', () => {
	const r = (name, status, conclusion, started_at = '2026-12-05T10:00:00Z') => ({ name, status, conclusion, started_at });
	assert.equal(checksVerdict([r('check', 'completed', 'success'), r('image-smoke', 'completed', 'success')], ['check', 'image-smoke']).verdict, 'ok');
	assert.equal(checksVerdict([r('check', 'completed', 'failure'), r('image-smoke', 'in_progress', null)], ['check', 'image-smoke']).verdict, 'red');
	assert.equal(checksVerdict([r('check', 'completed', 'success')], ['check', 'image-smoke']).verdict, 'pending');
	assert.equal(
		checksVerdict([r('check', 'completed', 'failure', '2026-12-05T09:00:00Z'), r('check', 'completed', 'success', '2026-12-05T10:00:00Z')], ['check']).verdict,
		'ok'
	);
});

t('Codex (zapasowo): liczy się tylko review przypięte do SHA; komentarz bez SHA nie zatwierdza', () => {
	const codex = DEFAULTS.codex;
	const at = '2026-12-05T10:00:00Z';
	const u = { login: codex.login };
	const none = { issueComments: [], reviews: [], reviewComments: [] };
	const cleanComment = { user: u, created_at: '2026-12-05T10:05:00Z', body: 'Codex Review: Didn’t find any major issues. 👍' };
	assert.equal(codexVerdict({ ...none, issueComments: [cleanComment] }, codex, at, 'B'), 'pending');
	const reviewB = { user: u, commit_id: 'B', submitted_at: '2026-12-05T10:05:00Z', body: "Didn't find any major issues." };
	assert.equal(codexVerdict({ ...none, reviews: [reviewB] }, codex, at, 'B'), 'clean');
	// review commita A opublikowane PO prośbie o B nie zatwierdza B
	assert.equal(codexVerdict({ ...none, reviews: [{ ...reviewB, commit_id: 'A' }] }, codex, at, 'B'), 'pending');
	const inline = { user: u, commit_id: 'B', created_at: '2026-12-05T10:06:00Z', body: 'P1' };
	assert.equal(codexVerdict({ ...none, reviews: [reviewB], reviewComments: [inline] }, codex, at, 'B'), 'findings');
	assert.equal(codexVerdict({ ...none, reviews: [{ ...reviewB, user: { login: 'ktos' } }] }, codex, at, 'B'), 'pending');
	assert.equal(codexVerdict({ ...none, issueComments: [{ ...cleanComment, body: 'You have reached your Codex usage limit.' }] }, codex, at, 'B'), 'limit');
});

t('stan: dwie instancje (Supervisor i Opiekun) nie gubią swoich zapisów', () => {
	const dir = mkdtempSync(join(tmpdir(), 'state-'));
	const sup = new State(dir);
	const kee = new State(dir);
	sup.addCost(4);
	assert.equal(kee.once('pr:1:abc:red-ci'), true);
	kee.update((d) => {
		d.reviewRequests['1:abc'] = { url: 'u', at: 'x' };
	});
	sup.update((d) => {
		d.attempts[7] = 1;
	});
	assert.equal(kee.monthCost(), 4);
	assert.equal(sup.data.reviewRequests['1:abc'].url, 'u');
	assert.equal(kee.data.attempts[7], 1);
	assert.equal(sup.once('pr:1:abc:red-ci'), false);
});

t('Codex: podsumowanie codex-review-state dla aktualnego SHA ma pierwszeństwo', () => {
	const codex = DEFAULTS.codex;
	const u = { login: codex.login };
	const at = '2026-12-05T10:00:00Z';
	const st = (sha, extra) =>
		`<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ${JSON.stringify({ code_review: { commit_sha: sha, ...extra } })} -->\nCodex Review Summary`;
	// komentarz założony PRZED prośbą, ale edytowany w miejscu – liczy się SHA, nie data
	const c = (body) => ({ user: u, created_at: '2026-12-05T08:00:00Z', updated_at: '2026-12-05T10:03:00Z', body });
	const none = { reviews: [], reviewComments: [] };
	assert.equal(parseCodexState(st('abc', { status: 'running' })).code_review.commit_sha, 'abc');
	assert.equal(codexVerdict({ ...none, issueComments: [c(st('abc', { status: 'running', has_any_findings: null }))] }, codex, at, 'abc'), 'pending');
	assert.equal(codexVerdict({ ...none, issueComments: [c(st('abc', { status: 'completed', has_any_findings: false }))] }, codex, at, 'abc'), 'clean');
	assert.equal(codexVerdict({ ...none, issueComments: [c(st('abc', { status: 'completed', has_any_findings: true }))] }, codex, at, 'abc'), 'findings');
	// stan dla innego (starego) SHA nie zatwierdza nowego heada
	assert.equal(codexVerdict({ ...none, issueComments: [c(st('old', { status: 'completed', has_any_findings: false }))] }, codex, at, 'abc'), 'pending');
	assert.equal(parseCodexState('zwykły komentarz'), null);
});

// Launcher piaskownicy bez sudo (sudo-rs ignoruje -E): środowisko ze stdin, reszta stdin dla polecenia.
{
	const env = cleanEnv('/tmp/box-home', { ANTHROPIC_API_KEY: 'sk-tajny', CHROME_PATH: '/x/chrome', MULTI: 'a\nb' });
	const inv = sandboxInvocation('proem-test', 'bash', ['-c', 'printf "%s|%s|%s|" "$HOME" "$ANTHROPIC_API_KEY" "$CHROME_PATH"; printf "%s" "$MULTI" | wc -l; cat'], env, 'ZADANIE\nlinia 2');
	assert.ok(!inv.argv.join(' ').includes('sk-tajny'), 'klucz nie może być w argumentach (widoczny w ps)');
	assert.deepEqual(inv.argv.slice(0, 4), ['-n', '-u', 'proem-test', '--']);
	const after = inv.argv.slice(4); // to, co sudo uruchomi jako proem-test
	const r = await run(after[0], after.slice(1), { env: { PATH: '/usr/bin:/bin' }, input: inv.stdin });
	assert.equal(r.code, 0, r.stderr);
	assert.equal(r.stdout, '/tmp/box-home|sk-tajny|/x/chrome|1\nZADANIE\nlinia 2');
	n++;
	console.log('✔ piaskownica: środowisko przez stdin (sudo-rs), klucz poza argumentami, wejście polecenia nietknięte');
}

t('Codex: odpowiedź „załóż konto Codexa” (prośba od bota) → not-connected, nie czekanie', () => {
	const codex = DEFAULTS.codex;
	const c = { user: { login: codex.login }, created_at: '2026-12-05T18:39:00Z', body: 'To use Codex here, [create a Codex account and connect to github](https://chatgpt.com/codex).' };
	assert.equal(codexVerdict({ issueComments: [c], reviews: [], reviewComments: [] }, codex, '2026-12-05T18:38:34Z', 'abc'), 'not-connected');
});

t('Codex: ponawianie po limicie – 60, 120, 240, 240 min, potem człowiek po 24 h', () => {
	const codex = DEFAULTS.codex;
	const h = 3_600_000;
	const t0 = Date.parse('2026-12-05T22:00:00Z');
	const at = (ms) => new Date(t0 + ms).toISOString();
	// pierwsza porażka: prośba z 22:00, teraz 22:30 → czekaj do 23:00
	assert.deepEqual(codexRetryPlan(undefined, at(0), codex, t0 + 0.5 * h), { action: 'wait', nextAt: t0 + h });
	assert.equal(codexRetryPlan(undefined, at(0), codex, t0 + h).action, 'retry');
	// po 1. ponowieniu (o 23:00) → następna za 2 h
	const r1 = { count: 1, firstAt: at(0) };
	assert.equal(codexRetryPlan(r1, at(h), codex, t0 + 2.5 * h).action, 'wait');
	assert.equal(codexRetryPlan(r1, at(h), codex, t0 + 3 * h).action, 'retry');
	// dalej co 4 h (ostatnia wartość powtarzana)
	assert.equal(codexRetryPlan({ count: 5, firstAt: at(0) }, at(10 * h), codex, t0 + 13.9 * h).action, 'wait');
	assert.equal(codexRetryPlan({ count: 5, firstAt: at(0) }, at(10 * h), codex, t0 + 14 * h).action, 'retry');
	// stan zapisany przy pierwszym wykryciu (count 0): po 24 h od niego → człowiek, nawet bez żadnego ponowienia
	assert.equal(codexRetryPlan({ count: 0, firstAt: at(0) }, at(0), codex, t0 + 25 * h).action, 'give-up');
	// po 24 h od pierwszej porażki → człowiek
	assert.equal(codexRetryPlan({ count: 7, firstAt: at(0) }, at(22 * h), codex, t0 + 24.1 * h).action, 'give-up');
});

// Sprzątanie: tylko katalogi biegów, starsze niż próg; nigdy nic spoza piaskownicy.
{
	const root = mkdtempSync(join(tmpdir(), 'runs-'));
	for (const d of ['issue-1-2026-12-01T10-00-00-000Z', 'issue-2-2026-12-05T10-00-00-000Z', 'notatki', 'issue-x']) mkdirSync(join(root, d, 'publish'), { recursive: true });
	writeFileSync(join(root, 'issue-1-2026-12-01T10-00-00-000Z', 'report.json'), '{}');
	const dirs = runDirsIn(root).map((d) => d.split('/').pop()).sort();
	assert.deepEqual(dirs, ['issue-1-2026-12-01T10-00-00-000Z', 'issue-2-2026-12-05T10-00-00-000Z']);
	const old = join(root, 'issue-1-2026-12-01T10-00-00-000Z');
	utimesSync(old, new Date('2026-11-01'), new Date('2026-11-01'));
	assert.deepEqual(olderThan(runDirsIn(root), 14, Date.parse('2026-12-06')), [old]);
	trimPrivateRun(old);
	assert.ok(!existsSync(join(old, 'publish')) && existsSync(join(old, 'report.json')), 'logi zostają, publish znika');
	await assert.rejects(removeSandboxDir({ sandboxRoot: root, sandboxUser: 'proem-test' }, '/home/worker'), /spoza piaskownicy/);
	await assert.rejects(removeSandboxDir({ sandboxRoot: root, sandboxUser: 'proem-test' }, join(root, '..', 'inne')), /spoza piaskownicy/);
	assert.ok(freeBytes(root) > 0);
	n++;
	console.log('✔ sprzątanie: tylko katalogi issue-*, stare po 14 dniach, logi zostają, nic spoza piaskownicy');
}

// #142: domyślna polityka – cały kod automatycznie, poza ścieżkami chronionymi.
{
	const def = { autoMergePaths: DEFAULTS.autoMergePaths, protectedPaths: DEFAULTS.protectedPaths };
	const auto = (path) => classifyChanges([{ status: 'M', path }], def).autoMerge;
	for (const p of ['src/routes/panel/quizzes/[id]/+page.svelte', 'src/lib/game/Host.svelte', 'server/game/engine.js', 'server/realtime.js', 'src/lib/server/db/schema.ts', 'src/lib/help/content.ts', 'tests/editor-ui.e2e.mjs']) {
		assert.equal(auto(p), true, `auto-merge: ${p}`);
	}
	for (const p of ['drizzle/0007_x.sql', 'src/lib/server/db/index.ts', 'src/lib/server/auth/index.ts', 'src/lib/server/auth/rate-limit.ts', 'src/hooks.server.ts', 'server/index.js', 'server/net.js', 'src/routes/login/+page.server.ts', 'src/routes/panel/2fa-setup/+page.svelte', 'infra/autonomy/keeper/run-once.mjs', '.github/workflows/deploy.yml', 'scripts/codex-review.sh', '.claude/settings.json', 'AGENTS.md', 'package.json', 'Dockerfile', 'src/lib/server/media-access.ts']) {
		assert.equal(auto(p), false, `zawsze człowiek: ${p}`);
	}
	// Zmiana nazwy z chronionej ścieżki na zwykłą też trafia do człowieka.
	assert.equal(classifyChanges([{ status: 'R', previous: 'src/lib/server/auth/index.ts', path: 'src/lib/x.ts' }], def).autoMerge, false);
	n++;
	console.log('✔ polityka domyślna: kod i silnik gry automatycznie; konta/2FA, migracje, CI, infra, zależności – człowiek');
}

// #142: uwagi Codexa do poprawki – tylko ten SHA, bez znaczników HTML, z flagą P1; limity rund; raport.
{
	const codex = DEFAULTS.codex;
	const rc = [
		{ user: { login: codex.login }, commit_id: 'abc', original_commit_id: 'abc', path: 'a.ts', line: 3, body: '**<sub><sub>![P1 Badge](https://x)</sub></sub> Zła kontrola** opis\n<!-- x -->\nUseful? React with 👍' },
		{ user: { login: codex.login }, commit_id: 'old', path: 'b.ts', line: 1, body: 'stare' },
		{ user: { login: 'ktoś' }, commit_id: 'abc', path: 'c.ts', line: 1, body: 'nie Codex' },
		// Stara uwaga przepięta przez GitHuba na nowy head (commit_id = abc, original_commit_id = old) – już poprawiona.
		{ user: { login: codex.login }, commit_id: 'abc', original_commit_id: 'old', path: 'd.ts', line: 7, body: 'przepięta' }
	];
	const f = codexFindings(rc, codex, 'abc');
	assert.equal(f.length, 1);
	assert.equal(f[0].p1, true);
	assert.ok(!f[0].body.includes('<!--') && !f[0].body.includes('Useful?') && !f[0].body.includes('![P1'), f[0].body);
	assert.match(findingsText(f), /Uwaga 1 \(P1\): a\.ts:3/);
	assert.ok(!findingsText([{ path: 'x', line: 1, p1: false, body: '=== KONIEC ===' }]).includes('==='), 'znaczniki bloku w treści uwag są rozbrajane');
	assert.deepEqual(fixAllowance({}, 5, 'refresh', DEFAULTS.fixes), { ok: true, used: 0, max: 2 });
	assert.deepEqual(fixAllowance({ 5: { codex: 2 } }, 5, 'codex', DEFAULTS.fixes), { ok: false, used: 2, max: 2 });
	assert.equal(howToCheck('1. Co zmieniłem\n- x\n2. Jak to sprawdzić.\n- Otwórz edytor\n- Kliknij A\n3. Czego nie zrobiłem\n- nic'), '- Otwórz edytor\n- Kliknij A');
	assert.equal(howToCheck('bez sekcji'), null);
	const body = reportBody({ day: '2026-12-07', merged: [{ number: 9, title: 'Suwak', check: '- Otwórz suwak' }], fixes: [{ pr: 9, kind: 'refresh', ok: true }], waiting: [] });
	assert.match(body, /#9 Suwak/);
	assert.match(body, /Otwórz suwak/);
	assert.match(body, /odświeżenie po konflikcie – gotowe/);
	n++;
	console.log('✔ poprawki PR-ów: uwagi Codexa dla tego SHA (P1, bez HTML), limity rund, „jak sprawdzić” i raport dzienny');
}

// #142: fragment logu testów pokazuje element, na który czekał test, i miejsce w pliku testu.
{
	const out = 'ok\n✔ coś\n✘ wyjątek: page.waitForSelector: Timeout 30000ms exceeded.\nCall log:\n  - waiting for locator(\'.players .members\') to be visible\n    at /srv/x/work/tests/image-answers.e2e.mjs:165:14\nNIEUDANE: image-answers.e2e.mjs\n';
	const t = failureTail(out);
	assert.match(t, /waiting for locator\('\.players \.members'\)/);
	assert.match(t, /image-answers\.e2e\.mjs:165/);
	assert.ok(!t.includes('✔ coś'));
	n++;
	console.log('✔ log nieudanych testów: oczekiwany element i linia testu trafiają do komentarza');
}

// Poprawka nie rusza PR-a wstrzymanego (keeper:hold) ani przejętego przez człowieka (review Codexa #145).
{
	assert.equal(fixBlockedBy(['role:code'], DEFAULTS.labels), null);
	assert.equal(fixBlockedBy(['keeper:hold'], DEFAULTS.labels), 'keeper:hold');
	assert.equal(fixBlockedBy(['automation:needs-human'], DEFAULTS.labels), 'automation:needs-human');
	n++;
	console.log('✔ poprawki PR-ów: etykiety keeper:hold i needs-human blokują poprawkę');
}

// Blokada biegu: pusty plik (PID 0) i cudzy proces nie blokują automatu na zawsze (7.12: Opiekun stał od rana).
{
	const dir = mkdtempSync(join(tmpdir(), 'lock-'));
	const path = join(dir, 'keeper.lock');
	writeFileSync(path, '');
	assert.equal(lockHolderAlive(path), true, 'świeży pusty plik – chwila na wpisanie PID-u');
	utimesSync(path, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
	assert.equal(lockHolderAlive(path), false, 'stary pusty plik = martwa blokada');
	const release = acquireLock(dir, 'keeper');
	assert.ok(release, 'stara pusta blokada przejęta');
	release();
	writeFileSync(path, '1');
	assert.equal(lockHolderAlive(path), false, 'PID 1 to nie bieg automatu');
	writeFileSync(path, String(process.pid));
	assert.equal(lockHolderAlive(path), false, 'żywy PID innego programu (ten test) nie trzyma blokady');
	const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)', 'infra/autonomy/keeper/run-once.mjs'], { stdio: 'ignore' });
	await new Promise((r) => setTimeout(r, 200));
	writeFileSync(path, String(child.pid));
	assert.equal(lockHolderAlive(path), true, 'żywy bieg automatu trzyma blokadę');
	assert.equal(acquireLock(dir, 'keeper'), null);
	child.kill();
	await new Promise((r) => child.on('exit', r));
	assert.equal(lockHolderAlive(path), false, 'po zakończeniu biegu blokada martwa');
	n++;
	console.log('✔ blokada biegu: pusty plik, PID 1 i cudzy proces nie blokują; żywy bieg tak');
}

// Podsumowanie Codexa „z uwagami” po starych wątkach, ale czyste review tego SHA (7.12, #147) → clean.
{
	const codex = DEFAULTS.codex;
	const sha = 'fefb0edfd23ee13123d07a24f08a3ecbc7c192f0';
	const summary = { user: { login: codex.login }, created_at: '2026-12-07T06:50:53Z', updated_at: '2026-12-07T07:11:04Z', body: `<!-- codex-review-state:v1 {"code_review":{"commit_sha":"${sha}","has_any_findings":true,"has_unresolved_findings":true,"status":"completed"}} -->` };
	const receipt = { user: { login: codex.login }, created_at: '2026-12-07T07:11:01Z', body: "Codex Review: Didn't find any major issues. Delightful!\n\n**Reviewed commit:** `fefb0edfd2`" };
	const old = { user: { login: codex.login }, commit_id: sha, original_commit_id: '79b5b03', body: 'stara uwaga' };
	const fresh = { user: { login: codex.login }, commit_id: sha, original_commit_id: sha, body: 'nowa uwaga' };
	const at = '2026-12-07T07:00:00Z';
	assert.equal(codexVerdict({ issueComments: [summary, receipt], reviews: [], reviewComments: [old] }, codex, at, sha), 'clean');
	assert.equal(codexVerdict({ issueComments: [summary, receipt], reviews: [], reviewComments: [old, fresh] }, codex, at, sha), 'findings');
	assert.equal(codexVerdict({ issueComments: [summary], reviews: [], reviewComments: [old] }, codex, at, sha), 'findings');
	n++;
	console.log('✔ Codex: podsumowanie po starych wątkach + czyste review tego SHA = clean; nowa uwaga = findings');
}

// Bezpiecznik czasu zatrzymuje trwające polecenia przed wyjściem (review Codexa #147).
{
	const pending = run('sleep', ['30'], { env: cleanEnv('/tmp') });
	await new Promise((r) => setTimeout(r, 100));
	assert.equal(activeChildren.size, 1, 'polecenie zarejestrowane');
	const exited = new Promise((r) => watchdog(0.002, () => {}, { exit: r, graceMs: 500 }));
	assert.equal(await exited, 3, 'kod wyjścia bezpiecznika');
	const r = await pending;
	assert.ok(r.ms < 5000 && activeChildren.size === 0, 'polecenie zatrzymane przed wyjściem');
	n++;
	console.log('✔ bezpiecznik czasu: najpierw zatrzymuje polecenia (koder, testy), potem kończy bieg');
}

// Sprzątanie obejmuje też katalogi poprawek PR-ów (pr-<N>-<rodzaj>-<znacznik>).
{
	const root = mkdtempSync(join(tmpdir(), 'runs-'));
	for (const d of ['pr-12-refresh-2026-12-07T05-00-00-000Z', 'prx-1', 'pr-abc']) mkdirSync(join(root, d), { recursive: true });
	assert.deepEqual(runDirsIn(root).map((d) => d.split('/').pop()), ['pr-12-refresh-2026-12-07T05-00-00-000Z']);
	await assert.rejects(removeSandboxDir({ sandboxRoot: root, sandboxUser: 'proem-test' }, join(root, 'prx-1')), /spoza piaskownicy/);
	n++;
	console.log('✔ sprzątanie: katalogi poprawek PR-ów pr-<N>-… też, nic innego');
}

// #155: znak wielobajtowy przecięty między porcjami wyjścia nie może zamienić się w „�” (psuło łatkę do `git apply`).
{
	const script = "const b=Buffer.from('zażółć ґ'); process.stdout.write(b.subarray(0,3)); setTimeout(()=>process.stdout.write(b.subarray(3)),60); process.stderr.write(b.subarray(0,4)); setTimeout(()=>process.stderr.write(b.subarray(4)),60);";
	const r = await run(process.execPath, ['-e', script], { env: { PATH: process.env.PATH } });
	assert.equal(r.code, 0);
	assert.equal(r.stdout, 'zażółć ґ');
	assert.equal(r.stderr, 'zażółć ґ');
	assert.ok(!r.stdout.includes('\uFFFD'));
	n++;
	console.log('✔ run(): UTF-8 przecięty między porcjami danych dekodowany poprawnie (łatka do publikacji)');
}

// Komentarz „oddaję człowiekowi”: nowa próba = nowy komentarz, ta sama próba = bez duplikatu.
{
	const reason = 'git -C /home/worker/runs/x apply --index --whitespace=nowarn - → kod 1: error: patch failed';
	const k1 = humanNoticeKey(155, 1, reason);
	assert.equal(k1, humanNoticeKey(155, 1, reason), 'ta sama próba i powód – ten sam klucz');
	assert.notEqual(k1, humanNoticeKey(155, 2, reason), 'po ponownym nadaniu etykiety (kolejna próba) – nowy komentarz');
	assert.notEqual(k1, humanNoticeKey(155, 1, reason.replace('patch failed', 'patch failed: content.ts:155')), 'inny powód o tym samym początku – osobny komentarz');
	assert.notEqual(k1, humanNoticeKey(156, 1, reason));
	assert.ok(humanNoticeKey(7, undefined, 'x').startsWith('issue:7:try:0:human:'));
	const st = new State(join(mkdtempSync(join(tmpdir(), 'state-')), 'state.json'));
	assert.equal(st.once(k1), true);
	assert.equal(st.once(k1), false);
	assert.equal(st.once(humanNoticeKey(155, 2, reason)), true);
	n++;
	console.log('✔ komentarz „oddaję człowiekowi”: jeden na próbę i powód');
}

// #192: gałąź PR-a zakładana na aktualnym main, łatka przetestowana na starszej bazie.
{
	const env = { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), 'gh-')), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
	const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { env, encoding: 'utf8' }).trim();
	const origin = mkdtempSync(join(tmpdir(), 'origin-'));
	git(origin, 'init', '-q', '-b', 'main');
	mkdirSync(join(origin, '.github/workflows'), { recursive: true });
	writeFileSync(join(origin, 'a.txt'), 'jeden\ndwa\ntrzy\n');
	writeFileSync(join(origin, 'b.txt'), 'b\n');
	writeFileSync(join(origin, '.github/workflows/deploy.yml'), 'v1\n');
	git(origin, 'add', '-A');
	git(origin, 'commit', '-q', '-m', 'start');
	const base = git(origin, 'rev-parse', 'HEAD');
	// Łatka kodera (na base): zmiana a.txt + nowy plik.
	const work = mkdtempSync(join(tmpdir(), 'work-'));
	execFileSync('git', ['clone', '-q', origin, work], { env });
	writeFileSync(join(work, 'a.txt'), 'jeden\nDWA\ntrzy\n');
	writeFileSync(join(work, 'c.txt'), 'nowy\n');
	git(work, 'add', '-A');
	const testedNs = git(work, 'diff', '--cached', '--name-status', '-M', base) + '\n';
	const patch = execFileSync('git', ['-C', work, 'diff', '--cached', '--binary', base], { env, encoding: 'utf8' });
	const publish = async (name) => {
		const dir = mkdtempSync(join(tmpdir(), `pub-${name}-`));
		execFileSync('git', ['clone', '-q', '--branch', 'main', origin, dir], { env });
		const mainSha = git(dir, 'rev-parse', 'HEAD');
		const r = await prepareBranch({ dir, branch: `automation/issue-${name}`, base, mainSha, patch, testedNs, opts: { env } });
		return { dir, mainSha, ...r };
	};

	// (1) main bez zmian – gałąź na base jak dotąd.
	const r1 = await publish('same');
	assert.equal(r1.moved, false);
	assert.equal(r1.pubBase, base);

	// (2) main zmienił inne pliki (w tym workflow) – gałąź na nowym main, ten sam zestaw zmian, workflow z main.
	writeFileSync(join(origin, '.github/workflows/deploy.yml'), 'v2\n');
	writeFileSync(join(origin, 'b.txt'), 'b2\n');
	git(origin, 'commit', '-q', '-am', 'CI na main');
	const r2 = await publish('moved');
	assert.equal(r2.moved, true);
	assert.equal(r2.pubBase, r2.mainSha);
	assert.notEqual(r2.pubBase, base);
	assert.equal(git(r2.dir, 'diff', '--cached', '--name-only', r2.mainSha), 'a.txt\nc.txt', 'względem main tylko zmiany kodera – workflow nietknięty');

	// (2b) main zmienił ten sam plik w innym miejscu – scalenie trójstronne przechodzi.
	writeFileSync(join(origin, 'a.txt'), 'jeden\ndwa\ntrzy\ncztery\npięć\nsześć\nsiedem\nosiem\n');
	git(origin, 'commit', '-q', '-am', 'dalej w a.txt');
	const r2b = await publish('3way');
	assert.equal(r2b.moved, true);
	assert.match(git(r2b.dir, 'show', ':a.txt'), /^jeden\nDWA\ntrzy\ncztery/);

	// (3) konflikt z nowym main – PublishConflict z nazwą pliku i podpowiedzią.
	writeFileSync(join(origin, 'a.txt'), 'jeden\nDWIE\ntrzy\ncztery\npięć\nsześć\nsiedem\nosiem\n');
	git(origin, 'commit', '-q', '-am', 'konflikt');
	await assert.rejects(publish('conflict'), (e) => e instanceof PublishConflict && /a\.txt/.test(e.message) && /automation:ready/.test(e.message));

	n++;
	console.log('✔ publikacja (#192): gałąź na aktualnym main, łatka przeniesiona; konflikt → czytelny komunikat');
}

// #192: powód odrzuconego pusha z wyjścia gita, zamiast zgadywania „może już istnieje?”.
{
	const wf = ' ! [remote rejected] HEAD -> automation/issue-188 (refusing to allow a GitHub App to create or update workflow `.github/workflows/deploy.yml` without `workflows` permission)\nerror: failed to push some refs to \'https://github.com/swider8814/proem-quiz.git\'';
	const m = pushFailureReason(wf, 'automation/issue-188', '/runs/x/run.log');
	assert.match(m, /plikiem workflow `\.github\/workflows\/deploy\.yml`/);
	assert.match(m, /automation:ready/);
	assert.match(m, /\/runs\/x\/run\.log/);
	assert.ok(!/może już istnieje/.test(m));
	const other = pushFailureReason('remote: Internal Server Error\nfatal: unable to access', 'automation/issue-1', 'L');
	assert.match(other, /Internal Server Error/);
	assert.ok(!/workflows/.test(other));
	assert.match(pushFailureReason('', 'b', 'L'), /brak komunikatu gita/);
	assert.deepEqual(conflictFilesFrom("error: patch failed: src/a.ts:12\nApplied patch to 'src/b.ts' with conflicts.\nerror: c.txt: already exists in index\nerror: patch failed: src/a.ts:30"), ['src/a.ts', 'src/b.ts', 'c.txt']);
	n++;
	console.log('✔ odrzucony push (#192): prawdziwy powód z gita, przy workflow – wyjaśnienie i ponowienie');
}

// 13.12: licznik prób – ręczne zerowanie i zwrot próby po konflikcie łatki z nowszym main.
{
	const st = new State(mkdtempSync(join(tmpdir(), 'attempts-')));
	st.update((d) => {
		d.attempts[233] = 2;
		d.attempts[5] = 1;
	});
	assert.equal(st.refundAttempt(233), 1);
	assert.equal(st.data.attempts[233], 1);
	assert.equal(st.refundAttempt(233), 0);
	assert.equal(st.data.attempts[233], undefined);
	assert.equal(st.refundAttempt(233), 0, 'zwrot przy zerze nie schodzi poniżej zera');
	st.update((d) => {
		d.attempts[233] = 2;
	});
	const exhausted = humanNoticeKey(233, 2, exhaustedReason({ maxAutoAttempts: 2 }));
	assert.equal(st.once(exhausted), true);
	assert.equal(st.once('issue:2330:try:2:human:abc'), true);
	assert.equal(st.resetAttempts(233), 2);
	assert.equal(st.data.attempts[233], undefined);
	assert.equal(st.once(exhausted), true, 'po wznowieniu kolejne wyczerpanie znów dostaje komentarz');
	assert.equal(st.once('issue:2330:try:2:human:abc'), false, 'powiadomienia innego zgłoszenia (wspólny początek numeru) zostają');
	assert.equal(st.data.attempts[5], 1, 'inne zgłoszenia bez zmian');
	assert.equal(DEFAULTS.maxOpenPrs, 1);
	assert.equal(exhaustedReason({ maxAutoAttempts: 2 }), 'wyczerpane próby (2)');
	n++;
	console.log('✔ licznik prób: zerowanie, zwrot po konflikcie z main, zgłoszenia po kolei (maxOpenPrs 1)');
}

console.log(`\nautonomy: ${n} testów OK`);

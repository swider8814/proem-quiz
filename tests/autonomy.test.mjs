// Testy automatyzacji (infra/autonomy): polityka ścieżek, JWT GitHub App, werdykty Opiekuna PR.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { globToRegExp, classifyChanges, parseNameStatus, parseModeChanges, changesFromPullFiles } from '../infra/autonomy/lib/policy.mjs';
import { appJwt } from '../infra/autonomy/lib/github.mjs';
import { cleanEnv } from '../infra/autonomy/lib/sh.mjs';
import { DEFAULTS } from '../infra/autonomy/lib/config.mjs';
import { checksVerdict, codexVerdict } from '../infra/autonomy/keeper/run-once.mjs';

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

t('Codex: odpowiedź sprzed prośby się nie liczy; uwagi w kodzie wygrywają z „bez uwag”; limit', () => {
	const codex = DEFAULTS.codex;
	const at = '2026-12-05T10:00:00Z';
	const u = { login: codex.login };
	const clean = { user: u, created_at: '2026-12-05T10:05:00Z', body: 'Codex Review: Didn’t find any major issues. 👍' };
	const old = { ...clean, created_at: '2026-12-05T09:00:00Z' };
	const inline = { user: u, created_at: '2026-12-05T10:06:00Z', body: 'P1: …' };
	const none = { issueComments: [], reviews: [], reviewComments: [] };
	assert.equal(codexVerdict({ ...none, issueComments: [old] }, codex, at), 'pending');
	assert.equal(codexVerdict({ ...none, issueComments: [clean] }, codex, at), 'clean');
	assert.equal(codexVerdict({ ...none, issueComments: [clean], reviewComments: [inline] }, codex, at), 'findings');
	assert.equal(codexVerdict({ ...none, issueComments: [{ ...clean, body: 'You have reached your Codex usage limit.' }] }, codex, at), 'limit');
	assert.equal(codexVerdict({ ...none, issueComments: [{ ...clean, user: { login: 'ktos' } }] }, codex, at), 'pending');
});

console.log(`\nautonomy: ${n} testów OK`);

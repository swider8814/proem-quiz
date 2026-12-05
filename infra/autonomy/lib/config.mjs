// Konfiguracja hosta: zaufany plik poza repo (domyślnie ~/.config/proem/autonomy.json).
// Polityka (ścieżki, checki, limity) pochodzi WYŁĄCZNIE z tego pliku, nigdy z gałęzi ani issue.
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

const HOME = homedir();

export const DEFAULTS = {
	repo: 'swider8814/proem-quiz',
	appId: null,
	installationId: null,
	privateKeyPath: join(HOME, '.config/proem/app.pem'),
	anthropicEnvPath: join(HOME, '.config/proem/anthropic.env'),
	trustedCheckout: join(HOME, 'trusted'),
	workRoot: join(HOME, 'runs'),
	stateDir: join(HOME, '.local/state/proem-autonomy'),
	npmCache: join(HOME, '.cache/proem-npm'),
	chromePath: null,
	baseBranch: 'main',
	branchPrefix: 'automation/issue-',
	requiredChecks: ['check', 'image-smoke'],
	mergeMethod: 'squash',
	autoMergePaths: ['docs/rehearsal-16-12.md'],
	protectedPaths: [
		'.github/**',
		'.claude/**',
		'AGENTS.md',
		'CLAUDE.md',
		'scripts/**',
		'infra/**',
		'Dockerfile',
		'docker-compose*.yml',
		'.dockerignore',
		'package.json',
		'package-lock.json',
		'drizzle/**',
		'drizzle.config.ts',
		'src/lib/server/db/**',
		'src/lib/server/auth*',
		'src/hooks.server.*',
		'server/**',
		'.env*'
	],
	labels: {
		ready: 'automation:ready',
		running: 'automation:running',
		needsHuman: 'automation:needs-human',
		hold: 'keeper:hold'
	},
	roles: { code: { label: 'role:code', maxWorkers: 1 } },
	budgets: { monthlyProviderCap: 200, pauseAt: 160, perRun: 4 },
	maxAutoAttempts: 2,
	codex: {
		login: 'chatgpt-codex-connector[bot]',
		requestBody: '@codex review',
		cleanPattern: "Didn't find any major issues",
		limitPattern: 'usage limit',
		waitMinutes: 20
	},
	claude: {
		bin: 'claude',
		timeoutMinutes: 30,
		args: [
			'-p',
			'--permission-mode', 'acceptEdits',
			'--tools', 'Read,Glob,Grep,Edit,Write',
			'--output-format', 'json'
		]
	},
	tests: [
		['npm', 'ci'],
		['npm', 'run', 'check'],
		['npm', 'run', 'build'],
		['npm', 'test'],
		['npm', 'run', 'test:e2e'],
		['npm', 'run', 'test:ui']
	],
	pauseFiles: {
		supervisor: 'SUPERVISOR_PAUSE',
		merge: 'MERGE_PAUSE'
	}
};

export function loadConfig(path = process.env.PROEM_AUTONOMY_CONFIG ?? join(HOME, '.config/proem/autonomy.json')) {
	if (!existsSync(path)) throw new Error(`Brak konfiguracji hosta: ${path} (wzór: infra/autonomy/policy.example.json)`);
	const user = JSON.parse(readFileSync(path, 'utf8'));
	const cfg = { ...DEFAULTS, ...user };
	for (const k of ['labels', 'budgets', 'codex', 'claude', 'pauseFiles']) cfg[k] = { ...DEFAULTS[k], ...(user[k] ?? {}) };
	if (!cfg.appId || !cfg.installationId) throw new Error('Konfiguracja: ustaw appId i installationId');
	cfg.configPath = path;
	return cfg;
}

/** KEY=VALUE z pliku env (bez interpretacji powłoki). */
export function readEnvFile(path) {
	const env = {};
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
		if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
	}
	return env;
}

export function isPaused(cfg, kind) {
	const name = cfg.pauseFiles[kind];
	return process.env[name] === '1' || existsSync(join(cfg.stateDir, name));
}

// ── Stan (dzierżawy, idempotencja, koszt) ─────────────────────────────────────

export class State {
	constructor(dir) {
		this.dir = dir;
		this.file = join(dir, 'state.json');
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		this.data = existsSync(this.file)
			? JSON.parse(readFileSync(this.file, 'utf8'))
			: { leases: {}, published: {}, reviewRequests: {}, notices: {}, costs: {}, attempts: {} };
		for (const k of ['leases', 'published', 'reviewRequests', 'notices', 'costs', 'attempts']) this.data[k] ??= {};
	}

	save() {
		const tmp = `${this.file}.tmp`;
		writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
		renameSync(tmp, this.file);
	}

	monthKey(d = new Date()) {
		return d.toISOString().slice(0, 7);
	}

	addCost(usd) {
		const k = this.monthKey();
		this.data.costs[k] = Math.round(((this.data.costs[k] ?? 0) + usd) * 10000) / 10000;
		this.save();
	}

	monthCost() {
		return this.data.costs[this.monthKey()] ?? 0;
	}

	/** Jedna wiadomość na (klucz) – np. `pr:12:sha:abc:red-ci`; zwraca true, gdy jeszcze nie wysłana. */
	once(key) {
		if (this.data.notices[key]) return false;
		this.data.notices[key] = new Date().toISOString();
		this.save();
		return true;
	}
}

/** Blokada na jeden bieg danego procesu (supervisor / keeper). Martwy PID = blokada przeterminowana. */
export function acquireLock(dir, name) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const path = join(dir, `${name}.lock`);
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const fd = openSync(path, 'wx', 0o600);
			writeFileSync(fd, String(process.pid));
			closeSync(fd);
			return () => {
				try {
					unlinkSync(path);
				} catch {}
			};
		} catch (e) {
			if (e.code !== 'EEXIST') throw e;
			const pid = Number(readFileSync(path, 'utf8'));
			let alive = false;
			try {
				process.kill(pid, 0);
				alive = true;
			} catch {}
			if (alive) return null;
			unlinkSync(path);
		}
	}
	return null;
}

export function ensureDir(p) {
	mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
}

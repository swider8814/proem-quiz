// Konfiguracja hosta: zaufany plik poza repo (domyślnie ~/.config/proem/autonomy.json).
// Polityka (ścieżki, checki, limity) pochodzi WYŁĄCZNIE z tego pliku, nigdy z gałęzi ani issue.
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { stopChildren } from './sh.mjs';

const HOME = homedir();

export const DEFAULTS = {
	repo: 'swider8814/proem-quiz',
	appId: null,
	installationId: null,
	privateKeyPath: join(HOME, '.config/proem/app.pem'),
	anthropicEnvPath: join(HOME, '.config/proem/anthropic.env'),
	// Codex nie odpowiada botom (wymaga konta połączonego z Codexem). Prośbę „@codex review” wysyła więc
	// fine-grained token właściciela: tylko to repo, tylko Pull requests: write. Plik: CODEX_REQUEST_TOKEN=…
	codexRequesterEnvPath: join(HOME, '.config/proem/codex-requester.env'),
	trustedCheckout: join(HOME, 'trusted'),
	workRoot: join(HOME, 'runs'),
	// Kod kodera, Claude i testy działają jako osobny użytkownik bez dostępu do ~worker
	// (klucze, stan, zaufany checkout). Katalog: proem-test:worker, tryb 2770.
	sandboxUser: 'proem-test',
	sandboxRoot: '/srv/proem-runs',
	stateDir: join(HOME, '.local/state/proem-autonomy'),
	npmCache: '/srv/proem-runs/.npm-cache',
	chromePath: null,
	baseBranch: 'main',
	branchPrefix: 'automation/issue-',
	requiredChecks: ['check', 'image-smoke'],
	mergeMethod: 'squash',
	// Auto-merge: wszystko poza ścieżkami chronionymi (decyzja właściciela, #142). Plik hosta może zawęzić listę.
	autoMergePaths: ['**'],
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
		// Baza: połączenie i migracje zawsze człowiek; schema.ts (typy danych pytań) może iść automatycznie –
		// zmiana schematu tabel i tak wymaga migracji w drizzle/**, która trafia do człowieka.
		'src/lib/server/db/index.ts',
		// Konta, sesje, 2FA, kontrola dostępu.
		'src/lib/server/auth*',
		'src/lib/server/auth/**',
		'src/hooks.server.*',
		'src/routes/panel/2fa-setup/**',
		'src/routes/panel/security/**',
		'src/routes/login/**',
		'src/routes/invite/**',
		'src/routes/logout/**',
		'src/routes/reset/**',
		'src/routes/panel/users/**',
		'src/routes/media/**',
		'src/routes/game-media/**',
		'src/lib/server/media-access.ts',
		'src/lib/server/users.ts',
		// Proces serwera i sieć. Silnik gry (server/game/**, server/realtime.js) może iść automatycznie.
		'server/index.js',
		'server/net.js',
		'server/cli.js',
		'.env*'
	],
	labels: {
		ready: 'automation:ready',
		running: 'automation:running',
		needsHuman: 'automation:needs-human',
		hold: 'keeper:hold',
		report: 'automation:report'
	},
	roles: { code: { label: 'role:code', maxWorkers: 1 } },
	budgets: { monthlyProviderCap: 200, pauseAt: 160, perRun: 4 },
	// Sprzątanie: piaskownica usuwana po każdym biegu, logi po keepLogsDays; bez biegu poniżej minFreeGb.
	cleanup: { keepLogsDays: 14, minFreeGb: 3, warnFreeGb: 5 },
	maxAutoAttempts: 2,
	// Automatyczne poprawki PR-ów (#142): odświeżenie po konflikcie z main, poprawki do uwag Codexa,
	// jedna dodatkowa próba kodera po nieudanych testach. Po wyczerpaniu limitu – człowiek.
	fixes: { maxRefresh: 2, maxCodexRounds: 2, maxTestFixes: 1 },
	// Nowe zgłoszenie dopiero, gdy otwartych PR-ów automatu jest mniej niż tyle. 1 = zgłoszenia po kolei: bieg zawsze
	// startuje od main z poprzednim PR-em już scalonym, więc nie ma konfliktów między równoległymi PR-ami (13.12).
	maxOpenPrs: 1,
	// Raport dzienny w jednym issue (etykieta automation:report); issue: numer albo null = załóż samo.
	report: { issue: null, hourUtc: 4 },
	codex: {
		login: 'chatgpt-codex-connector[bot]',
		requestBody: '@codex review',
		cleanPattern: "Didn't find any major issues",
		limitPattern: 'usage limit',
		notConnectedPattern: 'create a Codex account',
		// Uwagi o najwyższym priorytecie (odznaka „P1” w komentarzu Codexa): poprawka automatyczna, ale scalenie człowiek.
		p1Pattern: 'P1 Badge',
		waitMinutes: 20,
		// Limit Codexa lub brak odpowiedzi: nowa prośba po 60, 120, 240, 240… min, łącznie do 24 h.
		retryMinutes: [60, 120, 240],
		retryForHours: 24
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
	for (const k of ['labels', 'budgets', 'codex', 'claude', 'pauseFiles', 'cleanup', 'fixes', 'report']) cfg[k] = { ...DEFAULTS[k], ...(user[k] ?? {}) };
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
// Supervisor i Opiekun działają równolegle i dzielą jeden plik stanu. Każdy zapis to
// odczyt–modyfikacja–zapis pod wspólną blokadą `state.lock`, więc żaden nie nadpisze cudzych zmian.

// fixQueue: zlecone poprawki PR-ów { [pr]: { kind, sha, at, ... } }; fixes: liczniki rund per PR;
// humanReview: PR-y po poprawce uwag P1 (scala człowiek); fixLog: historia do raportu dziennego.
const EMPTY = () => ({ leases: {}, published: {}, reviewRequests: {}, notices: {}, costs: {}, attempts: {}, codexRetries: {}, fixQueue: {}, fixes: {}, humanReview: {}, fixLog: [] });

export class State {
	constructor(dir) {
		this.dir = dir;
		this.file = join(dir, 'state.json');
		this.lockFile = join(dir, 'state.lock');
		mkdirSync(dir, { recursive: true, mode: 0o700 });
	}

	/** Świeży odczyt (zawsze z dysku). */
	get data() {
		const d = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : EMPTY();
		for (const [k, v] of Object.entries(EMPTY())) d[k] ??= v;
		return d;
	}

	/** Atomowa zmiana: blokada → świeży odczyt → fn(data) → zapis. Zwraca wynik fn. */
	update(fn) {
		const deadline = Date.now() + 10_000;
		let fd;
		for (;;) {
			try {
				fd = openSync(this.lockFile, 'wx', 0o600);
				break;
			} catch (e) {
				if (e.code !== 'EEXIST') throw e;
				// Blokada starsza niż 30 s = po awarii procesu.
				try {
					if (Date.now() - statSync(this.lockFile).mtimeMs > 30_000) unlinkSync(this.lockFile);
				} catch {}
				if (Date.now() > deadline) throw new Error('Nie udało się zablokować state.json w 10 s');
				Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
			}
		}
		try {
			const d = this.data;
			const out = fn(d);
			const tmp = `${this.file}.${process.pid}.tmp`;
			writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
			renameSync(tmp, this.file);
			return out;
		} finally {
			closeSync(fd);
			try {
				unlinkSync(this.lockFile);
			} catch {}
		}
	}

	/**
	 * Zeruje licznik prób zgłoszenia (ręczne wznowienie po „wyczerpane próby”) i zaczyna nowy cykl powiadomień:
	 * klucze „oddaję człowiekowi” zależą od numeru próby, więc bez ich usunięcia kolejne wyczerpanie po wznowieniu
	 * nie dostałoby komentarza (uwaga Codexa w #239). Zwraca poprzednią wartość licznika.
	 */
	resetAttempts(issue) {
		return this.update((d) => {
			const before = d.attempts[issue] ?? 0;
			delete d.attempts[issue];
			const prefix = `issue:${issue}:try:`;
			for (const k of Object.keys(d.notices)) if (k.startsWith(prefix)) delete d.notices[k];
			return before;
		});
	}

	/** Oddaje jedną próbę – bieg przepadł nie z winy zadania (np. konflikt łatki z main, który przesunął się w trakcie). */
	refundAttempt(issue) {
		return this.update((d) => {
			const left = Math.max(0, (d.attempts[issue] ?? 0) - 1);
			if (left) d.attempts[issue] = left;
			else delete d.attempts[issue];
			return left;
		});
	}

	monthKey(d = new Date()) {
		return d.toISOString().slice(0, 7);
	}

	addCost(usd) {
		const k = this.monthKey();
		this.update((d) => {
			d.costs[k] = Math.round(((d.costs[k] ?? 0) + usd) * 10000) / 10000;
		});
	}

	monthCost() {
		return this.data.costs[this.monthKey()] ?? 0;
	}

	/** Jedna wiadomość na klucz – np. `pr:12:abc:red-ci`; zwraca true, gdy jeszcze nie wysłana. */
	once(key) {
		return this.update((d) => {
			if (d.notices[key]) return false;
			d.notices[key] = new Date().toISOString();
			return true;
		});
	}
}

/**
 * Czy blokada `path` należy do żywego biegu? Pusty lub uszkodzony plik (proces przerwany między założeniem
 * pliku a wpisaniem PID-u) był wcześniej czytany jako PID 0, a `kill(0)` zawsze się udaje – blokada nigdy
 * nie wygasała i Opiekun stał godzinami. Teraz: PID musi być liczbą > 1, a na Linuksie proces musi być
 * biegiem automatu (`run-once.mjs` w linii poleceń) – PID mógł zostać ponownie przydzielony innemu procesowi.
 */
export function lockHolderAlive(path, { now = Date.now(), graceMs = 10_000 } = {}) {
	let text = '';
	let mtime = now;
	try {
		text = readFileSync(path, 'utf8').trim();
		mtime = statSync(path).mtimeMs;
	} catch {
		return false;
	}
	const pid = Number(text);
	// Świeżo założony plik może jeszcze nie mieć PID-u – chwilę czekamy, potem uznajemy za martwy.
	if (text === '') return now - mtime < graceMs;
	if (!Number.isInteger(pid) || pid <= 1) return false;
	try {
		process.kill(pid, 0);
	} catch (e) {
		if (e.code !== 'EPERM') return false;
	}
	const cmdline = `/proc/${pid}/cmdline`;
	if (!existsSync('/proc/self/cmdline')) return true; // poza Linuksem: wystarczy żywy PID
	try {
		return readFileSync(cmdline, 'utf8').includes('run-once.mjs');
	} catch {
		return false;
	}
}

/** Blokada na jeden bieg danego procesu (supervisor / keeper). Martwy, pusty lub cudzy PID = blokada przeterminowana. */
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
			if (lockHolderAlive(path)) return null;
			try {
				unlinkSync(path);
			} catch {}
		}
	}
	return null;
}

/**
 * Bezpiecznik: bieg, który wisi dłużej niż `minutes`, kończy się sam (blokada znika razem z procesem).
 * Najpierw zatrzymuje trwające polecenia (koder, testy) – przy ręcznym uruchomieniu nie ma systemd, który
 * posprzątałby grupę procesów, a ich limity czasu obsługiwał właśnie kończony proces (review Codexa).
 */
export function watchdog(minutes, log = console.error, { exit = (c) => process.exit(c), graceMs = 10_000 } = {}) {
	const t = setTimeout(async () => {
		log(`Bieg trwa dłużej niż ${minutes} min – zatrzymuję polecenia i przerywam (bezpiecznik).`);
		try {
			await stopChildren(graceMs);
		} finally {
			exit(3);
		}
	}, minutes * 60_000);
	t.unref();
	return t;
}

export function ensureDir(p) {
	mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
}

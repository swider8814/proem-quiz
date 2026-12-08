// Uruchamianie poleceń bez powłoki, z jawnie zbudowanym środowiskiem.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, isAbsolute } from 'node:path';

const SAFE_PATH = ['/usr/local/bin', '/usr/bin', '/bin'];

/** Pełna ścieżka polecenia z bezpiecznego PATH (sudo i tak go nadpisuje). */
export function resolveCmd(cmd) {
	if (isAbsolute(cmd)) return cmd;
	for (const d of SAFE_PATH) if (existsSync(join(d, cmd))) return join(d, cmd);
	return cmd;
}

/**
 * Czyste środowisko: tylko to, co podane. Nie dziedziczy GH_TOKEN, ANTHROPIC_API_KEY,
 * SSH_AUTH_SOCK, DOCKER_HOST ani konfiguracji gita użytkownika.
 */
export function cleanEnv(home, extra = {}) {
	return {
		PATH: '/usr/local/bin:/usr/bin:/bin',
		HOME: home,
		LANG: 'C.UTF-8',
		TZ: 'Europe/Warsaw',
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_TERMINAL_PROMPT: '0',
		CI: '1',
		...extra
	};
}

// Ubuntu 26.04 ma sudo-rs, które nie przekazuje środowiska (-E jest ignorowane) i czyści je
// do minimum. Zmienne (w tym klucz API) idą więc przez stdin jako KEY=VAL zakończone bajtem NUL,
// a pusty wpis kończy blok. Ten mały launcher eksportuje je i przekazuje resztę stdin poleceniu.
// `read` w bash czyta z potoku bajt po bajcie, więc nie zjada wejścia przeznaczonego dla polecenia.
export const SANDBOX_LAUNCHER = 'while IFS= read -r -d "" kv && [ -n "$kv" ]; do export "$kv"; done; exec "$@"';

/** Wywołanie w piaskownicy: argumenty bez sekretów + blok środowiska na początku stdin. */
export function sandboxInvocation(asUser, cmd, args, env, input) {
	const block = Object.entries(env)
		.filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
		.map(([k, v]) => `${k}=${String(v).replace(/\0/g, '')}\0`)
		.join('');
	return {
		bin: '/usr/bin/sudo',
		argv: ['-n', '-u', asUser, '--', '/bin/bash', '-c', SANDBOX_LAUNCHER, 'proem-sandbox', resolveCmd(cmd), ...args],
		stdin: `${block}\0${input ?? ''}`
	};
}

/** Trwające polecenia (dla bezpiecznika czasu – zatrzymuje je przed wyjściem procesu automatu). */
export const activeChildren = new Set();

/** SIGTERM do wszystkich trwających poleceń, po `graceMs` SIGKILL; czeka na ich zamknięcie. */
export async function stopChildren(graceMs = 10_000) {
	const kids = [...activeChildren];
	if (!kids.length) return;
	const closed = Promise.all(kids.map((c) => new Promise((r) => (c.exitCode !== null || c.signalCode !== null ? r() : c.once('close', r)))));
	for (const c of kids) c.kill('SIGTERM'); // sudo przekazuje SIGTERM do procesu w piaskownicy
	const timer = setTimeout(() => kids.forEach((c) => c.kill('SIGKILL')), graceMs);
	await Promise.race([closed, new Promise((r) => setTimeout(r, graceMs + 5_000))]);
	clearTimeout(timer);
}

/**
 * @returns {Promise<{code:number, stdout:string, stderr:string, ms:number}>}
 * `log` – plik, do którego dopisywane jest wyjście (stdout+stderr).
 * `secretValues` – napisy wycinane z logu (np. tokeny), gdyby polecenie je wypisało.
 */
export function run(cmd, args, { cwd, env, timeoutMs = 30 * 60_000, input, log, secretValues = [], asUser } = {}) {
	return new Promise((resolve) => {
		const t0 = Date.now();
		let out;
		if (log) {
			mkdirSync(dirname(log), { recursive: true, mode: 0o700 });
			out = createWriteStream(log, { flags: 'a', mode: 0o600 });
			out.write(`\n$ ${cmd} ${args.join(' ')}\n`);
		}
		const scrub = (s) => secretValues.filter(Boolean).reduce((acc, v) => acc.split(v).join('***'), s);
		// asUser: osobny użytkownik piaskownicy (sudoers: worker ALL=(proem-test) NOPASSWD: ALL).
		// Środowisko idzie przez stdin (sandboxInvocation), nie przez argumenty – klucza nie widać w `ps`.
		const sb = asUser ? sandboxInvocation(asUser, cmd, args, env, input) : null;
		const [bin, argv] = sb ? [sb.bin, sb.argv] : [cmd, args];
		const child = spawn(bin, argv, { cwd, env: sb ? { PATH: env.PATH, LANG: env.LANG } : env, stdio: ['pipe', 'pipe', 'pipe'] });
		activeChildren.add(child);
		// Dekodowanie UTF-8 na całym strumieniu: znak wielobajtowy (ł, ą, ukraińskie litery) przecięty na granicy
		// porcji danych nie może zamienić się w „�”. Tak psuła się łatka do publikacji (#155: `git apply` odrzucał
		// pliki Pomocy i tłumaczeń, bo w środku łatki pojawiały się znaki zastępcze).
		child.stdout.setEncoding('utf8');
		child.stderr.setEncoding('utf8');
		let stdout = '';
		let stderr = '';
		child.stdout.on('data', (d) => {
			stdout += d;
			out?.write(scrub(String(d)));
		});
		child.stderr.on('data', (d) => {
			stderr += d;
			out?.write(scrub(String(d)));
		});
		const timer = setTimeout(() => {
			stderr += `\n[timeout po ${Math.round(timeoutMs / 1000)} s]`;
			child.kill('SIGTERM'); // sudo przekazuje SIGTERM do procesu w piaskownicy
			setTimeout(() => child.kill('SIGKILL'), 10_000).unref();
		}, timeoutMs);
		child.on('error', (e) => {
			stderr += String(e);
		});
		child.on('close', (code) => {
			activeChildren.delete(child);
			clearTimeout(timer);
			const ms = Date.now() - t0;
			out?.write(`[kod wyjścia ${code ?? 'null'} po ${Math.round(ms / 1000)} s]\n`);
			out?.end();
			resolve({ code: code ?? 1, stdout, stderr, ms });
		});
		child.stdin.on('error', () => {}); // polecenie mogło skończyć się przed odczytem całego wejścia
		if (sb) child.stdin.end(sb.stdin);
		else if (input != null) child.stdin.end(input);
		else child.stdin.end();
	});
}

export async function must(cmd, args, opts) {
	const r = await run(cmd, args, opts);
	if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} → kod ${r.code}: ${r.stderr.slice(-500)}`);
	return r;
}

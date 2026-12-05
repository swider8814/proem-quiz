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
		// asUser: osobny użytkownik piaskownicy (sudoers: worker ALL=(proem-test) NOPASSWD:SETENV: ALL).
		// Środowisko idzie przez -E (nie przez argumenty, więc klucz nie jest widoczny w `ps`).
		const [bin, argv] = asUser ? ['/usr/bin/sudo', ['-n', '-E', '-u', asUser, '--', resolveCmd(cmd), ...args]] : [cmd, args];
		const child = spawn(bin, argv, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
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
			clearTimeout(timer);
			const ms = Date.now() - t0;
			out?.write(`[kod wyjścia ${code ?? 'null'} po ${Math.round(ms / 1000)} s]\n`);
			out?.end();
			resolve({ code: code ?? 1, stdout, stderr, ms });
		});
		if (input != null) child.stdin.end(input);
		else child.stdin.end();
	});
}

export async function must(cmd, args, opts) {
	const r = await run(cmd, args, opts);
	if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} → kod ${r.code}: ${r.stderr.slice(-500)}`);
	return r;
}

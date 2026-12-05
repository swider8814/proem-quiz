// GitHub App: JWT → krótko żyjący token instalacji → wywołania REST.
// Token nigdy nie trafia do logów, URL-i Git ani argumentów poleceń.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API = 'https://api.github.com';

function b64url(buf) {
	return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** JWT aplikacji (RS256), ważny 9 minut, z 60 s zapasu na rozjazd zegara. */
export function appJwt(appId, privateKeyPem, now = Math.floor(Date.now() / 1000)) {
	const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
	const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }));
	const signer = createSign('RSA-SHA256');
	signer.update(`${header}.${payload}`);
	return `${header}.${payload}.${b64url(signer.sign(privateKeyPem))}`;
}

/** Czytelna przyczyna błędu sieci z fetch (undici chowa ją w e.cause). */
export function netCause(e) {
	const c = e?.cause;
	if (!c) return String(e?.message ?? e);
	const code = c.code ?? c.name ?? '';
	return `${e.message} (${[code, c.message].filter(Boolean).join(': ')})`;
}

export class GitHubError extends Error {
	constructor(method, path, status, body, accepted) {
		const hint = accepted ? ` (wymagane uprawnienia: ${accepted})` : '';
		super(`${method} ${path} → HTTP ${status}${hint}: ${String(body).slice(0, 300)}`);
		this.status = status;
		this.accepted = accepted;
	}
}

export class GitHub {
	constructor(cfg) {
		this.cfg = cfg;
		this.repo = cfg.repo;
		this.token = null;
		this.tokenExp = 0;
		this.slug = null;
	}

	async #raw(method, path, { body, auth, accept, retry } = {}) {
		// Chwilowe błędy sieci (reset połączenia, DNS, timeout) ponawiamy z przerwą: zawsze dla
		// GET/PUT/DELETE/PATCH (idempotentne), dla POST tylko gdy wywołujący na to pozwolił.
		const canRetry = retry ?? method !== 'POST';
		for (let attempt = 1; ; attempt++) {
			try {
				return await this.#once(method, path, { body, auth, accept });
			} catch (e) {
				if (e instanceof GitHubError || !canRetry || attempt >= 4) {
					if (!(e instanceof GitHubError)) e.message = `${method} ${path.replace(API, '')}: ${netCause(e)}`;
					throw e;
				}
				await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
			}
		}
	}

	async #once(method, path, { body, auth, accept } = {}) {
		const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
			method,
			headers: {
				Accept: accept ?? 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2022-11-28',
				'User-Agent': 'proem-autonomy',
				Authorization: `Bearer ${auth}`,
				...(body ? { 'Content-Type': 'application/json' } : {})
			},
			body: body ? JSON.stringify(body) : undefined
		});
		const text = await res.text();
		if (!res.ok) {
			throw new GitHubError(method, path.replace(API, ''), res.status, text, res.headers.get('x-accepted-github-permissions'));
		}
		return { data: text ? JSON.parse(text) : null, headers: res.headers };
	}

	jwt() {
		return appJwt(this.cfg.appId, readFileSync(this.cfg.privateKeyPath, 'utf8'));
	}

	async app() {
		const { data } = await this.#raw('GET', '/app', { auth: this.jwt() });
		this.slug = data.slug;
		return data;
	}

	async installationToken() {
		if (this.token && Date.now() < this.tokenExp - 5 * 60_000) return this.token;
		const { data } = await this.#raw('POST', `/app/installations/${this.cfg.installationId}/access_tokens`, {
			auth: this.jwt(),
			retry: true,
			body: { repositories: [this.repo.split('/')[1]] }
		});
		this.token = data.token;
		this.permissions = data.permissions ?? {};
		this.tokenExp = Date.parse(data.expires_at);
		return this.token;
	}

	/** `opts.retry: true` – pozwala ponawiać POST, który jest bezpieczny do powtórzenia. */
	async api(method, path, body, opts = {}) {
		const auth = await this.installationToken();
		return (await this.#raw(method, path, { body, auth, retry: opts.retry })).data;
	}

	/** GET ze stronicowaniem (Link: rel="next"). */
	async all(path) {
		const auth = await this.installationToken();
		const out = [];
		let url = `${API}${path}${path.includes('?') ? '&' : '?'}per_page=100`;
		while (url) {
			const { data, headers } = await this.#raw('GET', url, { auth });
			out.push(...(Array.isArray(data) ? data : (data.check_runs ?? data.items ?? [])));
			url = headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
		}
		return out;
	}

	r(path) {
		return `/repos/${this.repo}${path}`;
	}

	/** Login bota w komentarzach i commitach: <slug>[bot]. */
	async botLogin() {
		if (!this.slug) await this.app();
		return `${this.slug}[bot]`;
	}

	/** Nagłówek dla `git -c http.extraHeader=…` – przekazywany przez zmienną środowiskową, nie argument. */
	async gitAuthHeader() {
		const token = await this.installationToken();
		return `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
	}

	async addLabels(issue, labels) {
		await this.api('POST', this.r(`/issues/${issue}/labels`), { labels });
	}

	async removeLabel(issue, label) {
		try {
			await this.api('DELETE', this.r(`/issues/${issue}/labels/${encodeURIComponent(label)}`));
		} catch (e) {
			if (e.status !== 404) throw e;
		}
	}

	async comment(issue, body) {
		return this.api('POST', this.r(`/issues/${issue}/comments`), { body });
	}
}

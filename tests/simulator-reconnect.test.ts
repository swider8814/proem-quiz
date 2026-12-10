// Symulator graczy (#182): boty wracają same po nieplanowanym rozłączeniu (jak telefony) i zapisują powód.
// Fałszywe gniazdo i ręczne timery – bez serwera i bez czekania na prawdziwy czas.
//   npx tsx tests/simulator-reconnect.test.ts
import type { Socket } from 'socket.io-client';
import { createSimulator, MAX_REJOIN_ATTEMPTS, type Timers } from '../src/lib/game/bots.ts';
import { finish, ok } from './_helpers.mjs';

type Fn = (...a: any[]) => void;
type Ack = (err: unknown, res?: unknown) => void;
const flush = () => new Promise<void>((r) => setImmediate(() => setImmediate(r)));

/** Timery z ręcznie przesuwanym czasem. */
function fakeTimers() {
	let now = 0;
	let seq = 0;
	const queue = new Map<number, { at: number; fn: () => void }>();
	const timers: Timers = {
		set(fn, ms) {
			const id = ++seq;
			queue.set(id, { at: now + ms, fn });
			return id;
		},
		clear(id) {
			queue.delete(id as number);
		}
	};
	return {
		timers,
		size: () => queue.size,
		async advance(ms: number) {
			const end = now + ms;
			await flush();
			for (;;) {
				let next: [number, { at: number; fn: () => void }] | null = null;
				for (const e of queue) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e;
				if (!next) break;
				queue.delete(next[0]);
				now = next[1].at;
				next[1].fn();
				await flush();
			}
			now = end;
			await flush();
		}
	};
}

class FakeSocket {
	connected = false;
	closed = false;
	private handlers = new Map<string, Fn[]>();
	constructor(private srv: FakeServer) {}
	on(ev: string, fn: Fn) {
		this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]);
		return this;
	}
	once(ev: string, fn: Fn) {
		const w: Fn = (...a) => {
			this.handlers.set(ev, (this.handlers.get(ev) ?? []).filter((f) => f !== w));
			fn(...a);
		};
		return this.on(ev, w);
	}
	fire(ev: string, ...a: unknown[]) {
		for (const f of [...(this.handlers.get(ev) ?? [])]) f(...a);
	}
	timeout() {
		return { emit: (ev: string, arg: unknown, cb: Ack) => this.srv.handle(this, ev, arg as Record<string, unknown>, cb) };
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		const was = this.connected;
		this.connected = false;
		if (was) this.fire('disconnect', 'io client disconnect');
	}
	/** Połączenie zerwane z zewnątrz (proxy, sieć, serwer). */
	cut(reason: string, details?: unknown) {
		if (!this.connected) return;
		this.connected = false;
		this.closed = true;
		this.fire('disconnect', reason, details);
	}
}

type QState = 'lobby' | 'question' | 'reveal';
class FakeServer {
	sockets: FakeSocket[] = [];
	players = new Map<string, { sock: FakeSocket }>();
	answers = new Map<number, Set<string>>();
	state: QState = 'lobby';
	index = 0;
	rejoinError: string | null = null;
	heldRejoins: (() => void)[] | null = null;
	rejoins = 0;
	private seq = 0;

	connect = () => {
		const s = new FakeSocket(this);
		this.sockets.push(s);
		queueMicrotask(() => {
			if (s.closed) return;
			s.connected = true;
			s.fire('connect');
		});
		return s as unknown as Socket;
	};
	stateFor(token: string) {
		const question = { index: this.index, total: 3, type: 'choice', timeLimit: 20, answerCount: 2 };
		if (this.state === 'lobby') return { state: 'lobby' };
		if (this.state === 'question') return { state: 'question', question, answered: this.answers.get(this.index)?.has(token) ?? false };
		return { state: 'reveal', question, result: { correct: this.answers.get(this.index)?.has(token) ?? false } };
	}
	send(token: string) {
		const p = this.players.get(token);
		if (p?.sock.connected) p.sock.fire('state', this.stateFor(token));
	}
	set(state: QState, index = this.index) {
		this.state = state;
		this.index = index;
		for (const token of this.players.keys()) this.send(token);
	}
	handle(sock: FakeSocket, ev: string, arg: Record<string, unknown>, cb: Ack) {
		queueMicrotask(() => {
			if (!sock.connected) return cb(new Error('timeout'));
			if (ev === 'check') return cb(null, { ok: true, nicknameMode: 'random-or-custom', teamMode: false });
			if (ev === 'join') {
				const token = `tok-${++this.seq}`;
				this.players.set(token, { sock });
				cb(null, { ok: true, token });
				return this.send(token);
			}
			if (ev === 'rejoin') {
				this.rejoins++;
				const answer = () => {
					if (!sock.connected) return cb(new Error('timeout'));
					if (this.rejoinError) return cb(null, { error: this.rejoinError });
					const token = String(arg.token);
					const p = this.players.get(token);
					if (!p) return cb(null, { error: 'no-session' });
					p.sock = sock;
					cb(null, { ok: true });
					this.send(token);
				};
				return this.heldRejoins ? void this.heldRejoins.push(answer) : answer();
			}
			if (ev === 'answer') {
				const token = [...this.players].find(([, p]) => p.sock === sock)?.[0];
				if (!token || this.state !== 'question' || arg.index !== this.index) return cb(null, { error: 'closed' });
				const set = this.answers.get(this.index) ?? new Set<string>();
				set.add(token);
				this.answers.set(this.index, set);
				return cb(null, { ok: true });
			}
			cb(null, { error: 'invalid' });
		});
	}
	cutAll(reason: string, details?: unknown) {
		const live = this.sockets.filter((s) => s.connected);
		for (const s of live) s.cut(reason, details);
		return live.length;
	}
	live = () => this.sockets.filter((s) => s.connected).length;
}

function seeded(seed: number) {
	let x = seed;
	return () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
const keys = () => [0, 1, 2].map(() => ({ type: 'choice', correct: [0] }));

async function setup(n: number, seed = 1) {
	const srv = new FakeServer();
	const t = fakeTimers();
	const sim = createSimulator({ pin: '123456', count: n, connect: srv.connect, keys, timers: t.timers, random: seeded(seed), joinSpreadMs: 1000, skipChance: 0 });
	sim.start();
	await t.advance(1500);
	return { srv, t, sim };
}

// ── Wszystkie boty tracą połączenie po wcześniejszym zamknięciu pytania → wracają i grają dalej ──
{
	const N = 20; // z jednym botem, który celowo rozłącza się sam (dropper) – bez wyścigu z powrotem
	const { srv, t, sim } = await setup(N);
	ok(srv.players.size === N && sim.snapshot().connected === N, `powrót: ${N} botów dołączyło`);
	srv.set('question', 0);
	await t.advance(20_000);
	ok(srv.answers.get(0)?.size === N, `powrót: wszystkie boty odpowiedziały na pytanie 1 (${srv.answers.get(0)?.size})`);
	srv.set('reveal', 0);
	const cut = srv.cutAll('transport close', { description: 'websocket connection closed', context: { code: 1006 } });
	ok(cut >= N - 1, `powrót: zerwano ${cut} połączeń`);
	let snap = sim.snapshot();
	ok(snap.errors['disconnect:transport close@reveal'] === cut, `powrót: powód i stan gry w błędach: ${JSON.stringify(snap.errors)}`);
	const withReason = snap.bots.filter((b) => b.disconnect);
	ok(
		withReason.length === cut && withReason.every((b) => b.disconnect!.reason === 'transport close' && b.disconnect!.state === 'reveal' && b.disconnect!.details === 'websocket connection closed, code 1006'),
		'powrót: powód rozłączenia przy bocie (z kodem zamknięcia)'
	);
	ok(snap.bots.filter((b) => b.status === 'offline').length >= cut, 'powrót: boty chwilowo „rozłączone”');
	await t.advance(400);
	ok(srv.rejoins === 0, 'powrót: boty nie wracają od razu (pierwsza próba po 0,5–3 s)');
	await t.advance(6000);
	snap = sim.snapshot();
	ok(snap.errors['rejoin:ok'] === cut, `powrót: wszystkie boty wróciły przez rejoin (${snap.errors['rejoin:ok']}/${cut})`);
	ok(snap.connected === N && srv.live() === N, `powrót: każdy bot ma dokładnie jedno połączenie (${snap.connected}, ${srv.live()})`);
	srv.set('question', 1);
	await t.advance(20_000);
	ok(srv.answers.get(1)?.size === N, `powrót: wszystkie boty odpowiedziały na następne pytanie (${srv.answers.get(1)?.size})`);
	ok(Object.keys(sim.snapshot().errors).every((k) => k === 'rejoin:ok' || k.startsWith('disconnect:')), `powrót: brak innych błędów: ${JSON.stringify(sim.snapshot().errors)}`);
	sim.stop();
	ok(t.size() === 0 && srv.live() === 0, 'powrót: po „Zatrzymaj” brak timerów i połączeń');
}

// ── rejoin zwraca błąd → bot ponawia do limitu, potem „błąd” ──
{
	const N = 3;
	const { srv, t, sim } = await setup(N);
	srv.rejoinError = 'rate-limited';
	srv.cutAll('ping timeout');
	ok(sim.snapshot().errors['disconnect:ping timeout@lobby'] === N, 'ponawianie: powód „ping timeout” w poczekalni');
	await t.advance(10_000);
	ok(srv.rejoins > N && srv.rejoins < N * MAX_REJOIN_ATTEMPTS, `ponawianie: kolejne próby z rosnącym odstępem (${srv.rejoins} po 10 s)`);
	await t.advance(120_000);
	const snap = sim.snapshot();
	ok(srv.rejoins === N * MAX_REJOIN_ATTEMPTS && snap.errors['rejoin:rate-limited'] === N * MAX_REJOIN_ATTEMPTS, `ponawianie: ${MAX_REJOIN_ATTEMPTS} prób na bota (${srv.rejoins})`);
	ok(snap.bots.every((b) => b.status === 'failed'), 'ponawianie: po limicie status „błąd”');
	ok(t.size() === 0 && srv.live() === 0, 'ponawianie: brak timerów i otwartych połączeń po limicie');
	sim.stop();
}

// ── Serwer nie zna gracza (no-session) → bez dalszych prób (nie zużywa limitu nieudanych powrotów na IP) ──
{
	const { srv, t, sim } = await setup(2);
	srv.rejoinError = 'no-session';
	srv.cutAll('transport error');
	await t.advance(120_000);
	ok(srv.rejoins === 2 && sim.snapshot().bots.every((b) => b.status === 'failed'), `no-session: jedna próba na bota, potem „błąd” (${srv.rejoins})`);
	sim.stop();
}

// ── Rozłączenie przez serwer (usunięcie gracza, zastąpienie połączenia) → bot nie wraca, jak telefon ──
{
	const { srv, t, sim } = await setup(2);
	srv.cutAll('io server disconnect');
	await t.advance(60_000);
	const snap = sim.snapshot();
	ok(srv.rejoins === 0 && snap.errors['disconnect:io server disconnect@lobby'] === 2 && snap.bots.every((b) => b.status === 'offline'), 'rozłączenie przez serwer: powód zapisany, bez powrotu');
	sim.stop();
}

// ── stop() w trakcie ponownego łączenia → żaden bot nie wraca, brak wiszących timerów ──
{
	const { srv, t, sim } = await setup(5);
	srv.cutAll('transport close');
	await t.advance(100);
	sim.stop();
	ok(t.size() === 0, 'stop przed powrotem: brak wiszących timerów');
	await t.advance(60_000);
	ok(srv.rejoins === 0 && srv.live() === 0 && sim.snapshot().bots.every((b) => b.status === 'stopped'), 'stop przed powrotem: żaden bot nie wraca');
}
{
	const { srv, t, sim } = await setup(5, 7);
	srv.heldRejoins = [];
	srv.cutAll('transport close');
	await t.advance(4000); // wszystkie boty wysłały rejoin, serwer jeszcze nie odpowiedział
	ok(srv.heldRejoins.length === 5, `stop w trakcie rejoin: boty czekają na odpowiedź (${srv.heldRejoins.length})`);
	sim.stop();
	srv.rejoinError = null;
	for (const answer of srv.heldRejoins) answer();
	await t.advance(60_000);
	const snap = sim.snapshot();
	ok(t.size() === 0 && srv.live() === 0, 'stop w trakcie rejoin: brak timerów i połączeń');
	ok(!snap.errors['rejoin:ok'] && snap.bots.every((b) => b.status === 'stopped'), 'stop w trakcie rejoin: żaden bot nie wraca');
}

process.exit(finish() ? 1 : 0);

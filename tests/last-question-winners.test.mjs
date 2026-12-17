// Po ostatnim pytaniu od razu zwycięzcy (#272): „Dalej” w wynikach ostatniego pytania kończy grę,
// bez pośredniej tablicy wyników. Po wcześniejszych pytaniach tablica zostaje.
//   node tests/last-question-winners.test.mjs
import http from 'node:http';
import { io as connect } from 'socket.io-client';
import { attachRealtime } from '../server/realtime.js';
import { registry } from '../server/game/engine.js';

const server = http.createServer();
attachRealtime(server);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/game`;

let fails = 0;
const ok = (c, m) => { process.stderr.write(`${c ? '✔' : '✘'} ${m}\n`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, arg) => new Promise((r) => s.emit(ev, arg, r));

const q = (id) => ({ id, type: 'choice', prompt: `Pytanie ${id}`, timeLimit: 20, multiplier: 1, data: { answers: ['A', 'B'], correct: [1] } });
const quiz = {
	quizId: 'q-last', title: 'Test końca', locale: 'pl', theme: {}, blockedWords: [],
	settings: { countdown: 0, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
	questions: [q('a'), q('b')]
};
const { pin, hostToken } = registry().create(quiz, 'user-last');

function client(auth) {
	const s = connect(URL, { transports: ['websocket'], ...(auth ? { auth } : {}) });
	s.last = null;
	s.all = [];
	s.on('state', (st) => { s.last = st; s.all.push(st); });
	return s;
}
async function waitFor(s, pred, what) {
	for (let i = 0; i < 200; i++) {
		if (s.last && pred(s.last)) return s.last;
		await sleep(20);
	}
	throw new Error(`timeout: ${what}`);
}

const host = client({ role: 'host', pin, token: hostToken });
await waitFor(host, (s) => s.state === 'lobby', 'poczekalnia');
const p = client();
ok((await emit(p, 'join', { pin, nick: 'Fikcyjny Zenek', deviceId: 'dev-last-1' }))?.ok, 'gracz dołączył');
await waitFor(host, (s) => s.players?.length === 1, 'gracz w poczekalni');

// Pytanie 1 → wyniki → tablica wyników (bez zmian).
await emit(host, 'host:next', {});
await waitFor(host, (s) => s.state === 'question' && s.question?.index === 0, 'pytanie 1');
await emit(host, 'host:skip', {});
await waitFor(host, (s) => s.state === 'reveal' && s.question?.index === 0, 'wyniki pytania 1');
await emit(host, 'host:next', {});
const lb = await waitFor(host, (s) => s.state === 'leaderboard' || s.state === 'ended', 'po wynikach pytania 1');
ok(lb.state === 'leaderboard', `po przedostatnim pytaniu tablica wyników jak dotąd (${lb.state})`);

// Pytanie 2 (ostatnie) → wyniki → od razu koniec gry.
await emit(host, 'host:next', {});
await waitFor(host, (s) => s.state === 'question' && s.question?.index === 1, 'pytanie 2');
await emit(p, 'answer', { index: 1, choice: 1 });
await waitFor(host, (s) => s.state === 'reveal' && s.question?.index === 1, 'wyniki pytania 2');
const seenHost = host.all.length;
const seenPlayer = p.all.length;
const r = await emit(host, 'host:next', {});
ok(r?.ok, 'host:next po ostatnim pytaniu przyjęte');
const end = await waitFor(host, (s) => s.state === 'ended', 'koniec gry');
await waitFor(p, (s) => s.state === 'ended', 'koniec gry u gracza');
ok(end.state === 'ended' && registry().get(pin).state === 'ended', 'po wynikach ostatniego pytania „Dalej” daje stan ended');
ok([...host.all.slice(seenHost), ...p.all.slice(seenPlayer)].every((s) => s.state !== 'leaderboard'), 'po ostatnim pytaniu bez pośredniej tablicy wyników (prowadzący i telefon)');
await sleep(100); // poniżej ogranicznika zdarzeń na gniazdo
const again = await emit(host, 'host:next', {});
ok(again?.error === 'invalid-state' && registry().get(pin).state === 'ended', `kolejne „Dalej” po końcu gry nic nie zmienia (${JSON.stringify(again)})`);

for (const s of [host, p]) s.close();
process.stderr.write(fails ? `\n${fails} błędów\n` : '\nOK\n');
process.exit(fails ? 1 : 0);

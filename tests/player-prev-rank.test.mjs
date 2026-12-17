// Zmiana miejsca na telefonie gracza (#172): w stanie „leaderboard” gracz dostaje tylko SWOJE poprzednie miejsce
// (prevRank). Nie dostaje go po pierwszym pytaniu, w innych stanach, ani gdy dołączył w trakcie pytania.
//   node tests/player-prev-rank.test.mjs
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
	quizId: 'q-prev', title: 'Test miejsc', locale: 'pl', theme: {}, blockedWords: [],
	settings: { countdown: 0, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
	// Cztery pytania: po ostatnim nie ma rankingu (od razu zwycięzcy, #272), a test potrzebuje trzech rankingów.
	questions: [q('a'), q('b'), q('c'), q('d')]
};
const { pin, hostToken } = registry().create(quiz, 'user-prev');

/** Klient z zapamiętanym ostatnim stanem i historią wszystkich stanów. */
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
await waitFor(host, (s) => s.state === 'lobby', 'poczekalnia prowadzącego');

const nicks = ['Bobrek', 'Wiewiórka', 'Jeżyk'];
const players = [];
for (const [i, nick] of nicks.entries()) {
	const p = client();
	const r = await emit(p, 'join', { pin, nick, deviceId: `dev-prev-${i}` });
	ok(r?.ok, `gracz ${nick} dołączył`);
	p.nick = nick;
	players.push(p);
}
const [a, b, c] = players;
await waitFor(host, (s) => s.players?.length === 3, 'trzech graczy w poczekalni');

const question = (i) => Promise.all(players.map((p) => waitFor(p, (s) => s.state === 'question' && s.question?.index === i, `pytanie ${i + 1}`)));
const board = (list) => Promise.all(list.map((p) => waitFor(p, (s) => s.state === 'leaderboard', 'ranking')));

// Pytanie 1: odpowiada dobrze tylko C – zostaje liderem.
await emit(host, 'host:next', {});
await question(0);
ok(players.every((p) => !('prevRank' in p.last)), 'pytanie 1: brak prevRank w trakcie pytania');
await emit(c, 'answer', { index: 0, choice: 1 });
await emit(host, 'host:skip', {});
await Promise.all(players.map((p) => waitFor(p, (s) => s.state === 'reveal', 'wyniki pytania 1')));
ok(players.every((p) => !('prevRank' in p.last)), 'wyniki pytania 1: brak prevRank');
await emit(host, 'host:next', {});
const b1 = await board(players);
ok(b1.every((s) => !('prevRank' in s)), 'ranking po pierwszym pytaniu: brak prevRank (nie ma poprzedniego rankingu)');
const rank1 = new Map(players.map((p, i) => [p, b1[i].rank]));
ok(rank1.get(c) === 1, 'po pytaniu 1 lider to C');

// Pytanie 2: A i B odpowiadają dobrze, C nie odpowiada. W trakcie pytania dołącza D.
await emit(host, 'host:next', {});
await question(1);
ok(players.every((p) => !('prevRank' in p.last)), 'pytanie 2: brak prevRank w trakcie pytania');
const d = client();
const rd = await emit(d, 'join', { pin, nick: 'Sówka', deviceId: 'dev-prev-late' });
ok(rd?.ok, 'gracz D dołączył w trakcie pytania 2');
await waitFor(d, (s) => s.state === 'question', 'D widzi pytanie 2');
await emit(a, 'answer', { index: 1, choice: 1 });
await emit(b, 'answer', { index: 1, choice: 1 });
await emit(host, 'host:skip', {});
await Promise.all([...players, d].map((p) => waitFor(p, (s) => s.state === 'reveal', 'wyniki pytania 2')));
ok([...players, d].every((p) => !('prevRank' in p.last)), 'wyniki pytania 2: brak prevRank przed rankingiem');
await emit(host, 'host:next', {});
const b2 = await board(players);
const sd = await waitFor(d, (s) => s.state === 'leaderboard', 'ranking u D');
for (const [i, p] of players.entries()) {
	ok(b2[i].prevRank === rank1.get(p), `ranking 2: ${p.nick} dostaje swoje poprzednie miejsce (${b2[i].prevRank} = ${rank1.get(p)})`);
}
ok(!('prevRank' in sd), 'gracz, który dołączył w trakcie pytania, nie dostaje prevRank');
// Tylko własne dane: bez list graczy i bez cudzych nicków.
for (const [i, p] of players.entries()) {
	const s = b2[i];
	ok(!('ranking' in s) && !('top' in s) && !('around' in s) && !('standings' in s), `ranking 2: ${p.nick} nie dostaje list innych graczy`);
	const json = JSON.stringify(s);
	ok([...nicks, 'Sówka'].filter((n) => n !== p.nick).every((n) => !json.includes(n)), `ranking 2: ${p.nick} nie dostaje cudzych nicków`);
	ok(typeof s.prevRank === 'number', `ranking 2: prevRank ${p.nick} to liczba`);
}

// Pytanie 3 i koniec gry: w trakcie pytania, w wynikach i na ekranie końcowym bez prevRank.
await emit(host, 'host:next', {});
await question(2);
ok(players.every((p) => !('prevRank' in p.last)), 'pytanie 3: brak prevRank w trakcie pytania');
await emit(host, 'host:skip', {});
await Promise.all(players.map((p) => waitFor(p, (s) => s.state === 'reveal', 'wyniki pytania 3')));
ok(players.every((p) => !('prevRank' in p.last)), 'wyniki pytania 3: brak prevRank');
await emit(host, 'host:next', {});
const b3 = await board([...players, d]);
ok(b3[3].prevRank === sd.rank, `ranking 3: D (był już w rankingu 2) dostaje swoje miejsce z rankingu 2 (${b3[3].prevRank} = ${sd.rank})`);
for (const [i, p] of players.entries()) ok(b3[i].prevRank === b2[i].rank, `ranking 3: ${p.nick} – poprzednie miejsce z rankingu 2`);
// Pytanie 4 (ostatnie): po wynikach od razu koniec gry.
await emit(host, 'host:next', {});
await question(3);
await emit(host, 'host:skip', {});
await Promise.all(players.map((p) => waitFor(p, (s) => s.state === 'reveal' && s.question?.index === 3, 'wyniki pytania 4')));
await emit(host, 'host:next', {});
await Promise.all(players.map((p) => waitFor(p, (s) => s.state === 'ended', 'koniec gry')));
ok(players.every((p) => !('prevRank' in p.last)), 'koniec gry: brak prevRank');

// Cała historia: prevRank pojawia się wyłącznie w stanie „leaderboard”.
ok([...players, d].every((p) => p.all.every((s) => s.state === 'leaderboard' || !('prevRank' in s))), 'prevRank tylko w stanie leaderboard (cała historia stanów)');

for (const s of [host, ...players, d]) s.close();
process.stderr.write(fails ? `\n${fails} błędów\n` : '\nOK\n');
process.exit(fails ? 1 : 0);

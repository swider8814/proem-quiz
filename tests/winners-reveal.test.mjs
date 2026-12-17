// Telefony nie zdradzają miejsca przed planszą zwycięzców (#273):
//  - wyniki ostatniego pytania bez miejsca (wcześniejsze pytania – z miejscem),
//  - po końcu gry `winnersPending` aż do `host:winners-shown` (tylko prowadzący tej gry) albo 45 s zapasu,
//  - pełny ranking na żądanie dopiero po odsłonięciu.
//   node tests/winners-reveal.test.mjs
import http from 'node:http';
import { mock } from 'node:test';
import { io as connect } from 'socket.io-client';
import { attachRealtime } from '../server/realtime.js';
import { Game, registry, WINNERS_FALLBACK_MS } from '../server/game/engine.js';

const server = http.createServer();
attachRealtime(server);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/game`;

let fails = 0;
const ok = (c, m) => { process.stderr.write(`${c ? '✔' : '✘'} ${m}\n`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, arg) => new Promise((r) => s.emit(ev, arg, r));
const emitOrIgnored = (s, ev, arg) => Promise.race([emit(s, ev, arg), sleep(400).then(() => 'ignored')]);
const HIDDEN = ['rank', 'players', 'behindBy', 'top', 'around'];
const hidesPlace = (s) => HIDDEN.every((k) => !(k in s));

const q = (id) => ({ id, type: 'choice', prompt: `Pytanie ${id}`, timeLimit: 20, multiplier: 1, data: { answers: ['A', 'B'], correct: [1] } });
const quiz = (quizId) => ({
	quizId, title: 'Test zwycięzców', locale: 'pl', theme: {}, blockedWords: [],
	settings: { countdown: 0, streakBonus: false, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
	questions: [q('a'), q('b')]
});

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

// ── Gra przez Socket.IO ─────────────────────────────────────────────────
const { pin, hostToken } = registry().create(quiz('q-win'), 'user-win');
const game = registry().get(pin);
const other = registry().create(quiz('q-win-other'), 'user-win-other');
const host = client({ role: 'host', pin, token: hostToken });
const otherHost = client({ role: 'host', pin: other.pin, token: other.hostToken });
await waitFor(host, (s) => s.state === 'lobby', 'poczekalnia');
await waitFor(otherHost, (s) => s.state === 'lobby', 'poczekalnia drugiej gry');

const a = client();
const b = client();
ok((await emit(a, 'join', { pin, nick: 'Fikcyjna Ala', deviceId: 'win-a' }))?.ok, 'gracz A dołączył');
const joinB = await emit(b, 'join', { pin, nick: 'Fikcyjny Bolek', deviceId: 'win-b' });
ok(joinB?.ok, 'gracz B dołączył');
await waitFor(host, (s) => s.players?.length === 2, 'dwóch graczy');

// Pytanie 1 (nie ostatnie): wyniki z miejscem jak dotąd.
await emit(host, 'host:next', {});
await waitFor(a, (s) => s.state === 'question' && s.question?.index === 0, 'pytanie 1');
await emit(a, 'answer', { index: 0, choice: 1 });
await emit(b, 'answer', { index: 0, choice: 0 });
const r1 = await waitFor(a, (s) => s.state === 'reveal' && s.question?.index === 0, 'wyniki pytania 1');
ok(r1.rank === 1 && r1.players === 2 && 'behindBy' in r1, `wyniki wcześniejszego pytania: miejsce jest (${r1.rank})`);
await emit(host, 'host:next', {});
await waitFor(a, (s) => s.state === 'leaderboard', 'tablica wyników');

// Ranking przed końcem gry – jak dotąd „not-ended”.
ok((await emit(a, 'ranking', {}))?.error === 'not-ended', 'ranking w trakcie gry: not-ended');

// Pytanie 2 (ostatnie): wynik odpowiedzi jest, miejsca nie ma.
await emit(host, 'host:next', {});
await waitFor(a, (s) => s.state === 'question' && s.question?.index === 1, 'pytanie 2');
const scoreBefore = a.last.me.score;
await emit(b, 'answer', { index: 1, choice: 1 });
await emit(a, 'answer', { index: 1, choice: 1 });
const r2 = await waitFor(a, (s) => s.state === 'reveal' && s.question?.index === 1, 'wyniki pytania 2');
await waitFor(b, (s) => s.state === 'reveal' && s.question?.index === 1, 'wyniki pytania 2 u B');
ok(hidesPlace(r2) && hidesPlace(b.last), `wyniki ostatniego pytania: bez miejsca, liczby graczy i straty (${JSON.stringify(Object.keys(r2))})`);
ok(r2.result?.correct === true && r2.result.points > 0, 'wyniki ostatniego pytania: wynik odpowiedzi zostaje');

// Koniec gry: telefon czeka na planszę.
await emit(host, 'host:next', {});
const e1 = await waitFor(a, (s) => s.state === 'ended', 'koniec gry');
const hostEnd = await waitFor(host, (s) => s.state === 'ended', 'koniec gry u prowadzącego');
ok(e1.winnersPending === true && hidesPlace(e1), 'ended przed planszą: winnersPending, bez rank/top/around');
ok(e1.me.score === scoreBefore, `ended przed planszą: wynik sprzed ostatniego pytania (${e1.me.score} = ${scoreBefore})`);
ok(Array.isArray(hostEnd.ranking) && hostEnd.ranking.length === 2 && Array.isArray(hostEnd.standings), 'prowadzący dostaje ranking jak dotąd');
ok((await emit(a, 'ranking', {}))?.error === 'not-revealed', 'ranking przed odsłonięciem: not-revealed');

// Gracz łączy się ponownie w trakcie animacji – też bez miejsca.
b.disconnect();
const b2 = client();
ok((await emit(b2, 'rejoin', { pin, token: joinB.token }))?.ok, 'gracz B wrócił w trakcie planszy');
const e2 = await waitFor(b2, (s) => s.state === 'ended', 'stan po powrocie');
ok(e2.winnersPending === true && hidesPlace(e2), 'powrót w trakcie planszy: bez miejsca');

// Sygnał od gracza albo od prowadzącego innej gry – odrzucony.
ok((await emitOrIgnored(a, 'host:winners-shown', {})) === 'ignored' && !game.winnersRevealed, 'host:winners-shown od gracza: ignorowane');
const fromOther = await emit(otherHost, 'host:winners-shown', { pin });
ok(fromOther?.error === 'invalid-state' && !game.winnersRevealed, `host:winners-shown z innej gry: nie dotyczy tej gry (${JSON.stringify(fromOther)})`);
await sleep(300);
ok(hidesPlace(a.last) && a.last.winnersPending === true, 'telefon dalej bez miejsca');

// Niezaufane dane: dziwny argument nie przeszkadza, powtórka nic nie robi.
const seen = a.all.length;
const shown = await emit(host, 'host:winners-shown', { evil: { toString: 1 } });
ok(shown?.ok === true && game.winnersRevealed, 'host:winners-shown od prowadzącego tej gry przyjęte');
const full = await waitFor(a, (s) => s.state === 'ended' && !s.winnersPending, 'pełne dane po planszy');
ok(full.rank === 1 && full.players === 2 && full.top?.length === 2 && full.around?.some((r) => r.me), 'po planszy: miejsce, pierwsza trójka i okolice');
ok(full.me.score > scoreBefore, 'po planszy: pełny wynik');
await waitFor(b2, (s) => !s.winnersPending && s.rank === 2, 'gracz B po planszy');
ok(true, 'gracz, który wrócił, też dostaje miejsce');
const rk = await emit(a, 'ranking', {});
ok(Array.isArray(rk.ranking) && rk.ranking.length === 2, 'ranking po odsłonięciu działa');
await sleep(100);
const statesBefore = a.all.length;
const again = await emit(host, 'host:winners-shown', {});
await sleep(300);
ok(again?.ok === true && a.all.length === statesBefore && a.all.length > seen, 'powtórny sygnał nic nie robi');
ok(game.winnersTimer === null, 'zapasowy timer wyczyszczony po sygnale');

// Ponowne „Zakończ” po końcu gry nie chowa miejsc.
await sleep(100);
await emit(host, 'host:end', {});
await sleep(200);
ok(game.winnersRevealed && !a.last.winnersPending && a.last.rank === 1, 'ponowne „Zakończ” nie chowa miejsc');

// Sygnał przed końcem gry – odrzucony (gra w poczekalni).
ok((await emit(otherHost, 'host:winners-shown', {}))?.error === 'invalid-state', 'host:winners-shown przed końcem gry: invalid-state');

for (const s of [host, otherHost, a, b2]) s.close();
registry().remove(pin);
registry().remove(other.pin);

// ── Zapas: 45 s bez sygnału (fałszywe timery) ───────────────────────────
{
	mock.timers.enable({ apis: ['setTimeout'] });
	const sent = [];
	const io = { to: () => ({ emit() {} }), sockets: { get: (id) => ({ emit: (ev, v) => sent.push([id, ev, v]) }) }, in: () => ({ disconnectSockets() {} }) };
	const g = new Game('999999', quiz('q-fallback'), 'user-fb', io);
	const p = g.addPlayer({ nick: 'Fikcyjna Ela', deviceId: 'fb-1' }).player;
	p.socketId = 'fb-sock';
	g.startedAt = Date.now();
	g.end();
	ok(g.state === 'ended' && !g.winnersRevealed && g.playerView(p).winnersPending === true, 'zapas: zaraz po końcu gry miejsca ukryte');
	mock.timers.tick(WINNERS_FALLBACK_MS - 1);
	ok(!g.winnersRevealed, 'zapas: przed 45 s nadal ukryte');
	const before = sent.length;
	mock.timers.tick(1);
	const last = sent.at(-1)?.[2];
	ok(g.winnersRevealed && sent.length > before && last?.rank === 1 && !last.winnersPending, 'zapas: po 45 s telefony dostają miejsca');

	// Sprzątanie gry czyści zapasowy timer.
	const g2 = new Game('999998', quiz('q-fallback-2'), 'user-fb', io);
	g2.end();
	ok(g2.winnersTimer !== null, 'zapas: timer ustawiony przy końcu gry');
	g2.dispose();
	ok(g2.winnersTimer === null, 'zapas: dispose czyści timer');
	mock.timers.tick(WINNERS_FALLBACK_MS);
	ok(!g2.winnersRevealed, 'zapas: po sprzątnięciu gry timer już nie działa');
	mock.timers.reset();
}

server.close();
process.stderr.write(fails ? `\n${fails} błędów\n` : '\nOK\n');
process.exit(fails ? 1 : 0);

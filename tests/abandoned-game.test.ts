// #219: porzucona gra (bez żadnego okna prowadzącego) znika po czasie; powrót prowadzącego ją zostawia;
// „Zakończ grę” z symulatora usuwa grę od razu. Prawdziwy serwer Socket.IO + klienci, skrócony czas.
//   npx tsx tests/abandoned-game.test.ts
import http from 'node:http';
import { io, type Socket } from 'socket.io-client';
import { attachRealtime } from '../server/realtime.js';
import { HOST_GONE_TTL_MS, registry } from '../server/game/engine.js';
import { activeGames, endGame } from '../src/lib/server/simulator.ts';
import { finish, ok } from './_helpers.mjs';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, ms: number) {
	const end = Date.now() + ms;
	while (!cond() && Date.now() < end) await sleep(20);
	return cond();
}

const server = http.createServer();
attachRealtime(server);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/game`;
const emit = (s: Socket, ev: string, arg: unknown) => new Promise<Record<string, unknown>>((r) => s.emit(ev, arg, r));
const player = () => io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
async function hostOf(pin: string, token: string) {
	const s = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { role: 'host', pin, token } });
	await new Promise((r) => s.once('state', r));
	return s;
}

const quiz = {
	quizId: 'q-abandoned', title: 'Porzucona próba', locale: 'pl', theme: {}, blockedWords: [],
	settings: { streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: false, phoneAnswerText: true },
	questions: [{ id: 'a', type: 'truefalse', prompt: 'Śnieg jest zimny.', timeLimit: 30, multiplier: 1, data: { correct: true } }]
};

const reg = registry();
ok(HOST_GONE_TTL_MS === 15 * 60 * 1000, 'domyślnie 15 min bez prowadzącego');
const TTL = 300;
reg.hostGoneTtl = TTL;

// ── 1. Prowadzący zamknął okno – gra znika po czasie, telefon zostaje rozłączony ──
{
	const { pin, hostToken } = reg.create(quiz, 'owner-a');
	const game = reg.get(pin)!;
	const host = await hostOf(pin, hostToken);
	ok(game.hostSockets === 1 && game.hostGoneAt === 0, 'prowadzący połączony – brak odliczania');
	ok(activeGames().find((g) => g.pin === pin)?.hostGoneMin === null, 'symulator: gra z prowadzącym bez informacji o rozłączeniu');
	const p = player();
	const joined = await emit(p, 'join', { pin, nick: 'Kasia', deviceId: 'ab-1' });
	ok(joined.ok === true, 'gracz dołączył');
	const dropped = new Promise((r) => p.once('disconnect', r));

	host.close();
	ok(await waitFor(() => game.hostGoneAt > 0, 2000), 'serwer zapisał, kiedy rozłączyło się ostatnie okno prowadzącego');
	ok(activeGames().find((g) => g.pin === pin)?.hostGoneMin === 0, 'symulator: „Prowadzący rozłączony od niecałej minuty”');
	reg.sweep();
	ok(reg.get(pin) === game, 'przed upływem czasu gra zostaje');
	await sleep(TTL + 100);
	reg.sweep();
	ok(reg.get(pin) === null, 'po czasie bez prowadzącego sweep() usuwa grę');
	ok(await Promise.race([dropped.then(() => true), sleep(2000).then(() => false)]), 'telefon gracza rozłączony jak po zamknięciu gry');
	p.close();
}

// ── 2. Prowadzący wraca przed upływem czasu – gra zostaje ──
{
	const { pin, hostToken } = reg.create(quiz, 'owner-b');
	const game = reg.get(pin)!;
	const host = await hostOf(pin, hostToken);
	host.close();
	ok(await waitFor(() => game.hostGoneAt > 0, 2000), 'okno prowadzącego zamknięte');
	await sleep(TTL / 2);
	const back = await hostOf(pin, hostToken);
	ok(game.hostGoneAt === 0, 'ponowne połączenie zeruje czas');
	await sleep(TTL + 100);
	reg.sweep();
	ok(reg.get(pin) === game, 'gra z podłączonym prowadzącym zostaje po sweep()');

	// Dwa okna prowadzącego: zamknięcie jednego nie zaczyna odliczania.
	const second = await hostOf(pin, hostToken);
	back.close();
	await sleep(100);
	ok(game.hostSockets === 1 && game.hostGoneAt === 0, 'drugie okno prowadzącego wciąż połączone – brak odliczania');
	second.close();
	ok(await waitFor(() => game.hostGoneAt > 0, 2000), 'po zamknięciu ostatniego okna zaczyna się odliczanie');
	reg.remove(pin);
}

// ── 3. „Zakończ grę” z symulatora ──
{
	const { pin, hostToken } = reg.create(quiz, 'owner-c');
	const host = await hostOf(pin, hostToken);
	const closed = new Promise((r) => host.once('disconnect', r));
	ok(endGame('12x456') === false && endGame('000000') === false, 'zły albo nieznany PIN – nic się nie dzieje');
	ok(endGame(pin) === true && reg.get(pin) === null, '„Zakończ grę” usuwa grę');
	ok(!activeGames().some((g) => g.pin === pin), 'gra zniknęła z listy symulatora');
	ok(await Promise.race([closed.then(() => true), sleep(2000).then(() => false)]), 'okno prowadzącego rozłączone');
	host.close();
}

server.close();
process.exit(finish() ? 1 : 0);

// Symulator graczy (#162): 100 botów przechodzi pełną grę (10 pytań różnych typów) na lokalnym serwerze
// Socket.IO – dołączanie, odpowiedzi, powroty po rozłączeniu, podium – bez błędów po stronie serwera.
// Do tego tryb drużynowy i format odpowiedzi botów.
//   npx tsx tests/simulator.test.ts
import http from 'node:http';
import { io, type Socket } from 'socket.io-client';
import { attachRealtime } from '../server/realtime.js';
import { registry } from '../server/game/engine.js';
import { isProfane } from '../server/game/profanity.js';
import { BLOCKED_NICK, createSimulator, pickAnswer } from '../src/lib/game/bots.ts';
import { activeGames, answerKeys, simulatorGame } from '../src/lib/server/simulator.ts';
import { finish, ok } from './_helpers.mjs';

// Błędy serwera (handlery Socket.IO i silnik gry logują przez console.error).
const serverErrors: string[] = [];
const origError = console.error;
console.error = (...a: unknown[]) => {
	serverErrors.push(a.map(String).join(' '));
	origError(...a);
};
process.on('unhandledRejection', (e) => serverErrors.push(`unhandledRejection: ${e}`));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, ms: number) {
	const end = Date.now() + ms;
	while (!cond() && Date.now() < end) await sleep(50);
	return cond();
}

const server = http.createServer();
attachRealtime(server);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;
const url = `http://127.0.0.1:${port}/game`;
const connect = () => io(url, { transports: ['websocket'], forceNew: true, reconnection: false });

const T = 3; // s na pytanie
const quiz = (teamMode: boolean) => ({
	quizId: 'q-sim', title: 'Próba zimowa (boty)', locale: 'pl', theme: {}, blockedWords: [],
	settings: { countdown: 0, teamTalk: 0, streakBonus: true, nicknameMode: 'random-or-custom', teamMode, lateJoin: true, phoneAnswerText: true, shuffleAnswers: true },
	questions: [
		{ id: 'q1', type: 'choice', prompt: 'Ile nóg ma pająk?', timeLimit: T, multiplier: 1, data: { answers: ['6', '8', '10', '4'], correct: [1] } },
		{ id: 'q2', type: 'truefalse', prompt: 'Śnieg jest zimny.', timeLimit: T, multiplier: 1, data: { correct: true } },
		{ id: 'q3', type: 'audio', prompt: 'Jaka to piosenka?', timeLimit: T, multiplier: 1, data: { answers: ['Kolęda A', 'Kolęda B', 'Kolęda C'], correct: [2], clipUrl: '/media/x' } },
		{ id: 'q4', type: 'text', prompt: 'Stolica Polski?', timeLimit: T, multiplier: 1, data: { accepted: ['Warszawa'], typoTolerance: 0 } },
		{ id: 'q5', type: 'order', prompt: 'Od najmniejszej', timeLimit: T, multiplier: 1, data: { items: ['1', '2', '3', '4'] } },
		{ id: 'q6', type: 'poll', prompt: 'Ulubiona pora roku?', timeLimit: T, multiplier: 1, data: { answers: ['Zima', 'Lato'] } },
		{ id: 'q7', type: 'slider', prompt: 'Ile dni ma grudzień?', timeLimit: T, multiplier: 1, data: { min: 0, max: 40, step: 1, correct: 31 } },
		{ id: 'q8', type: 'choice', prompt: 'Kolor śniegu?', timeLimit: T, multiplier: 2, data: { answers: ['Biały', 'Zielony'], correct: [0] } },
		{ id: 'q9', type: 'truefalse', prompt: 'Pingwiny latają.', timeLimit: T, multiplier: 1, data: { correct: false } },
		{ id: 'q10', type: 'choice', prompt: '2 + 2?', timeLimit: T, multiplier: 1, data: { answers: ['3', '4', '5'], correct: [1] } }
	]
});

type HostState = { state: string; question?: { index: number }; ranking?: { score: number; rank: number }[] };
async function hostOf(pin: string, token: string) {
	const s: Socket = io(url, { transports: ['websocket'], forceNew: true, auth: { role: 'host', pin, token } });
	const h = { s, st: null as HostState | null };
	s.on('state', (st: HostState) => (h.st = st));
	await new Promise((r) => s.once('connect', r));
	return h;
}
const cmd = (s: Socket, ev: string) => new Promise<Record<string, unknown>>((r) => s.timeout(5000).emit(ev, {}, (e: unknown, res: Record<string, unknown>) => r(e ? { error: 'timeout' } : res)));

// ── Format odpowiedzi ─────────────────────────────────────────────────────
{
	const q = { index: 0, total: 1, type: 'slider', timeLimit: 10, slider: { min: 0, max: 1, step: 0.1 } };
	const vals = Array.from({ length: 50 }, () => pickAnswer(q, { type: 'slider', value: 0.5 }, false)!.value as number);
	ok(vals.every((v) => v >= 0 && v <= 1 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6), 'suwak: losowe wartości na kroku i w zakresie');
	ok(pickAnswer(q, { type: 'slider', value: 0.5 }, true)!.value === 0.5, 'suwak: trafienie = wartość z klucza');
	const oq = { index: 2, total: 3, type: 'order', timeLimit: 10, items: [{ id: 'b' }, { id: 'a' }, { id: 'c' }] };
	ok(JSON.stringify(pickAnswer(oq, { type: 'order', order: ['a', 'b', 'c'] }, true)!.order) === '["a","b","c"]', 'kolejność: trafienie = kolejność z klucza');
	ok(Array.from({ length: 30 }).every(() => JSON.stringify(pickAnswer(oq, { type: 'order', order: ['a', 'b', 'c'] }, false)!.order) !== '["a","b","c"]'), 'kolejność: pudło nigdy nie jest poprawną kolejnością');
	const cq = { index: 1, total: 3, type: 'choice', timeLimit: 10, answerCount: 4 };
	ok(Array.from({ length: 30 }).every(() => pickAnswer(cq, { type: 'choice', correct: [2] }, false)!.choice !== 2), 'ABCD: pudło to inna odpowiedź niż poprawna');
	ok(pickAnswer({ ...cq, type: 'slide' }, null, true) === null, 'slajd: bez odpowiedzi');
}

// ── Pełna gra: 100 botów, 10 pytań ───────────────────────────────────────
{
	const N = 100;
	const { pin, hostToken } = registry().create(quiz(false), 'admin-sim');
	const game = registry().get(pin)!;
	ok(activeGames().some((g) => g.pin === pin), 'gra na liście symulatora');
	const page = simulatorGame(pin)!;
	ok(page.keys.length === 10 && JSON.stringify(page.keys) === JSON.stringify(answerKeys(game)), 'klucz odpowiedzi dla strony symulatora (kolejność i tasowanie tej gry)');
	ok(simulatorGame('12x456') === null && simulatorGame('000000') === null, 'zły albo nieznany PIN – brak danych');

	const host = await hostOf(pin, hostToken);
	const sim = createSimulator({ pin, count: N, connect, keys: () => answerKeys(game), joinSpreadMs: 3000 });
	sim.start();
	const joined = await waitFor(() => game.activePlayers().length >= N, 20_000);
	ok(joined, `dołączyło ${game.activePlayers().length}/${N} botów`);
	const nicks: string[] = game.activePlayers().map((p: { nick: string }) => p.nick);
	ok(new Set(nicks.map((n) => n.toLowerCase())).size === nicks.length, 'nicki botów są unikalne');
	ok(!nicks.some((n) => isProfane(n)) && !nicks.includes(BLOCKED_NICK), 'nick z wulgaryzmem nie wszedł do gry');
	ok(sim.snapshot().errors['nick-blocked'] === 1, 'filtr wulgaryzmów odrzucił nick testowy (bot wszedł z losowym)');
	ok(!nicks.some((n) => /[Ѐ-ӿ]/.test(n)), `nicki cyrylicą przepisane na łacinkę: ${nicks.slice(0, 5).join(', ')}`);
	ok(await waitFor(() => sim.snapshot().bots.filter((b) => b.status === 'lobby').length === N, 3000), 'wszystkie boty czekają w poczekalni');

	const answeredPerQ: number[] = [];
	for (let i = 0; i < 10; i++) {
		const r = await cmd(host.s, 'host:next'); // poczekalnia / ranking → pytanie
		ok(r.ok === true, `pytanie ${i + 1}: start`);
		const closed = await waitFor(() => game.state === 'reveal' && game.index === i, (T + 4) * 1000);
		ok(closed, `pytanie ${i + 1} (${game.question.type}): koniec pytania`);
		answeredPerQ.push(game.answeredCount());
		await sleep(150);
		await cmd(host.s, 'host:next'); // → ranking
		await sleep(150);
	}
	await cmd(host.s, 'host:next'); // → podium
	ok(game.state === 'ended', 'gra zakończona');
	ok(answeredPerQ.every((n) => n >= N * 0.6 && n < N), `każde pytanie: większość odpowiada, część nie (${answeredPerQ.join(', ')})`);
	const graded = game.activePlayers().flatMap((p: { answers: Map<number, { correct: boolean | null }> }) => [...p.answers.values()]).filter((a: { correct: boolean | null }) => a.correct !== null);
	const share = graded.filter((a: { correct: boolean | null }) => a.correct).length / graded.length;
	ok(share > 0.4 && share < 0.9, `boty trafiają według poziomu (${Math.round(share * 100)}% dobrych)`);
	// Co dwudziesty bot rozłącza się raz w trakcie gry i wraca po 2–5 s (także już na podium).
	const rejoined = () => sim.snapshot().bots.filter((b) => b.rejoined).length;
	ok(await waitFor(() => rejoined() === N / 20, 7000), `boty wróciły po rozłączeniu (rejoin): ${rejoined()}/${N / 20}`);
	ok(await waitFor(() => sim.snapshot().bots.filter((b) => b.status === 'done').length === N, 3000), 'boty widzą koniec gry');
	const snap = sim.snapshot();
	const badErrors = Object.keys(snap.errors).filter((k) => k !== 'nick-blocked');
	ok(badErrors.length === 0, `brak błędów botów: ${JSON.stringify(snap.errors)}`);
	const podium = host.st?.ranking ?? [];
	ok(host.st?.state === 'ended' && podium.length >= 3 && podium[0].score >= podium[1].score && podium[1].score >= podium[2].score && podium[0].score > 0, 'podium: trzy pierwsze miejsca według punktów');
	ok(snap.bots.some((b) => b.last?.result === 'correct') && snap.bots.some((b) => b.last?.result === 'wrong' || b.last?.result === 'skipped'), 'tabela botów: wynik ostatniej odpowiedzi');

	sim.stop();
	ok(await waitFor(() => game.connectedCount() === 0, 3000), '„Zatrzymaj” rozłącza wszystkie boty');
	host.s.close();
}

// ── Tryb drużynowy ───────────────────────────────────────────────────────
{
	const { pin, hostToken } = registry().create(quiz(true), 'admin-sim-2');
	const game = registry().get(pin)!;
	const host = await hostOf(pin, hostToken);
	const sim = createSimulator({ pin, count: 12, connect, keys: () => answerKeys(game), joinSpreadMs: 500 });
	sim.start();
	ok(await waitFor(() => game.activePlayers().length === 12, 8000), 'tryb drużynowy: 12 drużyn-botów dołączyło');
	ok(game.activePlayers().every((p: { members: string[] }) => p.members.length >= 1), 'drużyny mają członków');
	await cmd(host.s, 'host:next');
	ok(await waitFor(() => game.state === 'reveal', (T + 4) * 1000), 'tryb drużynowy: drużyny odpowiadają');
	sim.stop();
	host.s.close();
}

// ── Prowadzący zamyka pytanie wcześniej („dalej”) ─────────────────────────
// Zaplanowane odpowiedzi botów nie mogą już iść do serwera (błędy closed/stale) ani zostawiać „pending” w tabeli.
{
	const TL = 5;
	const q = { ...quiz(false), questions: [{ id: 'e1', type: 'choice', prompt: 'Kolor śniegu?', timeLimit: TL, multiplier: 1, data: { answers: ['Biały', 'Zielony'], correct: [0] } }] };
	const { pin, hostToken } = registry().create(q, 'admin-sim-3');
	const game = registry().get(pin)!;
	const host = await hostOf(pin, hostToken);
	const N = 8;
	const sim = createSimulator({ pin, count: N, connect, keys: () => answerKeys(game), joinSpreadMs: 300, skipChance: 0 });
	sim.start();
	ok(await waitFor(() => game.activePlayers().length === N, 8000), 'wczesne zamknięcie: boty dołączyły');
	await cmd(host.s, 'host:next'); // → pytanie
	await sleep(400);
	await cmd(host.s, 'host:next'); // zamknięcie przed czasem
	ok(game.state === 'reveal', 'wczesne zamknięcie: pytanie zamknięte przez prowadzącego');
	const early = game.answeredCount();
	ok(early < N, `wczesne zamknięcie: nie wszystkie boty zdążyły (${early}/${N})`);
	await sleep(TL * 1000 + 500); // dłużej niż czas pytania – wszystkie zaplanowane odpowiedzi minęły
	const snap = sim.snapshot();
	const answerErrors = Object.keys(snap.errors).filter((k) => k.startsWith('answer:'));
	ok(answerErrors.length === 0, `wczesne zamknięcie: boty nie wysyłają spóźnionych odpowiedzi: ${JSON.stringify(snap.errors)}`);
	ok(snap.bots.every((b) => b.last?.q === 0 && b.last.result !== 'pending'), `wczesne zamknięcie: brak „pending” w tabeli: ${JSON.stringify(snap.bots.map((b) => b.last?.result))}`);
	ok(snap.bots.filter((b) => b.last?.result === 'skipped').length === N - early, 'wczesne zamknięcie: boty bez odpowiedzi mają „skipped”');
	sim.stop();
	host.s.close();
}

ok(serverErrors.length === 0, `brak błędów serwera: ${serverErrors.slice(0, 3).join(' | ')}`);
server.close();
process.exit(finish() ? 1 : 0);

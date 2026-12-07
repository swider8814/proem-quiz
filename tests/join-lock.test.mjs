// Kłódka dołączania, „Popraw nazwę” (usunięcie bez blokady + jednorazowa przepustka) i zmiana nazwy
// przez prowadzącego. Prawdziwy serwer Socket.IO + klienci.  Uruchom: node tests/join-lock.test.mjs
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
const mk = () => connect(URL, { transports: ['websocket'] });

const baseQuiz = (settings = {}) => ({
	quizId: 'q-lock', title: 'Kłódka', locale: 'pl', theme: {}, blockedWords: ['zakazane'],
	settings: { streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: false, phoneAnswerText: true, ...settings },
	questions: [
		{ id: 'a', type: 'choice', prompt: '2+2?', timeLimit: 30, multiplier: 1, data: { answers: ['3', '4'], correct: [1] } },
		{ id: 'b', type: 'truefalse', prompt: 'Ziemia jest płaska', timeLimit: 30, multiplier: 1, data: { correct: false } }
	]
});

async function hostFor(quiz) {
	const { pin, hostToken } = registry().create(quiz, `owner-${Math.random()}`);
	const host = connect(URL, { auth: { role: 'host', pin, token: hostToken }, transports: ['websocket'] });
	const h = { pin, host, last: null };
	host.on('state', (s) => (h.last = s));
	h.wait = async (pred) => {
		for (let i = 0; i < 150; i++) {
			if (h.last && pred(h.last)) return h.last;
			await sleep(20);
		}
		throw new Error('timeout: ' + JSON.stringify(h.last));
	};
	await h.wait((s) => s.state === 'lobby');
	return h;
}

// ── 1. Kłódka w poczekalni i w trakcie gry (quiz bez dołączania po starcie) ──
{
	const g = await hostFor(baseQuiz());
	ok(g.last.joinOpen === true, 'poczekalnia: dołączanie domyślnie otwarte');
	let r = await emit(g.host, 'host:lock', { open: 'nie' });
	ok(r.error === 'invalid', 'host:lock wymaga wartości true/false');
	r = await emit(g.host, 'host:lock', { open: false });
	ok(r.ok, 'prowadzący zamknął dołączanie');
	await g.wait((s) => s.joinOpen === false);
	const a = mk();
	r = await emit(a, 'check', { pin: g.pin });
	ok(r.error === 'locked', 'zamknięta gra: odmowa już po wpisaniu PIN-u');
	r = await emit(a, 'join', { pin: g.pin, nick: 'Ania', deviceId: 'L-a' });
	ok(r.error === 'locked', 'zamknięta gra: nowy gracz nie dołącza');
	r = await emit(g.host, 'host:lock', { open: true });
	await g.wait((s) => s.joinOpen === true);
	r = await emit(a, 'join', { pin: g.pin, nick: 'Ania', deviceId: 'L-a' });
	ok(r.ok && r.token, 'po otwarciu gracz dołącza');
	const aToken = r.token;

	// Gracz w grze wraca po utracie sieci także przy zamkniętym dołączaniu.
	await emit(g.host, 'host:lock', { open: false });
	await g.wait((s) => s.joinOpen === false);
	a.disconnect();
	const a2 = mk();
	r = await emit(a2, 'rejoin', { pin: g.pin, token: aToken });
	ok(r.ok, 'zamknięte dołączanie nie blokuje powrotu gracza (rejoin)');

	// Otwarcie w poczekalni = ustawienie domyślne: po starcie quiz bez „dołączania po starcie” jest zamknięty.
	await emit(g.host, 'host:lock', { open: true });
	r = await emit(g.host, 'host:next', {});
	ok(r.ok, 'start gry');
	await g.wait((s) => s.state === 'intro' || s.state === 'question');
	ok(g.last.joinOpen === false, 'po starcie bez „dołączania po starcie” – zamknięte');
	const b = mk();
	r = await emit(b, 'join', { pin: g.pin, nick: 'Bartek', deviceId: 'L-b' });
	ok(r.error === 'started', 'w trakcie gry bez kłódki: dotychczasowy komunikat „gra już trwa”');
	r = await emit(g.host, 'host:lock', { open: true });
	await g.wait((s) => s.joinOpen === true);
	r = await emit(b, 'join', { pin: g.pin, nick: 'Bartek', deviceId: 'L-b' });
	ok(r.ok, 'prowadzący otworzył dołączanie w trakcie gry – gracz dołącza');
	r = await emit(g.host, 'host:lock', { open: false });
	await g.wait((s) => s.joinOpen === false);
	const c = mk();
	r = await emit(c, 'join', { pin: g.pin, nick: 'Celina', deviceId: 'L-c' });
	ok(r.error === 'started' || r.error === 'locked', 'ponowne zamknięcie w trakcie gry – odmowa');
	await emit(g.host, 'host:end', {});
	await g.wait((s) => s.state === 'ended');
	r = await emit(g.host, 'host:lock', { open: true });
	ok(r.error === 'invalid-state', 'po zakończeniu gry kłódki nie da się zmienić');
	for (const s of [a2, b, c, g.host]) s.close();
}

// ── 2. „Popraw nazwę”: usunięcie bez blokady + jednorazowa przepustka ──
{
	const g = await hostFor(baseQuiz({ teamMode: true }));
	const p = mk();
	let r = await emit(p, 'join', { pin: g.pin, nick: 'Druzyan', members: ['Ola'], deviceId: 'F-1' });
	ok(r.ok, 'drużyna z literówką dołączyła');
	const st = await g.wait((s) => s.players?.length === 1);
	await emit(g.host, 'host:lock', { open: false });
	await g.wait((s) => s.joinOpen === false);

	const kicked = new Promise((res) => p.on('kicked', res));
	r = await emit(g.host, 'host:kick', { playerId: st.players[0].id, mode: 'fix' });
	ok(r.ok, 'prowadzący wybrał „Popraw nazwę”');
	const info = await kicked;
	ok(info?.fix === true && typeof info.pass === 'string' && info.nick === 'Druzyan' && info.members?.[0] === 'Ola', 'telefon dostaje przepustkę i dawną nazwę do poprawy');
	await g.wait((s) => s.players?.length === 0);

	const p2 = mk(); // ten sam telefon po ponownym połączeniu (ten sam deviceId)
	r = await emit(p2, 'check', { pin: g.pin });
	ok(r.error === 'locked', 'bez przepustki zamknięta gra nadal odmawia');
	r = await emit(p2, 'check', { pin: g.pin, pass: info.pass });
	ok(r.ok, 'z przepustką – formularz mimo zamkniętej gry');
	r = await emit(p2, 'join', { pin: g.pin, nick: 'zakazane', members: ['Ola'], deviceId: 'F-1', pass: info.pass, teamMode: true });
	ok(r.error === 'nick-blocked', 'nowa nazwa nadal sprawdzana (słowa zakazane)');
	r = await emit(p2, 'join', { pin: g.pin, nick: 'Drużyna', members: ['Ola'], deviceId: 'F-1', pass: info.pass, teamMode: true });
	ok(r.ok, 'po odrzuconej nazwie przepustka nadal ważna – dołączenie z poprawioną nazwą');
	const after = await g.wait((s) => s.players?.length === 1);
	ok(after.players[0].nick === 'Drużyna', 'prowadzący widzi poprawioną nazwę');

	const p3 = mk();
	r = await emit(p3, 'join', { pin: g.pin, nick: 'Trzecia', deviceId: 'F-1b', pass: info.pass, teamMode: true });
	ok(r.error === 'locked', 'przepustka jest jednorazowa');

	// Usunięcie z blokadą: ten sam telefon nie wraca, nawet gdy dołączanie jest otwarte.
	await emit(g.host, 'host:lock', { open: true });
	const banned = new Promise((res) => p2.on('kicked', res));
	r = await emit(g.host, 'host:kick', { playerId: after.players[0].id });
	const bInfo = await banned;
	ok(r.ok && !bInfo, '„Usuń i zablokuj” – bez przepustki');
	const p4 = mk();
	r = await emit(p4, 'join', { pin: g.pin, nick: 'Znowu', deviceId: 'F-1', teamMode: true });
	ok(r.error === 'removed', 'zablokowany telefon nie dołącza');
	for (const s of [p, p2, p3, p4, g.host]) s.close();
}

// ── 3. „Popraw nazwę” dla telefonu offline: przepustka przy powrocie starym tokenem ──
{
	const g = await hostFor(baseQuiz());
	const p = mk();
	let r = await emit(p, 'join', { pin: g.pin, nick: 'Kasai', deviceId: 'O-1' });
	const oldToken = r.token;
	const st = await g.wait((s) => s.players?.length === 1);
	p.disconnect(); // ekran zablokowany
	await g.wait((s) => s.players?.[0]?.connected === false);
	r = await emit(g.host, 'host:kick', { playerId: st.players[0].id, mode: 'fix' });
	ok(r.ok, '„Popraw nazwę” dla rozłączonego gracza');
	await emit(g.host, 'host:lock', { open: false });
	const back = mk();
	r = await emit(back, 'rejoin', { pin: g.pin, token: oldToken });
	ok(r.error === 'fix-name' && typeof r.pass === 'string' && r.nick === 'Kasai', 'powrót starym tokenem → prośba o poprawienie nazwy z przepustką');
	r = await emit(back, 'join', { pin: g.pin, nick: 'Kasia', deviceId: 'O-1', pass: r.pass });
	ok(r.ok, 'telefon offline wraca z poprawioną nazwą mimo zamkniętej gry');
	const other = mk();
	r = await emit(other, 'rejoin', { pin: g.pin, token: 'zupelnie-inny-token' });
	ok(r.error === 'no-session', 'obcy token nie dostaje przepustki');
	for (const s of [back, other, g.host]) s.close();
}

// ── 4. Zmiana nazwy przez prowadzącego w trakcie gry – punkty zostają ──
{
	const g = await hostFor(baseQuiz({ nicknameMode: 'random-only' }));
	const p = mk();
	let r = await emit(p, 'join', { pin: g.pin, random: true, deviceId: 'R-1' });
	const q = mk();
	await emit(q, 'join', { pin: g.pin, random: true, deviceId: 'R-2' });
	const lobby = await g.wait((s) => s.players?.length === 2);
	const pid = lobby.players.find((x) => x.connected)?.id;
	const meState = new Promise((res) => p.on('state', (s) => s.state === 'question' && res(s)));
	await emit(g.host, 'host:next', {});
	const qs = await meState;
	r = await emit(p, 'answer', { index: qs.question.index, choice: 1 });
	ok(r.ok, 'odpowiedź w pytaniu 1');
	await emit(g.host, 'host:skip', {});
	const rev = await g.wait((s) => s.state === 'reveal');
	const mine = rev.standings.find((x) => x.nick === qs.me.nick);
	ok(mine && mine.score > 0, 'gracz ma punkty');
	const otherNick = rev.standings.find((x) => x.id !== mine.id).nick;

	r = await emit(g.host, 'host:rename', { playerId: mine.id, nick: otherNick.toUpperCase() });
	ok(r.error === 'nick-taken', 'zmiana nazwy: zajęta nazwa odrzucona');
	r = await emit(g.host, 'host:rename', { playerId: mine.id, nick: 'k.u.r.w.a' });
	ok(r.error === 'nick-blocked', 'zmiana nazwy: wulgaryzm odrzucony');
	r = await emit(g.host, 'host:rename', { playerId: mine.id, nick: 'x' });
	ok(r.error === 'nick-short', 'zmiana nazwy: za krótka odrzucona');
	r = await emit(g.host, 'host:rename', { playerId: mine.id, nick: 12 });
	ok(r.error === 'invalid', 'zmiana nazwy: nazwa musi być tekstem');
	const phone = new Promise((res) => p.on('state', (s) => s.me.nick === 'Zosia' && res(s)));
	r = await emit(g.host, 'host:rename', { playerId: mine.id, nick: '  Zosia ' });
	ok(r.ok, 'prowadzący wpisał nazwę mimo trybu „tylko losowe”');
	const ps = await phone;
	ok(ps.me.score === mine.score, 'telefon: nowa nazwa, punkty bez zmian');
	const hs = await g.wait((s) => s.standings?.some((x) => x.nick === 'Zosia'));
	ok(hs.standings.find((x) => x.nick === 'Zosia').score === mine.score, 'ranking: nowa nazwa, punkty bez zmian');
	r = await emit(g.host, 'host:rename', { playerId: 'nieistnieje', nick: 'Ktoś' });
	ok(r.error === 'not-found', 'zmiana nazwy nieistniejącego gracza');
	ok(pid !== undefined, 'gracze widoczni w poczekalni');
	for (const s of [p, q, g.host]) s.close();
}

server.close();
registry().sweep?.();
if (fails) {
	process.stderr.write(`\n${fails} błędów\n`);
	process.exit(1);
}
process.stderr.write('\nOK – kłódka, „Popraw nazwę” i zmiana nazwy\n');
process.exit(0);

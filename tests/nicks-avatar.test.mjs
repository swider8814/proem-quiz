// Losowy nick zgodny z awatarem (#198): zwierzę z awatara, forma przymiotnika do rodzaju (PL/UK), unikalność,
// liczba na końcu, zmiana awatara (ten sam przymiotnik), tryby nicków, drużyny i wyłączone awatary.
// Uruchom: node tests/nicks-avatar.test.mjs
import http from 'node:http';
import { io as connect } from 'socket.io-client';
import { attachRealtime } from '../server/realtime.js';
import { registry, AVATARS } from '../server/game/engine.js';
import { randomNick, nickFor, ANIMALS, ADJECTIVES } from '../server/game/nicks.js';
import { isProfane } from '../server/game/profanity.js';

let fails = 0;
const ok = (c, m) => { process.stderr.write(`${c ? '✔' : '✘'} ${m}\n`); if (!c) fails++; };
const LANGS = ['pl', 'en', 'uk'];
const nameOf = (lang, a) => (typeof ANIMALS[a][lang] === 'string' ? ANIMALS[a][lang] : ANIMALS[a][lang][0]);
const genderOf = (lang, a) => (typeof ANIMALS[a][lang] === 'string' ? 'm' : ANIMALS[a][lang][1]);
/** Wszystkie nicki bez liczby dla awatara (te, które mieszczą się w limicie 20 znaków). */
const allFor = (lang, a) => ADJECTIVES[lang].map((_, k) => nickFor(lang, a, k)).filter((n) => n.length <= 20);

// ── Tabela ───────────────────────────────────────────────────────────
ok(ANIMALS.length === AVATARS, `tabela zwierząt ma ${AVATARS} pozycje – tyle, ile awatarów`);
for (const lang of LANGS) ok(ADJECTIVES[lang].length >= 20, `${lang}: co najmniej 20 przymiotników`);
ok(ADJECTIVES.pl.every(([m, f]) => /[yi]$/.test(m) && /a$/.test(f)), 'pl: formy przymiotników m/f (…y/…i, …a)');
ok(ADJECTIVES.uk.every(([m, f, n]) => /ий$/.test(m) && /а$/.test(f) && /е$/.test(n)), 'uk: formy przymiotników m/f/n (…ий, …а, …е)');

// ── Każdy awatar × 3 języki ──────────────────────────────────────────
{
	let animalOk = true, formOk = true, lenOk = true;
	for (const lang of LANGS) {
		for (let a = 0; a < AVATARS; a++) {
			for (let i = 0; i < 10; i++) {
				const n = randomNick(lang, new Set(), a);
				if (!n.endsWith(` ${nameOf(lang, a)}`)) animalOk = false;
				if (n.length > 20) lenOk = false;
				const adj = n.slice(0, -nameOf(lang, a).length - 1);
				const k = ADJECTIVES[lang].findIndex((x) => (typeof x === 'string' ? x === adj : x.includes(adj)));
				const want = k < 0 ? null : typeof ADJECTIVES[lang][k] === 'string' ? ADJECTIVES[lang][k] : ADJECTIVES[lang][k][{ m: 0, f: 1, n: 2 }[genderOf(lang, a)]];
				if (adj !== want) formOk = false;
			}
		}
	}
	ok(animalOk, 'każdy awatar w PL/EN/UK daje nick ze swoim zwierzęciem');
	ok(formOk, 'przymiotnik w formie pasującej do rodzaju zwierzęcia');
	ok(lenOk, 'losowy nick mieści się w limicie 20 znaków (nie zostanie ucięty)');
}
ok(nickFor('pl', 22, 15) === 'Ciekawski Wilk' && nickFor('pl', 23, 15) === 'Ciekawska Kaczuszka', 'pl: Ciekawski Wilk / Ciekawska Kaczuszka');
ok(nickFor('uk', 22, 15) === 'Допитливий Вовк' && nickFor('uk', 23, 15) === 'Допитлива Качечка' && nickFor('uk', 11, 15) === 'Допитливе Курчатко', 'uk: Допитливий Вовк / Допитлива Качечка / Допитливе Курчатко');
ok(nickFor('en', 23, 15) === 'Curious Duck', 'en: Curious Duck');
ok(nickFor('xx', 0, 0) === nickFor('pl', 0, 0), 'nieznany język – polskie słowa');

// Żaden nick z tabeli nie wpada w filtr słów (podpowiedź wraca z telefonu jako wpisany nick i przechodzi przez filtr).
{
	const bad = [];
	for (const lang of LANGS) for (let a = 0; a < AVATARS; a++) for (let k = 0; k < ADJECTIVES[lang].length; k++) {
		const n = nickFor(lang, a, k);
		if (isProfane(n)) bad.push(n);
	}
	ok(bad.length === 0, `żaden losowy nick nie jest blokowany przez filtr słów${bad.length ? ': ' + bad.join(', ') : ''}`);
}

// ── Unikalność i liczba na końcu ─────────────────────────────────────
for (const lang of LANGS) {
	let lastOk = true, numOk = true;
	for (let a = 0; a < AVATARS; a++) {
		const all = allFor(lang, a);
		if (all.length < 3) lastOk = false;
		const keep = all[all.length - 1];
		const taken = new Set(all.filter((n) => n !== keep).map((n) => n.toLowerCase()));
		if (randomNick(lang, taken, a) !== keep) lastOk = false;
		const full = new Set(all.map((n) => n.toLowerCase()));
		for (let i = 0; i < 5; i++) {
			const n = randomNick(lang, full, a);
			if (!new RegExp(` ${nameOf(lang, a)} \\d{2}$`).test(n) || n.length > 20) numOk = false;
		}
	}
	ok(lastOk, `${lang}: przy zajętych nickach losujemy spośród wolnych przymiotników (dla każdego awatara)`);
	ok(numOk, `${lang}: gdy przymiotniki się skończą – liczba na końcu, nadal ≤ 20 znaków`);
}
{
	// 51 graczy, 10 kaczuszek – każdy nick inny.
	const taken = new Set();
	for (let i = 0; i < 51; i++) taken.add(randomNick('pl', taken, i < 10 ? 23 : i % AVATARS).toLowerCase());
	ok(taken.size === 51, '51 graczy (10 kaczuszek): wszystkie nicki różne');
}

// ── Zmiana awatara: ten sam przymiotnik w nowej formie ───────────────
ok(randomNick('pl', new Set(), 23, 'Ciekawski Wilk') === 'Ciekawska Kaczuszka', 'zmiana awatara wilk → kaczuszka: ten sam przymiotnik w formie żeńskiej');
ok(randomNick('uk', new Set(), 11, 'Допитлива Качечка') === 'Допитливе Курчатко', 'uk: kaczuszka → kurczak: forma nijaka');
ok(randomNick('pl', new Set(), 22, 'Wesoła Kaczuszka 42') === 'Wesoły Wilk', 'poprzedni nick z liczbą – ten sam przymiotnik');
{
	const n = randomNick('pl', new Set(['ciekawska kaczuszka']), 23, 'Ciekawski Wilk');
	ok(n !== 'Ciekawska Kaczuszka' && n.endsWith(' Kaczuszka'), 'ta sama forma zajęta – inny przymiotnik, to samo zwierzę');
}
ok(randomNick('pl', new Set(), 23, 'Marta').endsWith(' Kaczuszka'), 'poprzedni nick spoza tabeli – zwykłe losowanie');

// ── Bez awatara (awatary wyłączone) ──────────────────────────────────
{
	const names = new Set(ANIMALS.map((x) => x.pl[0]));
	let any = true;
	const seen = new Set();
	for (let i = 0; i < 200; i++) {
		const n = randomNick('pl', new Set(), null);
		const animal = n.split(' ').pop();
		if (!names.has(animal)) any = false;
		seen.add(animal);
	}
	ok(any && seen.size > 5, 'bez awatara: dowolne zwierzę z tabeli');
	ok(names.has(randomNick('pl', new Set(), 99).split(' ').pop()), 'zły numer awatara – dowolne zwierzę z tabeli');
}

// ── Serwer: check, suggest, join, renameRandom ───────────────────────
const server = http.createServer();
attachRealtime(server);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/game`;
const emit = (s, ev, arg) => new Promise((r) => s.emit(ev, arg, r));
const mk = () => connect(URL, { transports: ['websocket'] });

const baseQuiz = (settings = {}, locale = 'pl') => ({
	quizId: `q-nick-${Math.random()}`, title: 'Nicki', locale, theme: {}, blockedWords: [],
	settings: { streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true, ...settings },
	questions: [{ id: 'a', type: 'choice', prompt: '2+2?', timeLimit: 30, multiplier: 1, data: { answers: ['3', '4'], correct: [1] } }]
});
const game = (settings, locale) => registry().get(registry().create(baseQuiz(settings, locale), `owner-${Math.random()}`).pin);
const sockets = [];
const sock = () => { const s = mk(); sockets.push(s); return s; };

try {
	{
		const g = game();
		const s = sock();
		let r = await emit(s, 'check', { pin: g.pin, avatar: 23 });
		ok(r.ok && r.avatar === 23 && r.suggestion.endsWith(' Kaczuszka'), 'check z awatarem kaczuszki → podpowiedź „… Kaczuszka”');
		r = await emit(s, 'check', { pin: g.pin });
		ok(Number.isInteger(r.avatar) && r.avatar >= 0 && r.avatar < AVATARS && r.suggestion.endsWith(` ${nameOf('pl', r.avatar)}`), 'check bez awatara: serwer losuje awatar, nick ma jego zwierzę');
		r = await emit(s, 'check', { pin: g.pin, avatar: 'x' });
		ok(Number.isInteger(r.avatar) && r.suggestion.endsWith(` ${nameOf('pl', r.avatar)}`), 'check ze złym awatarem: wylosowany awatar');
		r = await emit(s, 'suggest', { pin: g.pin, avatar: 23, prev: 'Ciekawski Wilk' });
		ok(r.nick === 'Ciekawska Kaczuszka', 'suggest po zmianie awatara: ten sam przymiotnik, nowe zwierzę');
		r = await emit(s, 'suggest', { pin: g.pin, avatar: 5, prev: { toString: 1 } });
		ok(typeof r.nick === 'string' && r.nick.endsWith(' Sowa'), 'suggest z nieprawidłowym prev – zwykłe losowanie');
		r = await emit(s, 'suggest', { pin: g.pin, avatar: 7 });
		ok(r.nick.endsWith(' Żabka'), '„Losuj ponownie” z awatarem żaby → „… Żabka”');

		// Losowy nick przy dołączaniu: zwierzę z awatara.
		r = await emit(s, 'join', { pin: g.pin, random: true, avatar: 18, deviceId: 'n-1' });
		const p = [...g.players.values()].find((x) => x.deviceId === 'n-1');
		ok(r.ok && p.avatar === 18 && p.nick.endsWith(' Wiewiórka'), 'join random z awatarem wiewiórki → „… Wiewiórka”');
		ok(g.renameRandom(p.id) && p.nick.endsWith(' Wiewiórka'), '„Losowy nick” u prowadzącego – nadal zwierzę z awatara');

		// Wpisany nick nie zależy od awatara.
		const s2 = sock();
		r = await emit(s2, 'join', { pin: g.pin, nick: 'Marta', avatar: 23, deviceId: 'n-2' });
		const p2 = [...g.players.values()].find((x) => x.deviceId === 'n-2');
		ok(r.ok && p2.nick === 'Marta' && p2.avatar === 23, 'wpisany nick zostaje bez zmian');

		// Bez awatara przy losowym nicku: awatar wylosowany przed nickiem, nick ma jego zwierzę.
		const s3 = sock();
		await emit(s3, 'join', { pin: g.pin, random: true, deviceId: 'n-3' });
		const p3 = [...g.players.values()].find((x) => x.deviceId === 'n-3');
		ok(Number.isInteger(p3.avatar) && p3.nick.endsWith(` ${nameOf('pl', p3.avatar)}`), 'join bez awatara: nick ze zwierzęciem wylosowanego awatara');
	}
	{
		const g = game({ nicknameMode: 'random-only' });
		const r = g.addPlayer({ nick: 'Marta', avatar: 10, deviceId: 'ro-1' });
		ok(r.player.nick !== 'Marta' && r.player.nick.endsWith(' Myszka'), 'tylko losowe: nick ze zwierzęciem z awatara');
	}
	{
		const g = game({ nicknameMode: 'custom-only' });
		const r = g.addPlayer({ nick: 'Marta', random: true, avatar: 10, deviceId: 'co-1' });
		ok(r.player.nick === 'Marta', 'tylko własne: wpisany nick bez zmian');
	}
	{
		const g = game({ teamMode: true });
		const r = g.addPlayer({ random: true, avatar: 15, members: ['Ala'], deviceId: 't-1' });
		ok(r.player.nick.endsWith(' Krówka') && r.player.members[0] === 'Ala', 'tryb drużynowy: losowa nazwa ze zwierzęciem z awatara');
	}
	{
		const g = game({ avatars: false });
		const s = sock();
		const r = await emit(s, 'check', { pin: g.pin, avatar: 23 });
		const names = new Set(ANIMALS.map((x) => x.pl[0]));
		ok(r.ok && r.avatar === null && names.has(r.suggestion.split(' ').pop()), 'awatary wyłączone: bez awatara, dowolne zwierzę z tabeli');
		const sg = await emit(s, 'suggest', { pin: g.pin, avatar: 23 });
		ok(names.has(sg.nick.split(' ').pop()), 'awatary wyłączone: suggest – dowolne zwierzę');
		const p = g.addPlayer({ random: true, avatar: 23, deviceId: 'off-1' }).player;
		ok(p.avatar === null && names.has(p.nick.split(' ').pop()), 'awatary wyłączone: gracz bez awatara, nick z dowolnym zwierzęciem');
		ok(g.renameRandom(p.id) && names.has(p.nick.split(' ').pop()), 'awatary wyłączone: „Losowy nick” u prowadzącego działa');
	}
	{
		const g = game({}, 'uk');
		const s = sock();
		const r = await emit(s, 'check', { pin: g.pin, avatar: 11 });
		ok(r.suggestion.endsWith(' Курчатко') && /е$/.test(r.suggestion.split(' ')[0]), 'quiz po ukraińsku: „… Курчатко” z przymiotnikiem w rodzaju nijakim');
	}
	{
		const g = game({}, 'en');
		const r = g.addPlayer({ random: true, avatar: 23, deviceId: 'en-1' });
		ok(r.player.nick.endsWith(' Duck'), 'quiz po angielsku: „… Duck”');
	}
} catch (err) {
	ok(false, `wyjątek: ${err?.stack ?? err}`);
}

for (const s of sockets) s.close();
server.close();
if (fails) {
	process.stderr.write(`\n${fails} błędów\n`);
	process.exit(1);
}
process.stderr.write('\nOK – losowe nicki zgodne z awatarem\n');
process.exit(0);

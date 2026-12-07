// Czas na naradę (#155): odliczanie i narada to dwie osobne części o dokładnie ustawionej długości.
//   node tests/team-talk.test.mjs
import { introMs, introParts, TEAM_TALK_S } from '../server/game/engine.js';

let fails = 0;
const ok = (c, m) => { process.stderr.write(`${c ? '✔' : '✘'} ${m}\n`); if (!c) fails++; };

for (const countdown of [0, 3, 5, 10]) {
	for (const teamTalk of [0, 5, 10, 30]) {
		const p = introParts({ teamMode: true, countdown, teamTalk });
		ok(p.countMs === countdown * 1000 && p.talkMs === teamTalk * 1000 && introMs({ teamMode: true, countdown, teamTalk }) === (countdown + teamTalk) * 1000,
			`drużyny: odliczanie ${countdown} s + narada ${teamTalk} s`);
	}
}
ok(introParts({ teamMode: false, countdown: 5, teamTalk: 10 }).talkMs === 0, 'bez trybu drużynowego nie ma narady');
ok(introParts({ teamMode: true, countdown: 5 }).talkMs === TEAM_TALK_S * 1000 && TEAM_TALK_S === 10, 'brak zapisanej narady = domyślne 10 s (jak w edytorze i w poczekalni)');
ok(introParts({ teamMode: true, countdown: 5, teamTalk: 99 }).talkMs === 0 && introParts({ teamMode: true, teamTalk: -1 }).talkMs === 0 && introParts({ teamMode: true, teamTalk: 2.5 }).talkMs === 0, 'zła wartość narady = bez narady');
ok(introParts({}).countMs === 5000, 'domyślne odliczanie 5 s');

if (fails) process.exit(1);
process.stderr.write('\nWszystko OK\n');

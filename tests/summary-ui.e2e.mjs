// Podsumowanie roku (#287) w przeglądarce: telefon i komputer bez poziomego przewijania, kalendarz i lista gier.
//   node tests/summary-ui.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne – wpisy game_stats dodane wprost do bazy.
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { finish, makeAdmin, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(new Date())) - 1;

// Gry w 6 miesiącach, różne liczby graczy (wszystkie trzy kolory) i długi tytuł bez spacji: [miesiąc, dzień, gracze].
const games = [
	[0, 14, 18], [0, 14, 25], [2, 3, 44], [4, 20, 75], [4, 21, 120], [8, 9, 31], [10, 30, 999], [11, 6, 8]
];
const d = new Database(path.join(srv.dataDir, 'quiz.db'));
try {
	const ins = d.prepare(
		`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
			question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
		VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, 0, 6, '{"audio":2,"choice":4}', ?, ?, ?, 4200, ?)`
	);
	games.forEach(([m, day, players], i) => {
		const at = Date.UTC(year, m, day, 17);
		const title = i === 6 ? 'Bardzo-długi-tytuł-quizu-o-historii-i-geografii-bez-żadnych-spacji' : `Quiz testowy ${i + 1}`;
		ins.run(`ui_${i}`, `quiz_ui_${i % 3}`, title, at, at + 600_000, players, players * 6, players * 4, players * 2, Date.now());
	});
} finally {
	d.close();
}

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-podsumowanie-ui@example.test');
	for (const [label, viewport] of [['telefon', { width: 360, height: 780 }], ['komputer', { width: 1280, height: 900 }]]) {
		const ctx = await browser.newContext({ viewport, isMobile: label === 'telefon', hasTouch: label === 'telefon' });
		await ctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
		const p = waitForHydration(await ctx.newPage());
		await p.goto(`${srv.base}/panel/summary?year=${year}`);
		await p.waitForSelector('.cal');
		const months = await p.locator('.month').count();
		ok(months === 6, `${label}: 6 miesięcy z grami w kalendarzu (${months})`);
		ok((await p.locator('.games tbody tr').count()) === games.length, `${label}: lista wszystkich gier`);
		const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		ok(overflow <= 0, `${label}: bez poziomego przewijania (${overflow} px)`);
		const cell = await p.locator('.day.high').first().boundingBox();
		ok(!!cell && cell.width >= 30, `${label}: komórka dnia czytelna (${cell?.width} px)`);
		ok(await p.locator('.legend').isVisible(), `${label}: legenda widoczna`);
		// #293: na telefonie granatowa karta nad kalendarzem, na komputerze obok niego (po prawej).
		const hero = await p.locator('.hero').boundingBox();
		const cal = await p.locator('.cal').first().boundingBox();
		if (label === 'telefon') {
			ok(!!hero && !!cal && hero.y < cal.y, `${label}: karta z liczbą graczy nad kalendarzem (${hero?.y} < ${cal?.y})`);
		} else {
			ok(!!hero && !!cal && hero.x >= cal.x + cal.width && hero.y < cal.y + cal.height,
				`${label}: karta z liczbą graczy obok kalendarza (x ${hero?.x} vs ${cal ? cal.x + cal.width : '?'})`);
		}
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

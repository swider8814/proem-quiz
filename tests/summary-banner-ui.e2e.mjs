// Belka podsumowania roku (#297) w Chrome, telefon i komputer: krzyżyk nie nachodzi na tekst ani przycisk, cele dotyku
// (przycisk ≥ 48 px, krzyżyk ≥ 44 px), ozdoba pod tekstem i bez ruchu przy ograniczonym ruchu, krzyżyk chowa belkę.
//   node tests/summary-banner-ui.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne. Publikacja jak w tests/summary-banner.test.mjs (data = 1 stycznia, przełącznik z potwierdzeniem).
import path from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const clock = Object.fromEntries(
	new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
		.formatToParts(new Date())
		.map((p) => [p.type, p.value])
);
const year = Number(clock.year);
if (clock.month === '01' && clock.day === '01' && Number(clock.hour) < 11) {
	console.log('pomijam: 1 stycznia przed 11:00 nie da się opublikować roku z grą z tego dnia');
	process.exit(0);
}

const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const sql = (fn) => {
	const d = new Database(path.join(srv.dataDir, 'quiz.db'));
	try {
		return fn(d);
	} finally {
		d.close();
	}
};

/** Prostokąty się przecinają (z marginesem 1 px na zaokrąglenia). */
const overlap = (a, b) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-belka-ui@example.test');
	const authors = [];
	for (const [label, viewport] of [['telefon', { width: 360, height: 780 }], ['komputer', { width: 1280, height: 900 }]]) {
		const email = `autor-belka-${label}@example.test`;
		const b = await makeAuthor(srv, admin, email);
		const id = sql((d) => d.prepare('SELECT id FROM users WHERE email = ?').get(email).id);
		const at = Date.UTC(year, 0, 1, 9, 30);
		sql((d) =>
			d.prepare(
				`INSERT INTO game_stats (id, host_id, quiz_id, owner_id, quiz_title, started_at, ended_at, player_count, team_mode,
					question_count, question_types, answer_count, correct_count, wrong_count, avg_answer_ms, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, 12, 0, 5, ?, 60, 40, 20, 3000, ?)`
			).run(`bku_${label}`, id, `quiz_bku_${label}`, id, 'Quiz o sowach', at, at + 600_000, JSON.stringify({ choice: 5 }), Date.now())
		);
		authors.push({ label, viewport, b });
	}
	sql((d) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(`summary_date_${year}`, `${year}-01-01`));
	const pub = await admin.req('/panel/settings', { method: 'POST', form: { section: 'summaryShare', enabled: 'on', publishNow: 'yes' } });
	ok(pub.status === 200, `publikacja (${pub.status})`);

	for (const { label, viewport, b } of authors) {
		const ctx = await browser.newContext({ viewport, isMobile: label === 'telefon', hasTouch: label === 'telefon', reducedMotion: 'reduce' });
		await ctx.addCookies([{ name: 'pq_session', value: b.jar.pq_session, url: srv.base }]);
		const page = await ctx.newPage();
		await page.goto(`${srv.base}/panel`);
		await waitForHydration(page);
		const banner = page.locator('section.sb');
		ok(await banner.isVisible(), `${label}: belka widoczna`);
		const close = await page.locator('.sb-close button').boundingBox();
		const btn = await page.locator('.sb-btn').first().boundingBox();
		const title = await page.locator('#sb-title').boundingBox();
		const box = await banner.boundingBox();
		ok(!!close && !!btn && !!title && !!box, `${label}: elementy belki mają wymiary`);
		if (close && btn && title && box) {
			ok(!overlap(close, btn) && !overlap(close, title), `${label}: krzyżyk nie nachodzi na przycisk ani nagłówek`);
			ok(close.width >= 44 && close.height >= 44, `${label}: krzyżyk ≥ 44 px (${close.width}×${close.height})`);
			ok(btn.height >= 48, `${label}: „Obejrzyj” ≥ 48 px (${btn.height})`);
			ok(btn.x >= box.x && btn.x + btn.width <= box.x + box.width + 0.5, `${label}: przycisk mieści się w belce`);
		}
		const deco = await page.locator('.sb-deco').evaluate((el) => ({ z: getComputedStyle(el).zIndex, anim: getComputedStyle(el).animationName }));
		ok(deco.z === '-1' && deco.anim === 'none', `${label}: ozdoba pod tekstem, bez ruchu przy ograniczonym ruchu (${JSON.stringify(deco)})`);
		const font = await page.locator('#sb-title').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
		ok(label === 'telefon' ? font < 26 : font >= 26, `${label}: rozmiar nagłówka (${font}px)`);

		await page.locator('.sb-close button').click();
		await page.waitForSelector('section.sb', { state: 'detached', timeout: 5000 }).catch(() => {});
		ok((await page.locator('section.sb').count()) === 0, `${label}: krzyżyk chowa belkę`);
		await page.reload();
		await waitForHydration(page);
		ok((await page.locator('section.sb').count()) === 0, `${label}: po odświeżeniu belka nadal schowana`);
		await ctx.close();
	}
} catch (e) {
	ok(false, `wyjątek: ${e?.stack ?? e}`);
} finally {
	await browser.close();
	srv.stop?.();
}
process.exit(finish() ? 1 : 0);

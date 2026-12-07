// Czas na naradę (#155) w przeglądarce: najpierw odliczanie, potem osobna narada z własnym licznikiem.
// Quiz ma naradę 10 s, prowadzący zmienia ją w poczekalni na 5 s – liczy się wartość z poczekalni.
//   node tests/team-talk.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, ok, sleep, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
	const { browser: admin } = await makeAdmin(srv, 'narada@proem.pl');
	const c = await admin.req('/panel?/create', { method: 'POST', form: { title: 'Narada' } });
	const id = c.loc.split('/').pop();
	const quiz = { title: 'Narada', description: null, themeId: 'theme_proem', locale: 'pl',
		settings: { defaultTimeLimit: 30, countdown: 3, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: true, teamTalk: 10, lateJoin: true, phoneAnswerText: true },
		questions: [{ type: 'truefalse', prompt: 'Czy śnieg jest biały?', promptTranslation: null, imageMediaId: null, timeLimit: 30, pointsMultiplier: 1, data: { type: 'truefalse', correct: true, thumbs: false } }] };
	await admin.req(`/panel/api/quizzes/${id}`, { method: 'PUT', body: JSON.stringify(quiz), headers: { 'content-type': 'application/json', accept: 'application/json' } });

	const hctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	await hctx.addCookies([{ name: 'pq_session', value: admin.jar.pq_session, url: srv.base }]);
	const host = waitForHydration(await hctx.newPage());
	await host.goto(`${srv.base}/panel/quizzes/${id}/host`);
	await host.click('form[action="?/start"] button');
	await host.waitForSelector('.pin');
	const pin = (await host.textContent('.pin')).replace(/\s/g, '');

	// Okno ustawień w poczekalni pokazuje wartość z quizu, potem zmiana na 5 s.
	await host.click('button[aria-haspopup="dialog"]');
	await host.waitForSelector('#gs-talk');
	ok((await host.inputValue('#gs-talk')) === '10', `poczekalnia: narada z ustawień quizu (${await host.inputValue('#gs-talk')})`);
	await host.selectOption('#gs-talk', '5');
	await sleep(300);
	await host.keyboard.press('Escape');

	const phone = waitForHydration(await (await browser.newContext({ ...devices['iPhone 14'] })).newPage());
	await phone.goto(`${srv.base}/play?pin=${pin}`);
	await phone.click('button:has-text("Dołącz do gry")');
	await phone.waitForSelector('text=Jesteś w grze!');
	await host.waitForSelector('.players li');

	const t0 = Date.now();
	await host.keyboard.press('Space');
	// 1. Odliczanie 3 s: „Przygotuj się”, bez listy odpowiedzi.
	await phone.waitForSelector('text=Przygotuj się…');
	const cd1 = Number((await phone.textContent('.cd')).trim());
	ok(cd1 >= 1 && cd1 <= 3, `telefon: odliczanie od 3 (${cd1})`);
	ok(!(await phone.isVisible('text=Naradźcie się!')) && !(await host.isVisible('text=Naradźcie się!')), 'w czasie odliczania jeszcze bez narady');
	await snap(host, 'talk-01-prowadzacy-odliczanie');
	// 2. Narada 5 s: osobny licznik, odpowiedzi widać na telefonie i u prowadzącego.
	await phone.waitForSelector('text=Naradźcie się!', { timeout: 6000 });
	const tTalk = Date.now() - t0;
	const cd2 = Number((await phone.textContent('.cd')).trim());
	const hostCd = Number((await host.textContent('.cd')).trim());
	ok(tTalk >= 2500 && tTalk <= 4200, `narada zaczyna się po odliczaniu (${tTalk} ms)`);
	ok(cd2 >= 4 && cd2 <= 5 && hostCd >= 4 && hostCd <= 5, `narada ma własny licznik od 5 (telefon ${cd2}, prowadzący ${hostCd})`);
	ok(await host.isVisible('.intro >> text=Naradźcie się!'), 'narada: napis na telefonie i u prowadzącego (także przy pytaniu prawda/fałsz)');
	await snap(phone, 'talk-02-telefon-narada');
	await snap(host, 'talk-03-prowadzacy-narada');
	// 3. Po naradzie można odpowiadać – razem ok. 3 + 5 s.
	await phone.waitForSelector('.qhead .secs', { timeout: 8000 });
	const tOpen = Date.now() - t0;
	ok(tOpen >= 7500 && tOpen <= 9300, `pytanie otwarte po 3 s odliczania + 5 s narady (${tOpen} ms)`);
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

// Edytor: autozapis, kopia na urządzeniu (brak sieci / odświeżenie), informacja o innych osobach w edytorze,
// „nowsza wersja na serwerze” i historia wersji. Komputer + telefon.
//   node tests/editor-autosave.e2e.mjs [katalog-na-zrzuty]   (wymaga npm run build)
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { appDialogs, finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const snap = async (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
const srv = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const desktop = { viewport: { width: 1280, height: 860 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function open(who, device) {
	const ctx = await browser.newContext(device);
	await ctx.addCookies([{ name: 'pq_session', value: who.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());
	const errors = [];
	p.on('pageerror', (e) => errors.push(String(e)));
	const native = [];
	const unload = [];
	// „Opuścić stronę?” przeglądarki jest dozwolone tylko wtedy, gdy zapis się nie udał (sprawdzane niżej).
	p.on('dialog', (d) => {
		if (d.type() === 'beforeunload') { unload.push(Date.now()); d.accept().catch(() => {}); }
		else { native.push(d.type()); d.dismiss().catch(() => {}); }
	});
	const app = await appDialogs(p);
	return { ctx, p, errors, native, unload, app };
}

try {
	const { browser: admin } = await makeAdmin(srv, 'admin@proem.pl');
	const author = await makeAuthor(srv, admin, 'autor@proem.pl');
	const c = await author.req('/panel?/create', { method: 'POST', form: { title: 'Autozapis' } });
	const quizUrl = `${srv.base}/panel/quizzes/${c.loc.split('/').pop()}`;

	const A = await open(author, desktop);
	const p = A.p;
	await p.goto(quizUrl);
	const prompt = p.locator('.editor input[maxlength="200"]');

	// ── Autozapis: bez klikania „Zapisz” ──
	await p.locator('.add select:visible').first().selectOption('truefalse');
	await p.locator('.add button:has-text("Dodaj pytanie"):visible').first().click();
	await prompt.fill('Czy śnieg jest biały?');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	ok(true, 'autozapis po chwili bez klikania „Zapisz”');
	await p.reload();
	ok((await prompt.inputValue()) === 'Czy śnieg jest biały?' && !(await p.isVisible('dialog.pq-dialog[open]')), 'po odświeżeniu pytanie jest, bez żadnych okien');

	// Własna muzyka bez wybranego pliku: po autozapisie i odświeżeniu nadal można wybrać plik (review Codexa).
	await p.click('.bar-actions button:has-text("Ustawienia")');
	await p.selectOption('#s-music', 'custom');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	await p.reload();
	await p.click('.bar-actions button:has-text("Ustawienia")');
	ok((await p.inputValue('#s-music')) === 'custom' && (await p.isVisible('.podium-clip')) && (await p.isVisible('button.save.clean')), 'własna muzyka bez pliku: po odświeżeniu jest wybór pliku, bez „niezapisanych zmian”');
	await p.selectOption('#s-music', 'none');
	await p.click('.bar-actions button:has-text("Ustawienia")');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });

	// Niekompletne pytanie też się zapisuje (szkic) – nic nie przepada.
	await p.locator('.add select:visible').first().selectOption('choice');
	await p.locator('.add button:has-text("Dodaj pytanie"):visible').first().click();
	await prompt.fill('Pytanie w trakcie pisania');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	await p.reload();
	await p.locator('.list .item').nth(1).click();
	ok((await p.locator('.list .item').count()) === 2 && (await p.locator('.answers input[type="text"]').count()) >= 2, 'niekompletne pytanie zapisane jako szkic, po odświeżeniu są pola odpowiedzi');
	// #122: nowe ABCD bez domyślnie zaznaczonej poprawnej – pusta lista przetrwa autozapis i odświeżenie.
	ok((await p.locator('.answer input[type="checkbox"]:checked').count()) === 0 && /nie zaznaczono poprawnej odpowiedzi/.test((await p.textContent('.editor .notice')) ?? ''), 'szkic bez zaznaczonej poprawnej: po odświeżeniu nadal bez zaznaczenia, z komunikatem');
	await p.locator('.answer').nth(0).locator('input[type="checkbox"]').check();
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	await p.reload();
	await p.locator('.list .item').nth(1).click();
	ok(await p.locator('.answer').nth(0).locator('input[type="checkbox"]').isChecked(), 'szkic: zaznaczenie poprawnej (jeszcze pustej) odpowiedzi zostaje po odświeżeniu');

	// Niedokończone pytanie: pozycje odpowiedzi i elementów zostają na miejscu po odświeżeniu (review Codexa).
	{
		const ans = p.locator('.answers input[type="text"]');
		await ans.nth(0).fill('Pierwsza');
		await ans.nth(2).fill('Trzecia');
		await p.locator('.answer').nth(0).locator('input[type="checkbox"]').uncheck();
		await p.locator('.answer').nth(2).locator('input[type="checkbox"]').check();
		// 2 odpowiedzi = pytanie już kompletne → zagęszczenie jak dawniej; sprawdzamy wariant niekompletny: jedna odpowiedź.
		await ans.nth(0).fill('');
		await p.waitForSelector('button.save.clean', { timeout: 8000 });
		await p.reload();
		await p.locator('.list .item').nth(1).click();
		ok((await p.locator('.answers input[type="text"]').nth(2).inputValue()) === 'Trzecia' && (await p.locator('.answer').nth(2).locator('input[type="checkbox"]').isChecked()),
			'niedokończone ABCD: odpowiedź C zostaje na pozycji C (z zaznaczeniem)');
		await p.locator('.add select:visible').first().selectOption('order');
		await p.locator('.add button:has-text("Dodaj pytanie"):visible').first().click();
		await prompt.fill('Ułóż');
		await p.fill('input[aria-label="Element 1"]', 'jeden');
		await p.fill('input[aria-label="Element 3"]', 'trzy');
		await p.waitForSelector('button.save.clean', { timeout: 8000 });
		await p.reload();
		await p.locator('.list .item').nth(2).click();
		ok((await p.inputValue('input[aria-label="Element 3"]')) === 'trzy' && (await p.inputValue('input[aria-label="Element 2"]')) === '', 'niedokończona kolejność: luka zostaje na swoim miejscu');
		// Sprzątamy: usuwamy pytanie „kolejność”, żeby dalsza część testu miała 2 pytania.
		A.app.once('dialog', (d) => d.accept());
		await p.locator('.list li').nth(2).locator('.item-menu .trigger').click();
		await p.click('.pop:not([hidden]) button.danger');
		await p.waitForSelector('button.save.clean', { timeout: 8000 });
	}

	// ── Odświeżenie zaraz po zmianie (przed autozapisem): nic nie ginie ──
	await p.locator('.list .item').nth(0).click();
	await prompt.fill('Zmiana tuż przed odświeżeniem');
	const unloadBefore = A.unload.length;
	await p.reload();
	ok(A.unload.length === unloadBefore, 'odświeżenie przy działającym zapisie: bez pytania przeglądarki „Opuścić stronę?”');
	{
		// Zapis „w tle” przy zamykaniu karty albo kopia na urządzeniu z propozycją przywrócenia.
		if (await p.waitForSelector('dialog.pq-dialog[open]', { timeout: 1500 }).catch(() => null)) await p.click('dialog.pq-dialog button[data-action="restore"]');
		await p.locator('.list .item').nth(0).click();
		ok((await prompt.inputValue()) === 'Zmiana tuż przed odświeżeniem', 'odświeżenie zaraz po zmianie nie gubi jej');
	}
	await p.waitForSelector('button.save.clean', { timeout: 8000 });

	// ── Brak sieci: kopia na urządzeniu i przywrócenie po powrocie ──
	const offline = (route) => (route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue());
	await p.route(/\/panel\/api\/quizzes\/[^/]+$/, offline);
	await prompt.fill('Zmiana bez internetu');
	await p.waitForFunction(() => /Brak połączenia/.test(document.querySelector('.status')?.textContent ?? ''), null, { timeout: 8000 });
	ok(true, 'bez sieci: komunikat, że zmiany są zachowane na urządzeniu');
	const unloadOffline = A.unload.length;
	await p.reload();
	ok(A.unload.length === unloadOffline + 1, 'odświeżenie, gdy zapis się nie udaje: przeglądarka ostrzega');
	await p.waitForSelector('dialog.pq-dialog[open]');
	ok(/Niezapisane zmiany z tego urządzenia/.test(await p.textContent('dialog.pq-dialog')), 'po powrocie: propozycja przywrócenia zmian z urządzenia');
	await snap(p, 'as-01-kopia');
	await p.unroute(/\/panel\/api\/quizzes\/[^/]+$/, offline);
	await p.click('dialog.pq-dialog button[data-action="restore"]');
	await p.locator('.list .item').nth(0).click();
	ok((await prompt.inputValue()) === 'Zmiana bez internetu', 'przywrócone zmiany w edytorze');
	{
		const keys = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pq:draft:')));
		const quizId = quizUrl.split('/').pop();
		ok(keys.length === 1 && new RegExp(`^pq:draft:[^:]+:${quizId}$`).test(keys[0]), `kopia przypisana do konta i quizu (${keys.join(',')})`);
	}
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	await p.reload();
	ok((await prompt.inputValue()) === 'Zmiana bez internetu' && !(await p.isVisible('dialog.pq-dialog[open]')), 'przywrócone zmiany zapisane na serwerze, kopia usunięta');

	// ── Druga osoba w edytorze ──
	const B = await open(admin, desktop);
	await B.p.goto(quizUrl);
	await B.p.waitForSelector('.presence');
	ok(/edytuje teraz także: autor/.test(await B.p.textContent('.presence')), 'druga osoba widzi, kto jeszcze edytuje quiz');
	await snap(B.p, 'as-02-obecnosc');
	// Autor zapisuje zmianę → u drugiej osoby (bez własnych zmian) propozycja wczytania nowszej wersji.
	await prompt.fill('Wersja autora');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	await B.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await B.p.waitForSelector('.presence.newer');
	ok(/autor zapisał\(a\) nowszą wersję/.test(await B.p.textContent('.presence.newer')), 'nowsza wersja na serwerze: komunikat z nazwiskiem');
	await B.p.click('.presence.newer button');
	await B.p.waitForFunction(() => document.querySelector('.editor input[maxlength="200"]')?.value === 'Wersja autora');
	ok(true, '„Wczytaj” pokazuje nowszą wersję');

	// Jednoczesna zmiana: druga osoba zapisuje na starszej wersji → okno konfliktu z wyborem.
	await prompt.fill('Autor znowu');
	await p.waitForSelector('button.save.clean', { timeout: 8000 });
	let conflictMsg = '';
	B.app.once('dialog', (d) => { conflictMsg = d.message(); d.choose('mine'); });
	await B.p.locator('.editor input[maxlength="200"]').fill('Wersja admina');
	await B.p.waitForSelector('button.save.clean', { timeout: 10000 });
	ok(/zapisać swoją wersję/.test(conflictMsg), 'konflikt: okno z wyborem („Zapisz moją wersję”)');
	ok(/Wersja admina/.test((await admin.req(c.loc)).text), 'po „Zapisz moją wersję” na serwerze jest wersja admina');

	// ── Historia wersji ──
	await p.reload();
	// Zapis się nie udaje → historia się nie otwiera (przywrócenie zgubiłoby niezapisane zmiany – review Codexa).
	{
		const fail = (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Błąd testowy"}' }) : route.continue());
		await p.route(/\/panel\/api\/quizzes\/[^/]+$/, fail);
		await prompt.fill('Niezapisana zmiana');
		await p.click('.bar-actions button[aria-label="Historia wersji"]');
		await p.waitForTimeout(800);
		ok(!(await p.isVisible('dialog.hist[open]')) && /Błąd testowy/.test(await p.textContent('.status')), 'historia nie otwiera się, gdy bieżących zmian nie da się zapisać');
		// Porzucamy tę zmianę: wyjście z edytora → okno (zapis się nie udaje) → „Wyjdź bez zapisywania”.
		await p.click('a.wide[href$="/reports"]');
		await p.waitForSelector('dialog.pq-dialog[open]');
		await p.click('dialog.pq-dialog button[data-action="discard"]');
		await p.waitForURL(/\/reports$/);
		await p.unroute(/\/panel\/api\/quizzes\/[^/]+$/, fail);
		await p.goto(quizUrl);
		ok((await prompt.inputValue()) === 'Wersja admina' && !(await p.isVisible('dialog.pq-dialog[open]')), 'po „Wyjdź bez zapisywania”: wersja z serwera, bez propozycji przywrócenia');
	}
	A.app.once('dialog', (d) => d.accept()); // „Przywrócić wersję…?”
	await p.click('.bar-actions button[aria-label="Historia wersji"]');
	await p.waitForSelector('dialog.hist[open] li');
	const rows = await p.locator('dialog.hist li').count();
	ok(rows >= 3, `historia: kilka wersji (${rows})`);
	ok(/bieżąca/.test(await p.locator('dialog.hist li').first().textContent()) && /admin/i.test(await p.locator('dialog.hist li').first().textContent()), 'bieżąca wersja na górze, z nazwiskiem');
	await snap(p, 'as-03-historia');
	// Przywracamy wersję autora (druga od góry).
	await p.locator('dialog.hist li').nth(1).locator('button.restore').click();
	await p.waitForFunction(() => document.querySelector('.editor input[maxlength="200"]')?.value === 'Autor znowu', null, { timeout: 10000 });
	ok(true, 'przywrócenie wersji z historii wczytuje jej treść');
	await p.click('.bar-actions button[aria-label="Historia wersji"]');
	await p.waitForSelector('dialog.hist[open] li');
	ok(/przywrócona wersja z/.test(await p.locator('dialog.hist li').first().textContent()), 'przywrócenie widać w historii (i można je cofnąć)');
	await p.keyboard.press('Escape');

	// ── Telefon: historia w menu ⋯, komunikat o drugiej osobie ──
	const M = await open(author, phone);
	await M.p.goto(quizUrl);
	await M.p.waitForSelector('.presence');
	await M.p.click('.more-narrow .trigger');
	await M.p.click('.pop:not([hidden]) button:has-text("Historia wersji")');
	await M.p.waitForSelector('dialog.hist[open] li');
	await M.p.waitForTimeout(400); // po animacji otwarcia (scale)
	const fits = await M.p.evaluate(() => {
		const d = document.querySelector('dialog.hist').getBoundingClientRect();
		const btn = document.querySelector('dialog.hist li:nth-child(2) button.restore')?.getBoundingClientRect();
		const r = { left: d.left, right: d.right, vw: innerWidth, bRight: btn?.right, bH: btn?.height };
		return { ok: d.left >= 0 && d.right <= innerWidth && (!btn || (btn.right <= d.right && btn.height >= 44)), r };
	});
	ok(fits.ok, `telefon: historia mieści się na ekranie, przyciski ≥ 44 px ${JSON.stringify(fits.r)}`);
	await snap(M.p, 'as-04-telefon-historia');
	await M.p.keyboard.press('Escape');
	await snap(M.p, 'as-05-telefon-obecnosc');

	// Kopia ze starszej wersji + w międzyczasie zapis tej samej osoby z innej karty: po przywróceniu kopii
	// tamten zapis zostaje w historii jako osobna pozycja (review Codexa).
	{
		await p.goto(quizUrl);
		const off = (route) => (route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue());
		await p.route(/\/panel\/api\/quizzes\/[^/]+$/, off);
		await prompt.fill('Kopia ze starszej wersji');
		await p.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('pq:draft:')), null, { timeout: 8000 });
		const settings = { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true };
		const other = await author.req(`/panel/api/quizzes/${quizUrl.split('/').pop()}`, { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ title: 'Zapis z innej karty', description: null, themeId: null, locale: 'pl', settings, questions: [{ type: 'truefalse', prompt: 'Inna karta', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true } }] }) });
		ok(other.status === 200, 'zapis z innej karty tej samej osoby');
		await p.reload();
		await p.waitForSelector('dialog.pq-dialog[open]');
		ok(/W międzyczasie ktoś zapisał nowszą wersję/.test(await p.textContent('dialog.pq-dialog')), 'kopia starsza niż wersja na serwerze: ostrzeżenie w oknie');
		await p.unroute(/\/panel\/api\/quizzes\/[^/]+$/, off);
		await p.click('dialog.pq-dialog button[data-action="restore"]');
		await p.waitForSelector('button.save.clean', { timeout: 8000 });
		const revs = JSON.parse((await author.req(`/panel/api/quizzes/${quizUrl.split('/').pop()}/revisions`, { headers: { accept: 'application/json' } })).text).revisions;
		ok(revs[0].prompts.includes('Kopia ze starszej wersji') && revs[1].title === 'Zapis z innej karty', `po przywróceniu kopii zastąpiona wersja zostaje w historii (${revs.slice(0, 2).map((r) => r.title).join(' / ')})`);
	}

	// To samo, ale karta zamknięta/odświeżona zaraz po przywróceniu (zapis „w tle”) – też osobna pozycja (review Codexa).
	{
		const qid = quizUrl.split('/').pop();
		const off = (route) => (route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue());
		await p.route(/\/panel\/api\/quizzes\/[^/]+$/, off);
		await prompt.fill('Druga kopia ze starszej wersji');
		await p.waitForFunction(() => /Druga kopia/.test(Object.entries(localStorage).find(([k]) => k.startsWith('pq:draft:'))?.[1] ?? ''), null, { timeout: 8000 });
		const settings = { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true };
		await author.req(`/panel/api/quizzes/${qid}`, { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ title: 'Druga inna karta', description: null, themeId: null, locale: 'pl', settings, questions: [{ type: 'truefalse', prompt: 'Inna karta 2', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true } }] }) });
		await p.reload();
		await p.waitForSelector('dialog.pq-dialog[open]');
		await p.unroute(/\/panel\/api\/quizzes\/[^/]+$/, off);
		await p.click('dialog.pq-dialog button[data-action="restore"]');
		const keepalive = p.waitForRequest((r) => r.method() === 'PUT', { timeout: 5000 }).catch(() => null);
		await p.reload(); // przed autozapisem – zapis „w tle”
		await keepalive;
		await p.waitForTimeout(800);
		if (await p.isVisible('dialog.pq-dialog[open]')) await p.click('dialog.pq-dialog button[data-action="discard"]');
		const revs = JSON.parse((await author.req(`/panel/api/quizzes/${qid}/revisions`, { headers: { accept: 'application/json' } })).text).revisions;
		ok(revs[0].prompts.includes('Druga kopia ze starszej wersji') && revs[1].title === 'Druga inna karta', `zapis „w tle” po przywróceniu kopii: zastąpiona wersja zostaje w historii (${revs.slice(0, 2).map((r) => r.title + ':' + r.prompts[0]).join(' / ')})`);
	}

	// Wylogowanie z niezapisaną kopią: kopia znika z przeglądarki (wspólny komputer – review Codexa).
	{
		const off = (route) => (route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue());
		await p.route(/\/panel\/api\/quizzes\/[^/]+$/, off);
		await prompt.fill('Kopia przed wylogowaniem');
		await p.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('pq:draft:')), null, { timeout: 8000 });
		await p.goto(`${srv.base}/panel/security`).catch(() => {});
		if (await p.isVisible('dialog.pq-dialog[open]')) await p.click('dialog.pq-dialog button[data-action="stay"]');
		await p.evaluate(() => document.querySelector('form[action="/logout"]')?.requestSubmit());
		await p.waitForURL(/\/login/);
		const left = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pq:draft:')));
		ok(left.length === 0, `po wylogowaniu brak kopii w przeglądarce (${left.join(',')})`);
		await p.unroute(/\/panel\/api\/quizzes\/[^/]+$/, off);
	}

	for (const [n, x] of [['autor', A], ['admin', B], ['telefon', M]]) {
		ok(x.native.length === 0, `${n}: bez natywnych okien przeglądarki (${x.native.join(',')})`);
		ok(x.errors.length === 0, `${n}: brak błędów JS ${x.errors.join(' | ')}`);
	}
	for (const x of [A, B, M]) await x.ctx.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

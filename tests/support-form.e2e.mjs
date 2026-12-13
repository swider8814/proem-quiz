// „Zgłoś problem” na telefonie (390 px): wejście z menu, układ PIN/Quiz, cele dotyku, błędy pod polem,
// szkic w przeglądarce, wysłanie i mail do admina.
//   node tests/support-form.e2e.mjs   (wymaga npm run build)
// Dane fikcyjne.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from 'playwright-core';
import { finish, makeAdmin, makeAuthor, ok, startServer, waitForHydration } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ticketMails = () => {
	const f = path.join(srv.dataDir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => /^Zgłoszenie #/.test(m.subject)) : [];
};
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-ui-zgloszenia@example.test');
	const author = await makeAuthor(srv, admin, 'autor-ui@example.test');
	await author.req('/panel?/create', { method: 'POST', form: { title: 'Quiz o ptakach z bardzo długą nazwą, żeby sprawdzić przycinanie' } });

	const ctx = await browser.newContext({ ...devices['iPhone 12'], viewport: { width: 390, height: 844 }, locale: 'pl-PL' });
	await ctx.addCookies([{ name: 'pq_session', value: author.jar.pq_session, url: srv.base }]);
	const p = waitForHydration(await ctx.newPage());

	// ── Wejście z menu ────────────────────────────────────────────────────
	await p.goto(`${srv.base}/panel`);
	await p.click('button.burger');
	await Promise.all([p.waitForURL('**/panel/support/new'), p.click('nav a[href="/panel/support/new"]')]);
	ok(await p.getByRole('heading', { name: 'Zgłoś problem' }).isVisible(), 'menu → strona „Zgłoś problem”');
	ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'bez przewijania w poziomie na 390 px');

	// ── Cele dotyku i układ ───────────────────────────────────────────────
	const h = (sel) => p.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().height));
	ok((await h('.kinds label.check')) >= 44, 'pole „Rodzaj”: wysokość ≥ 44 px');
	ok((await h('summary')) >= 44, '„Dotyczy gry”: wysokość ≥ 44 px');
	ok((await h('button.submit')) >= 44, 'przycisk wysłania: wysokość ≥ 44 px');
	ok((await p.locator('fieldset.kinds legend').textContent())?.trim() === 'Rodzaj', 'rodzaj: fieldset + legend');
	await p.click('summary');
	const box = (sel) => p.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), right: Math.round(r.right) }; });
	const [lp, lq, ip, iq] = [await box('label[for="sp-pin"]'), await box('label[for="sp-quiz"]'), await box('#sp-pin'), await box('#sp-quiz')];
	ok(lp.top === lq.top, `etykiety PIN i Quiz w jednej linii (${lp.top} / ${lq.top})`);
	ok(ip.top === iq.top && ip.h === iq.h && ip.h >= 44, `pola PIN i Quiz: ta sama linia i wysokość (${ip.h} / ${iq.h} px)`);
	ok(iq.right <= 390, 'lista quizów mieści się w ekranie');

	// ── Błędy pod polem po wysłaniu ───────────────────────────────────────
	await p.fill('#sp-title', 'Brak dźwięku na telefonie');
	await p.click('button.submit');
	await p.locator('#err-body').waitFor();
	ok(await p.locator('#err-body').isVisible(), 'pusty opis: błąd pod polem');
	ok((await p.locator('#sp-body').getAttribute('aria-invalid')) === 'true' && (await p.evaluate(() => document.activeElement?.id)) === 'sp-body', 'pole z błędem oznaczone i ma fokus');
	ok((await p.inputValue('#sp-title')) === 'Brak dźwięku na telefonie', 'wpisany tytuł zostaje po błędzie');

	// ── Szkic w przeglądarce ──────────────────────────────────────────────
	await p.fill('#sp-body', 'Gracz nic nie słyszy przy pytaniu audio.');
	await p.waitForTimeout(200);
	await p.goto(`${srv.base}/panel/support/new?pin=246810`);
	await p.waitForFunction(() => document.querySelector('#sp-body')?.value.length > 0, null, { timeout: 5000 }).catch(() => {});
	ok((await p.inputValue('#sp-title')) === 'Brak dźwięku na telefonie' && (await p.inputValue('#sp-body')).startsWith('Gracz nic'), 'szkic wraca po ponownym otwarciu strony');
	ok((await p.inputValue('#sp-pin')) === '246810' && (await p.locator('details.game').getAttribute('open')) !== null, '?pin= wypełnia PIN i rozwija sekcję');

	// ── Zrzut ekranu (#227): zły plik, wklejenie, usunięcie, przeciągnięcie ─────
	ok((await h('.dropzone button')) >= 44, 'zrzut: przycisk „Wybierz plik” ≥ 44 px');
	await p.setInputFiles('#sp-shot', { name: 'notatka.png', mimeType: 'text/plain', buffer: Buffer.from('tekst') });
	ok((await p.locator('#err-shot').textContent())?.includes('PNG, JPG albo WebP') && !(await p.locator('.shot-preview').count()), 'zrzut: zły typ → błąd pod polem, bez podglądu');
	const fire = (type) =>
		p.evaluate(async (type) => {
			const c = Object.assign(document.createElement('canvas'), { width: 64, height: 40 });
			c.getContext('2d').fillRect(0, 0, 64, 40);
			const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
			const dt = new DataTransfer();
			dt.items.add(new File([blob], 'zrzut.png', { type: 'image/png' }));
			if (type === 'paste') document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
			else document.querySelector('.dropzone').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
		}, type);
	await fire('paste');
	await p.locator('.shot-preview img').waitFor();
	ok(!(await p.locator('#err-shot').count()) && (await p.evaluate(() => document.querySelector('#sp-shot').files.length)) === 1, 'zrzut: wklejony obraz → podgląd, plik w polu formularza');
	ok((await h('.shot-remove')) >= 44, 'zrzut: przycisk „Usuń zrzut” ≥ 44 px');
	await p.click('.shot-remove');
	ok((await p.evaluate(() => [document.querySelector('#sp-shot').files.length, document.activeElement?.textContent?.trim()])).join() === '0,Wybierz plik', 'zrzut: „Usuń” czyści pole, fokus na „Wybierz plik”');
	await fire('drop');
	await p.locator('.shot-preview img').waitFor();
	ok((await p.evaluate(() => document.documentElement.scrollWidth)) <= 390, 'zrzut: podgląd mieści się w 390 px');

	// ── Wysłanie ──────────────────────────────────────────────────────────
	await p.check('input[name="forPlayer"]');
	await p.click('button.submit');
	await p.getByText('Zgłoszenie #1 wysłane.').waitFor();
	ok(true, 'komunikat „Zgłoszenie #1 wysłane.”');
	ok((await p.inputValue('#sp-title')) === '' && (await p.inputValue('#sp-body')) === '', 'po wysłaniu formularz jest pusty');
	ok((await p.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('support')).length)) === 0, 'po wysłaniu szkic usunięty');
	ok(!(await p.locator('.shot-preview').count()) && (await p.evaluate(() => document.querySelector('#sp-shot').files.length)) === 0, 'po wysłaniu zrzut wyczyszczony');
	ok(/<img[^>]*src="\/media\/med_/.test((await admin.req('/panel/support/1')).text), 'zrzut dotarł do zgłoszenia (widok admina)');
	for (let i = 0; i < 40 && !ticketMails().length; i++) await p.waitForTimeout(50);
	const mail = ticketMails()[0];
	ok(mail?.to === 'admin-ui-zgloszenia@example.test' && mail.text.includes('246810') && mail.text.includes('W imieniu gracza: tak'), 'mail do admina z PIN-em i „w imieniu gracza”');
	await ctx.close();
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	await browser.close();
	srv.stop();
}
process.exit(finish() ? 1 : 0);

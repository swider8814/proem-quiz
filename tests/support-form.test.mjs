// Formularz „Zgłoś problem” (#225): menu, dostęp, zapis, walidacja pod polami, mail do aktywnych adminów (outbox), limit.
//   node tests/run-e2e.mjs support-form.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import fs from 'node:fs';
import path from 'node:path';
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const outbox = () => {
	const f = path.join(srv.dataDir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const waitMails = async (pred, n) => {
	for (let i = 0; i < 80; i++) {
		const m = outbox().filter(pred);
		if (m.length >= n) return m;
		await new Promise((r) => setTimeout(r, 50));
	}
	return outbox().filter(pred);
};
const URL_NEW = '/panel/support/new';
const isTicketMail = (m) => /^Zgłoszenie #/.test(m.subject); // zaproszenia z przygotowania testu też trafiają do outboxa
/** Znacznik <input> o danym id ma podany atrybut (niezależnie od kolejności atrybutów). */
const inputHas = (html, id, attr) => (html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] ?? '').includes(attr);
const radioChecked = (html, value) => [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].some(([t]) => t.includes(`value="${value}"`) && /\schecked/.test(t));

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-zgloszenia@example.test');
	const author = await makeAuthor(srv, admin, 'autorka.testowa@example.test');
	// Drugi admin z zaproszeniem nieprzyjętym (bez hasła) – nie jest „aktywny”, nie dostaje maila.
	await admin.req('/panel/users?/invite', { method: 'POST', form: { name: 'Admin bez hasla', email: 'admin-nowy@example.test', role: 'admin' } });

	// ── Menu i dostęp ─────────────────────────────────────────────────────
	ok((await author.req('/panel')).text.includes(`href="${URL_NEW}"`), 'autor: pozycja „Zgłoś problem” w menu');
	const adminPanel = (await admin.req('/panel')).text;
	ok(adminPanel.includes('href="/panel/support"') && !adminPanel.includes(`href="${URL_NEW}"`), 'admin: w menu „Zgłoszenia” zamiast „Zgłoś problem”');
	const anon = await new Browser(srv.base).req(URL_NEW);
	ok(anon.status === 303 && /^\/login/.test(anon.loc ?? ''), `bez logowania: przekierowanie do logowania (${anon.status} ${anon.loc})`);
	const anonPost = await new Browser(srv.base).req(URL_NEW, { method: 'POST', form: { kind: 'bug', title: 'x', body: 'y' } });
	ok(anonPost.status === 303 && !outbox().some(isTicketMail), 'bez logowania: POST nie zapisuje zgłoszenia');

	// ── Parametry ?pin=&quiz= ─────────────────────────────────────────────
	const own = (await author.req('/panel?/create', { method: 'POST', form: { title: 'Quiz o planetach' } })).loc.split('/').pop();
	const foreign = (await admin.req('/panel?/create', { method: 'POST', form: { title: 'Tajny quiz admina' } })).loc.split('/').pop();
	const pre = await author.req(`${URL_NEW}?pin=123456&quiz=${own}`);
	ok(pre.status === 200 && inputHas(pre.text, 'sp-pin', 'value="123456"'), 'parametr ?pin= wypełnia PIN');
	ok((pre.text.match(new RegExp(`<option[^>]*value="${own}"[^>]*>`))?.[0] ?? '').includes('selected'), 'parametr ?quiz= wybiera quiz');
	ok(/<details[^>]*\sopen(=""|\s|>)/.test(pre.text), 'z parametrami sekcja „Dotyczy gry” jest rozwinięta');
	ok(!/<details[^>]*\sopen(=""|\s|>)/.test((await author.req(URL_NEW)).text), 'bez parametrów sekcja „Dotyczy gry” jest zwinięta');
	ok(!pre.text.includes('Tajny quiz admina'), 'autor nie widzi na liście cudzych quizów');
	ok(pre.text.includes('przeglądarkę i system') && pre.text.includes('wersję aplikacji'), 'pod formularzem informacja o danych technicznych');

	// ── Walidacja: błędy pod polami, wpisane dane zostają ─────────────────
	const bad = await author.req(URL_NEW, { method: 'POST', form: { kind: 'bug', title: '   ', body: '', pin: '12ab', quiz: '' } });
	ok(bad.status === 400, `puste pola: 400 (${bad.status})`);
	ok(bad.text.includes('id="err-title"') && bad.text.includes('id="err-body"') && bad.text.includes('id="err-pin"'), 'błędy tytułu, opisu i PIN-u pod polami');
	ok(bad.text.includes('Popraw zaznaczone pola.'), 'komunikat nad formularzem');
	const kept = await author.req(URL_NEW, { method: 'POST', form: { kind: 'idea', title: 'Ciemny motyw', body: '', pin: '', quiz: '' } });
	ok(inputHas(kept.text, 'sp-title', 'value="Ciemny motyw"') && radioChecked(kept.text, 'idea'), 'po błędzie tytuł i rodzaj zostają w formularzu');
	const kindBad = await author.req(URL_NEW, { method: 'POST', form: { kind: 'spam', title: 'Tytuł', body: 'Opis' } });
	ok(kindBad.status === 400 && kindBad.text.includes('id="err-kind"'), 'nieznany rodzaj odrzucony');
	const foreignQuiz = await author.req(URL_NEW, { method: 'POST', form: { kind: 'bug', title: 'Tytuł', body: 'Opis', quiz: foreign } });
	ok(foreignQuiz.status === 400 && foreignQuiz.text.includes('id="err-quiz"'), 'cudzy quiz odrzucony');
	ok(!outbox().some(isTicketMail), 'błędne zgłoszenia nie wysyłają maili');

	// ── Wysłanie ──────────────────────────────────────────────────────────
	const tech = JSON.stringify({ userAgent: 'Mozilla/5.0 (Test)', page: '/panel', screen: '390×844', version: 'podrobiona' });
	const sent = await author.req(URL_NEW, {
		method: 'POST',
		form: { kind: 'bug', title: 'Nie słychać <b>pytania</b>', body: 'Telefon gracza milczy.\r\n<script>alert(1)</script>', pin: '654321', quiz: own, forPlayer: 'on', tech }
	});
	ok(sent.status === 200 && sent.text.includes('Zgłoszenie #1 wysłane.'), `wysłane: „Zgłoszenie #1 wysłane.” (${sent.status})`);
	const mails = await waitMails((m) => m.subject.startsWith('Zgłoszenie #1:'), 1);
	ok(mails.length === 1 && mails[0].to === 'admin-zgloszenia@example.test', `mail tylko do aktywnego admina (${mails.map((m) => m.to).join(', ')})`);
	const m = mails[0] ?? { subject: '', html: '', text: '' };
	ok(m.subject === 'Zgłoszenie #1: Nie słychać <b>pytania</b>', 'temat: numer i tytuł (polski panel admina)');
	ok(!m.html.includes('<script>') && !m.html.includes('<b>pytania') && m.html.includes('&lt;script&gt;'), 'treść użytkownika w HTML escapowana');
	ok(m.text.includes('Telefon gracza milczy.') && m.text.includes('654321') && m.text.includes('Quiz o planetach') && m.text.includes('W imieniu gracza: tak'), 'mail: opis, PIN, quiz i „w imieniu gracza”');
	ok(m.text.includes('autorka.testowa@example.test'), 'mail: adres zgłaszającego');
	ok(/Otwórz zgłoszenie: http:\/\/[^\s]+\/panel\/support\/1\n/.test(m.text) && m.html.includes('/panel/support/1"'), 'mail do admina: przycisk „Otwórz zgłoszenie” z adresem zgłoszenia');
	ok(!m.text.includes('Zrzut ekranu'), 'mail bez zrzutu: bez wiersza „Zrzut ekranu”');

	// ── Limit 10/h ────────────────────────────────────────────────────────
	for (let i = 2; i <= 10; i++) await author.req(URL_NEW, { method: 'POST', form: { kind: 'question', title: `Pytanie ${i}`, body: 'Treść pytania.' } });
	const limited = await author.req(URL_NEW, { method: 'POST', form: { kind: 'question', title: 'Pytanie 11', body: 'Treść pytania.' } });
	ok(limited.status === 429 && limited.text.includes('Za dużo zgłoszeń'), `11. zgłoszenie w godzinie: 429 (${limited.status})`);
	ok(inputHas(limited.text, 'sp-title', 'value="Pytanie 11"'), 'po limicie wpisany tytuł zostaje');
	ok(srv.alive(), 'serwer działa');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

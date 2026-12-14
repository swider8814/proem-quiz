// „Moje zgłoszenia” (#229): lista własnych zgłoszeń pod formularzem, widok tylko do odczytu, filtr „Moje” u admina.
//   node tests/run-e2e.mjs support-mine.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const NEW = '/panel/support/new';
const MINE = '/panel/support/mine';
const send = (b, title, extra = {}) => b.req(NEW, { method: 'POST', form: { kind: 'bug', title, body: `Opis: ${title}.`, ...extra } });
const listedIds = (html) => [...html.matchAll(/href="\/panel\/support\/mine\/(\d+)"/g)].map((m) => Number(m[1]));

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-moje@example.test');
	const ala = await makeAuthor(srv, admin, 'ala.moje@example.test');
	const bob = await makeAuthor(srv, admin, 'bob.moje@example.test');

	ok((await ala.req(NEW)).text.includes('Nie masz jeszcze zgłoszeń.'), 'bez zgłoszeń: pusta lista z komunikatem');

	await send(ala, 'Brak dźwięku', { pin: '135790' }); // #1
	await send(ala, 'Ciemny motyw'); // #2
	await send(bob, 'Pytanie Boba'); // #3
	await admin.req('/panel/support/1?/message', { method: 'POST', form: { body: 'Sprawdzamy głośniki w sali.' } });

	// ── Lista pod formularzem ───────────────────────────────────────────────
	const alaPage = (await ala.req(NEW)).text;
	ok(listedIds(alaPage).join(',') === '2,1', `autorka widzi tylko swoje, najnowsze na górze (${listedIds(alaPage)})`);
	ok(alaPage.includes('Moje zgłoszenia') && alaPage.includes('Sprawdzamy głośniki w sali.') && alaPage.includes('Na razie bez odpowiedzi.'), 'lista: ostatnia wiadomość admina i „bez odpowiedzi”');
	ok(alaPage.includes('Odpowiedź administratora'), 'lista: znacznik „Odpowiedź administratora”, gdy admin napisał ostatni');
	ok(alaPage.includes('W toku') && alaPage.includes('Nowe'), 'lista: status tekstem');
	ok(!alaPage.includes('Pytanie Boba'), 'lista: bez cudzych zgłoszeń');
	const bobPage = (await bob.req(NEW)).text;
	ok(listedIds(bobPage).join(',') === '3' && !bobPage.includes('Brak dźwięku'), 'drugi autor widzi tylko swoje');

	// ── Widok tylko do odczytu ──────────────────────────────────────────────
	const v = await ala.req(`${MINE}/1`);
	ok(v.status === 200 && v.text.includes('Sprawdzamy głośniki w sali.') && v.text.includes('135790'), 'własne zgłoszenie: odpowiedź i PIN');
	ok(!v.text.includes('Historia') && !v.text.includes('Dane techniczne') && !v.text.includes('admin-moje@example.test'), 'widok: bez historii, danych technicznych i adresu admina');
	ok(!v.text.includes('?/save') && !v.text.includes('?/delete') && !v.text.includes('?/close'), 'widok: bez akcji admina (zapis, zamknięcie, usuwanie)');
	ok(v.text.includes('Dopisz coś do zgłoszenia') && !v.text.includes('Test Admin'), 'widok: pole „Dopisz”, admin bez nazwiska');

	// ── Rozmowa: dopisek zgłaszającego (#250) ───────────────────────────────
	const add = await ala.req(`${MINE}/1?/message`, { method: 'POST', form: { body: 'Głośniki były włączone, ale bez dźwięku.' } });
	ok(add.status === 200 && add.text.includes('Wysłane.') && add.text.includes('Administratorzy dostali e-mail.'), 'zgłaszający dopisuje wiadomość; komunikat o mailu, gdy wyszedł');
	const v2 = (await ala.req(`${MINE}/1`)).text;
	ok(v2.indexOf('Sprawdzamy głośniki w sali.') < v2.indexOf('Głośniki były włączone'), 'rozmowa od najstarszej wiadomości');
	ok((await admin.req('/panel/support/1')).text.includes('Głośniki były włączone, ale bez dźwięku.'), 'admin widzi dopisek');
	ok((await admin.req('/panel/support?status=in_progress')).text.includes('Nowa wiadomość'), 'lista admina: „Nowa wiadomość”, gdy zgłaszający napisał ostatni');
	ok((await bob.req(`${MINE}/1?/message`, { method: 'POST', form: { body: 'Cudze' } })).status === 404, 'dopisek do cudzego zgłoszenia → 404');
	ok((await ala.req(`${MINE}/1?/message`, { method: 'POST', form: { body: '  ' } })).status === 400, 'pusty dopisek → 400');
	// Zamknięte zgłoszenie wraca do „W toku”, gdy zgłaszający coś dopisze.
	await admin.req('/panel/support/2?/close', { method: 'POST', form: {} });
	await ala.req(`${MINE}/2?/message`, { method: 'POST', form: { body: 'Jeszcze jedno.' } });
	ok((await ala.req(`${MINE}/2`)).text.includes('W toku'), 'dopisek do zamkniętego → „W toku”');
	// Limit dopisków: 30 na godzinę – 31. odrzucony.
	let last;
	for (let i = 0; i < 31; i++) last = await bob.req(`${MINE}/3?/message`, { method: 'POST', form: { body: `Dopisek ${i}` } });
	ok(last.status === 429 && last.text.includes('Za dużo wiadomości'), `limit dopisków → 429 (${last.status})`);
	ok((await bob.req(`${MINE}/1`)).status === 404, 'cudze zgłoszenie → 404');
	ok((await admin.req(`${MINE}/1`)).status === 404, 'admin: cudze zgłoszenie w widoku „moje” → 404');
	ok((await ala.req(`${MINE}/999`)).status === 404 && (await ala.req(`${MINE}/abc`)).status === 404, 'brak zgłoszenia / zły numer → 404');
	ok((await ala.req('/panel/support/1')).status === 403, 'autorka nie wejdzie do widoku admina (403)');
	const anon = await new Browser(srv.base).req(`${MINE}/1`);
	ok(anon.status === 303 && /^\/login/.test(anon.loc ?? ''), 'bez logowania: przekierowanie do logowania');

	// ── Admin: filtr „Moje” ─────────────────────────────────────────────────
	await send(admin, 'Zgłoszenie admina'); // #4
	const mine = (await admin.req('/panel/support?status=mine')).text;
	const adminRows = [...mine.matchAll(/<a href="\/panel\/support\/(\d+)"/g)].map((m) => Number(m[1]));
	ok(adminRows.join(',') === '4', `filtr „Moje”: tylko zgłoszenia admina (${adminRows})`);
	ok(/>Moje<span[^>]*>1<\/span>/.test(mine), 'filtr „Moje”: licznik 1');
	ok(listedIds((await admin.req(NEW)).text).join(',') === '4', 'admin na stronie „Zgłoś problem” też widzi swoje');
	ok((await admin.req(`${MINE}/4`)).status === 200, 'admin: własne zgłoszenie w widoku „moje”');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

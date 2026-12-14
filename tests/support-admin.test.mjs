// Zgłoszenia 3/8 (#226): lista i widok zgłoszenia dla admina, licznik w menu, status, odpowiedź, historia, usuwanie.
//   node tests/run-e2e.mjs support-admin.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer({ MAIL_TEST_OUTBOX: '1' });
const NEW = '/panel/support/new';
const LIST = '/panel/support';
const rows = (html) => [...html.matchAll(/<a href="\/panel\/support\/(\d+)"/g)].map((m) => Number(m[1]));
const chip = (html, label) => html.match(new RegExp(`>${label}<span[^>]*>(\\d+)</span>`))?.[1];

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-lista@example.test');
	const author = await makeAuthor(srv, admin, 'autor-lista@example.test');
	for (const [kind, title] of [['bug', 'Brak dźwięku w drugim pytaniu'], ['idea', 'Ciemny motyw panelu'], ['question', 'Jak udostępnić quiz?']]) {
		const r = await author.req(NEW, { method: 'POST', form: { kind, title, body: `Opis: ${title}`, pin: kind === 'bug' ? '135790' : '', quiz: '' } });
		ok(r.status === 200, `autor wysyła zgłoszenie „${title}”`);
	}

	// ── Dostęp ──────────────────────────────────────────────────────────
	ok((await author.req(LIST)).status === 403, 'autor: lista zgłoszeń → 403');
	ok((await author.req(`${LIST}/1`)).status === 403, 'autor: widok zgłoszenia → 403');
	ok((await author.req(`${LIST}/1?/close`, { method: 'POST', form: { reply: '' } })).status === 403, 'autor: zamknięcie zgłoszenia → 403');
	ok((await author.req(`${LIST}/1?/delete`, { method: 'POST', form: {} })).status === 403, 'autor: usunięcie zgłoszenia → 403');
	ok((await author.req('/panel')).text.includes(`href="${NEW}"`), 'autor: w menu dalej „Zgłoś problem”');

	// ── Menu admina i lista ─────────────────────────────────────────────
	const panel = (await admin.req('/panel')).text;
	ok(panel.includes('aria-label="Zgłoszenia, nowe: 3"') && panel.includes(`href="${LIST}"`), 'admin: „Zgłoszenia” z licznikiem 3 w menu');
	const list = (await admin.req(LIST)).text;
	ok(JSON.stringify(rows(list)) === '[3,2,1]', `lista: najnowsze na górze (${rows(list)})`);
	ok(chip(list, 'Otwarte') === '3' && chip(list, 'Zamknięte') === '0' && chip(list, 'Wszystkie') === '3', 'liczniki filtrów');
	ok(list.includes(`href="${NEW}"`), 'na liście przycisk „Zgłoś problem” dla admina');
	ok(list.includes('Pytanie') && list.includes('Pomysł') && list.includes('Błąd'), 'rodzaj przy tytule');

	// ── Widok, status, odpowiedź, historia ──────────────────────────────
	const view = (await admin.req(`${LIST}/1`)).text;
	ok(view.includes('Opis: Brak dźwięku w drugim pytaniu') && view.includes('135790'), 'widok: opis i PIN');
	ok(view.includes('Zgłoszenie utworzone') && view.includes('E-mail do admin-lista@example.test'), 'historia: utworzenie i mail do admina');
	const saved = await admin.req(`${LIST}/1?/message`, { method: 'POST', form: { body: 'Sprawdzamy na projektorze.' } });
	ok(saved.status === 200, 'wiadomość admina w rozmowie');
	const v2 = (await admin.req(`${LIST}/1`)).text;
	ok(v2.includes('Status: W toku') && v2.includes('Sprawdzamy na projektorze.') && v2.includes('Rozmowa'), 'pierwsza wiadomość admina: „Nowe” → „W toku” (historia) i wiadomość w rozmowie');
	ok(rows((await admin.req(`${LIST}?status=new`)).text).join() === '3,2', 'filtr „Nowe”');
	ok(rows((await admin.req(`${LIST}?status=in_progress`)).text).join() === '1', 'filtr „W toku”');

	// ── Filtr rodzaju (#255): 1 = błąd (w toku), 2 = pomysł (nowe), 3 = pytanie (nowe) ──
	const hasHref = (html, q) => html.includes(`href="${LIST}${q.replaceAll('&', '&amp;')}"`) || html.includes(`href="${LIST}${q}"`);
	const idea = (await admin.req(`${LIST}?kind=idea`)).text;
	ok(rows(idea).join() === '2', `filtr „Pomysł” (${rows(idea)})`);
	ok(chip(idea, 'Otwarte') === '1' && chip(idea, 'Nowe') === '1' && chip(idea, 'W toku') === '0' && chip(idea, 'Wszystkie') === '1', 'liczniki statusów w obrębie rodzaju');
	ok(chip(idea, 'Wszystkie rodzaje') === '3' && chip(idea, 'Błąd') === '1' && chip(idea, 'Pomysł') === '1' && chip(idea, 'Pytanie') === '1', 'liczniki rodzajów w obrębie statusu „Otwarte”');
	ok(hasHref(idea, '?kind=idea') && hasHref(idea, '?status=closed&kind=idea') && hasHref(idea, '?status=all&kind=idea'), 'pastylki statusu zachowują rodzaj');
	ok(hasHref(idea, '?kind=bug') && hasHref(idea, '?kind=question'), 'pastylki rodzaju przy statusie „Otwarte”');
	const both = (await admin.req(`${LIST}?status=new&kind=question`)).text;
	ok(rows(both).join() === '3', `status + rodzaj razem (${rows(both)})`);
	ok(hasHref(both, '?status=new') && hasHref(both, '?status=new&kind=bug') && hasHref(both, '?kind=question'), 'pastylki rodzaju zachowują status');
	ok(chip(both, 'Wszystkie rodzaje') === '2' && chip(both, 'Błąd') === '0' && chip(both, 'Pytanie') === '1', 'liczniki rodzajów w obrębie „Nowe”');
	const bugInProgress = (await admin.req(`${LIST}?status=in_progress&kind=bug`)).text;
	ok(rows(bugInProgress).join() === '1' && chip(bugInProgress, 'Nowe') === '0' && chip(bugInProgress, 'W toku') === '1', 'błąd w toku: lista i liczniki');
	const none = (await admin.req(`${LIST}?status=in_progress&kind=idea`)).text;
	ok(rows(none).length === 0 && none.includes('Brak zgłoszeń z tym statusem.'), 'pusty wynik filtra → komunikat jak dotąd');
	ok((await admin.req(`${LIST}?kind=feature`)).status === 400, 'nieznany rodzaj → 400');
	ok((await admin.req(`${LIST}?status=new&kind=BUG`)).status === 400, 'nieznany rodzaj ze statusem → 400');
	ok((await author.req(`${LIST}?kind=bug`)).status === 403, 'autor: filtr rodzaju → 403');

	ok((await admin.req(`${LIST}/1?/close`, { method: 'POST', form: { reply: 'Poprawione.' } })).status === 200, 'zamknięcie zgłoszenia');
	const closedList = (await admin.req(LIST)).text;
	ok(!rows(closedList).includes(1) && rows((await admin.req(`${LIST}?status=closed`)).text).join() === '1', 'zamknięte znika z „Otwarte”, jest w „Zamknięte”');
	ok((await admin.req(`${LIST}/1`)).text.includes('Otwórz ponownie'), 'zamknięte: przycisk „Otwórz ponownie”');
	await admin.req(`${LIST}/1?/reopen`, { method: 'POST', form: { reply: 'Poprawione.' } });
	ok((await admin.req(`${LIST}/1`)).text.includes('Status: W toku'), 'ponowne otwarcie → „W toku”');

	const bad = await admin.req(`${LIST}/1?/save`, { method: 'POST', form: { status: 'archived', reply: '' } });
	ok(bad.status === 400, 'nieznany status → 400');
	// Przeglądarka wysyła końce linii jako CRLF – odpowiedź z 5000 znaków (po normalizacji) musi przejść.
	const crlf = ('a'.repeat(99) + '\r\n').repeat(50).slice(0, -2);
	ok((await admin.req(`${LIST}/1?/message`, { method: 'POST', form: { body: crlf } })).status === 200, 'wiadomość 5000 znaków z CRLF → zapisana');
	ok((await admin.req(`${LIST}/1?/message`, { method: 'POST', form: { body: 'a'.repeat(5001) } })).status === 400, 'wiadomość ponad limit → 400');
	ok((await admin.req(`${LIST}/1?/message`, { method: 'POST', form: { body: '   ' } })).status === 400, 'pusta wiadomość → 400');
	ok((await author.req(`${LIST}/1?/message`, { method: 'POST', form: { body: 'x' } })).status === 403, 'autor nie pisze jako admin (403)');
	ok((await admin.req(`${LIST}/999`)).status === 404 && (await admin.req(`${LIST}/abc`)).status === 404, 'brak zgłoszenia / zły numer → 404');

	// ── Usuwanie ────────────────────────────────────────────────────────
	const del = await admin.req(`${LIST}/2?/delete`, { method: 'POST', form: {} });
	ok(del.status === 303 && del.loc === LIST, 'usunięcie → powrót do listy');
	ok((await admin.req(`${LIST}/2`)).status === 404, 'usunięte zgłoszenie → 404');
	ok((await admin.req('/panel')).text.includes('aria-label="Zgłoszenia, nowe: 1"'), 'licznik po zmianach: 1 nowe');

	// ── Ustawienia: odbiorcy maili o zgłoszeniach (#228) ──────────────────
	const SET = '/panel/settings';
	const boxes = (html) => [...html.matchAll(/<input[^>]*name="recipient"[^>]*>/g)].map(([t]) => ({ checked: /\schecked/.test(t), id: t.match(/value="([^"]+)"/)?.[1] }));
	const s1 = (await admin.req(SET)).text;
	ok(s1.includes('Kto dostaje e-mail o nowym zgłoszeniu.') && boxes(s1).length === 1 && !boxes(s1)[0].checked, 'karta „Zgłoszenia”: jeden aktywny admin, nikt nie zaznaczony');
	ok(s1.includes('Nikogo nie zaznaczono, więc e-mail dostaną wszyscy administratorzy.'), 'nikt zaznaczony: karta to mówi');
	ok(s1.includes('maile o zgłoszeniach nie wyjdą'), 'brak konfiguracji poczty: karta to pokazuje');
	const adminId = boxes(s1)[0].id;
	const save = await admin.req(SET, { method: 'POST', form: { section: 'tickets', recipient: adminId } });
	ok(save.status === 200 && save.text.includes('Zapisano odbiorców.'), 'zapis odbiorców');
	const s2 = (await admin.req(SET)).text;
	ok(boxes(s2)[0].checked && !s2.includes('Nikogo nie zaznaczono'), 'po zapisie admin zaznaczony');
	const org = await admin.req(SET, { method: 'POST', form: { orgName: 'Fundacja Testowa', orgLogo: '' } });
	ok(org.status === 200 && boxes((await admin.req(SET)).text)[0].checked, 'zapis karty organizacji nie rusza odbiorców');
	await admin.req(SET, { method: 'POST', form: { section: 'tickets' } });
	ok(!boxes((await admin.req(SET)).text)[0].checked, 'odznaczenie wszystkich → nikt nie zaznaczony');
	ok((await author.req(SET, { method: 'POST', form: { section: 'tickets', recipient: adminId } })).status === 403, 'autor nie zmieni odbiorców (403)');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

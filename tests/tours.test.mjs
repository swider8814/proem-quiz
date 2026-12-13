// Przewodniki (#233): zapis „widziane” na koncie, reset jednego przewodnika, tylko znane identyfikatory,
// dostęp tylko z panelu, wyłączenie w testach automatycznych (TOURS_DISABLED w startServer).
//   node tests/run-e2e.mjs tours.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import fs from 'node:fs';
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

// Kroki przewodnika „panel” prosto ze źródła (PANEL_TOUR w src/lib/tour/ids.ts).
const PANEL_TOUR = JSON.parse(
	fs.readFileSync('src/lib/tour/ids.ts', 'utf8').match(/PANEL_TOUR = (\[[^\]]*\])/)[1].replace(/'/g, '"')
);
const EDITOR_TOUR = JSON.parse(
	fs.readFileSync('src/lib/tour/ids.ts', 'utf8').match(/EDITOR_TOUR = (\[[^\]]*\])/)[1].replace(/'/g, '"')
);
const hasTour =(html, key) => html.includes(`data-tour="${key}"`);

const API = '/panel/api/tours';
const call = async (b, method, body) => {
	const r = await b.req(API, {
		method,
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
		headers: { accept: 'application/json', 'content-type': 'application/json' }
	});
	let data = null;
	try {
		data = JSON.parse(r.text);
	} catch {}
	return { ...r, data };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Serwer z włączonymi przewodnikami (nadpisuje domyślne TOURS_DISABLED=1 z startServer).
const srv = await startServer({ TOURS_DISABLED: '' });
try {
	const { browser: admin } = await makeAdmin(srv, 'admin-przewodniki@example.test');
	const author = await makeAuthor(srv, admin, 'autor.przewodnikow@example.test');

	// ── Odczyt i zapis ────────────────────────────────────────────────────
	const g0 = await call(author, 'GET');
	ok(g0.status === 200 && g0.data?.enabled === true && same(g0.data?.seen, []), `nowe konto: włączone, nic nie widziane (${g0.status} ${g0.text})`);
	const p1 = await call(author, 'POST', { id: 'editor' });
	ok(p1.status === 200 && same(p1.data?.seen, ['editor']), `zapis „editor” (${p1.status} ${p1.text})`);
	const p2 = await call(author, 'POST', { id: 'panel' });
	ok(same(p2.data?.seen, ['panel', 'editor']), `zapis „panel” – lista w stałej kolejności (${p2.text})`);
	const p3 = await call(author, 'POST', { id: 'panel' });
	ok(same(p3.data?.seen, ['panel', 'editor']), 'ponowny zapis bez powtórzeń');
	ok(same((await call(author, 'GET')).data?.seen, ['panel', 'editor']), 'odczyt po zapisie');
	ok(same((await call(admin, 'GET')).data?.seen, []), 'inne konto ma własną listę');
	ok(/tours:\{enabled:true,seen:\["panel","editor"\]\}/.test((await author.req('/panel')).text), 'dane panelu: przewodniki włączone, lista widzianych');

	// ── Reset jednego przewodnika ─────────────────────────────────────────
	const d1 = await call(author, 'DELETE', { id: 'panel' });
	ok(d1.status === 200 && same(d1.data?.seen, ['editor']), `reset „panel”, „editor” zostaje (${d1.status} ${d1.text})`);
	ok(same((await call(author, 'DELETE', { id: 'host' })).data?.seen, ['editor']), 'reset niewidzianego przewodnika nic nie psuje');

	// ── Przewodnik „panel” (#234): elementy kroków, pusta lista, przycisk w Pomocy ──
	ok(PANEL_TOUR.length === 3, `przewodnik „panel” ma 3 kroki (${PANEL_TOUR.join(', ')})`);
	const fresh = await makeAuthor(srv, admin, 'autor.pusta.lista@example.test');
	const emptyList = (await fresh.req('/panel')).text;
	for (const k of PANEL_TOUR) ok(hasTour(emptyList, k), `pusta lista: jest element data-tour="${k}"`);
	ok(emptyList.includes('Nie masz jeszcze quizów') && emptyList.includes('Utwórz pierwszy quiz'), 'pusta lista: nagłówek i przycisk „Utwórz pierwszy quiz”');
	ok(emptyList.includes('Pokaż przewodnik po panelu'), 'pusta lista: link „Pokaż przewodnik po panelu”');
	const created = await fresh.req('/panel?/create', { method: 'POST', form: { title: 'Quiz o planetach' } });
	const quizId = created.loc?.split('/').pop();
	const fullList = (await fresh.req('/panel')).text;
	for (const k of PANEL_TOUR) ok(hasTour(fullList, k), `lista z quizem: jest element data-tour="${k}"`);
	ok(!fullList.includes('Nie masz jeszcze quizów'), 'lista z quizem: bez pustego stanu');
	const help = (await fresh.req('/panel/help')).text;
	ok(help.includes('href="/panel?tour=panel"') && help.includes('Pokaż przewodnik jeszcze raz'), 'Pomoc: przycisk „Pokaż przewodnik jeszcze raz”');

	// ── Przewodnik „editor” (#235): elementy kroków w pustym quizie i w quizie z pytaniem, przycisk w Pomocy ──
	ok(EDITOR_TOUR.length === 4, `przewodnik „editor” ma 4 kroki (${EDITOR_TOUR.join(', ')})`);
	ok(!!quizId, `nowy quiz ma identyfikator (${created.loc})`);
	const emptyEditor = (await fresh.req(`/panel/quizzes/${quizId}`)).text;
	for (const k of EDITOR_TOUR) ok(hasTour(emptyEditor, k), `edytor bez pytań: jest element data-tour="${k}"`);
	const saved = await fresh.req(`/panel/api/quizzes/${quizId}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify({
			title: 'Quiz o planetach', description: null, themeId: null, locale: 'pl',
			settings: { defaultTimeLimit: 20, streakBonus: true, nicknameMode: 'random-or-custom', teamMode: false, lateJoin: true, phoneAnswerText: true },
			questions: [{ type: 'truefalse', prompt: 'Mars jest czerwony?', promptTranslation: null, imageMediaId: null, timeLimit: 20, pointsMultiplier: 1, data: { type: 'truefalse', correct: true } }]
		})
	});
	ok(saved.status === 200, `zapis pytania w quizie (${saved.status} ${saved.text.slice(0, 200)})`);
	const fullEditor = (await fresh.req(`/panel/quizzes/${quizId}`)).text;
	for (const k of EDITOR_TOUR) ok(hasTour(fullEditor, k), `edytor z pytaniem: jest element data-tour="${k}"`);
	ok(help.includes('Pokaż przewodnik po edytorze jeszcze raz'), 'Pomoc: przycisk „Pokaż przewodnik po edytorze jeszcze raz”');

	// ── Tylko znane identyfikatory ────────────────────────────────────────
	for (const [name, body] of [
		['nieznany', { id: 'quiz' }],
		['wielkie litery', { id: 'PANEL' }],
		['__proto__', { id: '__proto__' }],
		['tablica', { id: ['panel'] }],
		['obiekt', { id: { toString: 'panel' } }],
		['brak id', {}],
		['null', 'null'],
		['zły JSON', '{"id":'],
		['długi tekst', { id: 'panel'.repeat(2000) }]
	]) {
		const r = await call(author, 'POST', body);
		ok(r.status === 400, `POST ${name}: 400 (${r.status})`);
	}
	ok((await call(author, 'DELETE', { id: 'quiz' })).status === 400, 'DELETE nieznanego: 400');
	ok(same((await call(author, 'GET')).data?.seen, ['editor']), 'po odrzuconych żądaniach lista bez zmian');

	// ── Dostęp ────────────────────────────────────────────────────────────
	const anon = new Browser(srv.base);
	ok((await call(anon, 'GET')).status === 401, 'bez logowania GET: 401');
	ok((await call(anon, 'POST', { id: 'panel' })).status === 401, 'bez logowania POST: 401');
	const cross = await author.req(API, { method: 'POST', body: JSON.stringify({ id: 'host' }), headers: { origin: 'https://zla-strona.example.test', 'content-type': 'application/json' } });
	ok(cross.status === 403, `POST z obcej domeny: 403 (${cross.status})`);
	ok(same((await call(author, 'GET')).data?.seen, ['editor']), 'żądanie z obcej domeny nic nie zapisało');
	ok(srv.alive(), 'serwer działa');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}

// ── Wyłączenie w testach: domyślny startServer ma TOURS_DISABLED=1 ────────
const off = await startServer();
try {
	const { browser: admin } = await makeAdmin(off, 'admin-bez-dymkow@example.test');
	const g = await call(admin, 'GET');
	ok(g.status === 200 && g.data?.enabled === false, `TOURS_DISABLED=1: przewodniki wyłączone (${g.text})`);
	const page = (await admin.req('/panel')).text;
	ok(/tours:\{enabled:false,/.test(page), 'dane panelu: przewodniki wyłączone – komponent nie pokaże dymków');
	ok(!page.includes('pq-tour'), 'w HTML panelu nie ma dymka');
	ok(!(await admin.req('/panel/help')).text.includes('tour=panel'), 'Pomoc bez przycisku przewodnika, gdy dymki są wyłączone');
	ok((await call(admin, 'POST', { id: 'panel' })).status === 200, 'zapis „widziane” działa także przy wyłączonych dymkach');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	off.stop();
}
process.exit(finish() ? 1 : 0);

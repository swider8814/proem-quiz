// Przewodniki (#233): zapis „widziane” na koncie, reset jednego przewodnika, tylko znane identyfikatory,
// dostęp tylko z panelu, wyłączenie w testach automatycznych (TOURS_DISABLED w startServer).
//   node tests/run-e2e.mjs tours.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { Browser, finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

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
	ok((await call(admin, 'POST', { id: 'panel' })).status === 200, 'zapis „widziane” działa także przy wyłączonych dymkach');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	off.stop();
}
process.exit(finish() ? 1 : 0);

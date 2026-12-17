// Prośby o dostęp 1/3 (#262): sekcja „Prośby o dostęp” w Ustawieniach – tylko admin, walidacja domen.
//   node tests/run-e2e.mjs access-settings.test.mjs   (wymaga npm run build)
// Dane fikcyjne.
import { finish, makeAdmin, makeAuthor, ok, startServer } from './_helpers.mjs';

const srv = await startServer();
const SET = '/panel/settings';
const box = (html) => html.match(/<input[^>]*name="enabled"[^>]*>/)?.[0] ?? '';
const area = (html) => html.match(/<textarea[^>]*name="domains"[^>]*>([^<]*)<\/textarea>/)?.[1] ?? null;

try {
	const { browser: admin } = await makeAdmin(srv, 'admin-prosby@example.test');
	const author = await makeAuthor(srv, admin, 'autor-prosby@example.test');

	const s1 = (await admin.req(SET)).text;
	ok(s1.includes('Prośby o dostęp') && s1.includes('Dozwolone domeny e-mail'), 'admin: karta „Prośby o dostęp”');
	ok(box(s1) && !/\schecked/.test(box(s1)), 'włącznik domyślnie wyłączony');
	ok(area(s1) === 'proem.pl\nproemedu.pl\nproemzako.pl\nschtomy.pl', `domeny startowe (${JSON.stringify(area(s1))})`);
	ok(s1.includes('ci sami administratorzy co przy zgłoszeniach'), 'opis: odbiorcy jak przy zgłoszeniach');

	// ── Autor nie zmienia ustawień ──────────────────────────────────────
	ok((await author.req(SET)).status === 403, 'autor: Ustawienia → 403');
	const forbidden = await author.req(SET, { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'szkola.example' } });
	ok(forbidden.status === 403, 'autor: zapis próśb o dostęp → 403');
	const after = (await admin.req(SET)).text;
	ok(!/\schecked/.test(box(after)) && area(after)?.startsWith('proem.pl'), 'po próbie autora ustawienia bez zmian');

	// ── Walidacja ────────────────────────────────────────────────────────
	const bad = await admin.req(SET, { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'proem.pl, zla_domena' } });
	ok(bad.status === 400 && bad.text.includes('„zla_domena” to nie jest poprawna domena.'), 'błędna domena → 400 i komunikat');
	ok(bad.text.includes('proem.pl, zla_domena'), 'po błędzie wpisany tekst zostaje w polu');
	const many = Array.from({ length: 21 }, (_, i) => `szkola${i}.example`).join('\n');
	const tooMany = await admin.req(SET, { method: 'POST', form: { section: 'access', domains: many } });
	ok(tooMany.status === 400 && tooMany.text.includes('Za dużo domen. Wpisz najwyżej 20.'), '21 domen → 400');
	ok(!/\schecked/.test(box((await admin.req(SET)).text)), 'po błędach nadal wyłączone');

	// ── Zapis ────────────────────────────────────────────────────────────
	const save = await admin.req(SET, { method: 'POST', form: { section: 'access', enabled: 'on', domains: 'Proem.pl,\n\n, szkola.example' } });
	ok(save.status === 200 && save.text.includes('Zapisano ustawienia.'), 'zapis ustawień');
	const s2 = (await admin.req(SET)).text;
	ok(/\schecked/.test(box(s2)) && area(s2) === 'proem.pl\nszkola.example', `po zapisie: włączone, domeny bez pustych pozycji (${JSON.stringify(area(s2))})`);
	await admin.req(SET, { method: 'POST', form: { section: 'access', domains: 'proem.pl' } });
	ok(!/\schecked/.test(box((await admin.req(SET)).text)), 'odznaczenie włącznika → wyłączone');
	ok((await admin.req(SET, { method: 'POST', form: { section: 'inne' } })).status === 400, 'nieznana sekcja → 400');
} catch (e) {
	ok(false, `wyjątek: ${e.stack}`);
} finally {
	srv.stop();
}
process.exit(finish() ? 1 : 0);

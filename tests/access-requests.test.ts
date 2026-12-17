// Prośby o dostęp 1/3 (#262): tabela access_requests, ustawienia (włącznik, domeny) i isAllowedDomain.
//   npx tsx tests/access-requests.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-access-requests-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const a = await import('../src/lib/server/access-requests.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

const setting = (key: string) => db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get()?.value;

// ── Ustawienia: wartości startowe ─────────────────────────────────────────
ok(a.accessRequestsEnabled() === false, 'włącznik domyślnie wyłączony');
ok(setting('access_request_domains') === undefined, 'przed pierwszym odczytem brak wpisu domen');
ok(a.accessRequestDomains().join(',') === 'proem.pl,proemedu.pl,proemzako.pl,schtomy.pl', 'domeny startowe');
ok(setting('access_request_domains') === 'proem.pl, proemedu.pl, proemzako.pl, schtomy.pl', 'pierwszy odczyt zapisuje listę startową');

// ── isAllowedDomain ───────────────────────────────────────────────────────
const cases: [unknown, boolean][] = [
	['x@proem.pl', true],
	['x@PROEM.PL', true],
	['  Ala.Nowak@ProemEdu.pl ', true],
	['x@schtomy.pl', true],
	['x@sub.proem.pl', false],
	['x@proem.pl.evil.com', false],
	['x@evilproem.pl', false],
	['x@proem.pl.', false],
	['x@proem.com', false],
	['x@y@proem.pl', false],
	['proem.pl', false],
	['@proem.pl', false],
	['x @proem.pl', false],
	['', false],
	[null, false],
	[{ toString: () => 'x@proem.pl' }, false],
	[['x@proem.pl'], false],
	[`${'a'.repeat(250)}@proem.pl`, false]
];
for (const [email, want] of cases) ok(a.isAllowedDomain(email) === want, `isAllowedDomain(${JSON.stringify(email)}) → ${want}`);
ok(a.isAllowedDomain('x@szkola.example', ['szkola.example']) && !a.isAllowedDomain('x@proem.pl', ['szkola.example']), 'isAllowedDomain z podaną listą');

// ── parseDomains i zapis ustawień ────────────────────────────────────────
const p = a.parseDomains('Proem.pl, @szkola.example\n\n  ,przedszkole.example.org\r\nproem.pl');
ok(p.ok && p.domains.join(',') === 'proem.pl,szkola.example,przedszkole.example.org', 'parseDomains: przecinki i wiersze, puste pomijane, małe litery, bez „@” i powtórek');
for (const bad of ['proem', 'proem..pl', '-proem.pl', 'proem.pl/x', 'x@proem.pl', '*.proem.pl', 'proem.p_l', 'ąę.pl'])
	ok(!a.parseDomains(bad).ok, `parseDomains odrzuca „${bad}”`);
const bad = a.parseDomains('proem.pl, zła domena!');
ok(!bad.ok && bad.error === 'invalid' && bad.bad === 'zła','parseDomains: wskazuje błędną pozycję');
const twenty = Array.from({ length: 20 }, (_, i) => `szkola${i}.example`).join('\n');
ok(a.parseDomains(twenty).ok, '20 domen przechodzi');
const tooMany = a.parseDomains(`${twenty}\nszkola20.example`);
ok(!tooMany.ok && tooMany.error === 'tooMany', '21 domen → za dużo');
ok(a.parseDomains('').ok && (a.parseDomains('') as { domains: string[] }).domains.length === 0, 'pusta lista dozwolona');
ok(!a.parseDomains({ x: 1 }).ok && !a.parseDomains(null).ok && !a.parseDomains('a.pl,'.repeat(3000)).ok, 'parseDomains: zły typ i za długi tekst odrzucone');

ok(!a.setAccessRequestSettings({ enabled: true, domains: 'nie domena' }).ok, 'błędne domeny: zapis odrzucony');
ok(a.accessRequestsEnabled() === false && a.accessRequestDomains().length === 4, 'po odrzuconym zapisie ustawienia bez zmian');
ok(a.setAccessRequestSettings({ enabled: true, domains: 'proem.pl\nSzkola.Example' }).ok, 'zapis ustawień');
ok(a.accessRequestsEnabled() === true && a.accessRequestDomains().join(',') === 'proem.pl,szkola.example', 'po zapisie: włączone, nowe domeny');
ok(a.isAllowedDomain('x@szkola.example') && !a.isAllowedDomain('x@schtomy.pl'), 'isAllowedDomain korzysta z zapisanej listy');
a.setAccessRequestSettings({ enabled: 'true', domains: 'proem.pl, proemedu.pl' });
ok(a.accessRequestsEnabled() === false, 'włącznik tylko dla wartości true');

// ── Tabela access_requests ───────────────────────────────────────────────
ok(a.countAccessRequests() === 0 && a.listAccessRequests().length === 0, 'na start brak próśb');
const r1 = a.createAccessRequest({ email: ' Ola.Testowa@PROEM.pl ', name: '  Ola \n Testowa ', locale: 'pl', ip: '203.0.113.7' });
ok(r1.ok, 'prośba zapisana');
const row = a.listAccessRequests()[0];
ok(row?.email === 'ola.testowa@proem.pl' && row.name === 'Ola Testowa' && row.locale === 'pl' && row.ip === '203.0.113.7' && row.createdAt instanceof Date, 'e-mail małymi literami, imię przycięte, język, ip, data');
ok(a.createAccessRequest({ email: 'ola.testowa@proem.pl', name: 'Inna', locale: 'en' }).ok === false, 'drugi raz ten sam adres odrzucony');
const dup = a.createAccessRequest({ email: 'OLA.TESTOWA@proem.pl', name: 'Inna', locale: 'en' });
ok(!dup.ok && dup.error === 'exists', 'duplikat bez względu na wielkość liter → exists');
const err = (input: Parameters<typeof a.createAccessRequest>[0]) => {
	const r = a.createAccessRequest(input);
	return r.ok ? 'ok' : r.error;
};
ok(err({ email: 'x@sub.proem.pl', name: 'Jan', locale: 'pl' }) === 'domain', 'subdomena → domain');
ok(err({ email: 'x@proem.pl.evil.com', name: 'Jan', locale: 'pl' }) === 'domain', 'obca domena → domain');
ok(err({ email: 'nie-adres', name: 'Jan', locale: 'pl' }) === 'email', 'zły adres → email');
ok(err({ email: { a: 1 }, name: 'Jan', locale: 'pl' }) === 'email', 'obiekt zamiast adresu → email');
ok(err({ email: 'jan@proemedu.pl', name: '   ', locale: 'pl' }) === 'name', 'puste imię → name');
ok(err({ email: 'jan@proemedu.pl', name: 'J'.repeat(101), locale: 'pl' }) === 'name', 'za długie imię → name');
ok(err({ email: 'jan@proemedu.pl', name: ['Jan'], locale: 'pl' }) === 'name', 'tablica zamiast imienia → name');
ok(err({ email: 'jan@proemedu.pl', name: 'Jan', locale: 'de' }) === 'locale', 'nieznany język → locale');
ok(err({ email: 'jan@proemedu.pl', name: 'Jan', locale: 'uk', ip: { x: 1 } }) === 'ok', 'dziwne ip pomijane, prośba zapisana');
ok(a.countAccessRequests() === 2, 'licznik: 2 prośby');

// Najnowsze na górze; stara prośba (31 dni) znika przy sprzątaniu, świeża (29 dni) zostaje.
const day = 24 * 60 * 60 * 1000;
db.insert(schema.accessRequests).values({ id: 'ar_old', email: 'stary@proem.pl', name: 'Stary', locale: 'pl', createdAt: new Date(Date.now() - 31 * day) }).run();
db.insert(schema.accessRequests).values({ id: 'ar_29', email: 'prawie@proem.pl', name: 'Prawie', locale: 'en', createdAt: new Date(Date.now() - 29 * day) }).run();
const list = a.listAccessRequests();
ok(list.at(-1)?.id === 'ar_old' && list.at(-2)?.id === 'ar_29', 'lista: najnowsze na górze');
ok(a.purgeOldAccessRequests() === 1, 'sprzątanie: usunięta jedna prośba starsza niż 30 dni');
ok(!a.listAccessRequests().some((r) => r.id === 'ar_old') && a.listAccessRequests().some((r) => r.id === 'ar_29'), 'zostaje prośba sprzed 29 dni');
ok(a.purgeOldAccessRequests(Date.now() + 2 * day) === 1, 'po dwóch dniach znika także prośba sprzed 29 dni');

// Usuwanie
ok(r1.ok && a.deleteAccessRequest(r1.id) === true, 'usunięcie prośby');
ok(r1.ok && a.deleteAccessRequest(r1.id) === false, 'drugie usunięcie → false');
ok(a.deleteAccessRequest({ id: 1 }) === false && a.deleteAccessRequest('') === false && a.deleteAccessRequest('x'.repeat(65)) === false, 'złe id → false, bez wyjątku');
ok(a.countAccessRequests() === 1, 'licznik po usunięciu');
ok(a.createAccessRequest({ email: 'ola.testowa@proem.pl', name: 'Ola', locale: 'pl' }).ok, 'po usunięciu ten sam adres może poprosić znowu');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

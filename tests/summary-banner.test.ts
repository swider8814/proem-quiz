// Belka podsumowania roku w panelu i lista „Twoje podsumowania” w Moim koncie (#297): tylko aktywny autor, tylko przy
// włączonym „Udostępnij autorom”, do 31 grudnia (czas polski), „obejrzane” i „ukryte” zapisane na serwerze per konto i rok.
//   npx tsx tests/summary-banner.test.ts
// Dane fikcyjne. Baza w katalogu tymczasowym; migawki wpisane wprost (bez liczenia statystyk).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-summary-banner-'));
process.env.DATA_DIR = dir;
const { db, schema } = await import('../src/lib/server/db/index.ts');
const P = await import('../src/lib/server/summary-publish.ts');
const B = await import('../src/lib/server/summary-banner.ts');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

for (const [id, role] of [['u_ala', 'author'], ['u_dan', 'author'], ['u_adm', 'admin']] as const) {
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name: `Konto ${id}`, role, passwordHash: 'x' }).run();
}
const snap = (year: number, userId: string | null) =>
	db.insert(schema.summarySnapshots).values({ year, userId, dataVersion: 1, edition: 2026, data: {} }).run();

const ala = { id: 'u_ala', role: 'author' };
const dan = { id: 'u_dan', role: 'author' };
const adm = { id: 'u_adm', role: 'admin' };
const dec10 = new Date('2027-12-10T12:00:00Z');

// Przed publikacją: nic.
ok(B.summaryBanner(ala, dec10) === null, 'przed publikacją: bez belki');

// Publikacja 2027: migawka aplikacji i aktywnej Ali (Dan nieaktywny – bez migawki). Rok 2026: opublikowany, nieudostępniony.
snap(2027, null);
snap(2027, 'u_ala');
snap(2026, null);
snap(2026, 'u_ala');
ok(B.summaryBanner(ala, dec10) === null, 'przełącznik „Udostępnij autorom” wyłączony: bez belki');
ok(B.mySummaryYears('u_ala').length === 0, 'przełącznik wyłączony: pusta lista w Moim koncie');
P.setSummaryShare(2027, true);

const a = B.summaryBanner(ala, dec10);
ok(a?.year === 2027 && a.mine && !a.seen && !a.app, `aktywny autor: belka „Obejrzyj” (${JSON.stringify(a)})`);
ok(B.summaryBanner(dan, dec10) === null, 'nieaktywny autor: bez belki');
const ad = B.summaryBanner(adm, dec10);
ok(ad?.app === true && ad.mine === false, `admin bez własnej migawki: belka z podsumowaniem aplikacji (${JSON.stringify(ad)})`);

// 31 grudnia 23:30 w Polsce – jeszcze tak; 1 stycznia 0:30 – już nie.
ok(B.summaryBanner(ala, new Date('2027-12-31T22:30:00Z')) !== null, '31.12, 23:30 (Warszawa): belka nadal');
ok(B.summaryBanner(ala, new Date('2027-12-31T23:30:00Z')) === null, '1.01, 0:30 (Warszawa): bez belki');

// Obejrzenie → „Obejrzyj ponownie”. Nieaktywny nie dostaje wpisu.
B.markSummarySeen('u_ala', 2027, dec10);
ok(B.summaryBanner(ala, dec10)?.seen === true, 'po obejrzeniu: „Obejrzyj ponownie”');
B.markSummarySeen('u_dan', 2027, dec10);
ok(!db.select().from(schema.summaryViews).all().some((r) => r.userId === 'u_dan'), 'nieaktywny: bez wpisu „obejrzane”');

// Krzyżyk: chowa belkę dla konta (zapis w bazie, więc także na innym urządzeniu); inni dalej ją widzą.
ok(B.hideSummaryBanner(dan, dec10) === false, 'nieaktywny: krzyżyk nic nie zapisuje');
ok(B.hideSummaryBanner(ala, dec10) === true && B.summaryBanner(ala, dec10) === null, 'krzyżyk chowa belkę');
ok(B.summaryBanner(adm, dec10) !== null, 'ukrycie przez jedno konto nie chowa belki innym');
B.markSummarySeen('u_ala', 2027, new Date('2027-12-11T12:00:00Z'));
ok(B.summaryBanner(ala, dec10) === null, 'ponowne obejrzenie nie przywraca schowanej belki');

// Moje konto: tylko lata udostępnione, w których autor był aktywny – także po 31 grudnia.
ok(JSON.stringify(B.mySummaryYears('u_ala')) === '[2027]', `lista lat Ali: [2027] (${JSON.stringify(B.mySummaryYears('u_ala'))})`);
P.setSummaryShare(2026, true);
ok(JSON.stringify(B.mySummaryYears('u_ala')) === '[2027,2026]', 'lista od najnowszego roku');
ok(B.mySummaryYears('u_dan').length === 0, 'nieaktywny: brak lat (sekcja ukryta)');
P.setSummaryShare(2027, false);
ok(JSON.stringify(B.mySummaryYears('u_ala')) === '[2026]' && B.summaryBanner(adm, dec10) === null, 'wyłączenie przełącznika chowa rok z listy i belkę');

// Podgląd belki dla admina (#310): rok 2028 nieopublikowany, bez przełącznika i migawki – belka „jak u autora”.
const jun2028 = new Date('2028-06-10T12:00:00Z');
const pv = B.previewSummaryBanner(adm, '1', jun2028);
ok(pv?.year === 2028 && pv.mine && !pv.seen && !pv.app && pv.preview === true, `podgląd „Przed obejrzeniem” (${JSON.stringify(pv)})`);
ok(B.previewSummaryBanner(adm, 'obejrzane', jun2028)?.seen === true, 'podgląd „Po obejrzeniu”');
ok(B.previewSummaryBanner(ala, '1', jun2028) === null && B.previewSummaryBanner(ala, 'obejrzane', jun2028) === null, 'autor: parametr ignorowany');
ok(B.previewSummaryBanner(adm, null, jun2028) === null && B.previewSummaryBanner(adm, 'tak', jun2028) === null, 'admin bez parametru albo z inną wartością: bez podglądu');
// 2027 ma wyłączony przełącznik (wyżej) – podgląd i tak się pokazuje i niczego nie zapisuje.
const viewsBefore = db.select().from(schema.summaryViews).all().length;
ok(B.previewSummaryBanner(adm, '1', dec10)?.year === 2027, 'podgląd niezależny od wyłączonego przełącznika');
ok(db.select().from(schema.summaryViews).all().length === viewsBefore, 'podgląd nie tworzy wpisów w summary_views');

process.exit(finish() ? 1 : 0);

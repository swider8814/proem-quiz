// Publikacja podsumowania roku (#296): data w Ustawieniach, harmonogram 10:00 (Europe/Warsaw), maile tylko do aktywnych,
// brak dubli po „restarcie”, migawka niezależna od usunięcia quizu i gry, mail testowy, dostęp autora przed i po publikacji.
//   npx tsx tests/summary-publish.test.ts
// Dane fikcyjne. Baza i skrzynka maili (MAIL_TEST_OUTBOX) w katalogu tymczasowym.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pq-summary-publish-'));
process.env.DATA_DIR = dir;
process.env.MAIL_TEST_OUTBOX = '1';
process.env.ORIGIN = 'https://quiz.example.test';
const { db, schema } = await import('../src/lib/server/db/index.ts');
const P = await import('../src/lib/server/summary-publish.ts');
const { yearSummary } = await import('../src/lib/server/summary.ts');
const { eq } = await import('drizzle-orm');
// @ts-expect-error helper JS
const { ok, finish } = await import('./_helpers.mjs');

const outbox = (): Array<{ to: string; subject: string; text: string; html: string }> => {
	const f = path.join(dir, 'outbox.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};

const users: Array<[string, string, 'pl' | 'en' | 'uk', boolean]> = [
	['u_ala', 'Ala Testowa', 'pl', false],
	['u_bob', 'Bob Próbny', 'en', false],
	['u_dan', 'Dan Bezczynny', 'pl', false],
	['u_zed', 'Zed Zablokowany', 'pl', true]
];
for (const [id, name, locale, disabled] of users) {
	db.insert(schema.users).values({ id, email: `${id}@example.test`, name, locale, disabled, passwordHash: 'x' }).run();
}
db.insert(schema.quizzes).values({ id: 'q_ala', ownerId: 'u_ala', title: 'Ptaki Polski', settings: schema.DEFAULT_QUIZ_SETTINGS }).run();
db.insert(schema.quizEvents).values({ quizId: 'q_bob', userId: 'u_bob', type: 'created', createdAt: new Date('2027-03-01T10:00:00Z') }).run();
const game = (id: string, quizId: string, ownerId: string, hostId: string, at: string, players: number) =>
	db.insert(schema.gameStats).values({
		id, hostId, quizId, ownerId, quizTitle: 'Ptaki Polski', startedAt: new Date(at), endedAt: new Date(new Date(at).getTime() + 600_000),
		playerCount: players, questionCount: 4, questionTypes: { choice: 3, audio: 1 }, answerCount: players * 4, correctCount: players * 2, wrongCount: players * 2, avgAnswerMs: 3000
	}).run();
game('g1', 'q_ala', 'u_ala', 'u_ala', '2027-05-10T10:00:00Z', 37);
game('g2', 'q_ala', 'u_ala', 'u_zed', '2027-06-10T10:00:00Z', 12);
// Po dniu podsumowania (5.12) – poza migawką.
game('g3', 'q_ala', 'u_ala', 'u_ala', '2027-12-10T10:00:00Z', 99);

// ── Data podsumowania ──────────────────────────────────────────────────
const dec1 = new Date('2027-12-01T12:00:00Z');
ok(P.setSummaryDate('2027-11-30', dec1).ok === false, 'data w przeszłości → błąd');
const past = P.setSummaryDate('2027-11-30', dec1);
ok(!past.ok && past.error === 'past', 'błąd: past');
const other = P.setSummaryDate('2028-01-10', dec1);
ok(!other.ok && other.error === 'otherYear', 'inny rok → otherYear');
const bad = P.setSummaryDate('2027-02-30', dec1);
ok(!bad.ok && bad.error === 'badDate', 'nieistniejący dzień → badDate');
const obj = P.setSummaryDate({ toString: () => '2027-12-05' }, dec1);
ok(obj.ok && P.summaryDate(2027) === null, 'obiekt zamiast tekstu → bez daty');
ok(P.setSummaryDate('2027-12-05', dec1).ok && P.summaryDate(2027) === '2027-12-05', 'zapis daty');
ok(P.setSummaryDate('', dec1).ok && P.summaryDate(2027) === null, 'puste pole czyści datę');
ok(P.setSummaryDate('2027-12-05', dec1).ok, 'ponowny zapis daty');
const st0 = P.summaryStatus(dec1);
ok(st0.year === 2027 && st0.date === '2027-12-05' && st0.published === null, `stan: zaplanowane (${JSON.stringify(st0)})`);

// ── Dostęp przed publikacją ────────────────────────────────────────────
ok(P.mySummary({ id: 'u_ala', role: 'author' }, 2027, dec1).ok === false, 'autor przed publikacją: brak dostępu');
const adminLive = P.mySummary({ id: 'u_dan', role: 'admin' }, 2027, dec1);
ok(adminLive.ok && !adminLive.published, 'admin przed publikacją: podgląd na bieżąco');

// ── Mail testowy (działa przed publikacją) ──────────────────────────────
ok(await P.sendTestSummaryMail({ email: 'admin@example.test', name: 'Admin Testowy', locale: 'uk' }, dec1), 'mail testowy wysłany');
const test = outbox().at(-1);
ok(test?.to === 'admin@example.test' && test.subject === 'Ваш підсумок 2027 року в Proem Quiz', `mail testowy: adres i temat po ukraińsku (${test?.subject})`);
ok(!!test?.html.includes('https://quiz.example.test/panel/summary/2027/me'), 'mail testowy: link do podsumowania');
ok(!P.isPublished(2027), 'mail testowy nie publikuje');

// ── Harmonogram: przed 10:00 nic ────────────────────────────────────────
const before = await P.runSummarySchedule(new Date('2027-12-05T08:59:00Z')); // 9:59 w Polsce
ok(before.published.length === 0 && !P.isPublished(2027) && outbox().length === 1, 'przed 10:00: bez publikacji i maili');

// ── 10:00: publikacja i maile tylko do aktywnych ────────────────────────
const at10 = new Date('2027-12-05T09:00:00Z');
const run1 = await P.runSummarySchedule(at10);
ok(JSON.stringify(run1.published) === '[2027]' && run1.sent === 2, `10:00: publikacja i 2 maile (${JSON.stringify(run1)})`);
const mails = outbox().slice(1);
ok(JSON.stringify(mails.map((m) => m.to).sort()) === JSON.stringify(['u_ala@example.test', 'u_bob@example.test']), `maile: Ala i Bob, bez nieaktywnego Dana i zablokowanego Zeda (${mails.map((m) => m.to)})`);
const ala = mails.find((m) => m.to === 'u_ala@example.test');
const bob = mails.find((m) => m.to === 'u_bob@example.test');
ok(ala?.subject === 'Twoje podsumowanie 2027 w Proem Quiz' && bob?.subject === 'Your 2027 summary in Proem Quiz', 'temat w języku panelu odbiorcy');
ok(!!ala?.text.includes('https://quiz.example.test/panel/summary/2027/me'), 'link do /panel/summary/2027/me');
ok(!/\b(37|49|12)\b/.test(ala?.text ?? '') && !/\b(37|49|12)\b/.test(ala?.html ?? ''), 'mail bez liczb');
const st1 = P.summaryStatus(at10);
ok(st1.published?.day === '2027-12-05' && st1.published.sent === 2, `stan: opublikowane, 2 maile (${JSON.stringify(st1)})`);
const locked = P.setSummaryDate('2027-12-20', at10);
ok(!locked.ok && locked.error === 'published', 'po publikacji daty nie da się zmienić');

// ── Restart: drugi krok nie dubluje ────────────────────────────────────
const run2 = await P.runSummarySchedule(new Date('2027-12-05T09:01:00Z'));
ok(run2.published.length === 0 && run2.sent === 0 && outbox().length === 3, 'drugi krok: bez publikacji i bez maili');
// Mail w trakcie wysyłki w chwili restartu ('sending') nie wychodzi drugi raz.
db.insert(schema.summaryMails).values({ year: 2027, userId: 'u_dan', status: 'sending' }).run();
await P.runSummarySchedule(new Date('2027-12-05T09:02:00Z'));
ok(outbox().length === 3, "status 'sending' po restarcie – bez ponownej wysyłki");

// ── Migawka ────────────────────────────────────────────────────────────
const snap = P.readSnapshot(2027, 'u_ala');
ok(!!snap && snap.summary.players === 49 && snap.summary.author?.until === '2027-12-05', `migawka Ali: 37 + 12 graczy, do 5.12 (${snap?.summary.players})`);
ok(snap?.edition === 2026 && snap.dataVersion === P.SUMMARY_DATA_VERSION, 'migawka: wydanie wyglądu i wersja danych');
const app = P.readSnapshot(2027, null);
ok(app?.summary.games === 2 && app.summary.players === 49, `migawka aplikacji do 5.12 (${app?.summary.games}, ${app?.summary.players})`);
ok(P.readSnapshot(2027, 'u_dan') === null, 'nieaktywny: bez migawki');

db.delete(schema.gameStats).where(eq(schema.gameStats.id, 'g1')).run();
db.delete(schema.quizzes).where(eq(schema.quizzes.id, 'q_ala')).run();
ok(yearSummary(2027, at10, '2027-12-05').players === 12, 'na bieżąco: po usunięciu gry liczby się zmieniają');
const mine = P.mySummary({ id: 'u_ala', role: 'author' }, 2027, at10);
ok(mine.ok && mine.published && mine.active && mine.summary.players === 49, 'po usunięciu quizu i gry: autor widzi liczby z migawki');
ok(P.readSnapshot(2027, null)?.summary.players === 49, 'podsumowanie aplikacji z migawki bez zmian');
ok(P.publishSummary(2027, '2027-12-31', new Date('2027-12-31T12:00:00Z')) === false, 'ponowna publikacja → false');
const count = db.select().from(schema.summarySnapshots).all().filter((r) => r.year === 2027).length;
// Ala, Bob, Zed (zablokowany, ale aktywny – migawka bez maila) i cała aplikacja.
ok(count === 4 && P.readSnapshot(2027, 'u_ala')?.summary.players === 49, `ponowna publikacja nie nadpisuje migawki (${count} wiersze)`);

// ── Dostęp po publikacji ───────────────────────────────────────────────
const dan = P.mySummary({ id: 'u_dan', role: 'author' }, 2027, at10);
ok(dan.ok && !dan.active && dan.published, 'nieaktywny autor po publikacji: komunikat bez slajdów');
ok(P.mySummary({ id: 'u_bob', role: 'author' }, 2026, at10).ok === false, 'inny rok bez publikacji: brak dostępu');

// ── Serwer wyłączony o 10:00 → publikacja przy najbliższym starcie ─────
db.insert(schema.appSettings).values({ key: 'summary_date_2028', value: '2028-03-01' }).run();
game('g4', 'q_ala', 'u_ala', 'u_ala', '2028-02-10T10:00:00Z', 7);
const late = await P.runSummarySchedule(new Date('2028-03-02T07:00:00Z'));
ok(late.published.includes(2028) && P.isPublished(2028), 'start następnego dnia: publikacja zaległego roku');
ok(outbox().some((m) => m.subject === 'Twoje podsumowanie 2028 w Proem Quiz'), 'start następnego dnia: mail do Ali');

ok(P.warsawClock(new Date('2027-07-01T08:00:00Z')) === '2027-07-01 10:00', 'czas letni: 8:00 UTC = 10:00 w Polsce');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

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
ok(!st0.shared && st0.due === null && !P.isShared(2027), '#302: „Udostępnij autorom” domyślnie wyłączone');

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

// ── #302: przełącznik włączony przed datą – publikacja dopiero o 10:00 ──
const shBefore = P.shareSummary(true, false, dec1);
ok(shBefore.ok && !shBefore.publishedNow && P.isShared(2027) && !P.isPublished(2027), 'włączenie przed datą: bez publikacji i bez pytania');
ok(P.summaryStatus(dec1).shared, 'stan: udostępnione');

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

// ── #302: wyłączenie po publikacji → autor „niedostępne”, admin widzi ───
const mailsBefore = outbox().length;
ok(P.shareSummary(false, false, at10).ok && !P.isShared(2027), 'wyłączenie po publikacji');
ok(P.mySummary({ id: 'u_ala', role: 'author' }, 2027, at10).ok === false, 'wyłączone po publikacji: autor bez dostępu (niedostępne)');
const adminOff = P.mySummary({ id: 'u_ala', role: 'admin' }, 2027, at10);
ok(adminOff.ok && adminOff.published && adminOff.summary.players === 49, 'wyłączone po publikacji: admin nadal widzi migawkę');
ok(P.readSnapshot(2027, null)?.summary.players === 49 && P.readSnapshot(2027, 'u_ala') !== null, 'wyłączenie nie usuwa migawki');
const stOff = P.summaryStatus(at10);
ok(!stOff.shared && stOff.published?.sent === 2, `stan: opublikowane, ale wyłączone; zapis wysyłki zostaje (${JSON.stringify(stOff)})`);
// ── #302: ponowne włączenie → dostęp wraca, zero nowych maili ──────────
const again = P.shareSummary(true, false, at10);
ok(again.ok && !again.publishedNow && P.isShared(2027), 'ponowne włączenie: bez pytania i bez ponownej publikacji');
const runAgain = await P.runSummarySchedule(new Date('2027-12-06T09:00:00Z'));
ok(runAgain.sent === 0 && outbox().length === mailsBefore, `ponowne włączenie: zero nowych maili (${runAgain.sent})`);
const back = P.mySummary({ id: 'u_ala', role: 'author' }, 2027, at10);
ok(back.ok && back.active && back.summary.players === 49, 'ponowne włączenie: autor znowu widzi swoją migawkę');

// ── #302: „Wyślij ponownie niewysłane” ─────────────────────────────────
const M = schema.summaryMails;
const nowR = new Date('2027-12-06T12:00:00Z');
const mailRow = (userId: string) => db.select().from(M).all().find((r) => r.year === 2027 && r.userId === userId);
const setMail = (userId: string, status: 'sending' | 'failed', sentAt: Date | null) =>
	db.update(M).set({ status, sentAt }).where(eq(M.userId, userId)).run();
setMail('u_bob', 'failed', null); // wysyłka się nie udała
setMail('u_ala', 'sending', new Date(nowR.getTime() - 20 * 60_000)); // przerwana restartem 20 min temu
setMail('u_dan', 'sending', new Date(nowR.getTime() - 2 * 60_000)); // wysyłka w toku (2 min)
const stUnsent = P.summaryStatus(nowR);
const unsentMails = stUnsent.published?.unsent.map((u) => u.email).sort();
ok(JSON.stringify(unsentMails) === JSON.stringify(['u_ala@example.test', 'u_bob@example.test']), `stan: niewysłane – Bob (failed) i Ala (stare sending), bez świeżego (${unsentMails})`);
// Przy wyłączonym przełączniku: bez wysyłki.
P.shareSummary(false, false, nowR);
const offRetry = P.retryUnsentMails(2027, nowR);
ok(!offRetry.ok && offRetry.error === 'notShared', 'wyłączony przełącznik: ponowna wysyłka odrzucona');
db.insert(M).values({ year: 2027, userId: 'u_zed', status: 'pending' }).run();
const offRun = await P.runSummarySchedule(nowR);
ok(offRun.sent === 0 && outbox().length === mailsBefore && mailRow('u_bob')?.status === 'failed' && mailRow('u_zed')?.status === 'pending', 'wyłączony przełącznik: żaden mail nie wychodzi (także z kolejki)');
db.delete(M).where(eq(M.userId, 'u_zed')).run();
// Włączony: failed i stare sending wracają do kolejki i kończą się jako sent; świeże sending bez zmian.
P.shareSummary(true, false, nowR);
const retry = P.retryUnsentMails(2027, nowR);
ok(retry.ok && retry.queued === 2, `ponowna wysyłka: 2 maile w kolejce (${JSON.stringify(retry)})`);
const retryRun = await P.runSummarySchedule(nowR);
const resent = outbox().slice(mailsBefore).map((m) => m.to).sort();
ok(retryRun.sent === 2 && JSON.stringify(resent) === JSON.stringify(['u_ala@example.test', 'u_bob@example.test']), `ponowna wysyłka: maile do Ali i Boba (${resent})`);
ok(mailRow('u_ala')?.status === 'sent' && mailRow('u_bob')?.status === 'sent', 'ponowna wysyłka: status sent');
ok(mailRow('u_dan')?.status === 'sending', 'świeże sending (< 10 min) bez zmian');
const retry2 = P.retryUnsentMails(2027, nowR);
ok(retry2.ok && retry2.queued === 0 && outbox().length === mailsBefore + 2, 'drugie kliknięcie: bez dubli');
ok(!P.retryUnsentMails(2026, nowR).ok, 'rok nieopublikowany: ponowna wysyłka odrzucona');
// Wyłączenie w trakcie wysyłki: mail już wysyłany kończy się, reszta zostaje w kolejce ('pending').
db.update(M).set({ status: 'pending', sentAt: null }).where(eq(M.userId, 'u_dan')).run();
db.insert(M).values({ year: 2027, userId: 'u_zed', status: 'pending' }).run();
const midOutbox = outbox().length;
const midJob = P.runSummarySchedule(nowR); // synchronicznie: pierwszy mail 'sending', sendMail czeka
P.shareSummary(false, false, nowR);
const midRun = await midJob;
const midStatuses = [mailRow('u_dan')?.status, mailRow('u_zed')?.status].sort();
ok(midRun.sent === 1 && outbox().length === midOutbox + 1 && JSON.stringify(midStatuses) === JSON.stringify(['pending', 'sent']),
	`wyłączenie w trakcie wysyłki: wychodzi tylko mail w toku, reszta czeka (${midRun.sent}, ${midStatuses})`);
db.delete(M).where(eq(M.userId, 'u_zed')).run();

// ── #302: wyłączony w dniu daty → bez publikacji; włączenie po dacie → publikacja po potwierdzeniu ──
db.insert(schema.appSettings).values({ key: 'summary_date_2028', value: '2028-03-01' }).run();
game('g4', 'q_ala', 'u_ala', 'u_ala', '2028-02-10T10:00:00Z', 7);
const mails2028 = outbox().length;
const off2028 = await P.runSummarySchedule(new Date('2028-03-01T09:30:00Z'));
ok(off2028.published.length === 0 && !P.isPublished(2028) && outbox().length === mails2028, 'wyłączony w dniu daty: bez publikacji i maili');
ok(P.mySummary({ id: 'u_ala', role: 'author' }, 2028, new Date('2028-03-01T09:30:00Z')).ok === false, 'wyłączony: autor bez dostępu');
const mar2 = new Date('2028-03-02T08:00:00Z');
const st2028 = P.summaryStatus(mar2);
ok(st2028.due?.mails === 1 && !st2028.shared && st2028.published === null, `po dacie: pytanie o 1 mail (${JSON.stringify(st2028.due)})`);
const noConfirm = P.shareSummary(true, false, mar2);
ok(!noConfirm.ok && noConfirm.error === 'confirm' && !P.isShared(2028) && !P.isPublished(2028), 'po dacie bez potwierdzenia: nic się nie zmienia');
const confirmed = P.shareSummary(true, true, mar2);
ok(confirmed.ok && confirmed.publishedNow && P.isPublished(2028) && P.isShared(2028), 'po dacie z potwierdzeniem: publikacja od razu');
const run2028 = await P.runSummarySchedule(mar2);
ok(run2028.sent === 1 && outbox().slice(mails2028).every((m) => m.subject === 'Twoje podsumowanie 2028 w Proem Quiz' && m.to === 'u_ala@example.test'), 'po dacie z potwierdzeniem: mail do Ali');

// ── Serwer wyłączony o 10:00 → publikacja przy najbliższym starcie ─────
db.insert(schema.appSettings).values([{ key: 'summary_date_2029', value: '2029-03-01' }, { key: 'summary_share_2029', value: '1' }]).run();
game('g5', 'q_ala', 'u_ala', 'u_ala', '2029-02-10T10:00:00Z', 7);
const late = await P.runSummarySchedule(new Date('2029-03-02T07:00:00Z'));
ok(late.published.includes(2029) && P.isPublished(2029), 'start następnego dnia: publikacja zaległego roku');
ok(outbox().some((m) => m.subject === 'Twoje podsumowanie 2029 w Proem Quiz'), 'start następnego dnia: mail do Ali');

ok(P.warsawClock(new Date('2027-07-01T08:00:00Z')) === '2027-07-01 10:00', 'czas letni: 8:00 UTC = 10:00 w Polsce');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(finish() ? 1 : 0);

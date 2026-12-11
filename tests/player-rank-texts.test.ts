// Ekran gracza po pytaniu (#196): „Twoje miejsce / 3 z 51”, odmiana punktów (EN/UK), remis, bez liczebnika porządkowego.
//   npx tsx tests/player-rank-texts.test.ts
import { t } from '../src/lib/game/i18n.ts';
import { finish, ok } from './_helpers.mjs';

const pl = t('pl'), en = t('en'), uk = t('uk');

// Punkty: PL zawsze „pkt”, EN pt/pts, UK бал/бали/балів.
for (const n of [0, 1, 2, 5, 22, 968]) ok(pl.points(n) === 'pkt', `PL ${n} pkt`);
const enCases: [number, string][] = [[0, 'pts'], [1, 'pt'], [2, 'pts'], [5, 'pts'], [22, 'pts'], [968, 'pts']];
for (const [n, want] of enCases) ok(en.points(n) === want, `EN ${n} → ${want} (${en.points(n)})`);
const ukCases: [number, string][] = [[0, 'балів'], [1, 'бал'], [2, 'бали'], [4, 'бали'], [5, 'балів'], [11, 'балів'], [12, 'балів'], [21, 'бал'], [22, 'бали'], [25, 'балів'], [968, 'балів']];
for (const [n, want] of ukCases) ok(uk.points(n) === want, `UK ${n} → ${want} (${uk.points(n)})`);

// Do awansu.
ok(pl.toMoveUp(16) === 'Brakuje 16 pkt do awansu', `PL do awansu: ${pl.toMoveUp(16)}`);
ok(en.toMoveUp(1) === '1 pt to move up', `EN 1: ${en.toMoveUp(1)}`);
ok(en.toMoveUp(16) === '16 pts to move up', `EN 16: ${en.toMoveUp(16)}`);
ok(uk.toMoveUp(1) === 'Ще 1 бал до вищого місця', `UK 1: ${uk.toMoveUp(1)}`);
ok(uk.toMoveUp(2) === 'Ще 2 бали до вищого місця', `UK 2: ${uk.toMoveUp(2)}`);
ok(uk.toMoveUp(5) === 'Ще 5 балів до вищого місця', `UK 5: ${uk.toMoveUp(5)}`);
ok(uk.toMoveUp(22) === 'Ще 22 бали до вищого місця', `UK 22: ${uk.toMoveUp(22)}`);
// Sformatowana liczba trafia do tekstu, a odmiana liczy się od wartości.
ok(uk.toMoveUp(1200, '1 200') === 'Ще 1 200 балів до вищого місця', `UK sformatowana liczba: ${uk.toMoveUp(1200, '1 200')}`);

// Etykieta, dopisek „z N”, remis.
ok(pl.yourPlace === 'Twoje miejsce' && en.yourPlace === 'Your place' && uk.yourPlace === 'Ваше місце', 'etykieta nad liczbą w trzech językach');
for (const n of [1, 11, 21, 22, 51]) {
	ok(pl.ofPlayers(n) === `z ${n}` && en.ofPlayers(n) === `of ${n}` && uk.ofPlayers(n) === `з ${n}`, `dopisek „z ${n}”`);
	ok(!/\d(st|nd|rd|th)\b/.test(en.ofPlayers(n)), `EN bez liczebnika porządkowego przy ${n}`);
}
ok(pl.tied === 'Remis z graczem wyżej' && en.tied === 'Tied with the player ahead' && uk.tied === 'Нарівні з гравцем попереду', 'remis w trzech językach');

// Stare klucze („miejsce · Graczy w grze”, „pkt za graczem przed Tobą”) nie wracają.
for (const d of [pl, en, uk] as Record<string, unknown>[]) ok(!('inGame' in d) && !('place' in d) && !('behind' in d), 'brak kluczy place / inGame / behind');

process.exit(finish() ? 1 : 0);

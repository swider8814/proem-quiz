// Wyciszanie muzyki liczone z upływu czasu, także gdy karta w tle wywołuje setInterval rzadko.
//   npx tsx tests/music-fade.test.ts
import { Music, podiumStartIn } from '../src/lib/game/sounds.ts';

let failed = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? '✔' : '✘'} ${m}`); if (!c) failed++; };

let now = 0;
let tick: (() => void) | null = null;
globalThis.performance = { now: () => now } as Performance;
globalThis.setInterval = ((fn: () => void) => { tick = fn; return 1; }) as unknown as typeof setInterval;
globalThis.clearInterval = (() => { tick = null; }) as typeof clearInterval;

const fakeAudio = () => ({ volume: 0.45, paused: false, pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } });
const withAudio = (a: ReturnType<typeof fakeAudio>) => { const m = new Music(); (m as unknown as { audio: unknown }).audio = a; return m; };

// Karta w tle: jedno wywołanie na sekundę
let a = fakeAudio();
let m = withAudio(a);
m.fadeOut(1500);
now = 1000; tick?.();
ok(Math.abs(a.volume - 0.15) < 0.01 && !a.paused, `po 1 s (jedno wywołanie) głośność wg czasu: ${a.volume.toFixed(2)}`);
now = 2000; tick?.();
ok(a.paused && tick === null, 'po 2 s (drugie wywołanie) wyciszanie zakończone, muzyka zatrzymana');

// Ponowne stany „ended” nie wydłużają wyciszania
a = fakeAudio(); m = withAudio(a); now = 0;
m.fadeOut(1500);
now = 750; tick?.(); m.fadeOut(1500);
now = 1500; tick?.();
ok(a.paused, 'drugie fadeOut w trakcie nie zaczyna od nowa');

// Pauza przyciskiem: po czasie zatrzymana, ale gra dalej od miejsca (audio zostaje)
a = fakeAudio(); m = withAudio(a); now = 0;
m.pause(1000);
now = 1200; tick?.();
ok(a.paused && (m as unknown as { audio: unknown }).audio === a, 'pause(1000): po czasie wstrzymana, ten sam utwór do wznowienia');

// Kliknięcie/klawisz (resume) nie wznawia muzyki wyciszonej przyciskiem; play() – tak
m.resume();
ok(a.paused, 'resume() po ręcznym wyciszeniu nie wznawia muzyki (review Codexa)');
// Autoodtwarzanie zablokowane (audio wstrzymane przez przeglądarkę, nie przez pause) – resume() wznawia
const b = fakeAudio(); b.paused = true; const m2 = withAudio(b);
m2.resume();
ok(!b.paused, 'resume() wznawia muzykę wstrzymaną przez przeglądarkę do pierwszego kliknięcia');

ok(podiumStartIn('drumroll', 4100) === 0 && podiumStartIn('fanfare', 4100) === 4100 && podiumStartIn('none', 4100) === Infinity, 'werble od razu (muzyka stop), fanfara z 1. miejscem (muzyka zdąży się wyciszyć)');

process.exit(failed ? 1 : 0);

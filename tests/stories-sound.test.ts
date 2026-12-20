// Dźwięk podsumowania w formie stories (#309): wydanie bez sounds nic nie tworzy, wyciszenie zapisuje się
// i odczytuje z localStorage (także gdy localStorage rzuca), muzyka rusza po pierwszym geście, przytrzymanie zatrzymuje muzykę i efekty,
// zamknięcie wycisza i zatrzymuje, wyciszenie blokuje efekty. Przeglądarkę zastępuje podstawione środowisko.
//   node tests/run-unit.mjs stories-sound.test.ts
const { ok, finish } = await import('./_helpers.mjs');
const { createStorySound, readMuted, writeMuted, MUTE_KEY, MUSIC_VOLUME, FX_VOLUME } = await import('../src/lib/stories/engine/sound.ts');
const { EDITIONS } = await import('../src/lib/stories/editions/index.ts');
type SoundEnv = import('../src/lib/stories/engine/sound.ts').SoundEnv;

function fakeEnv() {
	const count = { context: 0, audio: 0, load: 0, played: 0, closed: 0, stopped: 0 };
	const timers: Array<() => void> = [];
	const music = {
		loop: false, preload: '', paused: true,
		play() { this.paused = false; return Promise.resolve(); },
		pause() { this.paused = true; }
	};
	const gain = () => {
		const g = {
			target: 0,
			gain: {
				value: 0,
				cancelScheduledValues() {},
				setValueAtTime(v: number) { g.gain.value = v; },
				linearRampToValueAtTime(v: number) { g.target = v; }
			},
			connect() {}
		};
		return g;
	};
	const gains: ReturnType<typeof gain>[] = [];
	const ctx = {
		currentTime: 0,
		destination: {},
		createGain() { const g = gain(); gains.push(g); return g; },
		createMediaElementSource() { return { connect() {} }; },
		createBufferSource() { return { buffer: null as unknown, onended: null as (() => void) | null, connect() {}, start() { count.played++; }, stop() { count.stopped++; } }; },
		decodeAudioData: async () => ({ decoded: true }),
		state: 'running',
		resume: async () => { ctx.state = 'running'; },
		suspend: async () => { ctx.state = 'suspended'; },
		close: async () => { count.closed++; }
	};
	const env: SoundEnv = {
		context: () => { count.context++; return ctx; },
		audio: () => { count.audio++; return music; },
		load: async () => { count.load++; return new ArrayBuffer(8); },
		later: (fn) => void timers.push(fn)
	};
	const flush = () => { while (timers.length) timers.shift()!(); };
	return { env, count, music, gains, flush, ctx };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

// ── Wydanie bez sounds: żadnych elementów audio ani AudioContext ──
for (const sounds of [undefined, {}, { music: '' }]) {
	const f = fakeEnv();
	const s = createStorySound(sounds, false, f.env);
	s.unlock();
	s.play('slide'); s.play('tick'); s.play('finale');
	s.hold(true); s.setMuted(true); s.setHidden(true); s.stop();
	ok(f.count.audio === 0 && f.count.context === 0 && f.count.load === 0, `bez dźwięków (${JSON.stringify(sounds)}): nic nie powstaje`);
}

// Rejestr: wydania z dźwiękami wskazują pliki w /sounds/ (wydanie bez pola sounds – jak wyżej, cisza).
for (const ed of EDITIONS) {
	if (!ed.sounds) continue;
	ok(Object.values(ed.sounds).every((u) => typeof u === 'string' && /^\/sounds\/[\w/-]+\.mp3$/.test(u)), `wydanie ${ed.year}: adresy dźwięków w /sounds/`);
}

// ── Z dźwiękami: nic przed pierwszym gestem, potem muzyka z płynnym wejściem ──
{
	const f = fakeEnv();
	const s = createStorySound({ music: '/m.mp3', slide: '/s.mp3', tick: '/t.mp3', finale: '/f.mp3' }, false, f.env);
	s.play('slide');
	ok(f.count.audio === 0 && f.count.context === 0 && f.count.played === 0, 'przed pierwszym gestem: cisza, nic nie powstaje');
	s.unlock();
	ok(f.count.audio === 1 && f.count.context === 1 && f.count.load === 3, 'pierwszy gest: muzyka i trzy efekty');
	ok(!f.music.paused && f.music.loop, 'muzyka gra w pętli');
	const mg = f.gains[1];
	ok(mg.gain.value === 0 && mg.target === MUSIC_VOLUME, `muzyka wchodzi od 0 do ${MUSIC_VOLUME}`);
	s.unlock();
	ok(f.count.audio === 1 && f.count.context === 1, 'kolejny gest nie tworzy drugiej muzyki');
	await settle();
	s.play('slide');
	s.play('finale');
	ok(f.count.played === 2, 'efekty grają po załadowaniu');
	const fx = f.gains[0];
	s.hold(true);
	ok(mg.target === 0 && fx.target === 0, 'przytrzymanie: muzyka i efekty szybko cichną');
	f.flush();
	await settle();
	ok(f.music.paused && f.ctx.state === 'suspended', 'przytrzymanie: muzyka stoi, AudioContext wstrzymany (fanfara stoi)');
	s.unlock();
	await settle();
	ok(f.ctx.state === 'suspended', 'gest w trakcie przytrzymania nie wznawia dźwięku');
	s.hold(false);
	await settle();
	ok(!f.music.paused && mg.target === MUSIC_VOLUME && fx.target === FX_VOLUME && f.ctx.state === 'running', 'puszczenie: muzyka i efekty grają dalej');
	s.hold(true);
	s.hold(false);
	f.flush();
	await settle();
	ok(f.ctx.state === 'running' && !f.music.paused, 'szybkie puszczenie: opóźnione wstrzymanie nic nie zatrzymuje');
	s.setMuted(true);
	s.play('tick');
	ok(f.count.played === 2, 'wyciszenie: efekty nie grają');
	ok(mg.target === 0, 'wyciszenie: muzyka cichnie');
	f.flush();
	ok(f.music.paused, 'wyciszenie: muzyka staje po wyciszeniu');
	s.setMuted(false);
	ok(!f.music.paused && mg.target === MUSIC_VOLUME, 'włączenie dźwięku: muzyka wraca');
	s.setHidden(true);
	ok(f.music.paused, 'ukryta karta: muzyka stoi');
	s.setHidden(false);
	ok(!f.music.paused, 'karta z powrotem: muzyka gra');
	s.stop();
	ok(mg.target === 0 && !f.music.paused, 'zamknięcie: muzyka płynnie cichnie');
	f.flush();
	await settle();
	ok(f.music.paused && f.count.closed === 1, 'zamknięcie: muzyka staje, AudioContext zamknięty');
	s.unlock();
	s.play('slide');
	ok(f.count.played === 2 && f.music.paused, 'po zamknięciu: cisza');
}

// ── Wyciszone od startu: po geście muzyka nie rusza ──
{
	const f = fakeEnv();
	const s = createStorySound({ music: '/m.mp3' }, true, f.env);
	s.unlock();
	ok(f.music.paused, 'zapamiętane wyciszenie: muzyka nie startuje');
	s.setMuted(false);
	ok(!f.music.paused, 'włączenie dźwięku startuje muzykę');
}

// ── Rozpoczęta fanfara: wyciszenie, ukrycie karty i zamknięcie zatrzymują grające efekty (uwaga do #313) ──
for (const [name, act] of [
	['wyciszenie', (s: ReturnType<typeof createStorySound>) => s.setMuted(true)],
	['ukryta karta', (s: ReturnType<typeof createStorySound>) => s.setHidden(true)],
	['zamknięcie', (s: ReturnType<typeof createStorySound>) => s.stop()]
] as const) {
	const f = fakeEnv();
	const s = createStorySound({ finale: '/f.mp3' }, false, f.env);
	s.unlock();
	await settle();
	s.play('finale');
	ok(f.count.played === 1 && f.count.stopped === 0, `${name}: fanfara gra`);
	act(s);
	ok(f.count.stopped === 1, `${name}: grająca fanfara staje`);
}

// ── Tyknięcie tylko z bieżącego slajdu (ukryte slajdy też liczą; uwaga do #313) ──
{
	const { slideTick } = await import('../src/lib/stories/engine/sound.ts');
	let cur = 0, ticks = 0;
	const t0 = slideTick(0, () => cur, () => ticks++);
	const t2 = slideTick(2, () => cur, () => ticks++);
	t2();
	ok(ticks === 0, 'licznik na niewidocznym slajdzie: cisza');
	t0();
	ok(ticks === 1, 'licznik na bieżącym slajdzie tyka');
	cur = 2;
	t0();
	ok(ticks === 1, 'opuszczony slajd: cisza');
	t2();
	ok(ticks === 2, 'nowy bieżący slajd tyka');
}

// ── Błędy: brak AudioContext, plik nie wczytuje się, play() odrzucone – bez wyjątku ──
{
	const f = fakeEnv();
	const env = { ...f.env, context: () => null };
	const s = createStorySound({ music: '/m.mp3', slide: '/s.mp3' }, false, env);
	let threw = false;
	try { s.unlock(); s.play('slide'); s.stop(); } catch { threw = true; }
	ok(!threw && f.count.audio === 0, 'bez AudioContext: cisza, bez wyjątku');
}
{
	const f = fakeEnv();
	f.music.play = () => Promise.reject(new Error('NotAllowedError'));
	const env = { ...f.env, load: () => Promise.reject(new Error('404')) };
	const s = createStorySound({ music: '/m.mp3', slide: '/brak.mp3' }, false, env);
	let threw = false;
	try { s.unlock(); await settle(); s.play('slide'); } catch { threw = true; }
	ok(!threw && f.count.played === 0, 'brak pliku i blokada odtwarzania: cisza, bez wyjątku');
}

// ── Zapamiętanie wyciszenia ──
{
	const store = new Map<string, string>();
	const storage = () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
	ok(readMuted(storage) === false, 'bez zapisu: dźwięk włączony');
	writeMuted(true, storage);
	ok(store.get(MUTE_KEY) === '1' && readMuted(storage) === true, 'zapis i odczyt wyciszenia');
	writeMuted(false, storage);
	ok(!store.has(MUTE_KEY) && readMuted(storage) === false, 'włączenie dźwięku usuwa zapis');
	const broken = () => { throw new Error('SecurityError'); };
	let threw = false;
	try {
		ok(readMuted(broken) === false, 'localStorage niedostępny: dźwięk włączony');
		writeMuted(true, broken);
		writeMuted(true, () => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} }));
	} catch { threw = true; }
	ok(!threw, 'localStorage rzuca: bez wyjątku');
	ok(readMuted(() => null) === false, 'bez localStorage (serwer): dźwięk włączony');
}

process.exit(finish() ? 1 : 0);

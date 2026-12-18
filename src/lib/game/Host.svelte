<script lang="ts">
	import { choose as chooseDialog, ask as askDialog, dialogState } from '#lib/dialog.svelte.js';
	import { page } from '$app/state';
	import { panelDict } from '#lib/i18n/panel.js';
	import { onMount, tick, untrack } from 'svelte';
	import type { Socket } from 'socket.io-client';
	import './game.css';
	import Shape from './Shape.svelte';
	import Icon from '#lib/Icon.svelte';
	import RowMenu from '#lib/RowMenu.svelte';
	import Tour, { tourRunning } from '#lib/tour/Tour.svelte';
	import { HOST_TOUR } from '#lib/tour/ids.js';
	import Medal from './Medal.svelte';
	import Avatar from './Avatar.svelte';
	import Confetti from './Confetti.svelte';
	import ImageReveal from './ImageReveal.svelte';
	import Snow from './Snow.svelte';
	import CountUp from './CountUp.svelte';
	import PointsBadge from './PointsBadge.svelte';
	import { flip } from 'svelte/animate';
	import { fly, scale } from 'svelte/transition';
	import { backOut } from 'svelte/easing';
	import { Music, playPodium, podiumStartIn, type MusicKind, type PodiumSound } from './sounds.js';
	import { ask, canFullscreen, gameSocket, keepAwake, remaining, toggleFullscreen } from './client.js';
	import { t } from './i18n.js';
	import { rangeWithUnit, withUnit } from './slider.js';
	import { logoFor, shapeColor, themeVars, type GameTheme } from './theme.js';
	import { ClipAnalyser, EQ_BARS, packLevels, unpackLevels } from './visualizer.js';
	import { reduceMotion } from '#lib/motion.js';
	import { fitNick } from './fit-nick.js';
	import { workerTimers } from './worker-timers.js';

	/**
	 * mode="operator": okno prowadzącego – połączenie z serwerem, sterowanie, dźwięk.
	 * mode="screen": okno dla widzów (projektor) – bez przycisków i bez połączenia z serwerem;
	 * dostaje stan z okna prowadzącego przez BroadcastChannel (ta sama przeglądarka i domena).
	 */
	type Props = {
		mode?: 'operator' | 'screen';
		quizId: string;
		pin?: string; hostToken?: string; qr?: string; joinHost?: string;
		onClosed?: () => void;
	};
	let { mode = 'operator', quizId, pin = '', hostToken = '', qr: qrProp = '', joinHost: joinHostProp = '', onClosed = () => {} }: Props = $props();
	const isScreen = $derived(mode === 'screen');
	let qrRecv = $state('');
	let joinHostRecv = $state('');
	const qr = $derived(isScreen ? qrRecv : qrProp);
	const joinHost = $derived(isScreen ? joinHostRecv : joinHostProp);

	type HQ = {
		index: number; total: number; type: string; timeLimit: number; multiplier: number;
		prompt: string; promptTranslation: string | null; answers?: string[]; items?: { id: string; label: string }[];
		slider?: { min: number; max: number; step: number; unit: string; unitPosition?: string }; text?: string;
		thumbs?: boolean; answerImages?: (string | null)[]; answerAlts?: (string | null)[]; imageUrl?: string | null; audio?: { url: string; loop: boolean; revealUrl: string | null };
		imageReveal?: { cols: number; rows: number; order: number[]; durationMs: number };
	};
	type GameSettings = {
		teamMode: boolean; podiumSound?: PodiumSound; podiumPlaces?: 3 | 10; podiumUrl?: string | null; music?: MusicKind; musicUrl?: string | null; musicLobby?: boolean; musicQuestions?: boolean;
		teamTalk?: number; streakBonus?: boolean; lateJoin?: boolean; shuffleQuestions?: boolean; shuffleAnswers?: boolean; phoneAnswerText?: boolean; playerLanguage?: boolean;
	};
	/** Przełączniki w panelu „Ustawienia” w poczekalni (serwer przyjmuje te same klucze – LOBBY_SETTINGS w engine.js). */
	type LobbyToggle = 'musicLobby' | 'musicQuestions' | 'streakBonus' | 'lateJoin' | 'shuffleQuestions' | 'shuffleAnswers' | 'phoneAnswerText' | 'playerLanguage';
	type HS = {
		pin: string; state: 'lobby' | 'intro' | 'question' | 'reveal' | 'leaderboard' | 'ended';
		title: string; locale: string; theme: GameTheme; settings: GameSettings;
		totalQuestions: number; players?: { id: string; nick: string; avatar?: number; connected: boolean; members?: string[] }[]; playerCount: number; joinOpen?: boolean;
		now: number; question?: HQ; deadline?: number | null; introEnds?: number | null; talkFrom?: number | null; answered?: number;
		solution?: { correct?: number[] | boolean; accepted?: string[]; order?: string[]; value?: number; margin?: number; unit?: string; explanation?: string; explanationTranslation?: string | null };
		distribution?: { counts?: number[]; correct?: number; wrong?: number; average?: number | null };
		ranking?: { id: string; nick: string; avatar?: number; score: number; rank: number; members?: string[]; prevRank?: number; prevScore?: number }[];
		summary?: { players: number; questions: number; correctPct: number | null; hardest: { n: number; prompt: string; pct: number } | null };
		standings?: { id: string; nick: string; avatar?: number; score: number; rank: number; connected: boolean; members?: string[] }[];
	};
	type ScreenMsg =
		| { t: 'state'; hs: HS; offset: number; answered: { count: number; total: number }; playing: boolean; qr: string; joinHost: string }
		| { t: 'closed' }
		| { t: 'eq'; l: number[] | null }
		| { t: 'hello' | 'ping' | 'vis'; hidden?: boolean }
		| { t: 'bye' | 'next' | 'replay' | 'op' | 'op-bye' };

	let socket: Socket | null = null;
	let hs = $state<HS | null>(null);

	// Przewodnik „host” (#236): raz, przy pierwszej grze, w poczekalni okna prowadzącego (nigdy na ekranie dla
	// widzów ani na telefonach). Teksty w języku quizu. Start gry (wyjście z poczekalni) zamyka dymek.
	const tours = $derived(page.data.tours as { enabled: boolean; seen: string[] } | undefined);
	let hostTour = $state<ReturnType<typeof Tour>>();
	let tourTried = false;
	let tourTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const st = hs?.state;
		if (!hostTour || !st) return;
		if (st === 'lobby') {
			if (tourTried) return;
			tourTried = true;
			// Po wejściu poczekalni (animacja widoku ok. 450 ms) – dymek wskazuje elementy na ich miejscu.
			// Gra mogła już ruszyć w tym czasie – wtedy nie startujemy (review Codexa).
			tourTimer = setTimeout(() => {
				if (hs?.state === 'lobby') void hostTour?.autoStart();
			}, 700);
		} else {
			clearTimeout(tourTimer);
			hostTour.stop();
		}
	});
	$effect(() => () => clearTimeout(tourTimer));
	let offset = $state(0);
	let now = $state(Date.now());
	let answered = $state({ count: 0, total: 0 });
	let error = $state('');
	let audio: HTMLAudioElement | null = null;
	let audioUrl = '';
	let audioStop: ReturnType<typeof setTimeout> | null = null;
	let playing = $state(false);

	const L = $derived(t(hs?.locale));
	// Widok prowadzącego w języku quizu (jak ekran i telefony), a nie panelu – przy tablecie z obrazem na
	// telewizorze widzowie widzą też przyciski prowadzącego. Przed pierwszym stanem gry: język panelu.
	const PD = $derived(panelDict(hs?.locale ?? page.data.lang));
	const PH = $derived(PD.host);
	const theme = $derived(hs?.theme ?? null);
	const style = $derived(theme?.style ?? 'poster');
	const left = $derived.by(() => {
		void now;
		return remaining(hs?.deadline, offset);
	});
	const q = $derived(hs?.question);
	/** Ekran widzów, Ranking i Zwycięzcy (#215): tytuł w rzędzie z PIN-em, a nie w osobnym rzędzie nad tablicą. */
	const barTitle = $derived(isScreen && (hs?.state === 'leaderboard' || hs?.state === 'ended') ? (hs.state === 'ended' ? L.podium : L.leaderboard) : null);
	/** Start stopniowego odsłaniania obrazka w czasie lokalnym (= otwarcie pytania); po odświeżeniu liczony z terminu serwera. */
	const revealStart = $derived(hs?.state === 'question' && hs.deadline && q?.imageReveal ? hs.deadline - offset - q.timeLimit * 1000 : null);
	// Obrazek do odsłaniania wczytany już przy odliczaniu – nie doczytuje się w trakcie odsłaniania.
	$effect(() => {
		if (q?.imageReveal && q.imageUrl) new Image().src = q.imageUrl;
	});
	/** Odliczanie przed pytaniem: 5, 4, 3, 2, 1. */
	const introLeft = $derived.by(() => {
		void now;
		return Math.max(1, Math.ceil(remaining(talking ? hs?.introEnds : (hs?.talkFrom ?? hs?.introEnds), offset) / 1000));
	});
	/** Narada drużyny (#155): osobna część po odliczaniu, z własnym licznikiem – odpowiedzi już widać. */
	const talking = $derived.by(() => {
		void now;
		return hs?.state === 'intro' && !!hs.talkFrom && remaining(hs.talkFrom, offset) <= 0;
	});
	/** Nowy widok = animacja wejścia; pytanie → wyniki zostają na tym samym ekranie. */
	const viewKey = $derived(!hs ? '' : hs.state === 'question' || hs.state === 'reveal' ? `q${q?.index}` : `${hs.state}${q?.index ?? ''}`);
	// Plansza zwycięzców: najpierw miejsca 4–10 (od 10. do 4.), potem podium – 3., 2., na końcu 1. z konfetti
	// i fanfarą (ms od wejścia na ekran). Bez listy (mało graczy, „Tylko podium”) podium startuje od razu.
	const LIST_START = 600;
	const LIST_STEP = 250;
	const PODIUM_STEP: Record<number, number> = { 2: 0, 1: 1600, 0: 3400 };
	/** Czas nabijania punktów na stopniu podium (ms). */
	const PODIUM_COUNT = 1200;
	/** Liczba miejsc 4–10 na planszy końcowej. */
	const restCount = $derived(hs?.settings?.podiumPlaces === 3 ? 0 : Math.max(0, Math.min(hs?.ranking?.length ?? 0, 10) - 3));
	/** Moment wejścia ostatniego (4.) miejsca z listy + czas jego animacji; podium rusza chwilę po nim. */
	const podiumBase = $derived(restCount ? LIST_START + (restCount - 1) * LIST_STEP + 400 + 700 : 700);
	const podiumAt = (idx: number) => podiumBase + PODIUM_STEP[idx];
	/** Opóźnienie wejścia miejsca z listy (i = 0 → 4. miejsce): 10. wchodzi pierwsze, 4. ostatnie. */
	const restAt = (i: number) => LIST_START + (restCount - 1 - i) * LIST_STEP;
	/** Koniec wszystkich animacji planszy (medal 1. miejsca + pasek podsumowania). */
	const podiumEnd = $derived(podiumAt(0) + 700 + PODIUM_COUNT + 500 + 600);
	// Telefony poznają miejsca dopiero wtedy, gdy na planszy pojawi się 1. miejsce (#273). Sygnał wysyła okno prowadzącego
	// (ma połączenie z serwerem) – także gdy plansza jest na osobnym ekranie widzów; czasy są te same w obu oknach.
	const winnersPhase = $derived(!isScreen && hs?.state === 'ended');
	$effect(() => {
		if (!winnersPhase) return;
		const at = untrack(() => podiumAt(0)) + 700 + PODIUM_COUNT;
		const timer = setTimeout(() => {
			if (socket) void ask(socket, 'host:winners-shown', {});
		}, at);
		return () => clearTimeout(timer);
	});
	let showPlayers = $state(false);
	const disconnected = $derived(hs?.standings?.filter((r) => !r.connected).length ?? 0);

	function stopAudio() {
		if (audioStop) clearTimeout(audioStop);
		audio?.pause();
		playing = false;
		stopViz();
	}

	// ── Słupki z prawdziwego dźwięku (#156) ──────────────────────────────
	// Okno prowadzącego mierzy dźwięk analizatorem Web Audio i wysyła wysokości na ekran widzów.
	// Gdy analizator nie działa, dźwięk gra jak dotąd, a słupki mają animację CSS (eqShown = null).
	const viz = new ClipAnalyser();
	/** Wysokości słupków 0–1; null = animacja CSS. */
	let eqLevels = $state<number[] | null>(null);
	/** Ekran widzów: kiedy przyszły ostatnie wysokości (bez sygnału – animacja CSS). */
	let eqSeen = 0;
	const eqShown = $derived(isScreen ? (playing && now - eqSeen < 1000 ? eqLevels : null) : eqLevels);
	let vizFrame = 0;
	let vizPosted = 0;
	// Kontekst przestał grać (np. iOS przerwał dźwięk): podłączony element byłby cichy – zastępujemy go zwykłym.
	viz.onStop = () => {
		stopViz();
		unhookAudio();
	};

	function stopViz() {
		if (vizFrame) cancelAnimationFrame(vizFrame);
		vizFrame = 0;
		if (eqLevels) {
			eqLevels = null;
			post({ t: 'eq', l: null });
		}
	}

	/** Po starcie odtwarzania: słupki z analizatora, w requestAnimationFrame tylko gdy gra muzyka. */
	function startViz() {
		const el = audio;
		if (isScreen || !el || vizFrame || reduceMotion() || !viz.attach(el)) return;
		const frame = (ts: number) => {
			const l = el === audio && !el.paused ? viz.levels(EQ_BARS) : null;
			if (!l) {
				vizFrame = 0;
				stopViz();
				return;
			}
			eqLevels = l;
			// Ekran widzów: ok. 16 komunikatów na sekundę.
			if (ts - vizPosted >= 60) {
				vizPosted = ts;
				post({ t: 'eq', l: packLevels(l) });
			}
			vizFrame = requestAnimationFrame(frame);
		};
		vizFrame = requestAnimationFrame(frame);
	}

	/** Gest prowadzącego (kliknięcie, klawisz): wznawia muzykę i kontekst Web Audio (iOS Safari). */
	function gesture() {
		if (isScreen) return;
		music.resume();
		void viz.resume().then(() => {
			if (playing) startViz();
		});
	}

	/** Element podłączony do wstrzymanego kontekstu gra cicho – zamiana na zwykły element w tym samym miejscu. */
	function unhookAudio() {
		const old = audio;
		if (!old || !viz.isAttached(old) || viz.running()) return;
		const el = new Audio(old.src);
		el.loop = old.loop;
		el.onplaying = old.onplaying;
		el.onpause = old.onpause;
		el.onended = old.onended;
		const wasPlaying = !old.paused;
		const at = old.currentTime;
		old.onplaying = old.onpause = old.onended = null;
		old.pause();
		viz.release(old);
		audio = el;
		el.currentTime = at;
		if (wasPlaying) el.play().catch(() => (playing = false));
	}

	/** Przed odtworzeniem: podłączenie do analizatora (tylko gdy kontekst gra i ruch nie jest ograniczony). */
	function hookAudio(el: HTMLAudioElement) {
		if (!reduceMotion()) viz.attach(el);
	}

	function prepareAudio(url: string) {
		if (audioUrl === url && audio) return;
		stopAudio();
		viz.release(audio);
		audio = new Audio(url);
		audio.preload = 'auto';
		audio.load();
		audioUrl = url;
		audio.onplaying = () => {
			playing = true;
			startViz();
		};
		audio.onpause = () => {
			playing = false;
			stopViz();
		};
		audio.onended = () => {
			playing = false;
			stopViz();
		};
	}

	async function playClip() {
		if (!audio || !q?.audio) return;
		unhookAudio();
		audio.loop = q.audio.loop;
		audio.currentTime = 0;
		hookAudio(audio);
		try {
			await audio.play();
		} catch {
			error = PH.audioBlocked(L.replay);
		}
	}

	/** Dłuższy fragment po odpowiedzi: plik źródłowy z zakresem "#t=start,end". */
	async function playReveal() {
		const r = q?.audio?.revealUrl;
		if (!r) return;
		const [url, frag] = r.split('#t=');
		const [s, e] = (frag ?? '').split(',').map(Number);
		stopAudio();
		viz.release(audio);
		audio = new Audio(url);
		audioUrl = '';
		audio.onplaying = () => {
			playing = true;
			startViz();
		};
		audio.onpause = () => {
			playing = false;
			stopViz();
		};
		audio.currentTime = Number.isFinite(s) ? s : 0;
		hookAudio(audio);
		try {
			await audio.play();
			if (Number.isFinite(e) && Number.isFinite(s)) audioStop = setTimeout(stopAudio, (e - s) * 1000);
		} catch {
			/* bez dźwięku */
		}
	}

	function onState(s: HS) {
		offset = s.now - Date.now();
		const prev = hs;
		hs = s;
		answered = { count: s.answered ?? 0, total: s.playerCount };
		const sq = s.question;
		if (s.state === 'intro' && sq?.audio) prepareAudio(sq.audio.url);
		if (s.state === 'question' && sq?.audio && prev?.state !== 'question') {
			prepareAudio(sq.audio.url);
			playClip();
		}
		if (s.state === 'reveal' && prev?.state === 'question') {
			stopAudio();
			if (sq?.audio?.revealUrl) playReveal();
		}
		if (s.state === 'leaderboard' || s.state === 'ended' || s.state === 'lobby') stopAudio();
		if (s.state === 'ended' && prev && prev.state !== 'ended' && s.ranking?.length) fanfare();
		if (s.state === 'leaderboard' && prev?.state !== 'leaderboard') animateBoard(s);
		syncMusic();
	}

	// Tablica wyników: najpierw kolejność i punkty sprzed pytania, potem kafelki
	// przesuwają się na nowe miejsca, a punkty dobiegają do nowej wartości.
	const BOARD_HOLD = 1200;
	const BOARD_MOVE = 1000;
	let boardBefore = $state(false);

	// Podium wypełnia ekran: gdy pod listą zostaje wolne miejsce (mało graczy, niski ekran),
	// stopnie, zwierzątka i nicki rosną (do ×1,45); resztę miejsca dzielimy równo nad i pod.
	let boardEl: HTMLElement | undefined = $state();
	let podiumEl: HTMLElement | undefined = $state();
	let pk = $state(1);
	// Za mało miejsca (niski ekran, pasek przycisków prowadzącego): podium maleje do PK_MIN, a jeśli i to nie wystarczy,
	// podsumowanie gry znika – lista miejsc 4–10 nigdy nie jest ucinana ani ściskana.
	const PK_MIN = 0.7;
	let sumHidden = $state(false);
	async function fitPodium() {
		if (!boardEl || !podiumEl) return;
		pk = 1;
		sumHidden = false;
		await tick();
		if (!boardEl || !podiumEl) return;
		// Wolne miejsce = wysokość sekcji − (wysokości elementów + odstępy); marginesy auto pomijamy.
		const measure = () => {
			const kids = [...boardEl!.children].filter((el) => getComputedStyle(el).position !== 'fixed');
			const gap = parseFloat(getComputedStyle(boardEl!).rowGap) || 0;
			const content = kids.reduce((sum, el) => sum + (el as HTMLElement).offsetHeight, 0) + gap * Math.max(0, kids.length - 1);
			// offsetHeight, a nie getBoundingClientRect: animacje wejścia (transform) nie mogą fałszować pomiaru.
			return { free: boardEl!.clientHeight - content - 12, ph: podiumEl!.offsetHeight };
		};
		// Stopnie i medale są w vh × pk, tekst w em × pk – wysokość podium zmienia się mniej więcej proporcjonalnie do pk,
		// więc po zmianie mierzymy jeszcze raz. Jeśli przy PK_MIN nadal brakuje miejsca, chowamy podsumowanie.
		const clampPk = (v: number) => Math.max(PK_MIN, Math.min(1.45, v));
		for (let round = 0; round < 6; round++) {
			const { free, ph } = measure();
			if (free >= 0 && free < 8) break;
			if (free < 0 && pk <= PK_MIN + 0.001) {
				if (sumHidden || !hs?.summary) break;
				sumHidden = true;
			} else {
				const next = clampPk(pk + free / Math.max(ph / pk, 1));
				if (Math.abs(next - pk) < 0.005) break;
				pk = next;
			}
			await tick();
			if (!boardEl || !podiumEl) return;
		}
		// Na koniec nigdy nie zostawiamy przepełnienia (pomiar po zaokrągleniach bywa o kilka pikseli inny).
		const last = measure();
		if (last.free < 0 && pk > PK_MIN) pk = clampPk(pk + last.free / Math.max(last.ph / pk, 1) - 0.01);
	}
	$effect(() => {
		if (hs?.state !== 'ended') return;
		void hs.ranking?.length;
		void hs.summary;
		void fitPodium();
		// Drugi pomiar po animacjach wejścia stopni, listy i podsumowania.
		const settle = setTimeout(() => void fitPodium(), podiumEnd + 200);
		const onResize = () => void fitPodium();
		window.addEventListener('resize', onResize);
		return () => {
			clearTimeout(settle);
			window.removeEventListener('resize', onResize);
		};
	});
	let boardTimer: ReturnType<typeof setTimeout> | undefined;
	function animateBoard(s: HS) {
		clearTimeout(boardTimer);
		// Bez poprzedniego rankingu (pierwsze pytanie) nie ma czego animować – od razu nowa kolejność.
		const moved = s.ranking?.some((r) => r.prevRank != null && (r.prevRank !== r.rank || r.prevScore !== r.score));
		boardBefore = !!moved && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (boardBefore) boardTimer = setTimeout(() => (boardBefore = false), BOARD_HOLD);
	}
	/** Wiersze tablicy: przed animacją w kolejności sprzed pytania (nowi w pierwszej piątce – na końcu). */
	const boardRows = $derived.by(() => {
		const rows = hs?.state === 'leaderboard' ? (hs.ranking ?? []) : [];
		if (!boardBefore) return rows;
		return [...rows].sort((a, b) => (a.prevRank ?? 1e9) - (b.prevRank ?? 1e9) || a.rank - b.rank);
	});
	/** Kolumna awatara w tablicy: stała szerokość we wszystkich wierszach, jeśli ktokolwiek ma awatar. */
	const anyAvatar = $derived(boardRows.some((r) => r.avatar != null));

	// Muzyka w tle (tylko okno prowadzącego): poczekalnia oraz odliczanie i pytania bez własnego audio.
	const music = new Music();
	let musicOff = $state(false);
	let musicFadeTimer: ReturnType<typeof setTimeout> | undefined;
	let musicFadePlanned = false;
	function syncMusic() {
		const set = hs?.settings;
		const st = hs?.state;
		// Muzyka gra w pętli przez cały quiz; milknie na pytaniu z muzyką (wraca po nim) i na podium.
		const audioQuestion = !!hs?.question?.audio && (st === 'intro' || st === 'question' || st === 'reveal');
		// Na podium i przyciskiem „Wycisz muzykę” – łagodne wyciszenie (po „Włącz” muzyka gra dalej od tego miejsca).
		// Wyciszenie kończy się przed dźwiękiem podium; werble zaczynają od razu – wtedy stop (review Codexa).
		if (st === 'ended') {
			// Muzyka gra jeszcze podczas wjazdu miejsc 4–10 i cichnie tak, żeby skończyć przed dźwiękiem podium.
			// Planowane raz na wejście w podium (kolejne stany „ended” nie przesuwają wyciszenia).
			// „Wycisz muzykę” działa od razu także w czasie oczekiwania na zaplanowane wyciszenie (review Codexa).
			if (musicOff) {
				clearTimeout(musicFadeTimer);
				musicFadePlanned = true;
				music.pause(1000);
				return;
			}
			if (musicFadePlanned) return;
			musicFadePlanned = true;
			const startIn = podiumStartIn(set?.podiumSound ?? 'fanfare', podiumAt(0));
			if (startIn <= 0) music.stop();
			else if (startIn <= 1500) music.fadeOut(startIn);
			else musicFadeTimer = setTimeout(() => music.fadeOut(1500), startIn - 1500);
			return;
		}
		clearTimeout(musicFadeTimer);
		musicFadePlanned = false;
		if (musicOff) music.pause(1000);
		else if (!set || set.music === 'none') music.stop();
		else if (audioQuestion) music.pause();
		// „Kiedy grać” z ustawień gry (domyślnie wszędzie; prowadzący może zmienić w poczekalni).
		else if (st === 'lobby' && set.musicLobby === false) music.pause(1000);
		else if ((st === 'intro' || st === 'question' || st === 'reveal') && set.musicQuestions === false) music.pause(1000);
		else music.play(set.music ?? 'background', set.musicUrl, st === 'lobby' || st === 'leaderboard' ? 1 : 0.6);
	}
	function toggleMusic() {
		musicOff = !musicOff;
		syncMusic();
	}

	let stopPodium: (() => void) | null = null;
	/** Dźwięk na podium (z ustawień quizu) w chwili pokazania 1. miejsca. */
	function fanfare() {
		stopPodium?.();
		const set = hs?.settings;
		stopPodium = playPodium(set?.podiumSound ?? 'fanfare', { firstAt: podiumAt(0), url: set?.podiumUrl });
	}

	/** Usunięcie gracza: „Popraw nazwę” (może wrócić, także przy zamkniętym dołączaniu) albo z blokadą telefonu. */
	async function kickPlayer(p: { id: string; nick: string }) {
		const choice = await chooseDialog({
			title: PH.kickTitle(p.nick),
			message: hs?.state === 'lobby' ? PH.kickMsg : PH.kickMsgGame,
			actions: [
				{ id: 'fix', label: PH.kickFix, kind: 'primary' },
				{ id: 'ban', label: PH.kickBan, kind: 'danger', icon: 'trash' },
				{ id: 'cancel', label: PD.common.cancel, kind: 'secondary' }
			]
		});
		if (choice === 'fix' || choice === 'ban') cmd('host:kick', { playerId: p.id, mode: choice });
	}

	/** Kłódka: zamknięcie / otwarcie dołączania nowych graczy. */
	async function toggleJoin() {
		if (!socket || !hs || hs.state === 'ended') return;
		const r = await ask<{ ok?: boolean; error?: string }>(socket, 'host:lock', { open: !hs.joinOpen });
		error = r.ok ? '' : PH.lockFailed;
	}

	// ── Zmiana nazwy gracza / drużyny (literówka) – punkty zostają ──
	/** Jak MAX_MEMBERS w server/game/engine.js. */
	const MAX_MEMBERS = 6;
	let renameDlg: HTMLDialogElement | undefined = $state();
	let renaming = $state<{ id: string; nick: string; members: string[] } | null>(null);
	let renameNick = $state('');
	let renameMembers = $state<string[]>([]);
	let renameError = $state('');
	let renameBusy = $state(false);

	function openRename(p: { id: string; nick: string; members?: string[] }) {
		renaming = { id: p.id, nick: p.nick, members: p.members ?? [] };
		renameNick = p.nick;
		renameMembers = hs?.settings.teamMode ? [...(p.members ?? []), ''].slice(0, MAX_MEMBERS) : [];
		renameError = '';
	}
	$effect(() => {
		if (!renameDlg) return;
		if (renaming && !renameDlg.open) renameDlg.showModal();
		else if (!renaming && renameDlg.open) renameDlg.close();
	});
	// Gracz zniknął (wyszedł, usunięty) albo gra się skończyła – okno się zamyka.
	$effect(() => {
		if (!renaming || !hs) return;
		const id = renaming.id;
		const still = hs.state !== 'ended' && ((hs.players ?? hs.standings ?? []) as { id: string }[]).some((x) => x.id === id);
		if (!still) renaming = null;
	});
	// Poczekalnia (#164): lista graczy sama przewija się do ostatnio dołączonego – tylko przy nowym wpisie
	// (nowe p.id) i tylko gdy lista stoi na dole (±40 px). Gdy prowadzący przewinie ją w górę, lista stoi,
	// dopóki znów nie zjedzie na dół. Na wąskim ekranie lista się nie przewija (overflow: visible), więc
	// scrollTo na liście nic nie robi i strona nie skacze.
	const PLAYERS_NEAR_END = 40;
	let playersEl: HTMLUListElement | undefined = $state();
	let playersFollow = true;
	let playersTop = 0;
	let playersSeen: Set<string> | null = null;
	let playersSeenEl: HTMLElement | undefined;
	function onPlayersScroll() {
		const el = playersEl;
		if (!el) return;
		const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= PLAYERS_NEAR_END;
		// Płynne przewijanie w dół (nasze lub prowadzącego) nie wyłącza śledzenia – wyłącza je tylko ruch w górę.
		if (atEnd) playersFollow = true;
		else if (el.scrollTop < playersTop - 1) playersFollow = false;
		playersTop = el.scrollTop;
	}
	$effect(() => {
		const el = playersEl;
		const ids = (hs?.state === 'lobby' ? (hs.players ?? []) : []).map((p) => p.id);
		if (!el) {
			playersSeen = null;
			return;
		}
		// Pierwsze wypełnienie listy (nowa poczekalnia, odświeżone okno) to punkt wyjścia – bez przewijania.
		if (!playersSeen || playersSeenEl !== el) {
			playersSeen = new Set(ids);
			playersSeenEl = el;
			playersFollow = true;
			playersTop = el.scrollTop;
			return;
		}
		const seen = playersSeen;
		const added = ids.some((id) => !seen.has(id));
		playersSeen = new Set(ids);
		if (!added || !playersFollow) return;
		// Po wyrenderowaniu nowego elementu. Animacja wejścia (scale) to transform – nie zmienia wysokości
		// listy, więc scrollHeight jest już ostateczny.
		void tick().then(() => {
			if (playersEl !== el || !playersFollow) return;
			el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion() ? 'auto' : 'smooth' });
		});
	});
	const renameErr = (code?: string) => (code && L.err[code] && code !== 'default' ? L.err[code] : PH.renameFailed);

	async function saveRename(e: Event) {
		e.preventDefault();
		if (!socket || !renaming || renameBusy) return;
		renameBusy = true;
		const arg: Record<string, unknown> = { playerId: renaming.id, nick: renameNick };
		if (hs?.settings.teamMode) arg.members = renameMembers.map((m) => m.trim()).filter(Boolean);
		const r = await ask<{ ok?: boolean; error?: string }>(socket, 'host:rename', arg);
		renameBusy = false;
		if (r.ok) renaming = null;
		else renameError = renameErr(r.error);
	}

	async function randomRename() {
		if (!socket || !renaming || renameBusy) return;
		renameBusy = true;
		const r = await ask<{ ok?: boolean; error?: string }>(socket, 'host:rename', { playerId: renaming.id });
		renameBusy = false;
		if (r.ok) renaming = null;
		else renameError = renameErr(r.error);
	}

	async function endGame() {
		if (await askDialog({ message: PH.endConfirm, confirmLabel: PH.endGameBtn, cancelLabel: PD.common.cancel })) cmd('host:end');
	}

	// ── Ustawienia tej gry (tylko poczekalnia, tylko okno prowadzącego) ──
	let settingsDlg: HTMLDialogElement | undefined = $state();
	let settingsOpen = $state(false);
	const PS = $derived(PD.editor.set);
	const PE = $derived(PD.editor);
	const teamLocked = $derived((hs?.playerCount ?? 0) > 0);
	const hasMusic = $derived(!!hs?.settings.music && hs.settings.music !== 'none');

	$effect(() => {
		if (!settingsDlg) return;
		if (settingsOpen && !settingsDlg.open) settingsDlg.showModal();
		else if (!settingsOpen && settingsDlg.open) settingsDlg.close();
	});
	// Gra wystartowała (np. pilotem z okna widzów) – panel znika, serwer i tak odrzuci zmiany.
	$effect(() => {
		if (hs && hs.state !== 'lobby') settingsOpen = false;
	});

	/** Zmiana jednego ustawienia; przy odmowie serwera przełącznik wraca do poprzedniej wartości. */
	async function setSetting(key: LobbyToggle | 'teamMode' | 'teamTalk' | 'podiumPlaces', value: boolean | number, el: HTMLInputElement | HTMLSelectElement) {
		if (!socket || hs?.state !== 'lobby') return;
		const r = await ask<{ ok?: boolean; error?: string }>(socket, 'host:settings', { settings: { [key]: value } });
		if (r.ok) {
			error = '';
			return;
		}
		const current = hs?.settings[key];
		if (el instanceof HTMLInputElement) el.checked = !!current;
		else el.value = String(current ?? 0);
		error = r.error === 'players-joined' ? PH.teamLocked : PH.settingsFailed;
	}

	// ── Okno dla widzów ────────────────────────────────────────────────
	// Kanał konkretnej gry (PIN): ten sam quiz prowadzony równocześnie w dwóch salach się nie miesza.
	const channelName = $derived(`pq-screen-${quizId}-${pin}`);
	let channel: BroadcastChannel | null = null;
	let screenSeen = $state(0);
	let screenClosed = $state(false);
	/** Okno widzów jest schowane (za innym oknem, na innym biurku) – Chrome go wtedy nie odświeża. */
	let screenHidden = $state(false);
	/** Ekran widzów: kiedy ostatnio odezwało się okno prowadzącego (0 = pożegnało się). */
	let opSeen = $state(0);
	/** Okno prowadzącego zamknięte („op-bye”): komunikat startowy, a nie zamrożony ostatni widok. */
	const opGone = $derived(isScreen && hs !== null && opSeen === 0);
	/** Brak sygnału przez 6 s (karta prowadzącego w tle albo zamrożona): obraz zostaje, w rogu mały napis (#180). */
	const opLost = $derived(isScreen && hs !== null && opSeen !== 0 && now - opSeen > 6000);
	const screenOn = $derived(!isScreen && now - screenSeen < 5000);

	function post(m: ScreenMsg) {
		try {
			channel?.postMessage(m);
		} catch {
			/* kanał zamknięty */
		}
	}

	function broadcast() {
		if (!hs) return;
		post({ t: 'state', hs: $state.snapshot(hs) as HS, offset, answered: $state.snapshot(answered), playing, qr, joinHost });
	}

	// Każda zmiana stanu w oknie prowadzącego trafia od razu na ekran widzów.
	$effect(() => {
		if (isScreen || !hs) return;
		void answered.count;
		void playing;
		broadcast();
	});

	function openScreen() {
		const w = window.open(`/panel/quizzes/${quizId}/screen?pin=${pin}`, channelName, 'popup,width=1280,height=720');
		if (!w) {
			error = PH.popupBlocked;
			return;
		}
		// Jeśli przeglądarka zna drugi ekran (Window Management API, Chrome/Edge), przenieś tam okno.
		const wm = window as unknown as { getScreenDetails?: () => Promise<{ screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary: boolean }[]; currentScreen: unknown }> };
		wm.getScreenDetails?.()
			.then((d) => {
				const other = d.screens.find((x) => x !== d.currentScreen && !x.isPrimary) ?? d.screens.find((x) => x !== d.currentScreen);
				if (other && !w.closed) {
					w.moveTo(other.availLeft, other.availTop);
					w.resizeTo(other.availWidth, other.availHeight);
				}
			})
			.catch(() => {});
		w.focus();
	}

	function onChannel(e: MessageEvent<ScreenMsg>) {
		const m = e.data;
		if (!m || typeof m !== 'object') return;
		if (isScreen) {
			opSeen = m.t === 'op-bye' ? 0 : Date.now();
			if (m.t === 'state') {
				offset = m.offset;
				const prevState = hs?.state;
				hs = m.hs;
				answered = m.answered;
				playing = m.playing;
				if (!m.playing) eqLevels = null;
				qrRecv = m.qr;
				joinHostRecv = m.joinHost;
				screenClosed = false;
				if (prevState !== hs.state) wakeCursor();
				// Tablica wyników także na ekranie widzów: najpierw kolejność sprzed pytania, potem kafelki przesuwają się
				// na nowe miejsca (wcześniej animacja działała tylko w oknie prowadzącego).
				if (hs.state === 'leaderboard' && prevState !== 'leaderboard') animateBoard(hs);
			} else if (m.t === 'eq') {
				eqLevels = reduceMotion() ? null : unpackLevels(m.l, EQ_BARS);
				eqSeen = Date.now();
			} else if (m.t === 'closed') {
				hs = null;
				screenClosed = true;
			}
			return;
		}
		if (m.t === 'hello' || m.t === 'ping' || m.t === 'vis') {
			screenSeen = Date.now();
			screenHidden = m.hidden === true;
			if (m.t === 'hello') broadcast();
		} else if (m.t === 'bye') {
			screenSeen = 0;
			screenHidden = false;
		}
		else if (m.t === 'next') next();
		else if (m.t === 'replay' && q?.audio) playClip();
	}

	// Kursor znika na ekranie widzów po chwili bez ruchu myszy.
	let cursorHidden = $state(false);
	let cursorTimer: ReturnType<typeof setTimeout> | null = null;
	function wakeCursor() {
		cursorHidden = false;
		if (cursorTimer) clearTimeout(cursorTimer);
		cursorTimer = setTimeout(() => (cursorHidden = true), 2500);
	}

	onMount(() => {
		fsAvailable = canFullscreen();
		if (typeof BroadcastChannel !== 'undefined') {
			channel = new BroadcastChannel(channelName);
			channel.onmessage = onChannel;
		}
		const tick = setInterval(() => (now = Date.now()), 200);
		if (isScreen) {
			// Schowane okno (np. pełny ekran na osobnym biurku tego samego monitora) przeglądarka przestaje
			// rysować – prowadzący dostaje o tym znać i widzi podpowiedź, żeby przenieść okno na drugi ekran.
			post({ t: 'hello', hidden: document.hidden });
			const ping = setInterval(() => post({ t: 'ping', hidden: document.hidden }), 2000);
			const vis = () => post({ t: 'vis', hidden: document.hidden });
			document.addEventListener('visibilitychange', vis);
			const bye = () => post({ t: 'bye' });
			addEventListener('pagehide', bye);
			wakeCursor();
			const unlock = keepAwake();
			return () => {
				bye();
				removeEventListener('pagehide', bye);
				document.removeEventListener('visibilitychange', vis);
				clearInterval(ping);
				clearInterval(tick);
				if (cursorTimer) clearTimeout(cursorTimer);
				unlock();
				channel?.close();
			};
		}
		// Sygnał życia dla ekranu widzów: bez niego ekran po kilku sekundach pokazuje napis „Okno prowadzącego
		// nie odpowiada”. Takt z Web Workera – Chrome spowalnia zwykłe setInterval w karcie w tle (#180).
		const opTimers = workerTimers();
		const sendOp = () => {
			post({ t: 'op' });
			opTimers.set(sendOp, 2000);
		};
		sendOp();
		// Karta prowadzącego wraca na wierzch (mogła być zamrożona) – ekran widzów od razu dostaje sygnał i stan.
		const opVis = () => {
			if (document.hidden) return;
			post({ t: 'op' });
			broadcast();
		};
		document.addEventListener('visibilitychange', opVis);
		const opBye = () => post({ t: 'op-bye' });
		addEventListener('pagehide', opBye);
		const stopOperator = startOperator(tick);
		return () => {
			opTimers.dispose();
			document.removeEventListener('visibilitychange', opVis);
			removeEventListener('pagehide', opBye);
			opBye();
			stopOperator();
		};
	});

	function startOperator(tick: ReturnType<typeof setInterval>) {
		socket = gameSocket({ role: 'host', pin, token: hostToken });
		socket.on('state', onState);
		socket.on('answers', (a: { count: number; total: number }) => (answered = a));
		socket.on('connect_error', (e) => {
			if (e.message === 'unauthorized') onClosed();
			else error = PH.noConnection;
		});
		socket.on('connect', () => (error = ''));
		const unlock = keepAwake();
		return () => {
			clearInterval(tick);
			unlock();
			stopAudio();
			stopViz();
			viz.close();
			music.stop();
			stopPodium?.();
			socket?.disconnect();
			channel?.close();
		};
	}

	async function cmd(name: string, arg?: Record<string, unknown>) {
		const r = await ask<{ ok?: boolean; error?: string }>(socket!, name, arg ?? {});
		if (r.error === 'no-players') error = L.waitingForPlayers;
		else if (r.error && r.error !== 'invalid-state') error = r.error;
		else error = '';
	}

	function next() {
		if (!hs) return;
		if (hs.state === 'question' && q?.type !== 'slide') return cmd('host:skip');
		if (hs.state === 'ended') return;
		cmd('host:next');
	}

	async function closeGame() {
		if (!(await askDialog({ message: PH.closeConfirm, confirmLabel: PH.closeGameBtn, cancelLabel: PD.common.cancel, danger: true }))) return;
		await cmd('host:close');
		post({ t: 'closed' });
		onClosed();
	}

	function soundTest() {
		try {
			// Ten sam kontekst co analizator słupków – „Test dźwięku” odblokowuje go na iPadzie.
			const ctx = viz.context();
			if (!ctx) return;
			void viz.resume();
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.frequency.value = 660;
			g.gain.setValueAtTime(0.2, ctx.currentTime);
			g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
			o.connect(g).connect(ctx.destination);
			o.start();
			o.stop(ctx.currentTime + 0.8);
		} catch {
			/* brak Web Audio */
		}
	}

	// Przycisk „Pełny ekran” tylko tam, gdzie przeglądarka na to pozwala (nie ma go np. na iPhonie).
	let fsAvailable = $state(false);
	const fullscreen = () => toggleFullscreen();

	function onKey(e: KeyboardEvent) {
		gesture();
		if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
		// Otwarte okno z pytaniem (np. „Usunąć gracza?”): skróty gry nie działają – Spacja ma kliknąć
		// zaznaczony przycisk okna, a nie przejść do następnego pytania (review Codexa).
		if (dialogState.current || (e.target as HTMLElement)?.closest?.('dialog')) return;
		// Przewodnik w poczekalni: Spacja i strzałki obsługują dymek, a nie start gry (review Codexa).
		if (tourRunning()) return;
		if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'PageDown') {
			e.preventDefault();
			// Pilot/klawiatura działa też, gdy aktywne jest okno widzów – polecenie idzie do prowadzącego.
			if (isScreen) post({ t: 'next' });
			else next();
		} else if (e.key === 'f' || e.key === 'F') fullscreen();
		else if (e.key === 'r' || e.key === 'R') {
			if (isScreen) post({ t: 'replay' });
			else if (q?.audio) playClip();
		}
	}

	const isCorrect = (i: number) => {
		const c = hs?.solution?.correct;
		return Array.isArray(c) ? c.includes(i) : false;
	};
	const pinFmt = (p: string) => `${p.slice(0, 3)} ${p.slice(3)}`;
	const pct = (c: number) => {
		const total = (hs?.distribution?.counts ?? []).reduce((a, b) => a + b, 0);
		return total ? Math.round((c / total) * 100) : 0;
	};
	const fmtNum = (n: number | undefined) => (n == null ? '' : n.toLocaleString(hs?.locale === 'en' ? 'en-GB' : hs?.locale === 'uk' ? 'uk-UA' : 'pl-PL', { maximumFractionDigits: 2 }));
	const maxCount = $derived(Math.max(1, ...(hs?.distribution?.counts ?? [1])));
	// Następny krok kończy grę: ujawnienie ostatniego pytania albo ostatni slajd (tablica po ostatnim pytaniu – stare gry).
	const nextEnds = $derived(!!hs && !!q && q.index + 1 >= q.total && (hs.state === 'reveal' || hs.state === 'leaderboard' || (hs.state === 'question' && q.type === 'slide')));
	const nextLabel = $derived(
		!hs ? '' : nextEnds ? L.showWinners : hs.state === 'lobby' ? L.start : hs.state === 'question' && q?.type === 'slide' ? L.next : hs.state === 'question' ? L.skip : L.next
	);
</script>

<!-- Nazwa drużyny, a pod nią członkowie (#137): bez kropki doklejonej do nazwy, lista w jednym wierszu z wielokropkiem. -->
{#snippet teamName(nick: string, members: string[] | undefined)}
	<span class="nm" class:team={!!members?.length}><span class="nm-main">{nick}</span>{#if members?.length}<span class="members"><Icon name="users" size="1em" /><span class="mem-list">{members.join(', ')}</span></span>{/if}</span>
{/snippet}

{#snippet toggle(key: LobbyToggle, label: string, hint?: string)}
	<label class="gs-row">
		<span class="gs-text"><b>{label}</b>{#if hint}<small>{hint}</small>{/if}</span>
		<input type="checkbox" class="gs-switch" data-setting={key} checked={!!hs?.settings[key]} onchange={(e) => setSetting(key, e.currentTarget.checked, e.currentTarget)} />
	</label>
{/snippet}

<svelte:window onkeydown={onKey} onpointerdown={gesture} />
{#if !isScreen && tours}
	<Tour bind:this={hostTour} id="host" autostart={false} lang={hs?.locale ?? page.data.lang} enabled={tours.enabled} seen={tours.seen}
		steps={HOST_TOUR.map((k) => ({ selector: `[data-tour="${k}"]`, ...PD.tour.host[k] }))} />
{/if}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="game host"
	class:screen={isScreen}
	class:nocursor={isScreen && cursorHidden}
	data-style={style}
	style={themeVars(theme)}
	onmousemove={isScreen ? wakeCursor : undefined}
	ondblclick={isScreen ? fullscreen : undefined}
>
	{#if theme?.decor === 'snow'}<Snow count={45} />{/if}
	{#if !hs || opGone}
		{#if isScreen}
			<div class="center screen-wait">
				<p class="big">{screenClosed ? PH.screenEnded : PH.screenWaiting}</p>
				<p>{PH.screenHint}</p>
			</div>
		{:else}
			<p class="center big">{PH.connecting}</p>
		{/if}
	{:else}
		<header class="bar" class:titled={!!barTitle}>
			<span class="brand">{#if logoFor(theme)}<img src={logoFor(theme)} alt="" />{/if}</span>
			{#if barTitle}<h1 class="bar-title">{barTitle}</h1>{/if}
			<span class="bar-end">
				{#if q && hs.state !== 'lobby' && q.type !== 'slide'}<span class="g-chip">{L.question} {q.index + 1} {L.of} {q.total}</span>{/if}
				<span class="g-chip pinchip" class:dim={hs.state === 'lobby' && hs.joinOpen === false}>PIN {pinFmt(hs.pin)}</span>
			</span>
		</header>

		<div class="main">
		<div class="view">
		{#key viewKey}
		<div class="stage" in:fly={{ y: 28, duration: 450 }}>

		{#if hs.state === 'lobby'}
			<section class="lobby">
				<div class="g-box join" class:closed={hs.joinOpen === false} data-tour="pin">
					<div>
						{#if hs.joinOpen === false}<p class="g-chip closed-badge" role="status"><Icon name="lock" /> {L.joinClosed}</p>
						{:else}<p class="lead">{L.joinAt} <strong>{joinHost}</strong> {L.andEnterPin}:</p>{/if}
						<p class="pin">{pinFmt(hs.pin)}</p>
					</div>
					<img class="qr" src={qr} alt={PH.qrAlt} />
				</div>
				<div class="count g-box">
					<span class="n">{hs.playerCount}</span>
					<span>{hs.settings.teamMode ? L.teams(hs.playerCount) : L.players(hs.playerCount)}</span>
				</div>
			</section>
			<ul class="players g-scroll" bind:this={playersEl} onscroll={onPlayersScroll}>
				{#each hs.players ?? [] as p (p.id)}
					<li class="g-chip player" class:off={!p.connected} in:scale={{ start: 0.6, duration: 300, easing: backOut }}>
						{#if p.avatar != null}<Avatar id={p.avatar} size="1.7em" animated />{/if}
						{@render teamName(p.nick, p.members)}
						{#if !isScreen}
						<button class="mini" onclick={() => openRename(p)} aria-label="{PH.renameTitle}: {p.nick}" title={PH.renameTitle}><Icon name="edit" /></button>
						<button class="mini" onclick={() => kickPlayer(p)} aria-label="{L.removePlayer}: {p.nick}" title={L.removePlayer}><Icon name="close" /></button>
						{/if}
					</li>
				{:else}
					<li class="waiting">{L.waitingForPlayers}</li>
				{/each}
			</ul>
		{:else if hs.state === 'intro' && q}
			<section class="intro">
				<PointsBadge multiplier={q.multiplier} double={L.doublePoints} none={L.noPoints} pop size="clamp(1.2rem, 3vw, 2.6rem)" />
				<div class="g-box promptbox" in:scale={{ start: 0.9, duration: 500, easing: backOut }}>
					<h1>{q.prompt}</h1>
					{#if q.promptTranslation}<p class="tr">{q.promptTranslation}</p>{/if}
				</div>
				<div class="cd-wrap" aria-live="polite">
					{#key introLeft}
						<div class="cd g-box" in:scale={{ start: 1.6, duration: 450, easing: backOut }}>{introLeft}</div>
					{/key}
				</div>
				{#if talking && q.slider}
					<p class="listen">{L.teamTalk}</p>
					<p class="listen big-range">{rangeWithUnit(fmtNum(q.slider.min), fmtNum(q.slider.max), q.slider.unit, q.slider.unitPosition)}</p>
				{:else if talking && (q.answers || q.items)}
					<p class="listen">{L.teamTalk}</p>
					<div class="answers talk">
						{#each q.answers ?? q.items?.map((x) => x.label) ?? [] as a, i}
							<div class="g-tile a{i % 4}" in:scale={{ start: 0.85, delay: 200 + i * 90, duration: 350, easing: backOut }}>
								{#if q.answerImages?.[i]}<img class="ans-img" src={q.answerImages[i]} alt={q.answerAlts?.[i] || a || String.fromCharCode(65 + i)} />{/if}
								{a}
							</div>
						{/each}
					</div>
				{:else}
					<p class="listen">{talking ? L.teamTalk : L.getReady}</p>
				{/if}
			</section>
		{:else if hs.state === 'question' && q?.type === 'slide'}
			<section class="slide">
				<h1 class="slide-title" in:fly={{ y: -20, duration: 500 }}>{q.prompt}</h1>
				{#if q.promptTranslation}<p class="tr">{q.promptTranslation}</p>{/if}
				{#if q.imageUrl}<img class="slide-img" src={q.imageUrl} alt="" in:scale={{ start: 0.92, delay: 150, duration: 500 }} />{/if}
				{#if q.text}<p class="slide-text g-box" in:fly={{ y: 20, delay: 250, duration: 500 }}>{q.text}</p>{/if}
			</section>
		{:else if (hs.state === 'question' || hs.state === 'reveal') && q}
			{@const verdict = hs.state === 'reveal' && hs.distribution && !hs.distribution.counts && !(q.type === 'slider' && hs.solution) ? hs.distribution : null}
			<section class="question">
				{#if hs.state === 'question'}<PointsBadge multiplier={q.multiplier} double={L.doublePoints} none={L.noPoints} size="clamp(1rem, 2vw, 1.8rem)" />{/if}
				<div class="g-box promptbox">
					<h1>{q.prompt}</h1>
					{#if q.promptTranslation}<p class="tr">{q.promptTranslation}</p>{/if}
				</div>
				<div class="mid">
					{#if hs.state === 'question'}
						<div class="timer g-box">{Math.ceil(left / 1000)}</div>
					{:else}<div class="timer-space"></div>{/if}
					<div class="media" class:done={hs.state === 'reveal'}>
						{#if q.imageUrl && q.imageReveal}
							<ImageReveal src={q.imageUrl} cols={q.imageReveal.cols} rows={q.imageReveal.rows} order={q.imageReveal.order} start={revealStart} duration={q.imageReveal.durationMs} done={hs.state === 'reveal'} />
						{:else if q.imageUrl}<img src={q.imageUrl} alt="" />{/if}
						{#if q.audio}
							<div class="eq" class:on={playing && !eqShown} class:live={!!eqShown} aria-hidden="true">
								{#each Array(EQ_BARS) as _, i}<span style:animation-delay="{(i % 7) * 0.09}s" style:height={eqShown ? `${8 + Math.round(eqShown[i] * 92)}%` : null}></span>{/each}
							</div>
							{#if hs.state !== 'reveal'}<p class="listen">{L.listen}</p>{/if}
							{#if !isScreen}<button class="g-btn ghost small" onclick={playClip}><Icon name="replay" /> {L.replay}</button>{/if}
						{/if}
						{#if hs.state === 'reveal' && hs.distribution?.counts}
							<div class="dist">
								{#each hs.distribution.counts as c, i}
									<div class="col">
										<span class="num">{c}{#if q.type === 'poll'}<small class="pct"> · {pct(c)}%</small>{/if}</span>
										<div class="barv a{q.type === 'truefalse' ? 1 - i : i}" class:dim={q.type !== 'poll' && hs.solution && !(q.type === 'truefalse' ? (i === 0) === hs.solution.correct : isCorrect(i))} style:height="{(c / maxCount) * 100}%"></div>
									</div>
								{/each}
							</div>
						{:else if hs.state === 'reveal' && q.type === 'slider' && hs.solution}
							<div class="slider-res" in:scale={{ start: 0.8, duration: 500, easing: backOut }}>
								<span class="label">{L.correctAnswer}</span>
								<span class="big-val g-box">{withUnit(fmtNum(hs.solution.value), q.slider?.unit, q.slider?.unitPosition)}</span>
								{#if hs.distribution?.average != null}<span>{L.average}: <b>{withUnit(fmtNum(hs.distribution.average), q.slider?.unit, q.slider?.unitPosition)}</b></span>{/if}
								<span>{L.closeEnough(hs.distribution?.correct ?? 0)}</span>
							</div>
						{:else if hs.state === 'question' && q.type === 'slider' && q.slider}
							<p class="listen big-range">{rangeWithUnit(fmtNum(q.slider.min), fmtNum(q.slider.max), q.slider.unit, q.slider.unitPosition)}</p>
						{/if}
					</div>
					<div class="count g-box" class:has-verdict={!!verdict}>
						<span class="n">{answered.count}</span><span>{L.answers(answered.count)}</span>
						{#if verdict}
							<p class="verdict"><span><b>{verdict.correct}</b> {L.correctCount}</span><span><b>{verdict.wrong}</b> {L.wrongCount}</span></p>
						{/if}
					</div>
				</div>
					{#if q.answers}
						<div class="answers" class:with-images={!!q.answerImages}>
							{#each q.answers as a, i}
								<div class="g-tile a{i}" class:dim={hs.state === 'reveal' && q.type !== 'poll' && !isCorrect(i)} in:scale={{ start: 0.85, delay: 120 + i * 90, duration: 350, easing: backOut }}>
									{#if style === 'calm'}<span class="badge">{String.fromCharCode(65 + i)}</span>
									{:else}<Shape {i} size={40} color={shapeColor(style)} />{/if}
									{#if q.answerImages?.[i]}<img class="ans-img" src={q.answerImages[i]} alt={q.answerAlts?.[i] || a || String.fromCharCode(65 + i)} />{/if}
									{#if a}<span>{a}</span>{/if}
									{#if hs.state === 'reveal' && isCorrect(i)}<span class="tick"><Icon name="check" /></span>{/if}
								</div>
							{/each}
						</div>
					{:else if q.type === 'truefalse'}
						<div class="answers">
							<div class="g-tile a1" class:dim={hs.state === 'reveal' && hs.solution?.correct !== true} in:scale={{ start: 0.85, delay: 120, duration: 350, easing: backOut }}>{#if q.thumbs}<span class="thumb" aria-label={L.true}><Icon name="thumbUp" size="2.6em" /></span>{:else}<Shape i={1} size={40} color={shapeColor(style)} /><span>{L.true}</span>{/if}</div>
							<div class="g-tile a0" class:dim={hs.state === 'reveal' && hs.solution?.correct !== false} in:scale={{ start: 0.85, delay: 210, duration: 350, easing: backOut }}>{#if q.thumbs}<span class="thumb" aria-label={L.false}><Icon name="thumbDown" size="2.6em" /></span>{:else}<Shape i={0} size={40} color={shapeColor(style)} /><span>{L.false}</span>{/if}</div>
						</div>
					{:else if q.type === 'order' && q.items}
						<div class="answers list">
							{#if hs.state === 'reveal' && hs.solution?.order}
								<p class="label">{L.correctOrder}:</p>
								{#each hs.solution.order as id, i}<div class="g-tile a{i % 4}" in:fly={{ x: -30, delay: i * 120, duration: 350 }}><b>{i + 1}.</b> {q.items.find((x) => x.id === id)?.label}</div>{/each}
							{:else}
								{#each q.items as it, i}<div class="g-tile a{i % 4}" in:scale={{ start: 0.85, delay: 120 + i * 90, duration: 350, easing: backOut }}>{it.label}</div>{/each}
							{/if}
						</div>
					{:else if q.type === 'text' && hs.state === 'reveal' && hs.solution?.accepted}
						<!-- Każda akceptowana odpowiedź na osobnym kafelku (zamiast „A / B / C” łamanego w jednym, które nachodziło na dolną krawędź). -->
						<div class="answers list accepted" class:many={hs.solution.accepted.length > 4}><p class="label">{L.accepted}:</p>
							{#each hs.solution.accepted as a, i (i)}<div class="g-tile a3" in:scale={{ start: 0.85, delay: i * 70, duration: 350, easing: backOut }}>{a}</div>{/each}
						</div>
					{/if}
					<!-- Wyjaśnienie poprawnej odpowiedzi (#126): tylko w fazie reveal, czytelne z daleka. Bez niego ekran jak dawniej. -->
					{#if hs.state === 'reveal' && hs.solution?.explanation}
						<div class="g-box explanation" in:fly={{ y: 20, delay: 300, duration: 400 }}>
							<p>{hs.solution.explanation}</p>
							{#if hs.solution.explanationTranslation}<p class="tr">{hs.solution.explanationTranslation}</p>{/if}
						</div>
					{/if}
			</section>
		{:else if hs.state === 'leaderboard' || hs.state === 'ended'}
			<!-- „Tylko podium” (ustawienie quizu): bez listy 4–10, podium większe i wyśrodkowane w pionie. -->
			<section class="board" class:ended={hs.state === 'ended'} class:only={hs.state === 'ended' && hs.settings?.podiumPlaces === 3} bind:this={boardEl}>
				{#if !barTitle}<h1>{hs.state === 'ended' ? L.podium : L.leaderboard}</h1>{/if}
				{#if hs.state === 'ended' && hs.ranking?.length}
					<div class="podium" bind:this={podiumEl} style:--pk={pk}>
						{#each [1, 0, 2] as idx}
							{#if hs.ranking[idx]}
								<div class="step s{idx + 1}" in:fly|global={{ y: 260, delay: podiumAt(idx), duration: 800, easing: backOut }}>
									<!-- Medal „zawieszony” pod awatarem, na tle gry – na stopniu w kolorze medalu ginął (#197).
									     Zwycięzca podskakuje, gdy wskakuje jego medal, potem buja się mocniej niż pozostali. -->
									<div class="pod-top" class:win={idx === 0} style:--medal-at={`${podiumAt(idx) + 700 + PODIUM_COUNT}ms`}>
										{#if hs.ranking[idx].avatar != null}<span class="pod-av"><Avatar id={hs.ranking[idx].avatar ?? 0} size="100%" animated /></span>{/if}
										<span class="medal-slot" class:solo={hs.ranking[idx].avatar == null} style:--ms={`min(calc(${idx === 0 ? 8 : idx === 1 ? 6.2 : 5.4}vh * var(--pk, 1) * var(--big, 1)), calc(${idx === 0 ? 2.6 : idx === 1 ? 2.1 : 1.9}em * var(--big, 1)))`}>
											<span class="medal-in" in:scale|global={{ start: 0.2, delay: podiumAt(idx) + 700 + PODIUM_COUNT, duration: 500, easing: backOut }}>
												<Medal place={idx + 1} size="100%" />
											</span>
										</span>
									</div>
									<!-- Słowa w osobnych elementach: nick łamie się tylko między słowami, a zbyt długie słowo zmniejsza czcionkę (#208). -->
									<span class="who" use:fitNick>{#each hs.ranking[idx].nick.split(' ') as w, wi}{#if wi > 0}{' '}{/if}<span class="w">{w}</span>{/each}</span>
									{#if hs.ranking[idx].members?.length}<span class="members">{hs.ranking[idx].members?.join(', ')}</span>{/if}
									<!-- Punkty „nabijają się” od zera po wjeździe stopnia. -->
									<div class="g-box block">
										<span class="pts"><CountUp to={hs.ranking[idx].score} delay={podiumAt(idx) + 700} duration={PODIUM_COUNT} /></span>
									</div>
								</div>
							{:else}
								<div class="step"></div>
							{/if}
						{/each}
					</div>
					<Confetti delay={podiumAt(0) + 150} />
				{/if}
				{#if hs.state === 'leaderboard'}
				<div class="board-row" class:many={boardRows.length > 5}>
					<ol class="rank lb" class:many={boardRows.length > 5} class:teams={boardRows.some((r) => r.members?.length)} style:--n={boardRows.length}>
						{#each boardRows as r, i (r.id)}
							{@const place = boardBefore ? (r.prevRank ?? null) : r.rank}
							{@const up = !boardBefore && r.prevRank != null && r.prevRank > r.rank}
							<li class="g-box" class:top={!boardBefore && r.rank <= 3} class:up animate:flip={{ duration: BOARD_MOVE }} in:fly|global={{ y: 40, delay: 100 + i * 90, duration: 400 }}>
								<span class="slot">{#if place != null && place <= 3 && !boardBefore}<Medal place={place} />{:else}<span class="pos">{place != null ? `${place}.` : '–'}</span>{/if}</span>
								{#if anyAvatar}<span class="av">{#if r.avatar != null}<Avatar id={r.avatar} size="1.6em" />{/if}</span>{/if}
								{@render teamName(r.nick, r.members)}
								{#if up}<span class="moved" in:scale|global={{ duration: 300 }}><Icon name="up" size="1em" weight={3} />{(r.prevRank ?? 0) - r.rank}</span>{/if}
								<span class="sc">{#if boardBefore}{r.prevScore ?? 0}{:else}<CountUp from={r.prevScore ?? 0} to={r.score} />{/if}</span>
							</li>
						{/each}
					</ol>
					<!-- Między pytaniami: kod do powrotu dla tych, którzy wypadli z gry (np. „wstecz” na telefonie). -->
					<div class="rejoin g-box" in:fly={{ y: 20, delay: 500, duration: 400 }}>
						<img class="qr-sm" src={qr} alt={PH.qrAlt} />
						<p class="lead">{L.joinAt} <strong>{joinHost}</strong><br />PIN <strong>{pinFmt(hs.pin)}</strong></p>
						<p class="hint">{L.rejoinHint}</p>
						{#if disconnected > 0}<p class="g-chip">{L.disconnected(disconnected)}</p>{/if}
					</div>
				</div>
				{:else}
					{@const rest = hs.settings?.podiumPlaces === 3 ? [] : (hs.ranking?.slice(3) ?? [])}
					{@const sm = hs.summary}
					{@const sumDelay = podiumAt(0) + 700 + PODIUM_COUNT + 600}
					<!-- Miejsca 4–10 wierszami (4 | 5, 6 | 7…); przy nieparzystej liczbie ostatnie miejsce wyśrodkowane pod siatką,
					     w szerokości kolumny – bez pustej komórki (#197). Do 3 miejsc jedna kolumna. -->
					{#if rest.length}
					<ol class="rank rest" class:teams={rest.some((r) => r.members?.length)} class:fill-end={!sm || sumHidden} class:single={rest.length <= 3}>
						{#each rest as r, i (r.id)}
							<li class="g-box" in:fly|global={{ x: -50, delay: restAt(i), duration: 400 }}>
								<span class="pos">{r.rank}.</span>
								{#if r.avatar != null}<Avatar id={r.avatar} size="1.6em" />{/if}
								{@render teamName(r.nick, r.members)}<span class="sc">{r.score}</span>
							</li>
						{/each}
					</ol>
					{/if}
					{#if sm}
						<!-- Podsumowanie gry pod listą – wypełnia dół ekranu czymś ciekawym dla sali. -->
						<div class="summary g-box fill-end" class:gone={sumHidden} in:fly|global={{ y: 30, delay: sumDelay, duration: 500 }}>
							<span>{L.sumPlayers(sm.players)}</span>
							<span>{L.sumQuestions(sm.questions)}</span>
							{#if sm.correctPct != null}<span>{L.sumCorrect(sm.correctPct)}</span>{/if}
							{#if sm.hardest}<span>{L.sumHardest(sm.hardest.n, sm.hardest.pct)}</span>{/if}
						</div>
					{/if}
				{/if}
			</section>
		{/if}

		</div>
		{/key}
		</div>
		{#if !isScreen && hs.state !== 'lobby' && hs.standings && (screenOn || showPlayers)}
			<aside class="side g-box" aria-label={PH.liveRanking} transition:fly={{ x: 60, duration: 300 }}>
				<h2>{PH.liveRanking}</h2>
				<ol class="g-scroll">
					{#each hs.standings as r (r.id)}
						<li class:off={!r.connected}>
							<span class="pos">{r.rank}.</span>{#if r.avatar != null}<Avatar id={r.avatar} size="1.3em" />{/if}<span class="nm">{r.nick}</span><span class="sc">{r.score}</span>
							<button class="mini" onclick={() => openRename(r)} aria-label="{PH.renameTitle}: {r.nick}" title={PH.renameTitle}><Icon name="edit" /></button>
							<button class="mini" onclick={() => kickPlayer(r)} aria-label="{L.removePlayer}: {r.nick}" title={L.removePlayer}><Icon name="close" /></button>
						</li>
					{/each}
				</ol>
			</aside>
		{/if}
		</div>

		<!-- Ekran widzów bez sygnału od prowadzącego (np. karta w tle): ostatni obraz gry zostaje, w rogu mały napis (#180). -->
		{#if opLost}
			<p class="screen-hint op-lost" role="status" data-op-lost><Icon name="alertCircle" /> {L.hostLost}</p>
		{/if}
		<!-- Ostrzeżenie trzyma się mimo braku sygnałów: schowane okno może przestać je wysyłać (review Codexa). -->
		{#if !isScreen && (screenHidden || (screenOn && hs.state === 'lobby'))}
			<p class="screen-hint" class:warn={screenHidden} role={screenHidden ? 'alert' : 'note'}><Icon name="screen" /> {screenHidden ? PH.screenHidden : PH.screenDragHint}</p>
		{/if}
		{#if !isScreen}
		<footer class="controls">
			{#if error}<span class="err" role="alert">{error}</span>{/if}
			{#if screenOn}<span class="g-chip screen-on"><Icon name="screen" /> {PH.screenConnected}</span>{/if}
			<!-- Narzędzia (mniejsze, bez cienia) z lewej; „Zakończ grę” i główny „Dalej” z prawej, z odstępem,
			     żeby w trakcie gry nie kliknąć końca zamiast następnego pytania. -->
			{#if hs.state !== 'lobby' && !screenOn}
				<button class="g-btn ghost tool" onclick={() => (showPlayers = !showPlayers)} aria-pressed={showPlayers}>{showPlayers ? PH.hidePlayers : PH.showPlayers}</button>
			{/if}
			{#if !screenOn}<button class="g-btn ghost tool" onclick={openScreen} data-tour="screen"><Icon name="screen" /> {PH.openScreen}</button>{/if}
			{#if hs.state === 'lobby'}<button class="g-btn ghost tool" onclick={soundTest}><Icon name="sound" /> {L.soundTest}</button>{/if}
			{#if hs.state === 'lobby'}<button class="g-btn ghost tool" onclick={() => (settingsOpen = true)} aria-haspopup="dialog" data-tour="settings"><Icon name="settings" /> {PH.settingsBtn}</button>{/if}
			{#if hs.state !== 'ended' && hs.joinOpen !== undefined}
				<button class="g-btn ghost tool lock" class:join-closed={!hs.joinOpen} onclick={toggleJoin} aria-pressed={!hs.joinOpen} data-join-lock
					aria-label={hs.joinOpen ? PH.lockJoin : PH.unlockJoin} title={hs.joinOpen ? PH.lockJoin : PH.unlockJoin}>
					<Icon name={hs.joinOpen ? 'lock' : 'unlock'} /> <span class="lbl">{hs.joinOpen ? PH.lockJoin : PH.unlockJoin}</span>
				</button>
			{/if}
			{#if hs.settings.music && hs.settings.music !== 'none'}
				<button class="g-btn ghost tool" onclick={toggleMusic} aria-pressed={!musicOff}><Icon name="music" /> {musicOff ? PH.musicOn : PH.musicOff}</button>
			{/if}
			{#if fsAvailable}<button class="g-btn ghost tool" onclick={fullscreen} title="F"><Icon name="fullscreen" /> {L.fullscreen}</button>{/if}
			<!-- „Więcej”: zgłoszenie problemu w nowej karcie z PIN-em i quizem – gra w tej karcie trwa dalej. -->
			<span class="more-menu">
				<RowMenu label={PH.more}>
					<a href="/panel/support/new?pin={encodeURIComponent(pin)}&quiz={encodeURIComponent(quizId)}" target="_blank" rel="noopener" data-report-problem><Icon name="alertCircle" size="1.1em" weight={2} />{PH.reportProblem}</a>
				</RowMenu>
			</span>
			<span class="spacer"></span>
			{#if hs.state === 'ended'}
				<a class="g-btn ghost tool" href="/panel/quizzes/{quizId}/reports" target="_blank" rel="noopener">{PH.report}</a>
				<button class="g-btn primary" onclick={closeGame}>{L.endGame}</button>
			{:else}
				<button class="g-btn ghost tool end" onclick={endGame}>{L.endGame}</button>
				<button class="g-btn primary" onclick={next} title="Spacja">{nextLabel} <Icon name="next" /></button>
			{/if}
		</footer>
		<!-- Ustawienia tej gry: tylko okno prowadzącego (ekran widzów nie renderuje tej części) i tylko w poczekalni. -->
		<dialog class="gsettings" bind:this={settingsDlg} onclose={() => (settingsOpen = false)} aria-labelledby="gs-title">
			{#if settingsOpen && hs.state === 'lobby'}
				<div class="gs-head">
					<h2 id="gs-title"><Icon name="settings" /> {PH.settingsTitle}</h2>
					<button class="mini" onclick={() => (settingsOpen = false)} aria-label={PH.settingsDone} title={PH.settingsDone}><Icon name="close" /></button>
				</div>
				<p class="gs-note">{PH.settingsNote}</p>
				<section>
					<h3>{PS.players}</h3>
					<label class="gs-row" class:locked={teamLocked}>
						<span class="gs-text"><b>{PS.team}</b><small>{teamLocked ? PH.teamLocked : PS.teamHint}</small></span>
						<input type="checkbox" class="gs-switch" data-setting="teamMode" checked={!!hs.settings.teamMode} disabled={teamLocked} onchange={(e) => setSetting('teamMode', e.currentTarget.checked, e.currentTarget)} />
					</label>
					{#if hs.settings.teamMode}
						<div class="gs-row sub">
							<label class="gs-text" for="gs-talk"><b>{PE.teamTalk}</b><small>{PS.teamTalkHint}</small></label>
							<select id="gs-talk" data-setting="teamTalk" value={hs.settings.teamTalk ?? 10} onchange={(e) => setSetting('teamTalk', Number(e.currentTarget.value), e.currentTarget)}>
								<option value={0}>{PE.countdownOff}</option>
								{#each [5, 10, 15, 20] as n}<option value={n}>{PE.countdownSec(n)}</option>{/each}
							</select>
						</div>
					{/if}
					{@render toggle('lateJoin', PS.lateJoin, PS.lateJoinHint)}
					{@render toggle('phoneAnswerText', PS.phoneText, PS.phoneTextHint)}
					{@render toggle('playerLanguage', PS.playerLang, PS.playerLangHint)}
				</section>
				<section>
					<h3>{PS.flow}</h3>
					{@render toggle('shuffleQuestions', PS.shuffleQ, PS.shuffleQHint)}
					{@render toggle('shuffleAnswers', PS.shuffleA, PS.shuffleAHint)}
					{@render toggle('streakBonus', PS.streak, PS.streakHint)}
					<div class="gs-row">
						<label class="gs-text" for="gs-podium"><b>{PE.podiumPlaces}</b><small>{PS.podiumPlacesHint}</small></label>
						<select id="gs-podium" class="wide" data-setting="podiumPlaces" value={hs.settings.podiumPlaces === 3 ? 3 : 10} onchange={(e) => setSetting('podiumPlaces', Number(e.currentTarget.value), e.currentTarget)}>
							{#each [10, 3] as const as o}<option value={o}>{PE.podiumPlacesOpts[o]}</option>{/each}
						</select>
					</div>
				</section>
				{#if hasMusic}
					<section>
						<h3>{PE.music}: {PS.musicWhen}</h3>
						{@render toggle('musicLobby', PE.musicLobby)}
						{@render toggle('musicQuestions', PE.musicQuestions)}
					</section>
				{/if}
				<div class="gs-foot"><button class="g-btn primary" onclick={() => (settingsOpen = false)}>{PH.settingsDone}</button></div>
			{/if}
		</dialog>
		<!-- Zmiana nazwy gracza / drużyny: tylko okno prowadzącego, w poczekalni i w trakcie gry. -->
		<dialog class="gsettings rename" bind:this={renameDlg} onclose={() => (renaming = null)} aria-labelledby="rn-title">
			{#if renaming}
				<form onsubmit={saveRename}>
					<div class="gs-head">
						<h2 id="rn-title"><Icon name="edit" /> {PH.renameTitle}</h2>
						<button type="button" class="mini" onclick={() => (renaming = null)} aria-label={PD.common.cancel} title={PD.common.cancel}><Icon name="close" /></button>
					</div>
					<p class="gs-note">{PH.renameNote}</p>
					<label class="rn-field"><b>{hs.settings.teamMode ? PH.renameTeam : PH.renameNick}</b>
						<!-- svelte-ignore a11y_autofocus -->
						<input name="nick" bind:value={renameNick} maxlength="20" autocomplete="off" autocapitalize="words" spellcheck="false" required autofocus />
					</label>
					{#if hs.settings.teamMode}
						<fieldset class="rn-field">
							<legend><b>{PH.renameMembers}</b></legend>
							{#each renameMembers as _, i (i)}
								<input name="member" bind:value={renameMembers[i]} maxlength="20" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="{PH.renameMembers} {i + 1}"
									oninput={() => { if (i === renameMembers.length - 1 && renameMembers[i].trim() && renameMembers.length < MAX_MEMBERS) renameMembers = [...renameMembers, '']; }} />
							{/each}
						</fieldset>
					{/if}
					{#if renameError}<p class="rn-err" role="alert">{renameError}</p>{/if}
					<div class="gs-foot rn-foot">
						<button type="button" class="g-btn ghost tool" onclick={randomRename} disabled={renameBusy}><Icon name="dice" /> {PH.renameRandom}</button>
						<span class="spacer"></span>
						<button type="button" class="g-btn ghost tool" onclick={() => (renaming = null)}>{PD.common.cancel}</button>
						<button class="g-btn primary" disabled={renameBusy || renameNick.trim().length < 2}>{PH.renameSave}</button>
					</div>
				</form>
			{/if}
		</dialog>
		{/if}
	{/if}
</div>

<style>
	:global(body) { margin: 0; }
	.host { height: 100vh; height: 100dvh; min-height: 0; overflow: hidden; display: flex; flex-direction: column; padding: max(2vh, env(safe-area-inset-top)) max(3vw, env(safe-area-inset-right)) max(2vh, env(safe-area-inset-bottom)) max(3vw, env(safe-area-inset-left)); gap: 2vh; font-size: clamp(14px, 1.4vw, 28px); }
	/* Treść zawsze mieści się w oknie – przyciski prowadzącego nie wyjeżdżają poza ekran. */
	.main { flex: 1; min-height: 0; display: flex; gap: 2vw; }
	.view { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 2vh; }
	.side { width: clamp(14em, 22vw, 22em); display: flex; flex-direction: column; min-height: 0; padding: 1em; font-size: 0.85em; }
	.side h2 { margin: 0 0 0.5em; font-size: 1.2em; }
	.side ol { list-style: none; margin: 0; padding: 0; overflow: auto; display: flex; flex-direction: column; gap: 0.3em; }
	.side li { display: flex; gap: 0.5em; font-weight: 700; }
	.side li.off { opacity: 0.5; }
	.side .sc { font-variant-numeric: tabular-nums; }
	.screen.nocursor, .screen.nocursor * { cursor: none; }
	/* Ekran widzów (projektor, TV): obszar bezpieczeństwa wokół całej treści – PIN, tytuły, tablica, podium i pasek
	   podsumowania nie dochodzą do krawędzi obrazu (projektor potrafi ją uciąć albo zniekształcić). Nie mniej niż
	   wcięcie systemowe (safe-area). Okno prowadzącego bez zmian. */
	.host.screen { padding: max(4.5vh, env(safe-area-inset-top)) max(4vw, env(safe-area-inset-right)) max(4.5vh, env(safe-area-inset-bottom)) max(4vw, env(safe-area-inset-left)); }
	/* Dolny margines tablicy (#189) daje już padding ekranu widzów. */
	.screen .board-row { margin-bottom: 0; }
	.screen-wait { text-align: center; padding: 2em; }
	.screen-hint { margin: 0; display: flex; align-items: center; gap: 0.5em; padding: 0.5em 0.8em; border-radius: 10px; background: rgba(255, 255, 255, 0.92); color: #1d1236; font-size: max(14px, 0.75em); font-weight: 600; line-height: 1.35; }
	.screen-hint :global(.icon) { flex: none; }
	.screen-hint.op-lost { position: fixed; right: max(4vw, env(safe-area-inset-right)); bottom: max(4.5vh, env(safe-area-inset-bottom)); z-index: 5; max-width: 40vw; font-size: max(14px, 0.6em); opacity: 0.85; }
	.screen-hint.warn { background: #fff4d6; color: #5c3b00; border: 2px solid #e0a800; }
	.screen-on { font-size: 0.8em; display: inline-flex; align-items: center; gap: 0.4em; }
	.tick { display: inline-flex; }
	.answers.with-images .g-tile { min-height: 0; padding: 0.6vh 1.2vw; }
	.ans-img { height: 13vh; max-width: 40%; object-fit: contain; background: #fff; border-radius: 0.3em; }
	.pod-top { display: flex; flex-direction: column; align-items: center; }
	.pod-av { display: block; width: calc(4.2em * var(--big, 1)); height: calc(4.2em * var(--big, 1)); }
	/* Medal zachodzi lekko na dół awatara („na szyi”), na tle gry – widoczny w każdym motywie. Rozmiar z wysokości ekranu,
	   ale nie większy niż ok. 60% awatara – na ekranie pionowym (iPad) medal nie przerasta zwierzątka. */
	.pod-av + .medal-slot { margin-top: calc(var(--ms) * -0.32); position: relative; }
	/* Zwycięzca: 3 podskoki, gdy wskakuje jego medal, potem mocniejsze bujanie. Bez ruchu przy „ogranicz ruch”. */
	.pod-top.win .pod-av { animation: pod-hop 0.9s ease-out var(--medal-at, 0ms) 1 both, pod-sway 2s ease-in-out calc(var(--medal-at, 0ms) + 900ms) infinite; transform-origin: 50% 90%; }
	@keyframes pod-hop { 0%, 100% { transform: translateY(0); } 15% { transform: translateY(-22%); } 33% { transform: translateY(0); } 48% { transform: translateY(-14%); } 64% { transform: translateY(0); } 78% { transform: translateY(-6%); } }
	@keyframes pod-sway { 0%, 100% { transform: rotate(-6deg) translateY(0); } 50% { transform: rotate(6deg) translateY(-4%); } }
	@media (prefers-reduced-motion: reduce) { .pod-top.win .pod-av { animation: none; } }
	.player { display: inline-flex; align-items: center; gap: 0.4em; }
	.members { font-weight: 600; font-size: 0.8em; }
	/* Przygaszony, ale pełny kolor (nie opacity) – na białym boksie kontrast ok. 8:1. */
	.g-box .members, .g-chip .members { color: color-mix(in srgb, currentColor 75%, var(--surface)); }
	/* Wiersz drużyny (#137): nazwa, pod nią członkowie z ikoną; lista przycinana wielokropkiem. */
	.nm { min-width: 0; }
	.nm.team { display: flex; flex-direction: column; line-height: 1.15; }
	/* Przycinanie tylko w wierszu drużyny (blok w kolumnie flex). Zwykły nick zawija się jak dawniej – inaczej
	   na wąskim ekranie wychodziłby na wynik (review Codexa). */
	.nm.team .nm-main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.nm .members { display: flex; align-items: center; gap: 0.35em; min-width: 0; font-size: 0.78em; font-weight: 700; margin-top: 0.1em; }
	.mem-list { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.nm .members :global(.icon) { flex: none; }
	/* Tablica i podium (#177): większa linia członków – z daleka czytelna. */
	.lb .nm .members, .rank.rest .nm .members { font-size: 0.85em; }
	/* Ikonka równo z tekstem (#177): pudełko tekstu przycięte do wielkich liter i linii pisma, więc środek ikonki
	   trafia w środek liter, a nie w środek linii z miejscem na ogonki. Równy odstęp nad i pod literami (padding) –
	   ogonki i kreski nad wielkimi literami nie są obcinane przez overflow. Bez obsługi (Firefox) – wygląd jak dawniej. */
	@supports (text-box: trim-both cap alphabetic) {
		.nm-main, .mem-list { text-box: trim-both cap alphabetic; padding-block: 0.24em; }
		.nm .members { line-height: 1; margin-top: 0; }
	}
	.player .nm { max-width: 22em; }
	.game[data-style='vivid'] .g-chip .members { color: inherit; }
	.answers.talk { width: 100%; }
	.answers.talk .g-tile { min-height: 7vh; font-size: 1.2em; }
	.slide { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3vh; text-align: center; }
	.slide-title { margin: 0; font-size: 3.2em; line-height: 1.1; }
	.slide-img { max-height: 45vh; max-width: 80%; object-fit: contain; }
	.slide-text { margin: 0; padding: 1em 1.5em; font-size: 1.5em; max-width: 70%; white-space: pre-line; }
	.slider-res { display: flex; flex-direction: column; align-items: center; gap: 1vh; font-size: 1.2em; }
	.big-val { font-size: 2.6em; font-weight: 900; padding: 0.2em 0.8em; }
	.big-range { font-size: 2em; }
	.pct { font-size: 0.7em; opacity: 0.8; }
	.thumb { display: flex; justify-content: center; flex: 1; }
	.center { margin: auto; }
	.big { font-size: 2em; font-weight: 900; }
	.bar { display: flex; align-items: center; justify-content: space-between; gap: 1em; }
	.brand { font-weight: 900; letter-spacing: 0.08em; text-transform: uppercase; }
	.brand img { max-height: 3em; display: block; }
	/* Licznik pytań i PIN – w zwykłym pasku jak dawniej osobne elementy paska. */
	.bar-end { display: contents; }
	/* Ekran widzów, Ranking i Zwycięzcy (#215): tytuł na środku rzędu z PIN-em, logo z lewej – lista dostaje miejsce
	   po osobnym rzędzie. Boczne kolumny nie są węższe niż ich treść, a tytuł dostaje resztę i najwyżej się zawija,
	   więc dłuższy tytuł nie nachodzi na PIN ani logo. Nad konfetti (canvas ma z-index 5). */
	.bar.titled { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, max-content) minmax(max-content, 1fr); position: relative; z-index: 6; }
	.bar.titled .bar-end { display: flex; align-items: center; justify-content: flex-end; gap: 1em; }
	.bar-title { margin: 0; min-width: 0; font-size: 2.5em; line-height: 1.1; text-align: center; text-wrap: balance; overflow-wrap: anywhere; }
	.pinchip { font-size: 1.1em; letter-spacing: 0.06em; }
	.lobby { display: flex; gap: 2vw; }
	.join { flex: 1; display: flex; align-items: center; gap: 2vw; padding: 2vh 2vw; }
	.lead { margin: 0; font-size: 1.2em; font-weight: 700; }
	.pin { margin: 0; font-size: 5.5em; font-weight: 900; letter-spacing: 0.08em; line-height: 1; font-variant-numeric: tabular-nums; }
	.qr { margin-left: auto; width: 11em; height: 11em; image-rendering: pixelated; background: #fff; padding: 0.3em; }
	.count { width: 9em; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 1em; }
	.count .n { font-size: 3.5em; font-weight: 900; line-height: 1; }
	/* Wynik pytania bez słupków (tekst, kolejność): przy liczniku, większy niż etykieta – czytelny z projektora. */
	.count.has-verdict { width: auto; min-width: 9em; flex-shrink: 0; }
	.verdict { margin: 0.6em 0 0; display: flex; flex-direction: column; align-items: center; gap: 0.2em; font-size: 1.4em; font-weight: 800; line-height: 1.15; white-space: nowrap; }
	.verdict b { font-size: 1.3em; font-weight: 900; font-variant-numeric: tabular-nums; }
	.players { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 0.6em; align-content: flex-start; flex: 1; overflow: auto; }
	.player { font-size: 1.15em; }
	.player.off { opacity: 0.5; }
	.mini { flex: none; box-sizing: border-box; min-width: 0; min-height: 0; aspect-ratio: 1; border: 0; background: rgba(0, 0, 0, 0.12); color: inherit; border-radius: 50%; width: 1.8em; height: 1.8em; padding: 0; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font: inherit; font-size: 0.8em; }
	.waiting { font-weight: 800; font-size: 1.3em; opacity: 0.8; }
	/* Panel „Ustawienia” w poczekalni (okno prowadzącego) – jasne tło niezależnie od motywu, przewijane na niskim tablecie. */
	.gsettings { width: min(36em, 92vw); max-height: 88dvh; box-sizing: border-box; overflow: auto; padding: 1em 1.2em; border: 0; border-radius: 14px; background: #fff; color: #1d1236; font-size: max(15px, 0.8em); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35); }
	.gsettings::backdrop { background: rgba(10, 5, 25, 0.55); }
	.gs-head { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; }
	.gs-head h2 { margin: 0; font-size: 1.25em; display: flex; align-items: center; gap: 0.4em; }
	.gs-note { margin: 0.4em 0 0.6em; font-size: 0.9em; opacity: 0.8; line-height: 1.35; }
	.gsettings section { border-top: 1px solid rgba(29, 18, 54, 0.12); padding: 0.5em 0; }
	.gsettings h3 { margin: 0.2em 0 0.3em; font-size: 0.95em; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.7; }
	.gs-row { display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: 0.45em 0; cursor: pointer; }
	.gs-row.sub { padding-left: 1em; cursor: default; }
	.gs-row.locked { cursor: not-allowed; }
	.gs-text { display: flex; flex-direction: column; gap: 0.15em; min-width: 0; flex: 1; }
	.gs-text small { font-size: 0.85em; opacity: 0.75; line-height: 1.3; }
	.gs-row.locked small { opacity: 1; color: #7a4b00; font-weight: 600; }
	.gs-switch { flex: none; width: 1.4em; height: 1.4em; margin: 0; accent-color: #5b2bd6; cursor: inherit; }
	/* width: auto – globalne „select { width: 100% }” ściskało opis czasu narady do jednego słowa w linii na telefonie. */
	.gsettings select { flex: none; width: auto; max-width: 7em; font: inherit; padding: 0.3em 0.5em; border-radius: 8px; border: 1px solid rgba(29, 18, 54, 0.3); background: #fff; color: inherit; }
	.gsettings select.wide { max-width: 12em; }
	.gs-foot { display: flex; justify-content: flex-end; padding-top: 0.6em; }
	.rn-foot { align-items: center; gap: 0.5em; flex-wrap: wrap; }
	.rn-foot .spacer { flex: 1; }
	.rn-field { display: flex; flex-direction: column; gap: 0.35em; margin: 0.5em 0; border: 0; padding: 0; min-width: 0; }
	.rn-field legend { padding: 0; margin-bottom: 0.35em; }
	.rn-field input { font: inherit; padding: 0.45em 0.6em; border-radius: 8px; border: 1px solid rgba(29, 18, 54, 0.3); background: #fff; color: inherit; min-height: 44px; box-sizing: border-box; width: 100%; }
	.rn-err { margin: 0.3em 0 0; color: #b3261e; font-weight: 700; }
	/* Dołączanie zamknięte (#187): plakietka zamiast zdania „Wejdź na … i wpisz PIN”, nad cyframi PIN-u. „.game .g-chip”
	   ma wyższą specyficzność niż reguły motywów z game.css (.game[data-style='vivid'] .g-chip itd.) – żaden styl
	   nie nadpisze czerwonego tła ani białego tekstu (kontrast ok. 6,5:1). PIN, QR i chip „PIN” w nagłówku przygaszone. */
	.game .g-chip.closed-badge { margin: 0 0 0.3em; max-width: 100%; box-sizing: border-box; background: #b3261e; color: #fff; border-color: #b3261e; font-size: 1.6em; font-weight: 800; line-height: 1.15; }
	.closed-badge :global(.icon) { flex: none; }
	.pin, .qr, .pinchip { transition: opacity 0.3s ease-out, filter 0.3s ease-out; }
	.join.closed .pin, .pinchip.dim { opacity: 0.35; }
	.join.closed .qr { opacity: 0.35; filter: blur(3px); }
	@media (prefers-reduced-motion: reduce) { .pin, .qr, .pinchip { transition: none; } }
	.g-btn.tool.join-closed { background: #b3261e; color: #fff; }
	/* „Więcej” (RowMenu) w pasku: kwadrat w stylu narzędzi gry, jak kłódka. */
	/* Wysokość liczona tak jak przyciski-narzędzia (.g-btn.tool): min. 52 px albo wiersz tekstu (1.2em) + padding
	   (2 × 0.7em) + ramka motywu, przy tej samej wielkości czcionki. Wcześniej „align-self: stretch” rozciągał przycisk
	   do wysokości całego rzędu, czyli do większego przycisku „Start”/„Dalej”. */
	.more-menu { display: contents; --more-h: max(52px, calc(2.6em + 2 * var(--bw))); }
	.more-menu :global(.trigger) { font-size: 0.75em; width: var(--more-h); min-height: var(--more-h); height: var(--more-h); flex: none; padding: 0; border: var(--bw) solid var(--line); border-radius: var(--radius); background: var(--surface); color: #111; box-shadow: none; align-self: center; }
	/* Kolor kropek jak tekst przycisków-narzędzi obok (g-btn.ghost) – „inherit” brał biały tekst paska i na jasnym tle
	   przycisk wyglądał na pusty. */
	:global(.game[data-style='vivid']) .more-menu :global(.trigger) { color: #2a1a5e; border-radius: 10px; }
	:global(.game[data-style='calm']) .more-menu :global(.trigger) { color: var(--text); border-color: var(--line); }
	.more-menu :global(.trigger.on), .more-menu :global(.trigger.on:hover:not(:disabled)) { background: var(--accent); border-color: var(--line); color: #111; }
	/* Pasek prowadzącego jest pełny – kłódka jako sama ikona (czerwona, gdy zamknięte); opis w title i dla czytnika
	   ekranu, a w poczekalni napis „Dołączanie zamknięte” przy PIN-ie. Na telefonie (pasek się zawija) – z napisem. */
	@media (min-width: 761px) {
		.controls .g-btn.tool.lock { padding-left: 0; padding-right: 0; aspect-ratio: 1; justify-content: center; }
		.controls .g-btn.tool.lock .lbl { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	}
	.side .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.stage { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 2vh; }
	.intro { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3vh; text-align: center; }
	.intro .promptbox { max-width: 90%; }
	.cd-wrap { height: 9em; display: grid; place-items: center; }
	.cd { width: 7em; height: 7em; border-radius: 50%; display: grid; place-items: center; font-size: 1.6em; font-weight: 900; background: var(--accent); }
	.cd { font-size: 3.2em; width: 2.6em; height: 2.6em; font-variant-numeric: tabular-nums; }
	.side li { align-items: center; }
	.side .mini { margin-left: 0.2em; }
	/* Tablet / dotyk: cele dotyku min. 44 × 44 px (WCAG 2.5.5) – „×”, losowanie nicku, pasek prowadzącego. */
	@media (pointer: coarse) {
		.mini { width: 44px; height: 44px; font-size: 1em; }
		.controls .g-btn.tool { min-height: 44px; min-width: 44px; font-size: 0.85em; }
		.more-menu { --more-h: max(44px, calc(2.6em + 2 * var(--bw))); }
		.more-menu :global(.trigger) { font-size: 0.85em; }
		.gs-row { min-height: 44px; }
		.gs-switch { width: 28px; height: 28px; }
		.gsettings select { min-height: 44px; }
	}
	.board-row { display: flex; gap: 2.5vw; align-items: flex-start; justify-content: center; width: 100%; min-height: 0; }
	/* Tablica wyników (#189): dół listy ok. 4,5vh od krawędzi ekranu (na 1080p ok. 49 px), nie mniej niż wcięcie
	   systemowe (safe-area). Margines dopełnia dolny padding .host do tej wartości – inne ekrany bez zmian. */
	.board-row { margin-bottom: calc(max(4.5vh, env(safe-area-inset-bottom, 0px)) - max(2vh, env(safe-area-inset-bottom, 0px))); }
	.board-row .rank { flex: 0 1 auto; }
	.rejoin { width: 15em; flex-shrink: 0; padding: 1em; display: flex; flex-direction: column; align-items: center; gap: 0.5em; text-align: center; font-size: 0.85em; }
	.rejoin p { margin: 0; }
	.rejoin .hint { font-weight: 700; }
	.qr-sm { width: 9em; height: 9em; image-rendering: pixelated; background: #fff; padding: 0.3em; }
	.barv { animation: grow 0.7s cubic-bezier(0.2, 0.8, 0.3, 1.2) both; transform-origin: bottom; }
	@keyframes grow { from { transform: scaleY(0); } }
	.question { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 2vh; }
	.promptbox { padding: 1.5vh 2vw; text-align: center; }
	.promptbox h1 { margin: 0; font-size: 2.3em; line-height: 1.1; }
	.tr { margin: 0.3em 0 0; font-size: 1.1em; opacity: 0.75; }
	.mid { flex: 1; display: flex; align-items: center; gap: 2vw; min-height: 0; }
	.timer { width: 4.5em; height: 4.5em; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.6em; font-weight: 900; background: var(--accent); flex-shrink: 0; }
	.timer-space { width: 7em; flex-shrink: 0; }
	.media { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1vh; min-height: 0; height: 100%; overflow: hidden; }
	.media.done .eq { height: 3em; }
	.media img { max-height: 34vh; max-width: 100%; object-fit: contain; }
	.listen { font-weight: 800; font-size: 1.2em; margin: 0; }
	.small { font-size: 0.8em; min-height: 40px; padding: 0.4em 1em; }
	.eq { display: flex; align-items: flex-end; gap: 0.35em; height: 6em; }
	.eq span { width: 0.6em; height: 20%; background: var(--accent); border: calc(var(--bw) / 2) solid var(--line); }
	.eq.on span { animation: eq 0.6s ease-in-out infinite alternate; }
	@keyframes eq { from { height: 15%; } to { height: 100%; } }
	/* Wysokości z analizatora (#156): krótkie przejście wygładza komunikaty na ekranie widzów (ok. 16/s). */
	.eq.live span { transition: height 0.07s linear; }
	.dist { display: flex; gap: 2vw; align-items: flex-end; flex: 1 1 26vh; min-height: 6vh; max-height: 26vh; }
	.col { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; width: 5vw; }
	.num { font-weight: 900; font-size: 1.4em; }
	.barv { width: 100%; min-height: 6px; border: var(--bw) solid var(--line); }
	.barv.a0 { background: var(--a0); } .barv.a1 { background: var(--a1); } .barv.a2 { background: var(--a2); } .barv.a3 { background: var(--a3); }
	.barv.dim { opacity: 0.3; }
	.answers { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5vh 1.2vw; }
	.answers .g-tile { min-height: 9vh; padding: 0 1.5vw; font-size: 1.5em; cursor: default; }
	.answers.list { grid-template-columns: 1fr 1fr; }
	.answers.accepted .g-tile { padding: 1vh 1.5vw 1.6vh; overflow-wrap: anywhere; }
	.answers.accepted.many { grid-template-columns: repeat(3, 1fr); }
	.answers.accepted.many .g-tile { font-size: 1.25em; min-height: 7vh; }
	.explanation { flex-shrink: 0; padding: 1.4vh 2vw; text-align: center; overflow-wrap: anywhere; }
	.explanation p { margin: 0; font-size: 1.5em; font-weight: 700; line-height: 1.25; }
	.explanation p.tr { margin-top: 0.4em; font-size: 1.15em; font-weight: 400; }
	.label { grid-column: 1 / -1; margin: 0; font-weight: 800; }
	.tick { margin-left: auto; font-size: 1.4em; }
	.board { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; align-items: center; gap: 2vh; }
	.board h1 { margin: 0; font-size: 2.5em; }
	/* Tytuł podium nad konfetti (canvas ma z-index 5), żeby zawsze był czytelny. */
	.board.ended > h1 { position: relative; z-index: 6; }
	.podium { display: flex; align-items: flex-end; gap: 2vw; }
	.step { display: flex; flex-direction: column; align-items: center; gap: 0.5em; }
	/* Nick na podium (#208): szerokość stopnia, łamanie tylko między słowami; zbyt długie słowo zmniejsza czcionkę (fitNick). */
	.who { display: block; width: 100%; font-weight: 900; font-size: min(1.3em, calc(2.1vw * var(--pk, 1))); text-align: center; text-wrap: balance; }
	.who .w { white-space: nowrap; }
	/* Ostatnia deska ratunku: słowo dłuższe niż stopień przy najmniejszej czcionce (np. 20 liter bez spacji). */
	.who.force-break { overflow-wrap: anywhere; } .who.force-break .w { white-space: normal; }
	/* Członkowie drużyny na podium (#190): maks. 2 linie z wielokropkiem, wyrównane długością. Długa lista nie podnosi
	   kolumny, więc fitPodium() nie zmniejsza przez nią podium i nie chowa podsumowania. */
	.step > .members {
		max-width: 100%; text-align: center; line-height: 1.25; text-wrap: balance; overflow-wrap: anywhere;
		display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
	}
	.block { width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 800; }
	.s1 .block { height: calc(21vh * var(--pk, 1) * var(--big, 1)); background: var(--accent); } .s2 .block { height: calc(15.5vh * var(--pk, 1) * var(--big, 1)); } .s3 .block { height: calc(11.5vh * var(--pk, 1) * var(--big, 1)); }
	/* Delikatne kolory stopni: srebrny i brązowy (złoty = kolor akcentu motywu). */
	.s2 .block { background: #e9edf2; } .s3 .block { background: #f3dcc6; }
	.block { gap: 0.15em; color: #111; } .block .pts { font-size: 1.6em; font-weight: 900; line-height: 1.1; font-variant-numeric: tabular-nums; }
	.medal-slot { width: var(--ms); height: var(--ms); display: grid; place-items: center; flex: none; } .medal-in { display: block; width: 100%; height: 100%; }
	.podium { font-size: calc(1em * var(--pk, 1)); }
	.step { width: calc(14vw * var(--pk, 1) * var(--big-w, 1)); }
	/* Podium: grupa (stopnie + lista + podsumowanie) wyśrodkowana w pionie pod tytułem. */
	.board.ended > .podium { margin-top: auto; }
	.board.ended > .fill-end { margin-bottom: auto; }
	/* „Tylko podium”: większe stopnie, awatary i punkty; podium na środku między tytułem a paskiem podsumowania. */
	.board.only { --big: 1.45; --big-w: 1.4; }
	.board.only > .podium { margin-block: auto; font-size: calc(1.3em * var(--pk, 1)); }
	.board.only .who { font-size: min(1.3em, calc(2.6vw * var(--pk, 1))); }
	.board.only > .summary { margin-bottom: 0; }
	.place { font-size: 3em; font-weight: 900; line-height: 1; }
	.rank { list-style: none; padding: 0; margin: 0; width: min(60vw, 900px); display: flex; flex-direction: column; gap: 1vh; }
	.rank li { display: flex; align-items: center; gap: 1em; padding: 0.6em 1em; font-weight: 800; font-size: 1.2em; }
	.nm { flex: 1; }
	/* Stała szerokość kolumny miejsca (medal / „10.”), żeby nicki zaczynały się w jednej linii. */
	.rank li > :first-child { flex: none; width: 2.6em; display: inline-flex; justify-content: center; }
	.rank .pos { text-align: right; justify-content: flex-end; font-variant-numeric: tabular-nums; }
	.rank .sc { font-variant-numeric: tabular-nums; min-width: 4ch; text-align: right; }
	.moved { display: inline-flex; align-items: center; gap: 0.2em; font-size: 0.75em; color: #1f8f3a; background: #e6f7ea; border-radius: 999px; padding: 0.1em 0.6em; white-space: nowrap; font-variant-numeric: tabular-nums; }
	/* Tablica między pytaniami (#171): jeden rozmiar czcionki wiersza, więc kolumny miejsca (medal / „10.”) i awatara
	   oraz odstęp mają tę samą szerokość we wszystkich wierszach – nazwy zaczynają się w jednej linii. W miejscach 1–3
	   większa jest tylko nazwa i punkty. */
	.lb li { position: relative; }
	.lb li > .slot { height: 1.6em; align-items: center; justify-content: flex-end; }
	.lb .av { flex: none; width: 1.6em; height: 1.6em; display: inline-flex; align-items: center; justify-content: center; }
	.lb .nm { display: flex; flex-direction: column; justify-content: center; line-height: 1.15; }
	.lb .nm-main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	/* Ta sama wysokość wiersza z członkami drużyny i bez nich (miejsce na dwie linie). Stała wysokość, nie minimalna:
	   w miejscach 1–3 nazwa jest większa i z odstępem nad i pod literami (text-box) potrafi przekroczyć 2,3em
	   o ułamek piksela – wtedy karty 1–3 byłyby wyższe od pozostałych (np. 46 px zamiast 45 px na telefonie). */
	.lb.teams .nm { min-height: 2.3em; height: 2.3em; }
	.lb .nm-main, .lb .sc { transition: font-size 0.4s; }
	.lb li.top .nm-main, .lb li.top .sc { font-size: 1.08em; }
	/* Awans: cienki zielony pasek przy lewej krawędzi, wewnątrz karty (nie zmienia jej rozmiaru ani cienia).
	   Kolor zmieszany z kolorem tekstu karty – kontrast min. 3:1 z tłem karty. Bez zaokrąglenia przy --radius: 0. */
	.lb li.up::before {
		content: ''; position: absolute; left: 0.3em; top: 22%; bottom: 22%; width: 0.25em;
		border-radius: min(var(--radius), 0.125em);
		background: color-mix(in srgb, #2fb457 70%, currentColor);
		transform-origin: center; animation: bar-in 0.3s cubic-bezier(0.215, 0.61, 0.355, 1) both;
	}
	@keyframes bar-in { from { transform: scaleY(0); opacity: 0; } }
	@media (prefers-reduced-motion: reduce) { .lb li.up::before { animation: none; } }
	/* Ranking między pytaniami: do 10 osób – niższe wiersze, żeby cała dziesiątka zmieściła się na ekranie. */
	.rank.many { gap: 0.7vh; }
	.rank.many li { font-size: 1em; padding: 0.35em 0.9em; }
	.lb.many li.top .nm-main, .lb.many li.top .sc { font-size: 1.12em; }
	/* Do 10 drużyn z członkami: każdy wiersz ma miejsce na dwie linie, więc wiersze są mniejsze (czcionka zależna też od
	   wysokości ekranu, mniejsze odstępy) – cała dziesiątka mieści się na ekranie 1920×1080 razem z nagłówkiem. */
	.lb.many.teams { gap: 0.5vh; }
	.lb.many.teams li { font-size: min(1em, 2.2vh); padding: 0.2em 0.9em; }
	/* Plakietki „↑” w jednej kolumnie (#177): kolumna wyniku ma tę samą szerokość we wszystkich wierszach – w miejscach
	   1–3 czcionka jest 1,12 raza większa, więc 5ch tam = 5,6ch w pozostałych. Plakietka ma minimalną szerokość. */
	.lb.many .sc { min-width: 5.6ch; }
	.lb.many li.top .sc { min-width: 5ch; }
	.lb.many .moved { box-sizing: border-box; min-width: 3.6em; justify-content: center; }
	/* Lista wypełnia wolną wysokość pod nagłówkiem (#177). Wysokość wiersza liczona z wysokości .board-row (cqh),
	   zaokrąglona w dół do pełnego piksela i nie większa niż ok. 11vh; czcionka, padding i odstęp też w pełnych
	   pikselach – każdy wiersz zaczyna się na pełnym pikselu, tekst i ikonki zaokrąglają się tak samo w każdym wierszu.
	   Wewnątrz listy 100cqh = wysokość listy, więc --rowh daje tam dokładnie wysokość wiersza. Starsze przeglądarki
	   (bez round()) i telefon (strona się przewija) – układ jak dawniej. */
	@supports (width: round(1.5px, 1px)) and (container-type: size) {
		@media (min-width: 761px) {
			.board-row.many { flex: 1; container-type: size; }
			.board-row.many .rank.lb {
				--g: max(2px, round(0.5vh, 1px));
				--rowh: calc((100cqh - (var(--n) - 1) * var(--g)) / var(--n));
				container-type: size; display: grid; grid-template-rows: repeat(var(--n), minmax(0, 1fr)); gap: var(--g);
				height: calc(var(--n) * min(round(down, 11vh, 1px), round(down, var(--rowh), 1px)) + (var(--n) - 1) * var(--g));
			}
			/* Czcionka ograniczona też szerokością listy (100cqw = szerokość listy): miejsce, awatar, plakietka, wynik
			   i odstępy zajmują ok. 16em, na nazwę zostaje min. ok. 10em. Bez tego na wysokim, wąskim ekranie (iPad pionowo)
			   czcionka z wysokości wiersza byłaby za duża i wynik wychodziłby poza kartę. */
			.board-row.many .lb.many li { --wf: round(down, calc(100cqw / 26), 1px); }
			/* Bez drużyn: najwyższy element wiersza to medal / awatar (1,6em) + padding 2 × 0,35em = 2,3em.
			   Od wysokości wiersza odejmujemy obramowanie i pasek 3D (--depth) – treść mieści się w jasnej części (#189). */
			.board-row.many .lb.many li { font-size: min(var(--wf), round(down, calc((var(--rowh) - 2 * var(--bw) - var(--depth)) / 2.3), 1px)); padding: round(0.35em, 1px) round(0.9em, 1px); }
			/* Drużyny: dwie linie (2,3em) + padding 2 × 0,18em ≈ 2,7em. */
			.board-row.many .lb.many.teams li { font-size: min(var(--wf), round(down, calc((var(--rowh) - 2 * var(--bw) - var(--depth)) / 2.7), 1px)); padding: round(0.18em, 1px) round(0.9em, 1px); }
		}
	}
	/* Podium: miejsca 4–10 w dwóch kolumnach (4–7 i 8–10) pod stopniami. */
	.podium { flex: none; }
	.rank.rest { flex: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-flow: row; column-gap: 1.5vw; row-gap: 0.8vh; width: min(84vw, 1300px); max-width: 100%; }
	/* Każde miejsce zajmuje 2 z 4 kolumn (= połowa siatki); ostatnie przy nieparzystej liczbie – kolumny 2–3,
	   czyli dokładnie na środku i w szerokości zwykłego miejsca, niezależnie od paddingu i ramki karty. */
	.rank.rest > li { grid-column: span 2; min-width: 0; }
	.rank.rest:not(.single) > li:last-child:nth-child(odd) { grid-column: 2 / span 2; }
	.rank.rest.single { grid-template-columns: minmax(0, 1fr); width: min(42vw, 640px); }
	.rank.rest.single > li { grid-column: auto; }
	.rank.rest li { font-size: 1em; padding: 0.35em 0.9em; }
	/* Drużyny: każdy wiersz ma miejsce na dwie linie (nazwa + członkowie), także bez członków – obie kolumny trzymają
	   jedną siatkę, a członkowie nie nachodzą na dolną krawędź karty. Za długa lista członków kończy się wielokropkiem. */
	.rank.rest .nm { display: flex; flex-direction: column; justify-content: center; min-width: 0; line-height: 1.15; }
	.rank.rest.teams .nm { min-height: 2.3em; }
	.rank.rest .nm-main { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.summary { flex: none; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 0.4em 0; width: max-content; max-width: min(84vw, 1300px, 100%); box-sizing: border-box; padding: 0.55em 1.2em; font-weight: 800; font-size: 0.95em; }
	.summary span { white-space: nowrap; }
	.summary.gone { display: none; }
	/* Niski ekran (np. projektor 1366×768): ciaśniej, żeby podium, dziesiątka i podsumowanie się zmieściły. */
	@media (max-height: 820px) {
		.rank.rest { row-gap: 0.5vh; }
		.rank.rest li { padding: 0.22em 0.9em; }
		/* Na niskim ekranie mniejsza czcionka listy zamiast ściskania wnętrza karty. */
		.rank.rest.teams li { font-size: clamp(0.8em, 2.3vh, 1em); }
		.summary { padding: 0.35em 1em; }
		.board { gap: 1.6vh; }
	}
	.summary span + span::before { content: '·'; margin: 0 0.7em; opacity: 0.5; }
	/* Zawijanie zamiast ściskania: na laptopie w poczekalni (wszystkie narzędzia naraz) główny przycisk
	   wychodził poza ekran. Przyciski przechodzą do drugiego wiersza, żaden nie jest ucinany. */
	.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6em 0.8em; }
	.controls .g-btn { font-size: 0.85em; white-space: nowrap; }
	/* Narzędzia prowadzącego są drugorzędne: mniejsze i bez twardego cienia; główny przycisk większy. */
	.controls .g-btn.tool { font-size: 0.75em; box-shadow: none; }
	/* margin-left: auto – po zawinięciu główny przycisk zostaje z prawej; odstęp od „Zakończ grę” jak dotąd. */
	.controls .g-btn.primary { font-size: 1em; margin-left: auto; }
	.controls .g-btn.end { margin-right: 0.8em; }
	.spacer { flex: 1; }
	.err { font-weight: 800; background: #fff; color: #b0001e; padding: 0.3em 0.8em; }

	/* Telefon / wąskie okno: wszystko w jednej kolumnie, strona się przewija, przyciski zawijają się
	   zamiast wyjeżdżać poza ekran. Ekran dla widzów (projektor) jest szeroki – tego nie dotyczy. */
	@media (max-width: 760px) {
		.host { height: auto; min-height: 100dvh; overflow: visible; padding: max(3vw, env(safe-area-inset-top)) max(3vw, env(safe-area-inset-right)) max(3vw, env(safe-area-inset-bottom)) max(3vw, env(safe-area-inset-left)); gap: 3vw; font-size: 15px; }
		.main { flex-direction: column; gap: 3vw; }
		.side { width: auto; max-height: 40vh; }
		.lobby { flex-direction: column; gap: 3vw; }
		.join { flex-wrap: wrap; gap: 3vw; padding: 4vw; }
		.join > div { flex: 1 1 10em; min-width: 0; }
		.pin { font-size: clamp(2.6em, 15vw, 4em); letter-spacing: 0.04em; }
		.qr { width: 8em; height: 8em; }
		.game .g-chip.closed-badge { display: flex; width: 100%; font-size: 1.4em; }
		.count { width: auto; flex-direction: row; gap: 0.5em; padding: 0.6em 1em; }
		.count .n { font-size: 2em; }
		.count.has-verdict { flex-wrap: wrap; justify-content: flex-start; }
		.verdict { margin: 0; flex-direction: row; gap: 0.6em; font-size: 1.15em; }
		.players { overflow: visible; }
		.controls { flex-wrap: wrap; gap: 0.5em; }
		.controls .spacer { display: none; }
		.bar.titled { grid-template-columns: auto minmax(0, 1fr); }
		.bar.titled .bar-title { grid-row: 2; grid-column: 1 / -1; }
		.rank, .rank.rest { width: 100%; }
		.rank.rest { grid-template-columns: minmax(0, 1fr); grid-auto-flow: row; }
		.rank.rest > li, .rank.rest:not(.single) > li:last-child:nth-child(odd) { grid-column: auto; }
		.controls .g-btn { flex: 1 1 calc(50% - 0.5em); justify-content: center; min-width: 0; white-space: normal; }
		.controls .g-btn.primary { flex-basis: 100%; margin-left: 0; order: 1; }
		.controls .g-btn.end { margin-right: 0; }
		.controls .err, .controls .screen-on { flex: 1 1 100%; }
	}
</style>

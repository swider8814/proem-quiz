<script lang="ts">
	import { rangeWithUnit, sliderMid, withUnit } from '#lib/game/slider.js';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { Socket } from 'socket.io-client';
	import '#lib/game/game.css';
	import Icon from '#lib/Icon.svelte';
	import Shape from '#lib/game/Shape.svelte';
	import Medal from '#lib/game/Medal.svelte';
	import OrderList from '#lib/game/OrderList.svelte';
	import Avatar, { AVATAR_COUNT } from '#lib/game/Avatar.svelte';
	import Snow from '#lib/game/Snow.svelte';
	import PointsBadge from '#lib/game/PointsBadge.svelte';
	import { pushState } from '$app/navigation';
	import { fly, scale } from 'svelte/transition';
	import { backOut } from 'svelte/easing';
	import { ask, deviceId, gameSocket, keepAwake, remaining, resumePlayer, store } from '#lib/game/client.js';
	import { errText, t } from '#lib/game/i18n.js';
	import { logoFor, textOnSurface, shapeColor, themeVars, type GameTheme } from '#lib/game/theme.js';
	// Kopia modułu z serwera – podgląd nicka zgadza się z tym, co zobaczy prowadzący.
	import { hasCyrillic, translit } from '#lib/game/translit.js';
	import { sentAnswer, type SentAnswer } from '#lib/game/sent.js';

	type Lang = 'pl' | 'en' | 'uk';
	const LANGS: { id: Lang; name: string }[] = [{ id: 'pl', name: 'Polski' }, { id: 'en', name: 'English' }, { id: 'uk', name: 'Українська' }];
	const isLang = (v: unknown): v is Lang => v === 'pl' || v === 'en' || v === 'uk';
	const LANG_KEY = 'pq:lang';

	type Item = { id: string; label: string };
	type Q = {
		index: number; total: number; type: 'choice' | 'truefalse' | 'audio' | 'text' | 'order' | 'poll' | 'slider' | 'slide'; thumbs?: boolean; slider?: { min: number; max: number; step: number; unit: string; unitPosition?: string }; answerImages?: (string | null)[]; answerAlts?: (string | null)[];
		timeLimit: number; multiplier?: number; prompt: string; promptTranslation: string | null;
		answers?: string[]; answerCount?: number; items?: Item[];
		lookAtImage?: boolean; // obrazek odsłania się stopniowo na ekranie prowadzącego
	};
	type Row = { nick: string; avatar?: number; score: number; rank: number; members?: string[]; me?: boolean };
	type State = {
		pin: string; state: 'lobby' | 'intro' | 'question' | 'reveal' | 'leaderboard' | 'ended';
		title: string; locale: string; theme: GameTheme; teamMode: boolean; playerLanguage?: boolean;
		me: { id: string; nick: string; avatar?: number; score: number; streak: number };
		now: number; question?: Q; deadline?: number | null; introEnds?: number | null; talkFrom?: number | null; answered?: boolean;
		rank?: number | null; players?: number; behindBy?: number; prevRank?: number;
		top?: Row[]; around?: Row[];
		/** Koniec gry, ale ekran jeszcze nie pokazał 1. miejsca (#273) – serwer nie wysyła miejsca ani rankingu. */
		winnersPending?: boolean;
		result?: { correct: boolean | null; points: number; bonus: number; missed?: boolean; poll?: boolean; voted?: boolean; value?: number };
		solution?: { correct?: number[] | boolean; accepted?: string[]; order?: string[]; value?: number; unit?: string; unitPosition?: string; labels?: string[]; explanation?: string; explanationTranslation?: string | null };
	};

	let socket: Socket | null = null;
	// Koniec gry: pełna lista na żądanie („Pokaż wszystkich”).
	let allRows = $state<Row[] | null>(null);
	let loadingAll = $state(false);
	async function showAll() {
		if (!socket || loadingAll) return;
		loadingAll = true;
		const r = await ask<{ ranking?: Row[]; error?: string }>(socket, 'ranking', {});
		loadingAll = false;
		if (r?.ranking) {
			allRows = r.ranking;
			requestAnimationFrame(() => document.querySelector('.all .me')?.scrollIntoView({ block: 'center' }));
		}
	}
	/** Pierwsza trójka + okolice gracza, bez powtórzeń; null w miejscu przerwy w numeracji („…”). */
	const endRows = $derived.by(() => {
		const byRank = new Map<number, Row>();
		for (const r of [...(gs?.top ?? []), ...(gs?.around ?? [])]) byRank.set(r.rank, r);
		const sorted = [...byRank.values()].sort((a, b) => a.rank - b.rank);
		const out: (Row | null)[] = [];
		for (const r of sorted) {
			const prev = out[out.length - 1];
			if (prev && r.rank > prev.rank + 1) out.push(null);
			out.push(r);
		}
		return out;
	});
	let phase = $state<'pin' | 'nick' | 'game' | 'kicked' | 'replaced' | 'fixname'>('pin');
	/**
	 * „Popraw nazwę”: prowadzący usunął gracza bez blokady. Jednorazowa przepustka pozwala dołączyć ponownie
	 * (także do zamkniętej gry); dawna nazwa i członkowie drużyny wypełniają formularz do poprawy.
	 */
	let fix = $state<{ pin: string; pass: string; nick: string; members: string[] } | null>(null);
	let pin = $state('');
	let info = $state<{ title: string; locale: string; theme: GameTheme; nicknameMode: string; teamMode: boolean; avatars?: boolean; playerLanguage?: boolean } | null>(null);
	let nick = $state('');
	let suggestion = $state('');
	let ownNick = $state(false);
	let busy = $state(false);
	let error = $state('');
	let gs = $state<State | null>(null);
	let offset = $state(0);
	let now = $state(Date.now());
	let connected = $state(true);
	let sent = $state(false); // odpowiedź wysłana w bieżącym pytaniu
	let textAnswer = $state('');
	let picked = $state<string[]>([]);
	let members = $state<string[]>(['']);
	let avatar = $state(Math.floor(Math.random() * AVATAR_COUNT));
	let sliderVal = $state<number | null>(null); // null = gracz jeszcze nie ruszył suwaka
	/** Co gracz wysłał w bieżącym pytaniu – tylko z jego własnego wyboru (po odświeżeniu strony nieznane). */
	let mine = $state<SentAnswer | null>(null);
	let toast = $state('');
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	// Język napisów: wybór gracza (zapamiętany na telefonie), o ile quiz na to pozwala; inaczej język quizu.
	// Przed wpisaniem PIN-u quiz nie jest znany – wtedy wybór gracza albo polski. Pytania zawsze w języku quizu.
	let chosenLang = $state<Lang | null>(null);
	const quizLocale = $derived(gs?.locale ?? info?.locale ?? null);
	const langAllowed = $derived((gs ?? info)?.playerLanguage !== false);
	const locale = $derived(langAllowed && chosenLang ? chosenLang : (quizLocale ?? 'pl'));
	function pickLang(v: string) {
		if (!isLang(v)) return;
		chosenLang = v;
		store.set(LANG_KEY, v);
	}
	// Własny nick w quizie po polsku / angielsku: cyrylica zamieniana na łacinę (jak na serwerze) – podgląd pod polem.
	// To samo czyszczenie co cleanNick na serwerze (server/game/text.js) – przed i po transliteracji (review Codexa).
	const cleanNick = (v: string) => v.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
	const shownNick = $derived(quizLocale !== 'uk' && hasCyrillic(nick) ? cleanNick(translit(cleanNick(nick))) : '');
	const L = $derived(t(locale));
	const theme = $derived(gs?.theme ?? info?.theme ?? null);
	// Pigułka języka ma tło „Karta / pole”, a tekst motywu bywa dobrany do tła gry (styl kolorowy: biały).
	const langColor = $derived(textOnSurface(theme));
	const style = $derived(theme?.style ?? 'poster');
	const team = $derived(gs?.teamMode ?? info?.teamMode ?? false);
	const left = $derived.by(() => {
		void now; // przeliczane co tick
		return remaining(gs?.deadline, offset);
	});
	const q = $derived(gs?.question);
	const introLeft = $derived.by(() => {
		void now;
		return Math.max(1, Math.ceil(remaining(talking ? gs?.introEnds : (gs?.talkFrom ?? gs?.introEnds), offset) / 1000));
	});
	/** Narada drużyny (#155): osobna część po odliczaniu, z własnym licznikiem – odpowiedzi już widać. */
	const talking = $derived.by(() => {
		void now;
		return gs?.state === 'intro' && !!gs.talkFrom && remaining(gs.talkFrom, offset) <= 0;
	});

	// Przycisk „wstecz” w trakcie gry nie wyrzuca z gry: trzymamy dodatkowy wpis w historii
	// (płytka nawigacja SvelteKit), a po cofnięciu przywracamy go i pokazujemy podpowiedź.
	let guardArmed = false;
	$effect(() => {
		// Po zakończeniu gry „wstecz” znowu działa normalnie (review Codexa).
		if (phase !== 'game' || gs?.state === 'ended') return;
		if (page.state.guard) return;
		if (guardArmed) {
			toast = L.stayInGame;
			if (toastTimer) clearTimeout(toastTimer);
			toastTimer = setTimeout(() => (toast = ''), 3500);
		}
		guardArmed = true;
		pushState('', { guard: true });
	});
	const answerCount = $derived(q?.answers?.length ?? q?.answerCount ?? 0);

	const sessionKey = (p: string) => `pq:s:${p}`;

	function connect() {
		socket = gameSocket();
		socket.on('connect', async () => {
			connected = true;
			// Po końcu gry zostaje ekran wyników – serwer mógł już zamknąć grę, nie ma do czego wracać.
			// Wyjątek: ekran „Patrz na ekran!” (#274) – telefon musi wrócić, żeby dostać swoje miejsce po planszy zwycięzców.
			if (gs?.state === 'ended' && !gs.winnersPending) return;
			// Po zerwaniu połączenia (Wi-Fi, blokada ekranu) wracamy do gry tym samym tokenem.
			const token = gs ? store.get(sessionKey(gs.pin)) : null;
			if (gs && token) {
				const r = await ask<FixReply>(socket!, 'rejoin', { pin: gs.pin, token });
				if (r.error === 'fix-name') startFix(gs.pin, r);
				else if (r.error === 'no-session') leaveGame();
			}
		});
		socket.on('disconnect', () => (connected = false));
		socket.on('state', (s: State) => {
			offset = s.now - Date.now();
			// Nowe pytanie (z odliczaniem albo bez – wtedy od razu stan „question”).
			const newQuestion = !!s.question && (s.state === 'intro' || s.state === 'question') && (!gs?.question || gs.question.index !== s.question.index || (gs.state !== 'intro' && gs.state !== 'question'));
			if (newQuestion) {
				sent = false;
				textAnswer = '';
				picked = s.question?.items?.map((it) => it.id) ?? [];
				sliderVal = null;
				mine = null;
				navigator.vibrate?.(80);
			}
			if (s.state === 'question') sent = !!s.answered;
			gs = s;
			phase = 'game';
		});
		socket.on('kicked', (info?: { fix?: boolean; pass?: string; nick?: string; members?: string[] }) => {
			if (gs && info?.fix && typeof info.pass === 'string') return startFix(gs.pin, info);
			if (gs) store.del(sessionKey(gs.pin));
			phase = 'kicked';
		});
		socket.on('replaced', () => (phase = 'replaced'));
	}

	type FixReply = { ok?: boolean; error?: string; pass?: string; nick?: string; members?: string[] };
	type CheckReply = { ok?: boolean; error?: string; title: string; locale: string; theme: GameTheme; nicknameMode: string; teamMode: boolean; avatars?: boolean; playerLanguage?: boolean; suggestion: string; avatar?: number | null };

	/** Przepustka „Popraw nazwę” zapisana na telefonie – przetrwa odświeżenie strony aż do ponownego dołączenia. */
	const fixKey = (p: string) => `pq:fix:${p}`;
	function forgetFix() {
		if (fix) store.del(fixKey(fix.pin));
		fix = null;
	}

	/** Prośba prowadzącego o poprawienie nazwy: stary token przestaje działać, zostaje przepustka. */
	function startFix(p: string, r: { pass?: string; nick?: string; members?: string[] }) {
		if (typeof r.pass !== 'string') return;
		store.del(sessionKey(p));
		fix = { pin: p, pass: r.pass, nick: typeof r.nick === 'string' ? r.nick : '', members: Array.isArray(r.members) ? r.members.filter((m) => typeof m === 'string') : [] };
		store.set(fixKey(p), JSON.stringify(fix));
		gs = null;
		phase = 'fixname';
	}

	/** Po odświeżeniu strony: niewykorzystana przepustka dla tego PIN-u wraca na ekran „Popraw nazwę”. */
	function restoreFix(p: string) {
		try {
			const f = JSON.parse(store.get(fixKey(p)) ?? 'null');
			if (f && typeof f.pass === 'string') startFix(p, f);
			return !!fix;
		} catch {
			store.del(fixKey(p));
			return false;
		}
	}

	/** „Popraw nazwę” na telefonie: formularz dołączania z dawną nazwą (serwer rozłączył telefon przy usunięciu). */
	async function fixName() {
		if (!fix || !socket) return;
		busy = true;
		error = '';
		if (!socket.connected) {
			socket.connect();
			await new Promise<void>((res) => {
				const t = setTimeout(res, 8000);
				socket!.once('connect', () => { clearTimeout(t); res(); });
			});
		}
		const r = await ask<CheckReply>(socket, 'check', { pin: fix.pin, pass: fix.pass, avatar });
		busy = false;
		if (!r.ok) {
			error = errText(locale, r.error ?? 'default');
			// Gra się skończyła albo zniknęła – przepustka nic nie da; wracamy do wpisywania PIN-u (z komunikatem).
			if (r.error === 'no-game' || r.error === 'game-ended') {
				forgetFix();
				phase = 'pin';
			}
			return;
		}
		pin = fix.pin;
		info = r;
		if (Number.isInteger(r.avatar)) avatar = r.avatar!;
		suggestion = r.suggestion;
		nick = r.nicknameMode === 'random-only' ? '' : fix.nick;
		ownNick = r.nicknameMode !== 'random-only';
		members = r.teamMode ? [...fix.members, ''].slice(0, 6) : [''];
		manualPin = true;
		phase = 'nick';
	}

	function leaveGame() {
		if (gs) store.del(sessionKey(gs.pin));
		store.del('pq:last');
		gs = null;
		phase = 'pin';
	}

	/**
	 * Wybór postaci: na telefonie (rząd przewijany w bok) kliknięta postać jest wyśrodkowywana – inaczej
	 * przyciągnięcie przewijania (scroll-snap) mogło zostawić ją uciętą przy krawędzi.
	 */
	function pickAvatar(i: number, el: HTMLElement) {
		// W trakcie dołączania postać się nie zmienia – inaczej `join` mógłby wysłać nick z poprzednim zwierzęciem i nowy awatar.
		if (busy) return;
		// Losowy nick idzie za awatarem (to samo zwierzę, przymiotnik w pasującej formie). Wpisany nick (`nick`) się nie zmienia.
		if (avatar !== i && info && info.nicknameMode !== 'custom-only') suggest(i, suggestion);
		avatar = i;
		const strip = el.parentElement;
		if (!strip || strip.scrollWidth <= strip.clientWidth) return;
		const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		// Pozycja względem samego rzędu (getBoundingClientRect) – niezależnie od tego, który przodek jest offsetParent.
		const delta = el.getBoundingClientRect().left - strip.getBoundingClientRect().left;
		strip.scrollTo({ left: strip.scrollLeft + delta - (strip.clientWidth - el.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' });
	}

	/** Telefon: postacie w jednym rzędzie przewijanym w bok – wylosowana na starcie ma być widoczna. */
	function showSelected(el: HTMLElement) {
		const sel = el.querySelector<HTMLElement>('.av.sel');
		if (sel && el.scrollWidth > el.clientWidth) el.scrollLeft = sel.offsetLeft - (el.clientWidth - sel.offsetWidth) / 2;
	}

	onMount(() => {
		const saved = store.get(LANG_KEY);
		if (isLang(saved)) chosenLang = saved;
		connect();
		const tick = setInterval(() => (now = Date.now()), 200);
		const unlock = keepAwake();
		// Powrót do trwającej gry (odświeżenie strony) albo PIN z kodu QR.
		const qsPin = page.url.searchParams.get('pin')?.replace(/\D/g, '').slice(0, 6) ?? '';
		const last = store.get('pq:last');
		const tryPin = qsPin || last || '';
		const token = tryPin ? store.get(sessionKey(tryPin)) : null;
		let destroyed = false;
		(async () => {
			if (tryPin && !token && restoreFix(tryPin)) return;
			if (tryPin && token) {
				const res = await resumePlayer(
					async () => {
						const r = await ask<FixReply>(socket!, 'rejoin', { pin: tryPin, token });
						if (r.error !== 'fix-name') return r;
						startFix(tryPin, r); // prowadzący poprosił o poprawienie nazwy, gdy telefon był offline
						return { ok: true };
					},
					() => store.del(sessionKey(tryPin)),
					// Gracz sam zaczął dołączać (zatwierdził PIN) albo już jest w grze – nie ponawiamy i nie nadpisujemy ekranu.
					{ shouldStop: () => destroyed || manualPin || phase !== 'pin' || gs !== null }
				);
				if (res === 'ok' || res === 'cancelled' || destroyed || phase !== 'pin') return;
			}
			if (qsPin.length === 6) {
				pin = qsPin;
				await checkPin();
			}
		})();
		return () => {
			destroyed = true;
			clearInterval(tick);
			unlock();
			socket?.disconnect();
		};
	});

	/** Gracz zatwierdził PIN – automatyczny powrót do poprzedniej gry przestaje być ponawiany. */
	let manualPin = false;

	async function checkPin(e?: Event) {
		e?.preventDefault();
		manualPin = true;
		error = '';
		const p = pin.replace(/\D/g, '');
		if (p.length !== 6) return;
		busy = true;
		const r = await ask<CheckReply>(socket!, 'check', { pin: p, avatar });
		busy = false;
		// Wysłana wcześniej próba powrotu (token) zdążyła wygrać – gracz jest już w swojej grze, nie zmieniamy ekranu.
		if (gs) return;
		if (!r.ok) {
			error = errText(locale, r.error ?? 'default');
			return;
		}
		info = r;
		if (Number.isInteger(r.avatar)) avatar = r.avatar!; // nick z serwera ma zwierzę z tego awatara
		suggestion = r.suggestion;
		nick = '';
		ownNick = r.nicknameMode === 'custom-only'; // tylko własny nick: od razu pole do wpisania
		phase = 'nick';
	}

	/**
	 * Nowa podpowiedź nicka ze zwierzęciem z awatara `av`. `prev` (zmiana awatara): serwer zostawia ten sam przymiotnik.
	 * Liczy się tylko odpowiedź na ostatnią prośbę – przy szybkim przeklikiwaniu awatarów starsza nie nadpisze nowszej.
	 */
	let suggestSeq = 0;
	let suggesting: Promise<void> | null = null;
	function suggest(av: number, prev?: string) {
		const seq = ++suggestSeq;
		const p = (async () => {
			const r = await ask<{ nick?: string }>(socket!, 'suggest', { pin, avatar: info?.avatars === false ? undefined : av, prev });
			if (seq === suggestSeq && r.nick) suggestion = r.nick;
		})();
		suggesting = p;
		p.finally(() => {
			if (suggesting === p) suggesting = null;
		});
		return p;
	}

	function reroll() {
		return suggest(avatar);
	}

	async function join(e: Event) {
		e.preventDefault();
		error = '';
		busy = true;
		// Zmiana awatara tuż przed „Dołącz”: czekamy na nick z nowym zwierzęciem – na ostatnią prośbę, nie tylko na tę sprzed kliknięcia.
		while (suggesting) await suggesting;
		const useOwn = ownNick && info?.nicknameMode !== 'random-only';
		const r = await ask<{ ok?: boolean; error?: string; token?: string; pin?: string; teamMode?: boolean }>(socket!, 'join', {
			pin,
			pass: fix && fix.pin === pin ? fix.pass : undefined,
			nick: useOwn ? nick : suggestion,
			// Podpowiedź z serwera traktujemy jak własny nick (żeby gracz dostał dokładnie to, co widzi).
			random: false,
			deviceId: deviceId(),
			avatar: info?.avatars === false ? undefined : avatar,
			members: team ? members.map((m) => m.trim()).filter(Boolean) : undefined,
			teamMode: team // serwer odpowie „team-changed”, jeśli prowadzący zmienił tryb w poczekalni
		});
		busy = false;
		if (!r.ok || !r.token || !r.pin) {
			error = errText(locale, r.error ?? 'default');
			if (r.error === 'team-changed' && info && typeof r.teamMode === 'boolean') info = { ...info, teamMode: r.teamMode };
			if (r.error === 'nick-taken' && !useOwn) reroll();
			return;
		}
		store.set(sessionKey(r.pin), r.token);
		store.set('pq:last', r.pin);
		forgetFix(); // przepustka zużyta
	}

	async function answer(payload: Record<string, unknown>) {
		if (!q || sent || gs?.state !== 'question') return;
		sent = true;
		mine = sentAnswer(q, payload as Parameters<typeof sentAnswer>[1], L, pts);
		const r = await ask<{ ok?: boolean; error?: string }>(socket!, 'answer', { index: q.index, ...payload });
		// Serwer nie przyjął tej odpowiedzi – nie pokazujemy jej jako wysłanej.
		if (!r.ok) mine = null;
		if (!r.ok && r.error !== 'already') {
			sent = r.error === 'closed';
			if (r.error !== 'closed') error = errText(locale, r.error ?? 'default');
		}
	}

	/** Chip z punktami w nagłówku tylko tam, gdzie punkty coś znaczą: bez poczekalni, ankiety i slajdu. */
	const showScore = $derived(!!gs && gs.state !== 'lobby' && gs.state !== 'leaderboard' && gs.state !== 'ended' && q?.type !== 'poll' && q?.type !== 'slide' && !gs.result?.poll);

	/**
	 * Komunikat dla czytnika ekranu (#202): jeden obszar role="status", który jest w DOM od początku – zmiana tekstu
	 * zostaje odczytana raz (karty pojawiają się razem z treścią, więc ich własny role="status" bywa pomijany).
	 * Odliczanie: tylko „Przygotuj się…”, bez liczby zmieniającej się co sekundę.
	 */
	const announce = $derived.by(() => {
		if (phase !== 'game' || !gs) return '';
		switch (gs.state) {
			case 'lobby': return `${L.youAreIn} ${L.waitForStart}`;
			case 'intro': return talking ? L.teamTalk : L.getReady;
			case 'question':
				if (q?.type === 'slide') return L.slideLook;
				if (!sent) return '';
				if (mine?.kind === 'order') return L.orderSent;
				return `${q?.type === 'poll' ? L.voted : L.answerSent}${mine ? ` ${L.yourAnswer}: ${mine.label}.` : ''}`;
			case 'reveal':
				if (!gs.result) return '';
				if (gs.result.poll) return gs.result.voted ? L.pollResults : `${L.noVote}. ${L.pollResults}`;
				return [gs.result.missed ? L.missed : gs.result.correct ? L.correct : L.wrong, goodAnswerLine].filter(Boolean).join('. ');
			case 'leaderboard':
			case 'ended':
				if (gs.winnersPending) return `${L.watchScreen} ${L.resultsSoon}`;
				return [gs.state === 'ended' ? L.gameOver : '', gs.rank ? `${L.yourPlace}: ${gs.rank}${gs.players ? ` ${L.ofPlayers(gs.players)}` : ''}` : ''].filter(Boolean).join(' ');
			default: return '';
		}
	});

	const pts = (n: number) => n.toLocaleString(locale === 'uk' ? 'uk-UA' : locale === 'en' ? 'en-GB' : 'pl-PL');

	/** Linia „Dobra odpowiedź: …” po złej odpowiedzi lub upływie czasu (tylko w fazie reveal – serwer wysyła rozwiązanie dopiero wtedy). */
	const goodAnswerLine = $derived.by(() => {
		if (gs?.state !== 'reveal' || !gs.result || gs.result.poll || gs.result.correct || !gs.solution || !gs.question) return null;
		const s = gs.solution;
		switch (gs.question.type) {
			case 'choice':
			case 'audio': return s.labels?.length ? L.goodAnswer(s.labels.join(', ')) : L.goodAnswerOnScreen;
			case 'truefalse': return typeof s.correct === 'boolean' ? L.goodAnswer(s.correct ? L.true : L.false) : null;
			case 'text': return s.accepted?.[0] ? L.goodAnswer(s.accepted[0]) : L.goodAnswerOnScreen;
			// Suwak z odpowiedzią gracza ma już linię „Twoja odpowiedź · Poprawna odpowiedź”.
			case 'slider': return gs.result.value != null && s.value != null ? null : L.goodAnswerOnScreen;
			case 'order': return L.goodAnswerOnScreen;
			default: return null;
		}
	});
</script>

{#snippet row(r: Row)}
	<li class:me={r.me}>
		<span class="rk">{r.rank}.</span>
		{#if r.avatar != null}<Avatar id={r.avatar} size="1.5rem" />{/if}
		<span class="nk">{r.nick}{#if r.me}<small class="you">{L.you}</small>{/if}</span>
		<span class="pt">{pts(r.score)}</span>
	</li>
{/snippet}


<svelte:head>
	<title>{gs?.title ?? info?.title ?? 'Proem Quiz'}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="game play" data-style={style} style={themeVars(theme)} lang={locale}>
	{#if theme?.decor === 'snow'}<Snow count={18} />{/if}
	{#if !connected && phase === 'game' && (gs?.state !== 'ended' || gs?.winnersPending)}
		<div class="offline" role="status">{L.reconnecting}</div>
	{/if}
	{#if toast}<div class="toast" role="status" transition:fly={{ y: 30, duration: 250 }}>{toast}</div>{/if}
	<!-- Zmiany stanu gry dla czytnika ekranu – element jest zawsze w DOM, zmienia się tylko tekst. -->
	<p class="sr-only" role="status" data-testid="game-status">{announce}</p>

	{#if (phase === 'pin' || (phase === 'nick' && info)) && langAllowed}
		<!-- Język napisów na telefonie: natywna lista (wygodna na telefonie, czytelna dla czytnika ekranu). -->
		<div class="langrow">
			<label class="langpick" style:color={langColor}>
				<Icon name="languages" weight={2.5} />
				<select value={locale} onchange={(e) => pickLang(e.currentTarget.value)} aria-label={L.language}>
					{#each LANGS as l (l.id)}<option value={l.id} lang={l.id}>{l.name}</option>{/each}
				</select>
				<Icon name="chevronDown" weight={2.5} />
			</label>
		</div>
	{/if}

	{#if phase === 'pin'}
		<main class="center" in:fly={{ y: 24, duration: 380 }}>
			{#if logoFor(theme)}<img class="logo" src={logoFor(theme)} alt="" />
			{:else}
				<!-- Motyw bez logo: ikona aplikacji i nazwa, żeby pierwszy ekran nie był pusty nad kartą. -->
				<p class="brand"><img src="/icons/icon.svg" alt="" width="44" height="44" />Proem Quiz</p>
			{/if}
			<form class="g-box card" onsubmit={checkPin}>
				<label for="pin" class="big-label">{L.enterPin}</label>
				<input
					id="pin"
					class="g-input pin"
					inputmode="numeric"
					autocomplete="one-time-code"
					pattern="[0-9 ]*"
					maxlength="7"
					placeholder="000 000"
					bind:value={pin}
					oninput={() => (pin = pin.replace(/\D/g, '').slice(0, 6))}
				/>
				{#if error}<p class="err" role="alert">{error}</p>{/if}
				<button class="g-btn wide" disabled={busy || pin.length !== 6}>{L.go}</button>
				<p class="hint">{L.pinHint}</p>
			</form>
		</main>
	{:else if phase === 'nick' && info}
		<main class="center" in:fly={{ y: 24, duration: 380 }}>
			<h1 class="title">{info.title}</h1>
			<form class="g-box card" onsubmit={join}>
				{#if info.avatars !== false}
					<span class="big-label">{L.pickAvatar}</span>
					<div class="avatars" role="radiogroup" aria-label={L.pickAvatar} use:showSelected>
						{#each Array(AVATAR_COUNT) as _, i}
							<button type="button" class="av" class:sel={avatar === i} role="radio" aria-checked={avatar === i} aria-label={L.avatarNames[i] ?? `${L.pickAvatar} ${i + 1}`} onclick={(e) => pickAvatar(i, e.currentTarget)}>
								<Avatar id={i} size="100%" animated={avatar === i} />
								{#if avatar === i}<span class="av-check" aria-hidden="true"><Icon name="check" /></span>{/if}
							</button>
						{/each}
					</div>
				{/if}
				<span class="big-label">{team ? L.teamName : L.yourNick}</span>
				{#if !ownNick}
					<!-- Podgląd: postać + nick tak, jak zobaczy je prowadzący. -->
					<div class="nick-show" aria-live="polite">{#if info.avatars !== false}<Avatar id={avatar} size="1.5em" animated />{/if}<span>{suggestion}</span></div>
					<button type="button" class="g-btn ghost wide" onclick={reroll}><Icon name="dice" /> {L.drawAgain}</button>
					{#if info.nicknameMode !== 'random-only'}
						<button type="button" class="linkish own-nick" onclick={() => (ownNick = true)}><Icon name="edit" /> {L.ownNick}</button>
					{/if}
				{:else}
					<input class="g-input" maxlength="20" bind:value={nick} autocomplete="off" autocapitalize="words" aria-label={team ? L.teamName : L.yourNick} aria-describedby={shownNick ? 'nick-latin' : undefined} />
					{#if shownNick}<p class="hint" id="nick-latin" aria-live="polite">{L.shownAs(shownNick)}</p>{/if}
					{#if info.nicknameMode !== 'custom-only'}
						<button type="button" class="linkish" onclick={() => (ownNick = false)}><Icon name="dice" /> {L.drawAgain}</button>
					{/if}
				{/if}
				{#if team}
					<span class="big-label small-label">{L.members}</span>
					{#each members as _, i}
						<input class="g-input member" maxlength="20" bind:value={members[i]} autocomplete="off" autocapitalize="words" placeholder={L.memberName(i + 1)} aria-label={L.memberName(i + 1)} />
					{/each}
					{#if members.length < 6}
						<button type="button" class="linkish" onclick={() => members.push('')}><Icon name="plus" />{L.addMember}</button>
					{/if}
				{/if}
				{#if error}<p class="err" role="alert">{error}</p>{/if}
				<!-- Pasek przypięty do dołu ekranu: po 24 postaciach przycisk nie może uciekać poza ekran telefonu.
				     Tło karty pod spodem – przewijana treść chowa się pod paskiem, zamiast prześwitywać. -->
				<div class="join-bar">
					<button class="g-btn wide join" disabled={busy || (ownNick && nick.trim().length < 2)}>{L.join}</button>
				</div>
			</form>
		</main>
	{:else if phase === 'fixname' && fix}
		<main class="center" in:fly={{ y: 24, duration: 380 }}>
			<div class="g-box card msg">
				<p>{L.fixName}</p>
				{#if error}<p class="err" role="alert">{error}</p>{/if}
				<button class="g-btn wide" onclick={fixName} disabled={busy}><Icon name="edit" /> {L.fixNameBtn}</button>
			</div>
		</main>
	{:else if phase === 'kicked' || phase === 'replaced'}
		<main class="center" in:fly={{ y: 24, duration: 380 }}>
			<div class="g-box card msg">
				<p>{phase === 'kicked' ? L.kicked : L.replaced}</p>
				<button class="g-btn wide" onclick={() => { leaveGame(); location.reload(); }}>{L.joinOther}</button>
			</div>
		</main>
	{:else if gs}
		<header class="top">
			<span class="g-chip nick">{#if gs.me.avatar != null}<Avatar id={gs.me.avatar} size="1.6em" />{/if}<span class="nick-text">{gs.me.nick}</span></span>
			<!-- Na rankingu i na końcu punkty są w środku ekranu – bez powtarzania ich w nagłówku; w poczekalni, ankiecie i na slajdzie nic nie znaczą. -->
			{#if showScore}<span class="g-chip score">{pts(gs.me.score)} {L.points(gs.me.score)}</span>{/if}
		</header>

		{#if gs.state === 'lobby'}
			<main class="center" in:fly={{ y: 24, duration: 380 }}>
				<div class="g-box card msg">
					<!-- Postać i nick tak, jak widzi je prowadzący (#198: losowy nick pasuje do postaci). -->
					<div class="me-card">
						{#if gs.me.avatar != null}<Avatar id={gs.me.avatar} size="6rem" animated />{/if}
						<p class="me-nick">{gs.me.nick}</p>
						<p class="me-seen">{team ? L.seenByHostTeam : L.seenByHost}</p>
					</div>
					<p class="huge">{L.youAreIn}</p>
					<p>{L.waitForStart}</p>
				</div>
			</main>
		{:else if gs.state === 'question' && q?.type === 'slide'}
			<main class="center" in:fly={{ y: 24, duration: 380 }}>
				<div class="g-box card msg">
					<p class="huge">{L.slideLook}</p>
					<p>{q.prompt}</p>
				</div>
			</main>
		{:else if (gs.state === 'intro' || gs.state === 'question') && q}
			<div class="qhead">
				<span>{L.question} {q.index + 1} {L.of} {q.total}</span>
				{#if gs.state === 'question'}<span class="secs">{Math.ceil(left / 1000)}</span>{/if}
			</div>
			{#if gs.state === 'question'}
				<div class="bar" aria-hidden="true"><div style:width="{Math.min(100, (left / (q.timeLimit * 1000)) * 100)}%"></div></div>
			{/if}
			<h1 class="prompt">{q.prompt}</h1>
			{#if q.promptTranslation}<p class="translation">{q.promptTranslation}</p>{/if}
			<!-- Zaraz po treści pytania: czytnik ekranu odczyta plakietkę razem z pytaniem. -->
			<PointsBadge multiplier={q.multiplier ?? 1} double={L.doublePointsShort} none={L.noPoints} />
			{#if q.lookAtImage && !sent}<p class="look-image g-box" role="status"><Icon name="screen" size="1.4em" /> {L.lookAtImage}</p>{/if}

			{#if gs.state === 'intro' && talking && q.slider}
				<main class="center talk" in:fly={{ y: 24, duration: 380 }}>
					<p class="huge">{L.teamTalk}</p>
					{#key introLeft}<div class="cd g-box" in:scale={{ start: 1.6, duration: 450, easing: backOut }}>{introLeft}</div>{/key}
					<p class="slider-val g-box">{rangeWithUnit(pts(q.slider.min), pts(q.slider.max), q.slider.unit, q.slider.unitPosition)}</p>
				</main>
			{:else if gs.state === 'intro' && talking && (q.answers || q.items || q.answerImages)}
				<!-- Narada drużyny: odpowiedzi widać, ale jeszcze nie można odpowiadać. -->
				<main class="center talk" in:fly={{ y: 24, duration: 380 }}>
					<p class="huge">{L.teamTalk}</p>
					{#key introLeft}<div class="cd g-box" in:scale={{ start: 1.6, duration: 450, easing: backOut }}>{introLeft}</div>{/key}
					<ul class="talk-list">
						{#each q.answers ?? q.items?.map((x) => x.label) ?? q.answerImages?.map(() => '') ?? [] as a, i}
							<li class="g-tile a{i % 4}">
								{#if q.answerImages?.[i]}<img class="talk-img" src={q.answerImages[i]} alt={a ? '' : (q.answerAlts?.[i] ?? '')} />{/if}
								{a}
							</li>
						{/each}
					</ul>
				</main>
			{:else if gs.state === 'intro'}
				<main class="center" class:talk={talking} in:fly={{ y: 24, duration: 380 }}>
					<p class="huge">{talking ? L.teamTalk : L.getReady}</p>
					{#key introLeft}<div class="cd g-box" in:scale={{ start: 1.6, duration: 450, easing: backOut }}>{introLeft}</div>{/key}
				</main>
			{:else if sent}
				<main class="center" in:fly={{ y: 24, duration: 380 }}>
					<div class="g-box card msg">
						<p class="huge">{mine?.kind === 'order' ? L.orderSent : q.type === 'poll' ? L.voted : L.answerSent}</p>
						<!-- Własny wybór gracza (kolor, kształt, tekst) – bez informacji, czy jest dobry (ta przychodzi dopiero w reveal). -->
						{#if mine && mine.kind !== 'order'}
							<div class="mine">
								<span class="mine-label">{L.yourAnswer}:</span>
								{#if mine.kind === 'tile'}
									<span class="g-tile a{mine.i} mine-tile">
										{#if mine.thumb}<Icon name={mine.thumb === 'up' ? 'thumbUp' : 'thumbDown'} size="1.4em" />
										{:else if mine.image}<img class="mine-img" src={mine.image} alt="" />
										{:else if style === 'calm'}<span class="badge">{String.fromCharCode(65 + mine.i)}</span>
										{:else}<Shape i={mine.i} size={22} color={shapeColor(style)} />{/if}
										<span class="tile-text">{mine.label}</span>
									</span>
								{:else}
									<span class="mine-value">{mine.label}</span>
								{/if}
							</div>
						{/if}
						<p>{L.waitOthers}</p>
					</div>
				</main>
			{:else if q.type === 'slider' && q.slider}
				{@const sl = q.slider}
				<main class="center slider-q">
					<!-- Dopóki gracz nie ruszy suwaka: wartość jaśniej i podpowiedź – środek zakresu to nie gotowa odpowiedź. „Wyślij” działa. -->
					<p class="slider-val g-box" class:untouched={sliderVal == null}><span>{withUnit(pts(sliderVal ?? sliderMid(sl)), sl.unit, sl.unitPosition)}</span></p>
					{#if sliderVal == null}<p class="slider-hint">{L.moveSlider}</p>{/if}
					<input
						class="range"
						type="range"
						min={sl.min}
						max={sl.max}
						step={sl.step}
						value={sliderVal ?? sliderMid(sl)}
						oninput={(e) => (sliderVal = Number((e.currentTarget as HTMLInputElement).value))}
						aria-label={L.yourAnswer}
					/>
					<div class="range-ends"><span>{pts(sl.min)}</span><span>{pts(sl.max)}</span></div>
					<button class="g-btn wide" onclick={() => answer({ value: sliderVal ?? sliderMid(sl) })}>{L.send}</button>
				</main>
			{:else if q.type === 'choice' || q.type === 'audio' || q.type === 'poll'}
				<main class="tiles" class:two={answerCount <= 2} class:text={!!q.answers && !q.answerImages} class:pics={!!q.answerImages}>
					{#each Array(answerCount) as _, i}
						<button class="g-tile a{i}" in:scale={{ start: 0.8, delay: i * 70, duration: 320, easing: backOut }} onclick={() => answer({ choice: i })} aria-label={q.answers?.[i] || q.answerAlts?.[i] || String.fromCharCode(65 + i)}>
							{#if q.answerImages?.[i]}
								<img class="pic" src={q.answerImages[i]} alt="" /><!-- nazwa przycisku (aria-label) zawiera już opis obrazka -->
								{#if q.answers?.[i]}<span class="tile-text">{q.answers[i]}</span>{/if}
							{:else}
								{#if style === 'calm'}<span class="badge">{String.fromCharCode(65 + i)}</span>
								{:else}<Shape {i} size={q.answers ? 34 : 72} color={shapeColor(style)} />{/if}
								{#if q.answers}<span class="tile-text">{q.answers[i]}</span>{/if}
							{/if}
						</button>
					{/each}
				</main>
				{#if !q.answers}<p class="hint">{L.lookAtScreen}</p>{/if}
			{:else if q.type === 'truefalse'}
				<main class="tiles two text">
					{#if q.thumbs}
						<button class="g-tile a1 thumb" onclick={() => answer({ choice: true })} in:scale={{ start: 0.8, duration: 320, easing: backOut }}><Icon name="thumbUp" size="5rem" /><span class="thumb-label">{L.true}</span></button>
						<button class="g-tile a0 thumb" onclick={() => answer({ choice: false })} in:scale={{ start: 0.8, delay: 70, duration: 320, easing: backOut }}><Icon name="thumbDown" size="5rem" /><span class="thumb-label">{L.false}</span></button>
					{:else}
						<button class="g-tile a1" onclick={() => answer({ choice: true })}><Shape i={1} size={34} color={shapeColor(style)} /><span class="tile-text">{L.true}</span></button>
						<button class="g-tile a0" onclick={() => answer({ choice: false })}><Shape i={0} size={34} color={shapeColor(style)} /><span class="tile-text">{L.false}</span></button>
					{/if}
				</main>
			{:else if q.type === 'text'}
				<form class="stack" onsubmit={(e) => { e.preventDefault(); if (textAnswer.trim()) answer({ text: textAnswer.trim() }); }}>
					<input class="g-input" maxlength="80" bind:value={textAnswer} placeholder={L.typeAnswer} autocomplete="off" autocorrect="off" spellcheck="false" aria-label={L.typeAnswer} />
					<button class="g-btn wide" disabled={!textAnswer.trim()}>{L.send}</button>
				</form>
			{:else if q.type === 'order' && q.items}
				<div class="stack">
					<p class="hint left">{L.dragToOrder}</p>
					<OrderList items={q.items} bind:order={picked} upLabel={L.moveUp} downLabel={L.moveDown} />
					<button class="g-btn wide" disabled={picked.length !== q.items.length} onclick={() => answer({ order: picked })}>{L.send}</button>
				</div>
			{/if}
		{:else if gs.state === 'reveal' && gs.result?.poll}
			<main class="center" in:scale={{ start: 0.9, duration: 420, easing: backOut }}>
				<div class="g-box card msg">
					{#if gs.result.voted}
						<p class="huge">{L.pollResults}</p>
					{:else}
						<p class="huge">{L.noVote}</p>
						<p>{L.pollResults}</p>
					{/if}
				</div>
			</main>
		{:else if gs.state === 'reveal' && gs.result}
			<main class="center result" in:scale={{ start: 0.9, duration: 420, easing: backOut }} class:good={gs.result.correct} class:bad={!gs.result.correct && !gs.result.missed}>
				<div class="g-box card msg">
					<p class="huge">{gs.result.missed ? L.missed : gs.result.correct ? L.correct : L.wrong}</p>
					{#if goodAnswerLine}<p class="good-answer">{goodAnswerLine}</p>{/if}
					<!-- Wyjaśnienie poprawnej odpowiedzi (#126) – serwer wysyła je dopiero w fazie reveal. -->
					{#if gs.solution?.explanation}
						<p class="explanation">{gs.solution.explanation}</p>
						{#if gs.solution.explanationTranslation}<p class="explanation translation">{gs.solution.explanationTranslation}</p>{/if}
					{/if}
					<!-- result.points zawiera bonus – tu pokazujemy osobno punkty za odpowiedź i bonus za serię -->
					{#if gs.result.points - gs.result.bonus > 0}<p class="g-chip plus">+{pts(gs.result.points - gs.result.bonus)}</p>{/if}
					{#if gs.result.bonus > 0}<p>{L.streak} {gs.me.streak} · +{gs.result.bonus} {L.bonus}</p>{/if}
					{#if gs.result.value != null && gs.solution?.value != null}
						<!-- Dwa osobne wiersze: bez „·” zawijającej się na koniec linii. -->
						<div class="slider-res">
							<p>{L.yourAnswer}: <b>{withUnit(pts(gs.result.value), gs.solution.unit, gs.solution.unitPosition)}</b></p>
							<p>{L.correctAnswer}: <b>{withUnit(pts(gs.solution.value), gs.solution.unit, gs.solution.unitPosition)}</b></p>
						</div>
					{/if}
					{#if gs.rank}<p class="rank">{L.atPlace(gs.rank)}</p>{/if}
				</div>
			</main>
		{:else if gs.state === 'ended' && gs.winnersPending}
			<!-- Plansza zwycięzców trwa (#274): bez miejsca i punktów, zachęta do patrzenia na ekran. Gdy serwer odsłoni
			     wyniki, ten blok znika, a niżej pojawia się zwykły ekran końcowy z medalem i rankingiem. -->
			<main class="center" in:fly={{ y: 24, duration: 380 }}>
				<div class="g-box card msg suspense" data-testid="winners-pending">
					<span class="suspense-icon"><Icon name="screen" size="3.6rem" /></span>
					<p class="huge">{L.watchScreen}</p>
					<p>{L.resultsSoon}</p>
				</div>
			</main>
		{:else if gs.state === 'leaderboard' || gs.state === 'ended'}
			<main class="center" in:fly={{ y: 24, duration: 380 }}>
				<div class="g-box card msg">
					{#if gs.state === 'ended'}<p class="huge">{L.gameOver}</p>{/if}
					<!-- Koniec gry, pierwsza trójka: medal zawieszony u dołu awatara (jak na planszy TV), miejsce podane raz – niżej. -->
					{#if gs.me.avatar != null}
						<div class="medal-wrap" class:hung={gs.state === 'ended' && !!gs.rank && gs.rank <= 3}>
							<Avatar id={gs.me.avatar} size="4.5rem" animated />
							{#if gs.state === 'ended' && gs.rank && gs.rank <= 3}<span class="hang"><span class="hang-in" in:scale={{ start: 0.3, duration: 700, delay: 300, easing: backOut }}><Medal place={gs.rank} size="2.6rem" /></span></span>{/if}
						</div>
					{/if}
					{#if gs.rank}
						{#if gs.me.avatar == null && gs.state === 'ended' && gs.rank <= 3}<div class="medal-wrap" in:scale={{ start: 0.3, duration: 700, delay: 300, easing: backOut }}><Medal place={gs.rank} size="5rem" /></div>{/if}
						<!-- „Twoje miejsce / 3 z 51”: liczba bez kropki (kropka to polski liczebnik porządkowy), dopisek mniejszy i jaśniejszy. -->
						<p class="your-place">{L.yourPlace}</p>
						<p class="place-line"><span class="place">{gs.rank}</span>{#if gs.players}{' '}<span class="of">{L.ofPlayers(gs.players)}</span>{/if}</p>
						<!-- Zmiana miejsca tylko na własnym telefonie: awans na zielono, spadek spokojnie (bez czerwieni i strzałki w dół). -->
						{#if gs.state === 'leaderboard' && gs.prevRank != null && gs.prevRank !== gs.rank}
							{#if gs.prevRank > gs.rank}
								<p class="moved up"><Icon name="up" weight={3} />{L.movedUp(gs.prevRank - gs.rank)}</p>
							{:else}
								<p class="moved was">{L.wasPlace(gs.prevRank)}</p>
							{/if}
						{/if}
					{/if}
					<p class="g-chip">{pts(gs.me.score)} {L.points(gs.me.score)}</p>
					{#if gs.state !== 'ended'}
						{#if gs.rank === 1}
							<p>{L.leader}</p>
						{:else if gs.rank && gs.behindBy === 0}
							<p>{L.tied}</p>
						{:else if gs.rank && gs.behindBy}
							<p>{L.toMoveUp(gs.behindBy, pts(gs.behindBy))}</p>
						{/if}
					{:else}
						<p>{L.thanks}</p>
					{/if}
				</div>
				{#if gs.state === 'ended' && endRows.length}
					<div class="g-box card ranks">
						{#if allRows}
							<ol class="rows all">
								{#each allRows as r (r.rank)}{@render row(r)}{/each}
							</ol>
							<button type="button" class="linkish" onclick={() => (allRows = null)}>{L.hideAll}</button>
						{:else}
							<ol class="rows">
								{#each endRows as r, i (r ? r.rank : `gap-${i}`)}
									{#if r}{@render row(r)}{:else}<li class="gap" aria-hidden="true">⋯</li>{/if}
								{/each}
							</ol>
							{#if (gs.players ?? 0) > endRows.filter(Boolean).length}
								<button type="button" class="g-btn ghost" onclick={showAll} disabled={loadingAll}>{L.showAll(gs.players ?? 0)}</button>
							{/if}
						{/if}
					</div>
				{/if}
			</main>
		{/if}
	{/if}
</div>

<style>
	:global(body) { margin: 0; overscroll-behavior: none; }
	.play {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
		/* Tło na całą szerokość okna; treść w kolumnie (telefon → tablet → komputer). */
		--col: 560px;
	}
	.play > :not(.offline):not(.toast):not(.snow):not(.sr-only) { width: 100%; max-width: var(--col); margin-inline: auto; }
	.card { max-width: 480px; }
	@media (min-width: 700px) {
		.play { --col: 720px; gap: 16px; padding-top: 28px; padding-bottom: 28px; }
		.prompt { font-size: 1.8rem; }
		.tiles { min-height: 46vh; }
		.tiles .g-tile { font-size: 1.4rem; }
	}
	@media (min-width: 1100px) {
		.play { --col: 900px; }
		.prompt { font-size: 2.1rem; }
	}
	/* Wybór języka: mała pigułka w prawym górnym rogu kolumny (w przepływie strony – nie zasłania tytułu). */
	.langrow { display: flex; justify-content: flex-end; }
	.langpick { position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; min-height: 44px; border-radius: 999px; background: var(--surface); color: var(--text); border: 2px solid rgba(0, 0, 0, 0.12); font-weight: 800; font-size: 0.95rem; }
	.langpick select { appearance: none; -webkit-appearance: none; border: 0; background: transparent; color: inherit; font: inherit; padding: 0; margin: 0; min-height: 40px; cursor: pointer; }
	.langpick select:focus-visible { outline: none; }
	.langpick:focus-within { outline: 3px solid var(--focus); outline-offset: 3px; }
	.langpick :global(.icon) { flex: none; pointer-events: none; }
	.center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; }
	.card { width: 100%; padding: 22px; display: flex; flex-direction: column; gap: 14px; }
	.logo { max-height: 64px; max-width: 70%; }
	.big-label { font-size: 1.3rem; font-weight: 900; }
	.pin { font-size: 2.2rem; text-align: center; letter-spacing: 0.25em; font-variant-numeric: tabular-nums; }
	/* Wąskie telefony (320 px): mniejszy odstęp między cyframi i padding – cały PIN i „000 000” mieszczą się w polu. */
	@media (max-width: 359px) { .pin { letter-spacing: 0.12em; padding-inline: 0.4em; } }
	.wide { width: 100%; }
	.join-bar { position: sticky; bottom: 0; z-index: 5; margin: 0 -22px -22px; padding: 12px 22px max(16px, env(safe-area-inset-bottom)); background: var(--surface); border-top: 2px solid rgba(0, 0, 0, 0.1); border-radius: 0 0 var(--radius) var(--radius); }
	.hint.left { text-align: left; }
	.hint { text-align: center; font-weight: 600; opacity: 0.8; margin: 0; }
	.err { background: #fff; color: #b0001e; border: 2px solid #b0001e; padding: 10px 12px; font-weight: 800; margin: 0; }
	.title { font-size: 1.6rem; margin: 0; text-align: center; }
	.nick-show { font-size: 1.8rem; font-weight: 900; text-align: center; padding: 8px 0; display: flex; align-items: center; justify-content: center; gap: 0.35em; }
	/* Nick zawija się między słowami, nie w środku słowa (obok postaci jest mniej miejsca). */
	.nick-show span { flex: 0 1 auto; min-width: 0; overflow-wrap: break-word; }
	@media (max-width: 519px) { .nick-show { font-size: 1.55rem; } }
	.linkish { background: none; border: 0; font: inherit; font-weight: 700; text-decoration: underline; color: inherit; cursor: pointer; padding: 6px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 0.4em; }
	/* „Wpisz własny nick” jako link pod „Wylosuj inny” (jak „Wylosuj inny” pod polem nicka): niższy niż przycisk,
	   więc przy 320×568 nie chowa się do połowy pod paskiem „Dołącz do gry”. Cel dotyku ≥ 44 px z .linkish.
	   Na wąskich ekranach mniejsze odstępy w formularzu i link bliżej „Wylosuj inny” (padding linku daje odstęp). */
	@media (max-width: 359px) {
		.nick-show { font-size: 1.35rem; padding: 4px 0; }
		form.card { gap: 10px; }
		.own-nick { margin-top: -6px; }
	}
	.msg { text-align: center; }
	.msg p { margin: 0; }
	.msg .g-chip { align-self: center; }
	.huge { font-size: 1.9rem; font-weight: 900; }
	.top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
	.nick { max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; }
	.qhead { display: flex; justify-content: space-between; font-weight: 800; }
	.secs { font-size: 1.4rem; font-variant-numeric: tabular-nums; }
	.bar { height: 10px; background: rgba(0, 0, 0, 0.12); border-radius: var(--radius); overflow: hidden; }
	.bar div { height: 100%; background: var(--accent); transition: width 0.2s linear; }
	.prompt { font-size: 1.45rem; margin: 4px 0 0; line-height: 1.2; }
	.translation { margin: 0; font-weight: 600; opacity: 0.8; }
	.look-image { display: flex; align-items: center; justify-content: center; gap: 0.5em; margin: 0; padding: 0.6em 0.9em; font-weight: 800; text-align: center; }
	.tiles { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; min-height: 52vh; }
	.tiles.text { grid-template-columns: 1fr; }
	.tiles.two:not(.text) { grid-template-columns: 1fr; }
	.tiles .g-tile { justify-content: center; padding: 14px; font-size: 1.25rem; min-height: 72px; }
	.tiles.text .g-tile { justify-content: flex-start; }
	.tile-text { word-break: break-word; }
	.stack { display: flex; flex-direction: column; gap: 12px; }
	.row { display: flex; gap: 10px; }
	.grow { flex: 1; }
	.result.good :global(.g-box) { background: var(--a3); }
	.result.bad :global(.g-box) { background: var(--a0); }
	/* „Czas minął” (result.missed) bez klasy .bad – zwykła karta (--surface), bo brak odpowiedzi to nie pomyłka. */
	.slider-res { display: flex; flex-direction: column; gap: 2px; }
	.slider-res b { white-space: nowrap; }
	.good-answer { font-weight: 700; overflow-wrap: anywhere; }
	.explanation { margin: 0.4em 0 0; line-height: 1.35; overflow-wrap: anywhere; }
	.plus { align-self: center; font-size: 1.6rem; }
	.cd { width: 7rem; height: 7rem; border-radius: 50%; display: grid; place-items: center; font-size: 3.4rem; font-weight: 900; background: var(--accent); font-variant-numeric: tabular-nums; }
	.tiles .g-tile.thumb { justify-content: center; flex-direction: column; gap: 4px; }
	.thumb-label { font-size: 1rem; font-weight: 700; line-height: 1.2; }
	.tiles.pics .g-tile { flex-direction: column; justify-content: center; gap: 6px; padding: 8px; }
	.pic { width: 100%; flex: 1; min-height: 0; max-height: 22vh; object-fit: contain; background: #fff; border-radius: 6px; }
	.small-label { font-size: 1rem; }
	.member { font-size: 1.05rem; }
	.talk-list { list-style: none; margin: 0; padding: 0; width: 100%; display: grid; gap: 8px; }
	.talk-img { height: 56px; max-width: 40%; object-fit: contain; background: #fff; border-radius: 6px; margin-right: 10px; }
	.talk-list li { padding: 10px 14px; font-weight: 800; justify-content: flex-start; min-height: 0; cursor: default; }
	.slider-q { gap: 20px; }
	.slider-val { font-size: 2.6rem; font-weight: 900; padding: 8px 24px; margin: 0; font-variant-numeric: tabular-nums; }
	.range { width: 100%; height: 14px; margin: 18px 0; -webkit-appearance: none; appearance: none; background: rgba(0, 0, 0, 0.15); border-radius: 7px; touch-action: none; }
	.range::-webkit-slider-thumb { -webkit-appearance: none; width: 44px; height: 44px; border-radius: 50%; background: var(--accent); border: 3px solid #111; cursor: grab; }
	.range::-moz-range-thumb { width: 44px; height: 44px; border-radius: 50%; background: var(--accent); border: 3px solid #111; cursor: grab; }
	.range-ends { width: 100%; display: flex; justify-content: space-between; font-weight: 700; opacity: 0.8; }
	/* 5 kolumn na telefonie (kafelki ≥ 40 px dla dzieci), 8 na szerszym ekranie. minmax(0, 1fr) + min-width: 0 – kafelki nigdy nie
	   rozpychają siatki (iOS Safari); wysokość z szerokości obrazka, bez procentowej wysokości SVG. */
	.avatars { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin-bottom: 4px; }
	@media (min-width: 520px) { .avatars { grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 8px; } }
	/* Telefon: jeden rząd przewijany w bok (ucięta ostatnia postać podpowiada, że jest ich więcej) – dzięki temu
	   nick i „Dołącz do gry” mieszczą się na ekranie nawet na iPhonie SE. Odstęp u góry na znaczek ✓. */
	@media (max-width: 519px) {
		.avatars { display: flex; overflow-x: auto; scroll-snap-type: x proximity; gap: 8px; margin: 0 -22px 4px; padding: 10px 22px 8px; scrollbar-width: none; }
		.avatars::-webkit-scrollbar { display: none; }
		/* Stała szerokość i padding w px – procentowy padding liczy się od szerokości całego rzędu. */
		.avatars .av { flex: 0 0 68px; padding: 8px; scroll-snap-align: center; }
	}
	/* Wybrana postać: wyraźnie w każdym motywie (kolor akcentu, czarna ramka, znaczek ✓), pozostałe przygaszone. */
	.av { position: relative; border: 3px solid transparent; border-radius: 12px; background: rgba(0, 0, 0, 0.04); padding: 6%; margin: 0; cursor: pointer; display: block; width: 100%; min-width: 0; min-height: 0; height: auto; line-height: 0; box-shadow: none; opacity: 0.55; transition: opacity 0.15s, transform 0.15s, background 0.15s; }
	/* Margines wokół rysunku: uszy (zając, lis) i kołysanie wybranej postaci nie dotykają ramki. */
	.av :global(svg) { display: block; width: 100%; height: auto; overflow: visible; }
	.av.sel { opacity: 1; border-color: #111; background: var(--accent, #ffc93c); transform: scale(1.06); box-shadow: 0 3px 0 #111; }
	.av-check { position: absolute; top: -7px; right: -7px; width: 20px; height: 20px; border-radius: 50%; background: #111; color: #fff; display: flex; align-items: center; justify-content: center; line-height: 1; font-size: 14px; }
	@media (prefers-reduced-motion: reduce) { .av, .av.sel { transition: none; transform: none; } }
	.nick { display: inline-flex; align-items: center; gap: 6px; }
	.nick-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.medal-wrap { display: flex; justify-content: center; }
	/* Medal zawieszony u dołu awatara: wstążka na postaci, krążek wystaje pod spód (margines, żeby nie dotykał „Twoje miejsce”). */
	.medal-wrap.hung { position: relative; align-self: center; margin-bottom: 1.1rem; }
	.hang { position: absolute; left: 50%; bottom: -1.4rem; transform: translateX(-50%); }
	.hang-in { display: block; filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.25)); }
	.toast { position: fixed; left: 50%; bottom: max(20px, env(safe-area-inset-bottom)); transform: translateX(-50%); width: min(92vw, 420px); background: #111; color: #fff; padding: 12px 16px; border-radius: 12px; font-weight: 700; text-align: center; z-index: 20; }
	/* Etykieta spokojna (nie nagłówek), żeby główna była liczba; blisko liczby, do której należy. */
	.msg .your-place { font-size: 0.95rem; font-weight: 700; margin-bottom: -4px; color: #5c5c66; color: color-mix(in srgb, currentColor 70%, transparent); }
	.place-line { display: flex; justify-content: center; align-items: baseline; gap: 0.3em; flex-wrap: wrap; }
	.place { font-size: 4rem; font-weight: 900; line-height: 1; font-variant-numeric: tabular-nums; }
	/* Dopisek „z 51”: duży tekst pogrubiony (≥ 18,7 px), 65% koloru tekstu karty – kontrast jak w .moved.was. */
	.place-line .of { font-size: 1.4rem; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; color: #5c5c66; color: color-mix(in srgb, currentColor 65%, transparent); }
	/* Zmiana miejsca: jeden wiersz także na 320 px. Awans – zielony jak na ekranie prowadzącego, poprzednie miejsce – szary tekst. */
	.msg .moved { align-self: center; display: inline-flex; align-items: center; gap: 0.35em; white-space: nowrap; font-size: 0.95rem; font-weight: 800; }
	.msg .moved.up { color: #1f8f3a; background: #e6f7ea; border-radius: 999px; padding: 0.15em 0.7em; }
	/* currentColor = kolor tekstu karty (w stylu kolorowym --text bywa biały, a karta jest jasna). */
	.msg .moved.was { font-weight: 700; color: #5c5c66; color: color-mix(in srgb, currentColor 65%, transparent); }
	/* Koniec gry: pierwsza trójka i okolice gracza, pełna lista na żądanie. */
	.ranks { gap: 10px; }
	.rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
	.rows.all { max-height: 55vh; overflow-y: auto; overscroll-behavior: contain; }
	.rows li { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; font-weight: 700; }
	.rows li.me { background: var(--accent); color: #111; }
	.rows .rk { min-width: 2.6ch; text-align: right; font-variant-numeric: tabular-nums; }
	/* Pełny nick (do 20 znaków): zawija się do 2 linii zamiast wielokropka. */
	.rows .nk { flex: 1; min-width: 0; overflow: hidden; overflow-wrap: anywhere; line-height: 1.2; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
	.rows .pt { flex: none; white-space: nowrap; }
	/* 320 px: węższe odstępy, więcej miejsca na nick. */
	@media (max-width: 359px) {
		.ranks { padding: 14px 10px; }
		.rows li { gap: 6px; padding: 6px 8px; }
		.rows .rk { min-width: 2ch; }
	}
	/* „Ty” jako mała plakietka obok nicka (spacja przed kropką ginęła przy kompilacji – „Beaver· Ty”). */
	.rows .nk small.you { display: inline-block; margin-left: 0.45em; padding: 0.1em 0.5em; border-radius: 999px; background: rgba(0, 0, 0, 0.12); font-size: 0.72em; font-weight: 700; vertical-align: 0.15em; }
	.rows .pt { font-variant-numeric: tabular-nums; }
	.rows .gap { justify-content: center; padding: 0; opacity: 0.5; letter-spacing: 0.2em; }
	.rank { font-weight: 800; }
	/* „Patrz na ekran!” (#274): ikona w kole akcentu, spokojne pulsowanie; przy ograniczonym ruchu stoi. */
	.suspense { align-items: center; padding-block: 32px; }
	.suspense-icon { display: grid; place-items: center; width: 6.5rem; height: 6.5rem; border-radius: 50%; background: var(--accent); color: #111; margin-bottom: 4px; animation: suspense-pulse 1.8s ease-in-out infinite; }
	@keyframes suspense-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08); } }
	@media (prefers-reduced-motion: reduce) { .suspense-icon { animation: none; } }
	.offline { position: sticky; top: 0; align-self: stretch; border-radius: 10px; text-align: center; background: #111; color: #fff; padding: 6px; font-weight: 700; z-index: 10; }
	/* Obramowanie aktywnego elementu: wspólne dla całej gry w game.css (--focus / --focus-card). */
	.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
	/* Ekran PIN bez logo motywu: ikona aplikacji i nazwa, umiarkowanie (karta PIN ma zostać najważniejsza). */
	.brand { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.5rem; font-weight: 900; line-height: 1; }
	.brand img { flex: none; width: 44px; height: 44px; }
	/* Poczekalnia: postać i nick gracza nad „Jesteś w grze!”. */
	.me-card { display: flex; flex-direction: column; align-items: center; gap: 4px; }
	.msg .me-nick { font-size: 1.5rem; font-weight: 900; line-height: 1.2; overflow-wrap: anywhere; margin-top: 4px; }
	.msg .me-seen { font-size: 0.95rem; font-weight: 700; color: #5c5c66; color: color-mix(in srgb, currentColor 70%, transparent); }
	/* „Twoja odpowiedź”: mały kafelek w kolorze i z kształtem wybranej odpowiedzi (to nie przycisk). */
	.mine { display: flex; flex-direction: column; align-items: center; gap: 6px; }
	.mine-label { font-size: 0.95rem; font-weight: 700; color: #5c5c66; color: color-mix(in srgb, currentColor 70%, transparent); }
	.mine-tile { display: inline-flex; max-width: 100%; justify-content: center; padding: 8px 14px; font-size: 1.15rem; box-shadow: var(--shadow-sm); cursor: default; }
	.mine-tile:active { transform: none; }
	.mine-img { height: 40px; max-width: 35%; object-fit: contain; background: #fff; border-radius: 6px; }
	.mine-value { max-width: 100%; padding: 6px 14px; font-size: 1.3rem; font-weight: 900; border: 2px solid rgba(0, 0, 0, 0.15); border-radius: var(--radius); background: rgba(0, 0, 0, 0.05); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
	/* Suwak, którego gracz nie ruszył: wartość jaśniej (kontrast ok. 4,5:1 na jasnej karcie) i podpowiedź. */
	.slider-val.untouched span { opacity: 0.6; }
	.slider-hint { margin: 0 0 -8px; font-weight: 800; text-align: center; }
</style>

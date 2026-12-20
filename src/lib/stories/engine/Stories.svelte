<script lang="ts" generics="S extends StorySlide">
	/**
	 * Silnik stories (wspólny dla wszystkich wydań): slajd 9:16, paski postępu, auto-przejście, dotyk
	 * (lewa ⅓ wstecz, reszta dalej, przytrzymanie = pauza), strzałki i klawisze, przejście kołem od miejsca
	 * dotknięcia, rozmyte tło w kolorach slajdu, prefers-reduced-motion, dźwięk wydania z wyciszeniem (sound.ts). Bez kolorów, tekstów i treści slajdów –
	 * te daje wydanie (src/lib/stories/editions/<rok>/).
	 * Każde wejście na slajd montuje jego treść od nowa, więc animacje wejścia (CSS) zaczynają się od początku.
	 */
	import { onMount, type Component } from 'svelte';
	import Icon from '#lib/Icon.svelte';
	import type { StoryApi, StoryLabels, StorySlide } from './types.js';
	import { createStorySound, readMuted, slideTick, writeMuted, type StorySound, type StorySounds } from './sound.js';

	let { slides, Slide, labels, title, closeHref, sounds }: {
		slides: S[];
		Slide: Component<{ slide: S; api: StoryApi }>;
		labels: StoryLabels;
		title: string;
		closeHref: string;
		/** Dźwięki wydania (#309); bez nich – cisza i bez przycisku wyciszenia. */
		sounds?: StorySounds;
	} = $props();

	const HOLD_MS = 220;
	const OUT_MS = 700;

	let cur = $state(0);
	/** Poprzedni slajd – widoczny pod nowym, dopóki koło go nie zakryje. */
	let prev = $state(-1);
	/** Licznik wejść na slajd: klucz {#key}, który montuje treść od nowa. */
	let visits = $state<number[]>([]);
	let paused = $state(false);
	let reduced = $state(false);
	let progress = $state(0);
	let origin = $state({ x: '90%', y: '50%' });
	let phone: HTMLElement | undefined = $state();

	let elapsed = 0;
	let t0 = 0;
	let outTimer: ReturnType<typeof setTimeout> | undefined;

	const slide = $derived(slides[cur] ?? slides[0]);
	// Dźwięk startuje dopiero w onMount (na serwerze go nie ma) i gra po pierwszym geście (patrz gesture()).
	const hasSound = $derived(!!sounds && Object.values(sounds).some(Boolean));
	let muted = $state(false);
	let snd: StorySound | null = null;
	/** API dla treści slajdu i: wszystkie slajdy są zamontowane naraz, więc tyknięcie gra tylko z bieżącego. */
	const apiFor = (i: number): StoryApi => ({
		go: (j) => show(j),
		get paused() {
			return paused;
		},
		tick: slideTick(i, () => cur, () => snd?.play('tick'))
	});

	function setPause(p: boolean) {
		if (p === paused) return;
		if (p) elapsed += performance.now() - t0;
		else t0 = performance.now();
		paused = p;
		snd?.hold(p);
	}

	function toggleMute() {
		muted = !muted;
		writeMuted(muted);
		snd?.setMuted(muted);
	}
	/** Pierwszy gest uruchamia dźwięk (iOS blokuje autoodtwarzanie); kolejne budzą AudioContext, jeśli system go wstrzymał. */
	const gesture = () => snd?.unlock();

	function show(i: number, at?: { x: number; y: number }) {
		i = Math.max(0, Math.min(slides.length - 1, i));
		if (i === cur) return;
		const back = i < cur;
		const r = phone?.getBoundingClientRect();
		origin = at && r && r.width && r.height
			? { x: `${((at.x - r.left) / r.width) * 100}%`, y: `${((at.y - r.top) / r.height) * 100}%` }
			: { x: back ? '10%' : '90%', y: '50%' };
		clearTimeout(outTimer);
		prev = reduced ? -1 : cur;
		if (!reduced) outTimer = setTimeout(() => (prev = -1), OUT_MS);
		visits[i] = (visits[i] ?? 0) + 1;
		// Fokus w opuszczanym slajdzie (np. po „Zaczynamy” albo „Jeszcze raz”) przenosimy na region stories:
		// inaczej Spacja trafia w ukryty przycisk i nie pauzuje (a czytnik ekranu zostaje na niewidocznym elemencie).
		const fa = document.activeElement;
		if (phone && fa instanceof HTMLElement && fa !== phone && phone.contains(fa) && fa.closest('.slide')) phone.focus({ preventScroll: true });
		cur = i;
		if (paused) snd?.hold(false);
		paused = false;
		snd?.play('slide');
		if (i === slides.length - 1) snd?.play('finale');
		elapsed = 0;
		progress = 0;
		t0 = performance.now();
	}

	/** Bieżący slajd ma auto-przejście (nie przy ograniczonym ruchu). */
	const timed = $derived(!!slide?.duration && !reduced);
	const fill = (j: number) => (j < cur ? 1 : j > cur ? 0 : timed ? progress : 1);

	onMount(() => {
		const mq = matchMedia('(prefers-reduced-motion: reduce)');
		const onMq = () => (reduced = mq.matches);
		onMq();
		mq.addEventListener('change', onMq);
		if (hasSound) {
			muted = readMuted();
			snd = createStorySound(sounds, muted);
			snd.setHidden(document.hidden);
		}
		// Faza przechwytywania: dźwięk rusza, zanim dotknięcie zmieni slajd (szum przejścia gra już przy pierwszym).
		const opts = { capture: true };
		for (const ev of ['pointerup', 'click', 'keydown', 'touchend'] as const) window.addEventListener(ev, gesture, opts);
		t0 = performance.now();
		let raf = requestAnimationFrame(function tick(now) {
			const dur = slides[cur]?.duration ?? 0;
			if (dur && !paused && !reduced && !document.hidden) {
				const e = elapsed + (now - t0);
				progress = Math.min(1, e / dur);
				if (e >= dur) show(cur + 1);
			}
			raf = requestAnimationFrame(tick);
		});
		// Karta w tle: zatrzymuje się tylko licznik slajdu (animacje CSS przeglądarka wstrzymuje sama).
		const onVis = () => {
			snd?.setHidden(document.hidden);
			if (paused) return;
			if (document.hidden) elapsed += performance.now() - t0;
			else t0 = performance.now();
		};
		document.addEventListener('visibilitychange', onVis);
		return () => {
			cancelAnimationFrame(raf);
			clearTimeout(outTimer);
			clearTimeout(holdT);
			mq.removeEventListener('change', onMq);
			document.removeEventListener('visibilitychange', onVis);
			for (const ev of ['pointerup', 'click', 'keydown', 'touchend'] as const) window.removeEventListener(ev, gesture, opts);
			// Zamknięcie (X) i przejście na inną stronę: muzyka płynnie cichnie i staje.
			snd?.stop();
			snd = null;
		};
	});

	// Dotyk: lewa trzecia część = wstecz, reszta = dalej, przytrzymanie = pauza (puszczenie wznawia, bez przejścia).
	let holdT: ReturnType<typeof setTimeout> | undefined;
	let down = false;
	let held = false;
	function onDown(e: PointerEvent) {
		if (e.button > 0) return;
		down = true;
		held = false;
		clearTimeout(holdT);
		holdT = setTimeout(() => {
			held = true;
			setPause(true);
		}, HOLD_MS);
	}
	function onUp(e: PointerEvent) {
		if (!down) return;
		down = false;
		clearTimeout(holdT);
		if (held) {
			held = false;
			setPause(false);
			return;
		}
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const at = { x: e.clientX, y: e.clientY };
		if (e.clientX - r.left < r.width / 3) show(cur - 1, at);
		else show(cur + 1, at);
	}
	function onCancel() {
		down = false;
		clearTimeout(holdT);
		if (held) {
			held = false;
			setPause(false);
		}
	}

	function onKey(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			show(cur + 1);
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			show(cur - 1);
		} else if (e.key === ' ' && !(e.target instanceof Element && e.target.closest('button, a, input, textarea, select'))) {
			e.preventDefault();
			setPause(!paused);
		}
	}
</script>

<svelte:window onkeydown={onKey} />

<div class="stories">
	<div class="bg" style:background-color={slide?.bg} aria-hidden="true">
		<div class="blob b1" style:background-color={slide?.blobs[0]} style:transform="translate({(cur % 3) * 6}vmax, {(cur % 2) * 8}vmax)"></div>
		<div class="blob b2" style:background-color={slide?.blobs[1]} style:transform="translate({-(cur % 2) * 8}vmax, {-(cur % 3) * 5}vmax)"></div>
	</div>
	<div class="stage">
		<button class="side" type="button" aria-label={labels.prev} disabled={cur === 0} onclick={() => show(cur - 1)}><Icon name="back" size="22px" /></button>
		<div
			class="phone"
			bind:this={phone}
			role="region"
			aria-roledescription={labels.roledescription}
			aria-label={labels.region}
			tabindex="-1"
			data-current={cur}
			data-paused={paused ? 'true' : 'false'}
			style:--ps={paused ? 'paused' : 'running'}
		>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="tap" onpointerdown={onDown} onpointerup={onUp} onpointercancel={onCancel} onpointerleave={onCancel} oncontextmenu={(e) => e.preventDefault()}></div>
			<div class="bars" style:color={slide?.fg} aria-hidden="true">
				{#each slides as s, j (s.id)}<i><b style:width="{fill(j) * 100}%"></b></i>{/each}
			</div>
			<div class="top" style:color={slide?.fg}>
				<span class="brand"><img src="/icons/icon.svg" alt="" width="24" height="24" />{title}</span>
				<span class="acts">
					{#if hasSound}
						<button class="ib mute" type="button" aria-label={muted ? labels.unmute : labels.mute} data-muted={muted ? 'true' : 'false'} onclick={toggleMute}><Icon name={muted ? 'soundOff' : 'sound'} size="20px" /></button>
					{/if}
					<button class="ib" type="button" aria-label={paused ? labels.resume : labels.pause} onclick={() => setPause(!paused)}><Icon name={paused ? 'play' : 'pause'} size="20px" /></button>
					<a class="ib" href={closeHref} aria-label={labels.close}><Icon name="close" size="22px" /></a>
				</span>
			</div>
			{#each slides as s, i (s.id)}
				<section
					class="slide"
					class:on={i === cur}
					class:out={i === prev && i !== cur}
					aria-label={s.label}
					aria-hidden={i !== cur}
					inert={i !== cur}
					data-index={i}
					style:background-color={s.bg}
					style:color={s.fg}
					style:--cx={origin.x}
					style:--cy={origin.y}
				>
					{#key visits[i] ?? 0}
						<Slide slide={s} api={apiFor(i)} />
					{/key}
				</section>
			{/each}
		</div>
		<button class="side" type="button" aria-label={labels.next} disabled={cur === slides.length - 1} onclick={() => show(cur + 1)}><Icon name="next" size="22px" /></button>
	</div>
</div>

<style>
	.stories {
		position: fixed; inset: 0; z-index: 50; overflow: hidden; background: #000; color: #fff;
		/* iOS: przytrzymanie nie zaznacza tekstu ani nie otwiera menu, dotknięcie bez szarego podświetlenia. */
		-webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
	}
	.bg { position: absolute; inset: 0; overflow: hidden; transition: background-color 0.8s cubic-bezier(0.22, 1, 0.36, 1); }
	.blob { position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%; filter: blur(90px); opacity: 0.75; transition: background-color 0.9s cubic-bezier(0.22, 1, 0.36, 1), transform 1.6s cubic-bezier(0.22, 1, 0.36, 1); }
	.b1 { left: -20vmax; top: -25vmax; }
	.b2 { right: -25vmax; bottom: -30vmax; }
	.stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 28px; padding: 16px; }
	/* Na dużym ekranie slajd 9:16 na środku; szerokość z wysokości okna, ale z miejscem na strzałki po bokach. */
	.phone {
		position: relative; flex: none; aspect-ratio: 9 / 16;
		width: min(calc((100vh - 32px) * 9 / 16), 506px, calc(100vw - 184px));
		width: min(calc((100dvh - 32px) * 9 / 16), 506px, calc(100vw - 184px));
		border-radius: 22px; overflow: hidden; box-shadow: 0 30px 80px rgb(0 0 0 / 0.45);
		container-type: size;
	}
	.side { flex: none; width: 48px; height: 48px; padding: 0; border-radius: 50%; border: 0; background: rgb(255 255 255 / 0.16); color: #fff; display: grid; place-items: center; cursor: pointer; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
	@media (hover: hover) { .side:hover:not(:disabled) { background: rgb(255 255 255 / 0.28); } }
	.phone:focus { outline: none; }
	.side:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
	.side:disabled { opacity: 0.3; cursor: default; }
	/* Telefon: slajd na cały ekran, bez strzałek (dotyk). */
	@media (max-width: 640px) {
		.stage { padding: 0; }
		.phone { width: 100vw; height: 100vh; height: 100dvh; aspect-ratio: auto; border-radius: 0; box-shadow: none; }
		.side { display: none; }
	}
	/* touch-action: none – przytrzymanie z lekkim ruchem palca nie kończy się przewijaniem (pointercancel). */
	.tap { position: absolute; inset: 0; z-index: 1; touch-action: none; cursor: pointer; }
	.bars { position: absolute; z-index: 5; left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right)); top: calc(10px + env(safe-area-inset-top)); display: flex; gap: 4px; pointer-events: none; }
	.bars i { flex: 1; height: 3px; border-radius: 2px; background: rgb(127 127 127 / 0.35); overflow: hidden; }
	.bars b { display: block; height: 100%; background: currentColor; }
	.top { position: absolute; z-index: 5; left: max(16px, env(safe-area-inset-left)); right: max(8px, env(safe-area-inset-right)); top: calc(18px + env(safe-area-inset-top)); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; font-weight: 600; pointer-events: none; }
	.brand { display: flex; align-items: center; gap: 8px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.brand img { flex: none; width: 24px; height: 24px; border-radius: 6px; }
	.acts { display: flex; flex: none; pointer-events: auto; }
	.ib { width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; display: grid; place-items: center; cursor: pointer; }
	.ib:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }

	/* Slajd: miejsce na paski i górny pasek, wcięcia ekranu (notch, pasek „home”). Treść kliknięć nie łapie – idą do .tap;
	   przyciski i linki w treści działają normalnie. */
	.slide {
		position: absolute; inset: 0; z-index: 2; overflow: hidden; visibility: hidden; pointer-events: none;
		display: flex; flex-direction: column;
		padding: calc(84px + env(safe-area-inset-top)) max(28px, env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) max(28px, env(safe-area-inset-left));
	}
	.slide :global(:is(button, a)) { pointer-events: auto; }
	.slide.on { visibility: visible; z-index: 3; animation: wipe 0.65s cubic-bezier(0.7, 0, 0.2, 1); }
	.slide.out { visibility: visible; z-index: 2; }
	/* Nowy slajd rozlewa się kołem od miejsca dotknięcia (od boku przy strzałkach i klawiszach). */
	@keyframes wipe {
		from { clip-path: circle(0 at var(--cx, 90%) var(--cy, 50%)); }
		to { clip-path: circle(150% at var(--cx, 90%) var(--cy, 50%)); }
	}
	/* Ukryte slajdy są w DOM (treść dla czytnika, pomiary), ale ich animacje stoją – ruszają od nowa przy wejściu. */
	.slide:not(.on, .out) :global(*) { animation-play-state: paused; }
	/* Pauza zatrzymuje też animacje bieżącego slajdu. */
	.slide.on, .slide.on :global(*), .slide.on :global(*::before), .slide.on :global(*::after) { animation-play-state: var(--ps, running); }
	/* Ograniczony ruch: bez animacji i przejść, od razu stan końcowy (bez auto-przejścia – patrz tick()). */
	@media (prefers-reduced-motion: reduce) {
		.stories :global(*), .stories :global(*::before), .stories :global(*::after) { animation: none !important; transition: none !important; }
	}
</style>

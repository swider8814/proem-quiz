<script lang="ts">
	/** Wydanie 2026: treść jednego slajdu (start, gracze, kalendarz, rekord, pytania, podium, czas, autorzy, finał). Rozmiary względem slajdu (cqw/cqh – kontener w silniku). */
	import { tick } from 'svelte';
	import Icon from '#lib/Icon.svelte';
	import type { StoryApi } from '../../engine/types.js';
	import { GOLD, NAVY, type Slide2026 } from './index.js';
	import Giant from './Giant.svelte';
	import Words from './Words.svelte';
	import Count from './Count.svelte';
	import Ticker from './Ticker.svelte';

	let { slide, api }: { slide: Slide2026; api: StoryApi } = $props();

	/** Odcień ikony w tle: trochę jaśniejszy/ciemniejszy od tła slajdu. */
	const TONE: Record<string, string> = { [NAVY]: '#2c3260', '#1b4fb8': '#2a62d1', [GOLD]: '#e2a400', '#ffffff': '#e3ebfb', '#eef0f6': '#dfe3ee' };
	/** Kalendarz: dni z grami zapalają się po kolei, razem najwyżej ~1,4 s. */
	const calDelay = (k: number, lit: number) => `${(0.5 + k * Math.min(0.18, 1.4 / Math.max(1, lit))).toFixed(2)}s`;
	const CHIP = [[GOLD, NAVY], [NAVY, '#ffffff'], ['#1b4fb8', '#ffffff']];
	/** Podium: najpierw rośnie słupek 3, potem 2, na końcu 1. */
	const POD_DELAY: Record<number, number> = { 1: 0.9, 2: 0.5, 3: 0.2 };
	const tone = $derived(TONE[slide.bg] ?? 'rgb(127 127 127 / 0.15)');

	const CONF_COLORS = [GOLD, '#ffffff', '#4f8bff', '#ff8a00'];
	const confetti = Array.from({ length: 60 }, (_, i) =>
		`--x:${(i * 37) % 100}%;--c:${CONF_COLORS[i % 4]};--t:${2.6 + (i % 5) * 0.5}s;--d:${(i % 12) * 0.12}s;--r:${(i % 2 ? 1 : -1) * (180 + i * 13)}deg`
	);
	const fmt = (n: number, locale: string) => n.toLocaleString(locale);

	// Autorzy: tyle plakietek, ile mieści się w wysokości slajdu; reszta trafia do dopisku „i jeszcze X” (slajd się nie przewija).
	let shown = $state(Infinity);
	let authorsBody: HTMLDivElement | undefined = $state();
	let chipsEl: HTMLUListElement | undefined = $state();
	$effect(() => {
		if (slide.kind !== 'authors' || !authorsBody || !chipsEl) return;
		const ul = chipsEl, total = slide.chips.length;
		// offsetTop/offsetHeight pomijają transformacje, więc animacja wskakiwania nie zmienia pomiaru.
		const overflows = () => {
			const last = ul.lastElementChild as HTMLElement | null;
			return !!last && last.offsetTop + last.offsetHeight > ul.clientHeight + 1;
		};
		let busy = false, again = false, live = true;
		const fit = async () => {
			if (busy) { again = true; return; }
			busy = true;
			do {
				again = false;
				shown = total;
				await tick();
				while (live && shown > 0 && overflows()) {
					shown--;
					await tick();
				}
			} while (live && again);
			busy = false;
		};
		const ro = new ResizeObserver(() => void fit());
		ro.observe(authorsBody);
		void document.fonts?.ready.then(() => { if (live) void fit(); });
		return () => { live = false; ro.disconnect(); };
	});
</script>

<Giant name={slide.icon} edge={slide.edge} {tone} />

{#if slide.kind === 'start'}
	<div class="spark" aria-hidden="true"></div>
	<Ticker text={slide.tick} pos="top:13%" bg={GOLD} fg={NAVY} />
	<div class="body" style:--em={GOLD}>
		<p class="lead a">{slide.lead}</p>
		<h2 class="title"><Words parts={slide.title} delay={0.1} /></h2>
		<p class="sub a" style:--d=".2s">{slide.sub}</p>
		<button class="go a" type="button" style:--d=".3s" onclick={() => api.go(1)}>{slide.go}<Icon name="next" size="20px" /></button>
	</div>
{:else if slide.kind === 'players'}
	<Ticker text={slide.tick} pos="top:16%" rot="5deg" bg={NAVY} fg={GOLD} />
	<div class="body">
		<p class="lead a">{slide.lead}</p>
		<p class="big a" style:--d=".1s" style:--len={fmt(slide.value, slide.locale).length}><Count value={slide.value} locale={slide.locale} paused={api.paused} tick={api.tick} /></p>
		<h2 class="unit"><Words parts={[slide.unit]} delay={0.25} /></h2>
		<p class="sentence a" style:--d="1s">{slide.sentence}</p>
	</div>
{:else if slide.kind === 'calendar'}
	<div class="body tight">
		<p class="lead a">{slide.lead}</p>
		<h2 class="h"><Words parts={slide.title} delay={0.1} /></h2>
		<div class="a" style:--d=".2s" aria-hidden="true">
			{#if slide.big}
				<div class="month big-cal">
					<div class="wd">{#each slide.weekdays as w}<span>{w}</span>{/each}</div>
					<div class="cal">
						{#if slide.months[0].offset}<span class="x" style:grid-column="span {slide.months[0].offset}"></span>{/if}
						{#each slide.months[0].cells as k, i}
							<span class:g={k >= 0} class:best={i === slide.months[0].best} style:--d={k >= 0 ? calDelay(k, slide.lit) : null}>{i + 1}</span>
						{/each}
					</div>
				</div>
			{:else}
				<div class="year">
					{#each slide.months as m}
						<div class="mini">
							<span class="mn">{m.name}</span>
							<div class="cal">
								{#if m.offset}<span class="x" style:grid-column="span {m.offset}"></span>{/if}
								{#each m.cells as k, i}<span class:g={k >= 0} class:best={i === m.best} style:--d={k >= 0 ? calDelay(k, slide.lit) : null}></span>{/each}
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
		{#if slide.note}<p class="note a" style:--d="1.6s">{slide.note}</p>{/if}
	</div>
{:else if slide.kind === 'record'}
	<div class="body tight">
		<p class="lead a">{slide.lead}</p>
		<p class="big mid a" style:--d=".1s" style:--len={fmt(slide.value, slide.locale).length}><Count value={slide.value} locale={slide.locale} paused={api.paused} tick={api.tick} /></p>
		<h2 class="unit"><Words parts={[slide.unit]} delay={0.2} /></h2>
		<div class="crowd" aria-hidden="true">{#each Array.from({ length: slide.dots }) as _, i}<i style:--i={i}></i>{/each}</div>
		{#if slide.per}<p class="per a" style:--d="1.2s">{slide.per}</p>{/if}
		<p class="note clamp a" style:--d="1.8s">{slide.sentence}</p>
	</div>
{:else if slide.kind === 'questions'}
	<div class="body tight" style:--em={GOLD}>
		<p class="lead a">{slide.lead}</p>
		<div class="qs" aria-hidden="true">{#each slide.squares as hit, i}<i class:hit style:--i={i}></i>{/each}</div>
		{#if slide.per}<p class="per a" style:--d="1s">{slide.per}</p>{/if}
		<h2 class="h"><Words parts={slide.title} delay={1.5} /></h2>
		<p class="note a" style:--d="1.9s">{slide.sentence}</p>
	</div>
{:else if slide.kind === 'podium'}
	<div class="body tight">
		<p class="lead a">{slide.lead}</p>
		<h2 class="h"><Words parts={[slide.title]} delay={0.1} /></h2>
		<ul class="pod">
			{#each slide.steps as st}
				{@const d = POD_DELAY[st.place] ?? 0.2}
				<li style:--h={st.h}>
					<span class="pl a" style:--d="{d + 0.6}s"><span class="clamp">{st.title}</span><small>{st.players}</small></span>
					<b style:--d="{d}s">{st.place}</b>
				</li>
			{/each}
		</ul>
	</div>
{:else if slide.kind === 'time'}
	<div class="body">
		<p class="lead a">{slide.lead}</p>
		{#if slide.seconds != null}
			<p class="clock a" style:--d=".1s"><Count value={slide.seconds} decimals={1} locale={slide.locale} paused={api.paused} tick={api.tick} /><small> {slide.unit}</small></p>
		{/if}
		{#if slide.pct != null}
			<h2 class="h"><Words parts={[slide.title]} delay={0.9} /></h2>
			<div class="meter a" style:--d="1s" aria-hidden="true"><i style:width="{slide.pct}%"></i></div>
		{/if}
	</div>
{:else if slide.kind === 'authors'}
	{@const chips = slide.chips.slice(0, shown)}
	{@const more = slide.moreAt?.[chips.length] ?? slide.more}
	<div class="body tight" bind:this={authorsBody}>
		<p class="lead a">{slide.lead}</p>
		<h2 class="h"><Words parts={[slide.title]} delay={0.1} /></h2>
		{#if slide.chips.length}
			<ul class="chips" bind:this={chipsEl}>
				{#each chips as c, i}
					<li style:--i={i}><b aria-hidden="true" style:background={CHIP[i % 3][0]} style:color={CHIP[i % 3][1]}>{c.initials}</b>{c.name}</li>
				{/each}
				{#if more}<li class="more" style:--i={chips.length}>{more}</li>{/if}
			</ul>
		{/if}
		<p class="note a" style:--d="2s">{slide.note}</p>
	</div>
{:else if slide.kind === 'end'}
	<div class="conf" aria-hidden="true">{#each confetti as c}<i style={c}></i>{/each}</div>
	<Ticker text={slide.tick} pos="bottom:2%" rot="-4deg" bg={GOLD} fg={NAVY} />
	<div class="body" style:--em={GOLD}>
		<p class="lead a">{slide.lead}</p>
		<h2 class="final"><Words parts={slide.title} delay={0.15} /></h2>
		<div class="row a" style:--d=".5s">
			<button class="again" type="button" onclick={() => api.go(1)}><Icon name="replay" size="18px" />{slide.again}</button>
		</div>
	</div>
{/if}

<style>
	.body {
		position: relative; z-index: 1; flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 18px;
		justify-content: center; justify-content: safe center;
		font-family: 'Inter Variable', Inter, system-ui, sans-serif; line-height: 1.45;
	}
	p, h2 { margin: 0; overflow-wrap: break-word; }
	h2, .big { font-family: 'Space Grotesk Variable', 'Inter Variable', sans-serif; font-weight: 700; letter-spacing: -0.03em; line-height: 1.02; }
	.a { animation: up 0.8s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: var(--d, 0s); }
	@keyframes up { from { opacity: 0; transform: translateY(28px); } }
	.lead { font-size: clamp(15px, 3cqh, 21px); font-weight: 600; opacity: 0.85; }

	.title { font-size: min(12cqw, 8cqh); }
	.sub { font-size: clamp(15px, 3cqh, 19px); max-width: 24ch; opacity: 0.85; }
	.go { align-self: flex-start; margin-top: 12px; min-height: 52px; padding: 0 26px; border: 0; border-radius: 999px; background: #f5b700; color: #1b1f3b; font: 700 18px 'Inter Variable', Inter, sans-serif; cursor: pointer; display: flex; align-items: center; gap: 10px; }
	.go:focus-visible, .again:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
	.spark { position: absolute; z-index: 0; right: -60px; top: 16%; width: 260px; height: 260px; border-radius: 50%; border: 2px solid rgb(245 183 0 / 0.5); animation: spin 18s linear infinite; pointer-events: none; }
	.spark::after { content: ''; position: absolute; inset: 40px; border-radius: 50%; border: 2px dashed rgb(255 255 255 / 0.25); }
	@keyframes spin { to { transform: rotate(360deg); } }

	/* Liczba: wysokość z wysokości slajdu, ale długa liczba (--len znaków) mieści się w szerokości. */
	.big { font-size: min(17cqh, calc(80cqw / (var(--len, 3) * 0.62)), 150px); letter-spacing: -0.04em; }
	.unit { font-size: clamp(24px, 5cqh, 34px); }
	.sentence { font-size: clamp(15px, 3cqh, 19px); font-weight: 600; }

	/* Slajdy z grafiką (kalendarz, kropki, kwadraty, podium, plakietki): mniejsze odstępy, żeby całość zmieściła się przy 640 px. */
	.tight { gap: clamp(8px, 2cqh, 18px); }
	.h { font-size: min(8.5cqw, 5cqh); }
	.h, .unit { line-height: 1.08; }
	.note { font-size: clamp(14px, 2.6cqh, 17px); opacity: 0.85; }
	.per { font-size: clamp(12px, 2.2cqh, 14px); font-weight: 600; opacity: 0.8; }
	.clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; overflow-wrap: anywhere; }
	.mid { font-size: min(13cqh, calc(80cqw / (var(--len, 3) * 0.62)), 120px); }
	ul { list-style: none; margin: 0; padding: 0; }

	/* Kalendarz: stan końcowy w stylu, animacja tylko od stanu początkowego (ograniczony ruch = od razu koniec). */
	.cal, .wd { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
	.big-cal { width: min(100%, 42cqh); }
	.big-cal .cal, .big-cal .wd { gap: clamp(3px, 0.8cqh, 6px); }
	.wd { margin-bottom: clamp(3px, 0.8cqh, 6px); font-size: clamp(10px, 1.8cqh, 12px); font-weight: 600; color: #5b6072; text-align: center; }
	.cal span { aspect-ratio: 1; display: grid; place-items: center; border-radius: 22%; background: #eef0f6; color: #5b6072; font-size: clamp(10px, 2cqh, 14px); font-weight: 600; font-variant-numeric: tabular-nums; }
	.cal span.x { aspect-ratio: auto; background: none; }
	.cal span.g { background: #f5b700; color: #1b1f3b; animation: pop 0.5s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: var(--d, 0s); }
	.cal span.g.best { background: #1b1f3b; color: #fff; }
	@keyframes pop { from { background: #eef0f6; color: #5b6072; transform: scale(0.6); } 60% { transform: scale(1.15); } }
	.year { width: min(100%, 50cqh); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(6px, 1.6cqh, 12px) clamp(6px, 3cqw, 14px); }
	.mini .cal { gap: 1.5px; }
	.mini .cal span { border-radius: 2px; }
	.mn { display: block; margin-bottom: 2px; font-size: clamp(10px, 1.8cqh, 12px); font-weight: 600; color: #5b6072; }

	/* Rekord: kropki „wpadają” po kolei. */
	.crowd { width: min(100%, 44cqh); display: grid; grid-template-columns: repeat(16, minmax(0, 1fr)); gap: clamp(2px, 0.7cqh, 5px); }
	.crowd i { aspect-ratio: 1; border-radius: 50%; background: #fff; animation: drop 0.5s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(var(--i) * 18ms + 0.3s); }
	.crowd i:nth-child(5n + 2) { background: #f5b700; }
	@keyframes drop { from { opacity: 0; transform: translateY(-60px) scale(0.4); } }

	/* Pytania: kwadraty, wyróżnione rozbłyskują na żółto. */
	.qs { width: min(100%, 50cqh); display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: clamp(2px, 0.6cqh, 4px); }
	.qs i { aspect-ratio: 1; border-radius: 3px; background: rgb(255 255 255 / 0.18); animation: qin 0.35s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(var(--i) * 6ms + 0.15s); }
	.qs i.hit { background: #f5b700; animation: qin 0.35s cubic-bezier(0.22, 1, 0.36, 1) both, flash 0.6s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(var(--i) * 6ms + 0.15s), calc(1.3s + var(--i) * 4ms); }
	@keyframes qin { from { opacity: 0; transform: scale(0); } }
	@keyframes flash { from { background: rgb(255 255 255 / 0.18); } }

	/* Podium: słupki rosną od dołu, kolejność 2–1–3. */
	.pod { display: flex; align-items: flex-end; gap: 10px; }
	.pod li { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 8px; }
	.pl { font-size: clamp(12px, 2.1cqh, 14px); font-weight: 600; line-height: 1.25; }
	.pl small { display: block; font-size: inherit; font-weight: 400; opacity: 0.8; }
	.pod b { display: flex; align-items: flex-start; height: calc(var(--h) * 26cqh); min-height: 2.2em; box-sizing: border-box; padding: 10px; border-radius: 12px 12px 4px 4px; background: #1b1f3b; color: #f5b700; font: 700 clamp(24px, 4.5cqh, 40px) 'Space Grotesk Variable', 'Inter Variable', sans-serif; line-height: 1; transform-origin: bottom; animation: grow 0.9s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: var(--d); }
	@keyframes grow { from { transform: scaleY(0); } }

	/* Czas i poprawne odpowiedzi. */
	.clock { font-family: 'Space Grotesk Variable', 'Inter Variable', sans-serif; font-weight: 700; font-size: min(17cqh, 30cqw, 150px); letter-spacing: -0.04em; line-height: 1; }
	.clock small { font-size: 0.4em; letter-spacing: 0; }
	.meter { height: 18px; border-radius: 9px; background: #eef0f6; overflow: hidden; }
	.meter i { display: block; height: 100%; background: #1b1f3b; border-radius: 9px; transform-origin: left; animation: fill 1.4s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: 1.2s; }
	@keyframes fill { from { transform: scaleX(0); } }

	/* Autorzy: plakietki wskakują po kolei. */
	/* min-height: 0 – przy braku miejsca lista się kurczy i Slide.svelte chowa plakietki, które z niej wystają. */
	.chips { position: relative; min-height: 0; flex: 0 1 auto; display: flex; flex-wrap: wrap; align-content: flex-start; gap: clamp(4px, 1cqh, 8px); }
	.chips li { display: flex; align-items: center; gap: 0.5em; max-width: 100%; padding: 0.3em 0.8em 0.3em 0.3em; border-radius: 999px; background: #fff; font-size: clamp(12px, 2.1cqh, 15px); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; animation: chip 0.55s cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(var(--i) * 110ms + 0.6s); }
	.chips li.more { padding-left: 0.8em; background: none; font-weight: 500; }
	.chips b { flex: none; width: 2em; height: 2em; border-radius: 50%; display: grid; place-items: center; font-size: 0.75em; }
	@keyframes chip { from { opacity: 0; transform: scale(0.5) rotate(-8deg); } }

	.final { font-size: min(11cqw, 7.5cqh); }
	.row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
	.again { min-height: 48px; padding: 0 20px; border-radius: 999px; border: 2px solid rgb(255 255 255 / 0.4); background: none; color: #fff; font: 600 16px 'Inter Variable', Inter, sans-serif; cursor: pointer; display: flex; align-items: center; gap: 8px; }
	@media (hover: hover) { .again:hover { border-color: #fff; } .go:hover { filter: brightness(1.05); } }
	.conf { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; }
	.conf i { position: absolute; top: -20px; width: 9px; height: 14px; border-radius: 2px; left: var(--x); background: var(--c); animation: fall var(--t) linear both; animation-delay: var(--d); }
	@keyframes fall { to { transform: translateY(130cqh) rotate(var(--r)); } }
</style>

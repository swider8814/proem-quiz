<script lang="ts">
	/** Wydanie 2026: treść jednego slajdu (start, gracze, finał). Rozmiary względem slajdu (cqw/cqh – kontener w silniku). */
	import Icon from '#lib/Icon.svelte';
	import type { StoryApi } from '../../engine/types.js';
	import { GOLD, NAVY, type Slide2026 } from './index.js';
	import Giant from './Giant.svelte';
	import Words from './Words.svelte';
	import Count from './Count.svelte';
	import Ticker from './Ticker.svelte';

	let { slide, api }: { slide: Slide2026; api: StoryApi } = $props();

	/** Odcień ikony w tle: trochę jaśniejszy/ciemniejszy od tła slajdu. */
	const TONE: Record<string, string> = { [NAVY]: '#2c3260', '#1b4fb8': '#2a62d1', [GOLD]: '#e2a400', '#ffffff': '#e3ebfb' };
	const tone = $derived(TONE[slide.bg] ?? 'rgb(127 127 127 / 0.15)');

	const CONF_COLORS = [GOLD, '#ffffff', '#4f8bff', '#ff8a00'];
	const confetti = Array.from({ length: 60 }, (_, i) =>
		`--x:${(i * 37) % 100}%;--c:${CONF_COLORS[i % 4]};--t:${2.6 + (i % 5) * 0.5}s;--d:${(i % 12) * 0.12}s;--r:${(i % 2 ? 1 : -1) * (180 + i * 13)}deg`
	);
	const fmt = (n: number, locale: string) => n.toLocaleString(locale);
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
		<p class="big a" style:--d=".1s" style:--len={fmt(slide.value, slide.locale).length}><Count value={slide.value} locale={slide.locale} paused={api.paused} /></p>
		<h2 class="unit"><Words parts={[slide.unit]} delay={0.25} /></h2>
		<p class="sentence a" style:--d="1s">{slide.sentence}</p>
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

	.final { font-size: min(11cqw, 7.5cqh); }
	.row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
	.again { min-height: 48px; padding: 0 20px; border-radius: 999px; border: 2px solid rgb(255 255 255 / 0.4); background: none; color: #fff; font: 600 16px 'Inter Variable', Inter, sans-serif; cursor: pointer; display: flex; align-items: center; gap: 8px; }
	@media (hover: hover) { .again:hover { border-color: #fff; } .go:hover { filter: brightness(1.05); } }
	.conf { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; }
	.conf i { position: absolute; top: -20px; width: 9px; height: 14px; border-radius: 2px; left: var(--x); background: var(--c); animation: fall var(--t) linear both; animation-delay: var(--d); }
	@keyframes fall { to { transform: translateY(130cqh) rotate(var(--r)); } }
</style>

<script lang="ts">
	import { isPanelLang, panelDict } from '#lib/i18n/panel.js';
	import Stories from '#lib/stories/engine/Stories.svelte';
	import { editionFor } from '#lib/stories/editions/index.js';
	let { data } = $props();
	const S = $derived(panelDict(data.lang).summary);
	const L = $derived(S.stories);
	const s = $derived(data.summary);
	const lang = $derived(isPanelLang(data.lang) ? data.lang : 'pl');
	const edition = $derived(editionFor(data.edition));
	const slides = $derived(data.Slide ? edition.slides(s, lang) : []);
	const back = $derived(`/panel/summary?year=${s.year}`);
	const labels = $derived({ region: L.region(s.year), roledescription: L.roledescription, prev: L.prev, next: L.next, pause: L.pause, resume: L.resume, close: L.close, mute: L.mute, unmute: L.unmute });
</script>

<svelte:head><title>{L.region(s.year)} · Proem Quiz</title></svelte:head>

{#if data.Slide && slides.length}
	<Stories {slides} Slide={data.Slide} {labels} title="Proem Quiz · {s.year}" closeHref={back} sounds={edition.sounds} />
{:else}
	<div class="empty">
		<p>{S.empty(s.year)}</p>
		<a href={back}>{L.back}</a>
	</div>
{/if}

<style>
	.empty { min-height: 100vh; min-height: 100dvh; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; padding: 2rem max(1rem, env(safe-area-inset-right)) 2rem max(1rem, env(safe-area-inset-left)); text-align: center; }
	.empty p { margin: 0; color: var(--muted); font-size: 1.1rem; }
	.empty a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1.25rem; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-weight: 600; text-decoration: none; }
</style>

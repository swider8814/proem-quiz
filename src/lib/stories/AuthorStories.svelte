<script lang="ts">
	/** Podsumowanie roku jednego autora w formie stories (#295): /panel/summary/[rok]/me i …/user/[id]. Ten sam silnik i slajdy co podsumowanie aplikacji. */
	import type { Component } from 'svelte';
	import { isPanelLang, panelDict } from '#lib/i18n/panel.js';
	import type { YearSummary } from '#lib/server/summary.js';
	import Stories from '#lib/stories/engine/Stories.svelte';
	import { editionFor } from '#lib/stories/editions/index.js';
	import type { StoryApi, StorySlide } from '#lib/stories/engine/types.js';

	let {
		data
	}: {
		data: {
			lang: string;
			summary: YearSummary;
			mine: boolean;
			/** Wydanie wyglądu (rok z rejestru) – zapisane przy publikacji (#296). */
			edition: number;
			/** Rok opublikowany (#296): autor bez aktywności dostaje inny komunikat. */
			published?: boolean;
			/** Dokąd wraca zamknięcie (autor nie ma strony „Podsumowanie”). */
			back?: string;
			Slide: Component<{ slide: StorySlide; api: StoryApi }> | null;
		};
	} = $props();
	const S = $derived(panelDict(data.lang).summary);
	const L = $derived(S.stories);
	const s = $derived(data.summary);
	const lang = $derived(isPanelLang(data.lang) ? data.lang : 'pl');
	const edition = $derived(editionFor(data.edition));
	const slides = $derived(data.Slide ? edition.slides(s, lang) : []);
	const back = $derived(data.back ?? `/panel/summary?year=${s.year}`);
	// Podgląd cudzego podsumowania: imię autora w górnym pasku, żeby admin wiedział, czyje liczby ogląda.
	const title = $derived(data.mine ? `Proem Quiz · ${s.year}` : `${s.author?.name ?? ''} · ${s.year}`);
	const labels = $derived({ region: L.region(s.year), roledescription: L.roledescription, prev: L.prev, next: L.next, pause: L.pause, resume: L.resume, close: L.close, mute: L.mute, unmute: L.unmute });
</script>

<svelte:head><title>{data.mine ? L.mine : `${L.region(s.year)} · ${s.author?.name ?? ''}`} · Proem Quiz</title></svelte:head>

{#if data.Slide && slides.length}
	<Stories {slides} Slide={data.Slide} {labels} {title} closeHref={back} sounds={edition.sounds} />
{:else}
	<div class="empty">
		<p>{data.published && data.mine ? L.authorNone(s.year) : L.authorEmpty(s.year)}</p>
		<a href={back}>{back === '/panel' ? L.home : L.back}</a>
	</div>
{/if}

<style>
	.empty { min-height: 100vh; min-height: 100dvh; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1rem; padding: 2rem max(1rem, env(safe-area-inset-right)) 2rem max(1rem, env(safe-area-inset-left)); text-align: center; }
	.empty p { margin: 0; color: var(--muted); font-size: 1.1rem; }
	.empty a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1.25rem; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-weight: 600; text-decoration: none; }
</style>

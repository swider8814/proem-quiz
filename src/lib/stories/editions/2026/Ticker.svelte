<script lang="ts">
	/**
	 * Taśma z przesuwającym się tekstem. Treść dwa razy, żeby przesuw był płynny.
	 * Stała prędkość ~50 px/s niezależnie od długości tekstu, żeby dało się go przeczytać.
	 */
	import { onMount } from 'svelte';
	let { text, pos, rot = '-6deg', bg, fg }: { text: string; pos: string; rot?: string; bg: string; fg: string } = $props();

	const PX_PER_S = 50;
	let el: HTMLElement | undefined = $state();
	let sp = $state('40s');
	const content = $derived(text.repeat(4).repeat(2));

	onMount(() => {
		const measure = () => {
			const half = (el?.scrollWidth ?? 0) / 2;
			if (half) sp = `${(half / PX_PER_S).toFixed(1)}s`;
		};
		measure();
		document.fonts?.ready.then(measure);
	});
</script>

<div class="tick" style="{pos};--rot:{rot};background:{bg};color:{fg}" aria-hidden="true"><div bind:this={el} style:--sp={sp}>{content}</div></div>

<style>
	.tick { position: absolute; z-index: 0; left: -20%; right: -20%; padding: 10px 0; white-space: nowrap; overflow: hidden; font: 700 15px/1.2 'Space Grotesk Variable', 'Inter Variable', sans-serif; letter-spacing: 0.02em; transform: rotate(var(--rot, -6deg)); pointer-events: none; }
	.tick div { display: inline-block; animation: tk var(--sp, 40s) linear infinite; }
	@keyframes tk { to { transform: translateX(-50%); } }
</style>

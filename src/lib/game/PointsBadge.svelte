<script lang="ts">
	/**
	 * Plakietka mnożnika punktów pytania (×2 – podwójne punkty, ×0 – bez punktów); przy ×1 nic.
	 * Zawsze z tekstem, nie tylko kolorem. pop – wejście ze skalą (odliczanie na projektorze);
	 * przy prefers-reduced-motion Svelte nie odtwarza animacji (duration 0).
	 */
	import { scale } from 'svelte/transition';
	import { backOut } from 'svelte/easing';

	let { multiplier, double, none, pop = false, size = '1em' }: { multiplier: number; double: string; none: string; pop?: boolean; size?: string } = $props();
	const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

{#if multiplier === 2}
	{#if pop}
		<p class="pts x2" style:font-size={size} in:scale={{ start: 1.6, duration: still ? 0 : 450, easing: backOut }}><b>×2</b> {double}</p>
	{:else}
		<p class="pts x2" style:font-size={size}><b>×2</b> {double}</p>
	{/if}
{:else if multiplier === 0}
	<p class="pts x0" style:font-size={size}>{none}</p>
{/if}

<style>
	.pts {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		margin: 0;
		padding: 0.3em 0.9em;
		font-weight: 800;
		line-height: 1.2;
		border: 3px solid #1b1f3b;
		border-radius: 999px;
		align-self: center;
	}
	/* złoty z motywu panelu (--gold) z ciemnym tekstem: kontrast ok. 9:1 */
	.x2 { background: var(--gold, #f5b700); color: #1b1f3b; }
	.x2 b { font-weight: 900; }
	.x0 { background: #e9ebf2; color: #1b1f3b; border-color: #8a90a6; }
</style>

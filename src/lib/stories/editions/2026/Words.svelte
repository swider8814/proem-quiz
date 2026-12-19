<script lang="ts">
	/** Nagłówek, który wchodzi słowo po słowie. Fragment { em } ma kolor --em (np. rok). */
	import type { Parts } from './index.js';
	let { parts, delay = 0 }: { parts: Parts; delay?: number } = $props();

	type Tok = { text: string; em: boolean; space: boolean; i: number };
	const toks = $derived.by(() => {
		const out: Tok[] = [];
		let i = 0;
		for (const p of parts) {
			const em = typeof p !== 'string';
			const text = typeof p === 'string' ? p : p.em;
			for (const piece of text.split(/(\s+)/)) {
				if (!piece) continue;
				if (/^\s+$/.test(piece)) out.push({ text: ' ', em, space: true, i });
				else out.push({ text: piece, em, space: false, i: i++ });
			}
		}
		return out;
	});
</script>

{#each toks as t}{#if t.space}{' '}{:else}<span class="w" class:em={t.em} style:--wi={t.i} style:--d="{delay}s">{t.text}</span>{/if}{/each}

<style>
	.w { display: inline-block; animation: wd 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both; animation-delay: calc(var(--d, 0s) + var(--wi) * 60ms); }
	.em { color: var(--em, inherit); }
	@keyframes wd { from { opacity: 0; transform: translateY(0.6em) rotate(6deg) scale(0.9); } }
</style>

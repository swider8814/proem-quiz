<script lang="ts">
	/**
	 * Obrazek zasłonięty siatką kolorowych kwadratów, które znikają pojedynczo w kolejności `order`
	 * (losowa permutacja numerów pól, losowana na serwerze osobno dla każdego pytania w każdej grze).
	 *  - start = null: obrazek zasłonięty w całości (odliczanie, narada drużyn);
	 *  - start = chwila startu (czas lokalny, ms): ostatni kwadrat znika po `duration` ms – po odświeżeniu
	 *    ekranu odsłanianie trwa dalej od właściwego miejsca;
	 *  - done: obrazek od razu cały (wyniki pytania).
	 * Bez animacji CSS (game.css wyłącza je przy prefers-reduced-motion) – timer odsłania kolejne pola,
	 * a zanikanie to tylko przejście `opacity` (przy ograniczonym ruchu znika, więc pola chowają się skokowo).
	 */
	let { src, cols, rows, order, start = null, duration, done = false, maxHeight = '34vh' }: {
		src: string; cols: number; rows: number; order: number[]; start?: number | null; duration: number; done?: boolean; maxHeight?: string;
	} = $props();

	const n = $derived(cols * rows);
	/** Pozycja pola w kolejności odsłaniania. */
	const rank = $derived.by(() => {
		const r: number[] = Array(n).fill(n);
		order.forEach((cell, i) => {
			if (Number.isInteger(cell) && cell >= 0 && cell < n) r[cell] = i;
		});
		return r;
	});
	let shown = $state(0);

	$effect(() => {
		const total = n;
		if (done) {
			shown = total;
			return;
		}
		if (start == null) {
			shown = 0;
			return;
		}
		const s = start;
		const d = Math.max(1, duration);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const step = () => {
			const k = Math.min(total, Math.max(0, Math.floor(((Date.now() - s) / d) * total)));
			shown = k;
			if (k < total) timer = setTimeout(step, Math.max(16, s + ((k + 1) * d) / total - Date.now()));
		};
		step();
		return () => clearTimeout(timer);
	});

	const COLORS = ['var(--a0, #ff5d8f)', 'var(--a1, #3d7bff)', 'var(--a2, #ffc93c)', 'var(--a3, #2ec27e)'];
</script>

<div class="reveal" data-shown={done ? n : shown}>
	<img {src} alt="" style:max-height={maxHeight} />
	{#if !done}
		<div class="grid" style:grid-template-columns="repeat({cols}, 1fr)" style:grid-template-rows="repeat({rows}, 1fr)" aria-hidden="true">
			{#each rank as r, i}
				<span class="cell" class:gone={r < shown} style:background={COLORS[(i + Math.floor(i / cols)) % COLORS.length]}></span>
			{/each}
		</div>
	{/if}
</div>

<style>
	.reveal { position: relative; display: inline-block; max-width: 100%; line-height: 0; }
	.reveal img { display: block; max-width: 100%; object-fit: contain; }
	.grid { position: absolute; inset: 0; display: grid; }
	/* Lekkie zachodzenie pól na siebie – bez szczelin między kwadratami przy ułamkowych pikselach. */
	.cell { opacity: 1; transform: scale(1.02); transition: opacity 0.35s ease-out, transform 0.35s ease-out; will-change: opacity; }
	.cell.gone { opacity: 0; transform: scale(0.9); }
	@media (prefers-reduced-motion: reduce) { .cell { transition: none; } }
</style>

<script lang="ts">
	/**
	 * Liczba nabijana od zera, na końcu lekki „podskok”. Na serwerze i przy ograniczonym ruchu od razu wartość końcowa.
	 * Komponent montuje się przy każdym wejściu na slajd, więc liczenie zaczyna się od nowa.
	 * W pauzie slajdu liczba stoi; po wznowieniu liczy dalej od zatrzymanej wartości (czas pauzy się nie liczy).
	 */
	import { onMount } from 'svelte';
	/** tick – tyknięcie przy zmianie liczby (#309): najwyżej ~12 na sekundę, ostatnie na wartości końcowej. */
	let { value, locale, paused = false, decimals = 0, tick }: { value: number; locale: string; paused?: boolean; decimals?: number; tick?: () => void } = $props();
	const TICK_MS = 1000 / 12;

	/** decimals > 0: stała liczba miejsc po przecinku (separator z języka, np. „6,8” po polsku). */
	const fmt = (v: number) => (decimals > 0 ? v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : Math.round(v).toLocaleString(locale));
	/** null = wartość końcowa (serwer, ograniczony ruch). */
	let shown = $state<string | null>(null);
	let punch = $state(false);

	onMount(() => {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches || value <= 0) return;
		const end = value;
		const dur = 1300, delay = 250;
		// Czas liczony z kolejnych klatek, tylko poza pauzą. Długą przerwę między klatkami (karta w tle) ucinamy.
		let elapsed = 0, last = performance.now();
		shown = fmt(0);
		let lastTick = -Infinity;
		const final = fmt(end);
		let raf = requestAnimationFrame(function step(now) {
			if (!paused) elapsed += Math.min(100, Math.max(0, now - last));
			last = now;
			const p = Math.min(1, Math.max(0, (elapsed - delay) / dur));
			const next = fmt(end * (1 - Math.pow(1 - p, 4)));
			// Tyknięcie tylko przy zmianie liczby; wartość końcowa tyka zawsze (w pauzie liczba stoi, więc cisza).
			if (next !== shown && (next === final || now - lastTick >= TICK_MS)) {
				lastTick = now;
				tick?.();
			}
			shown = next;
			if (p < 1) raf = requestAnimationFrame(step);
			else punch = true;
		});
		return () => cancelAnimationFrame(raf);
	});
</script>

<span class="n" class:punch>{shown ?? fmt(value)}</span>

<style>
	.n { display: inline-block; font-variant-numeric: tabular-nums; }
	.punch { animation: punch 0.45s cubic-bezier(0.34, 1.56, 0.64, 1); }
	@keyframes punch { 50% { transform: scale(1.12); } }
</style>

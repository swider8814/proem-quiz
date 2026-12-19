<script lang="ts">
	/**
	 * Wielka ikona wysunięta zza krawędzi slajdu, w odcieniu tła, zawsze pod treścią.
	 * Dynamiczny wjazd od krawędzi, potem stały, delikatny ruch (dryf + kołysanie), dopóki slajd jest widoczny.
	 * Ikony z zestawu Lucide (https://lucide.dev, licencja ISC – static/licenses/lucide.txt); nazwa ikony Lucide w komentarzu.
	 */
	import type { Edge, GiantName } from './index.js';
	let { name, edge, tone }: { name: GiantName; edge: Edge; tone: string } = $props();

	const EDGE: Record<Edge, Record<string, string>> = {
		br: { gx: '38%', gy: '48%', fx: '40%', fy: '30%', fr: '25deg', dx: '-6%', dy: '-5%', dr: '-10deg' },
		tr: { gx: '42%', gy: '-22%', fx: '40%', fy: '-30%', fr: '-25deg', dx: '-6%', dy: '6%', dr: '10deg' },
		bl: { gx: '-38%', gy: '50%', fx: '-40%', fy: '30%', fr: '-20deg', dx: '6%', dy: '-5%', dr: '9deg' },
		r: { gx: '48%', gy: '18%', fx: '45%', fy: '0%', fr: '30deg', dx: '-7%', dy: '5%', dr: '-9deg' }
	};
	const vars = $derived(Object.entries(EDGE[edge]).map(([k, v]) => `--${k}:${v}`).join(';') + `;--gc:${tone}`);
</script>

<div class="fl" aria-hidden="true">
	<span class="giant" style={vars}>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false">
			{#if name === 'circle-help'}
				<circle cx="12" cy="12" r="10" /><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" /><path d="M12 17h.01" />  <!-- circle-help -->
			{:else if name === 'star'}
				<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z" />  <!-- star -->
			{:else if name === 'graduation-cap'}
				<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" /><path d="M22 10v6" /><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" />  <!-- graduation-cap -->
			{/if}
		</svg>
	</span>
</div>

<style>
	.fl { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; }
	.giant { position: absolute; width: 115%; aspect-ratio: 1; left: var(--gx); top: var(--gy); color: var(--gc); animation: gin 1.1s cubic-bezier(0.16, 1, 0.3, 1) both, drift 7s ease-in-out 1.1s infinite alternate; }
	.giant svg { width: 100%; height: 100%; display: block; animation: sway 5.5s ease-in-out infinite alternate; }
	@keyframes gin { from { transform: translate(var(--fx), var(--fy)) rotate(var(--fr)) scale(0.85); } }
	@keyframes drift { to { transform: translate(var(--dx), var(--dy)) rotate(var(--dr)); } }
	@keyframes sway { from { transform: rotate(-5deg) scale(0.97); } to { transform: rotate(5deg) scale(1.04); } }
</style>

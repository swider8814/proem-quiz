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
			{:else if name === 'book'}
				<path d="M12 5v16" /><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z" />  <!-- book-open -->
			{:else if name === 'trophy'}
				<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2" /><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2" /><path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3" /><path d="M4 22h16" /><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z" /><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3" />  <!-- trophy -->
			{:else if name === 'music'}
				<path d="m19 6-5.2-3.9a.5.5 0 0 0-.8.4V18" /><circle cx="9" cy="18" r="4" />  <!-- music-2 -->
			{:else if name === 'timer'}
				<line x1="10" x2="14" y1="2" y2="2" /><line x1="12" x2="15" y1="14" y2="11" /><circle cx="12" cy="14" r="8" />  <!-- timer -->
			{:else if name === 'pencil'}
				<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />  <!-- pencil -->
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

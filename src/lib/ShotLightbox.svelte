<script lang="ts">
	// Zrzut ekranu ze zgłoszenia: miniatura, po kliknięciu powiększenie na ciemnym tle (natywny <dialog>:
	// fokus w środku, Esc zamyka). Zamknięcie też krzyżykiem albo kliknięciem w tło. Ctrl/Cmd/środkowy
	// przycisk myszy otwierają plik w nowej karcie jak zwykły link; w powiększeniu jest też taki przycisk.
	import Icon from '#lib/Icon.svelte';
	let { src, openLabel, closeLabel, newTabLabel, alt }: { src: string; openLabel: string; closeLabel: string; newTabLabel: string; alt: string } = $props();
	let dlg: HTMLDialogElement | undefined = $state();

	function open(e: MouseEvent) {
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !dlg?.showModal) return;
		e.preventDefault();
		dlg.showModal();
	}
</script>

<a class="thumb" href={src} target="_blank" rel="noopener" aria-label={openLabel} aria-haspopup="dialog" onclick={open}><img {src} alt="" loading="lazy" /></a>

<dialog bind:this={dlg} class="lb" aria-label={alt} onclick={(e) => e.target === dlg && dlg?.close()}>
	<div class="bar">
		<a class="tab" href={src} target="_blank" rel="noopener"><Icon name="externalLink" size="1.1em" weight={2} /><span>{newTabLabel}</span></a>
		<button type="button" class="x" aria-label={closeLabel} onclick={() => dlg?.close()}><Icon name="close" size="1.4em" weight={2} /></button>
	</div>
	<img {src} {alt} />
</dialog>

<style>
	.thumb { display: inline-block; border-radius: 6px; line-height: 0; cursor: zoom-in; }
	.thumb img { display: block; max-width: 100%; max-height: 16rem; border: 1px solid var(--line); border-radius: 6px; background: var(--soft); object-fit: contain; }
	.lb { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: transparent; }
	.lb[open] { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.75rem; }
	.lb::backdrop { background: rgb(10 12 24 / 0.88); }
	.lb > img { max-width: calc(100vw - 2rem); max-height: calc(100dvh - 6rem); object-fit: contain; border-radius: 6px; background: #fff; pointer-events: none; }
	.bar { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; width: calc(100vw - 2rem); }
	.bar .tab { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 44px; padding: 0 0.9rem; border-radius: 10px; color: #fff; text-decoration: none; font-weight: 600; background: rgb(255 255 255 / 0.12); }
	.bar .x { display: inline-flex; align-items: center; justify-content: center; width: 44px; min-height: 44px; padding: 0; border-radius: 10px; border: 0; color: #fff; background: rgb(255 255 255 / 0.12); }
	@media (hover: hover) { .bar .tab:hover, .bar .x:hover { background: rgb(255 255 255 / 0.22); } }
	.bar .tab:focus-visible, .bar .x:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
	:global(html:has(dialog.lb[open])) { overflow: hidden; }
</style>

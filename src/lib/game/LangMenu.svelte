<script lang="ts">
	/**
	 * Wybór języka napisów na telefonie gracza (#276): pigułka z nazwą języka otwiera menu w stylu gry
	 * (karta .g-box motywu: ramki, cień, zaokrąglenia) – takie samo na telefonie, tablecie i komputerze.
	 *
	 * Zamykanie jak w RowMenu: po wyborze, po kliknięciu obok, po Escape (fokus wraca na przycisk), po Tab.
	 * W odróżnieniu od RowMenu menu nie jest przenoszone do <body> – kolory i wygląd biorą się ze zmiennych
	 * motywu ustawionych na .game, więc menu zostaje w środku (position: absolute, prawa krawędź przy prawej
	 * krawędzi przycisku; przycisk stoi w prawym rogu kolumny, więc menu nie wychodzi poza ekran).
	 * Klawiatura (wzorzec „menu button”): strzałka w dół / w górę na przycisku otwiera menu na pierwszej / ostatniej
	 * pozycji, Enter i Spacja – na wybranej; w menu strzałki, Home i End przesuwają fokus.
	 */
	import { tick } from 'svelte';
	import Icon from '#lib/Icon.svelte';

	let { value, options, label, color, onpick }: {
		value: string;
		options: { id: string; name: string }[];
		label: string;
		color?: string;
		onpick: (id: string) => void;
	} = $props();
	const id = $props.id();
	let open = $state(false);
	let wrap: HTMLDivElement | undefined = $state();
	let btn: HTMLButtonElement | undefined = $state();
	let menu: HTMLDivElement | undefined = $state();
	const current = $derived(options.find((o) => o.id === value) ?? options[0]);

	const items = () => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];

	async function show(at: 'current' | 'first' | 'last' = 'current') {
		open = true;
		await tick();
		const all = items();
		const i = at === 'first' ? 0 : at === 'last' ? all.length - 1 : Math.max(0, options.findIndex((o) => o.id === value));
		all[i]?.focus({ preventScroll: true });
	}

	function close(refocus = false) {
		if (!open) return;
		open = false;
		if (refocus) btn?.focus();
	}

	function pick(v: string) {
		onpick(v);
		close(true);
	}

	function onBtnKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		e.preventDefault();
		show(e.key === 'ArrowDown' ? 'first' : 'last');
	}

	function onMenuKey(e: KeyboardEvent) {
		const all = items();
		if (!all.length) return;
		const i = all.indexOf(document.activeElement as HTMLElement);
		let next = -1;
		if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % all.length;
		else if (e.key === 'ArrowUp') next = i < 0 ? all.length - 1 : (i - 1 + all.length) % all.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = all.length - 1;
		if (next < 0) return;
		e.preventDefault();
		all[next].focus();
	}

	function onWindowClick(e: MouseEvent) {
		if (open && !wrap?.contains(e.target as Node)) close();
	}

	// Tab (pozycje mają tabindex=-1, więc fokus wychodzi poza menu) – zamknij.
	function onFocusOut(e: FocusEvent) {
		const to = e.relatedTarget as Node | null;
		if (to && !wrap?.contains(to)) close();
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={(e) => open && e.key === 'Escape' && close(true)} />

<div class="langmenu" bind:this={wrap} onfocusout={onFocusOut}>
	<button
		type="button"
		class="langpick"
		style:color
		bind:this={btn}
		aria-label="{label}: {current.name}"
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={open ? id : undefined}
		onclick={() => (open ? close() : show())}
		onkeydown={onBtnKey}
	>
		<Icon name="languages" weight={2.5} />
		<span lang={current.id}>{current.name}</span>
		<Icon name="chevronDown" weight={2.5} />
	</button>
	{#if open}
		<div class="menu g-box" role="menu" tabindex="-1" {id} aria-label={label} bind:this={menu} onkeydown={onMenuKey}>
			{#each options as o (o.id)}
				<button type="button" role="menuitemradio" aria-checked={o.id === value} tabindex="-1" lang={o.id} onclick={() => pick(o.id)}>
					<span>{o.name}</span>
					{#if o.id === value}<Icon name="check" weight={3} />{/if}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	/* Nad treścią ekranu (karta PIN-u, przyciski nicka) – menu na nią nachodzi. */
	.langmenu { position: relative; z-index: 20; display: inline-block; }
	.langpick { display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; min-height: 44px; border-radius: 999px; background: var(--surface); color: var(--text); border: 2px solid rgba(0, 0, 0, 0.12); font: inherit; font-weight: 800; font-size: 0.95rem; line-height: 1.2; cursor: pointer; }
	.langpick :global(.icon) { flex: none; pointer-events: none; }
	.langpick[aria-expanded='true'] :global(.icon:last-child) { transform: rotate(180deg); }

	/* Karta gry (.g-box) daje ramkę, cień i zaokrąglenie stylu; tu tylko położenie i pozycje. */
	.menu { position: absolute; top: calc(100% + 8px); right: 0; min-width: 12rem; max-width: calc(100vw - 32px); padding: 6px; display: flex; flex-direction: column; gap: 2px; transform-origin: top right; animation: langmenu-in 0.14s ease-out; }
	.menu:focus { outline: none; }
	.menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 48px; padding: 0 14px; border: 0; border-radius: max(0px, calc(var(--radius) - 6px)); background: transparent; color: inherit; font: inherit; font-size: 1.05rem; font-weight: 700; text-align: left; white-space: nowrap; cursor: pointer; }
	.menu button[aria-checked='true'] { font-weight: 800; }
	.menu button :global(.icon) { flex: none; font-size: 1.15em; }
	/* Najechanie tylko tam, gdzie jest mysz – na iOS hover „przykleja się” po dotknięciu. */
	@media (hover: hover) { .menu button:hover { background: rgba(0, 0, 0, 0.07); } }
	.menu button:active { background: rgba(0, 0, 0, 0.12); }
	/* Obramowanie fokusu do środka – na zewnątrz nachodziłoby na sąsiednie pozycje. */
	.menu button:focus-visible { outline-offset: -4px; }
	@keyframes langmenu-in { from { opacity: 0; transform: scale(0.96); } }
	@media (prefers-reduced-motion: reduce) {
		.menu { animation: none; }
		.langpick[aria-expanded='true'] :global(.icon:last-child) { transform: none; }
	}
</style>

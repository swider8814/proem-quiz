<script lang="ts">
	import { onDestroy } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { send } from '#lib/forms.js';
	import { io } from 'socket.io-client';
	import Icon from '#lib/Icon.svelte';
	import { panelDict } from '#lib/i18n/panel.js';
	import { createSimulator, DEFAULT_BOTS, MAX_BOTS, type Simulator, type SimSnapshot } from '#lib/game/bots.js';
	import { workerTimers } from '#lib/game/worker-timers.js';

	let { data } = $props();
	const t = $derived(panelDict(data.lang));
	const S = $derived(t.simulator);

	let count = $state(DEFAULT_BOTS);
	let snap: SimSnapshot | null = $state(null);
	let sim: Simulator | null = null;
	let timers: ReturnType<typeof workerTimers> | null = null;
	let pinInput = $state('');
	$effect(() => {
		pinInput = data.pin;
	});

	function refresh() {
		if (!sim || !timers) return;
		snap = sim.snapshot();
		if (snap.running) timers.set(refresh, 500);
	}

	function start() {
		const game = data.selected;
		if (!game || sim) return;
		timers = workerTimers();
		simPin = data.pin;
		sim = createSimulator({
			pin: game.pin,
			count: Math.max(1, Math.min(MAX_BOTS, Math.floor(count) || DEFAULT_BOTS)),
			// Każdy bot ma własne połączenie WebSocket, jak osobny telefon.
			connect: () => io('/game', { path: '/socket.io', transports: ['websocket'], forceNew: true, reconnection: false, timeout: 8000 }),
			// Klucz odpowiedzi z load() tej strony; po wyjściu z poczekalni odświeżamy go
			// (prowadzący mógł zmienić losową kolejność w poczekalni).
			keys: () => (data.selected?.pin === game.pin ? data.selected.keys : null),
			onLeaveLobby: () => void invalidateAll(),
			timers
		});
		sim.start();
		refresh();
	}

	function stop() {
		sim?.stop();
		if (sim) snap = sim.snapshot();
		sim = null;
		timers?.dispose();
		timers = null;
	}

	onDestroy(stop);

	// Wybór innej gry („Wybierz” albo PIN) zmienia tylko ?pin=, a strona zostaje zamontowana (onDestroy nie działa).
	// Boty poprzedniej gry trzeba wtedy zatrzymać, inaczej „Zatrzymaj” dotyczy starej gry, a nowej nie da się uruchomić.
	let simPin: string | null = null;
	$effect(() => {
		const pin = data.pin;
		if (sim && simPin !== pin) {
			stop();
			snap = null;
		}
	});
</script>

<svelte:window onpagehide={stop} />
<svelte:head><title>{S.title} · Proem Quiz</title></svelte:head>

<h1>{S.title}</h1>
<p class="muted">{S.intro}</p>
<p class="warning"><Icon name="alertTriangle" weight={2} /> {S.keepVisible}</p>

<div class="card">
	<h2>{S.games}</h2>
	{#if data.games.length}
		<ul class="games">
			{#each data.games as g (g.pin)}
				<li>
					<span>
						<strong>{g.title}</strong> <span class="muted">PIN {g.pin} · {t.reports.players(g.players)}</span>
						{#if g.hostGoneMin !== null}<small class="muted host-gone">{S.hostGone(g.hostGoneMin)}</small>{/if}
					</span>
					<span class="actions">
						<a class="btn secondary" href="?pin={g.pin}" aria-current={g.pin === data.selected?.pin ? 'true' : undefined}>{S.choose}</a>
						<form method="POST" action="?/end" use:enhance={send({ confirm: () => ({ message: S.endConfirm(g.title, g.pin), confirmLabel: S.endConfirmLabel }) })}>
							<input type="hidden" name="pin" value={g.pin} />
							<button class="danger"><Icon name="close" weight={2} />{S.end}</button>
						</form>
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="muted">{S.noGames}</p>
	{/if}
	<form method="GET" class="pin" data-sveltekit-keepfocus>
		<label for="pin">{S.pin}</label>
		<div class="field-action-row">
			<input id="pin" name="pin" type="text" inputmode="numeric" pattern={'[0-9]{6}'} maxlength="6" autocomplete="off" bind:value={pinInput} required />
			<button class="secondary">{S.choosePin}</button>
		</div>
	</form>
	{#if data.pin && !data.selected}<p class="error">{S.notFound}</p>{/if}
</div>

{#if data.selected}
	<div class="card">
		<h2>{S.selected(data.selected.title, data.selected.pin)}</h2>
		{#if data.selected.teamMode}<p class="notice">{S.teamMode}</p>{/if}
		<div class="run">
			<label for="count">{S.count}</label>
			<div class="field-action-row">
				<input id="count" type="number" min="1" max={MAX_BOTS} step="1" bind:value={count} disabled={!!snap?.running} aria-describedby="count-hint" />
				{#if snap?.running}
					<button type="button" class="danger" onclick={stop}><Icon name="close" weight={2} />{S.stop}</button>
				{:else}
					<button type="button" onclick={start}><Icon name="play" weight={2} />{S.start}</button>
				{/if}
			</div>
			<small class="muted field-action-hint" id="count-hint">{S.countHint(MAX_BOTS)}</small>
		</div>
		<p class="muted">{S.reportNote}</p>
	</div>
{/if}

{#if snap}
	<div class="card">
		<dl class="stats">
			<div><dt>{S.joined}</dt><dd>{snap.joined}/{snap.total}</dd></div>
			<div><dt>{S.connected}</dt><dd>{snap.connected}</dd></div>
			{#if snap.question !== null}<div><dt>{S.answered(snap.question + 1)}</dt><dd>{snap.answered}</dd></div>{/if}
		</dl>
		<h2>{S.errors}</h2>
		{#if Object.keys(snap.errors).length}
			<ul class="errs">
				{#each Object.entries(snap.errors) as [code, n] (code)}<li><code>{code}</code>: {n}</li>{/each}
			</ul>
			{#if snap.errors['nick-blocked']}<p class="muted">{S.blockedNote}</p>{/if}
		{:else}
			<p class="muted">{S.noErrors}</p>
		{/if}
		<div class="table-wrap">
			<table>
				<thead><tr><th>{S.nick}</th><th>{S.status}</th><th>{S.last}</th></tr></thead>
				<tbody>
					{#each snap.bots as b (b.id)}
						<tr>
							<td>{b.nick}</td>
							<td>
								{S.statuses[b.status]}{#if b.rejoined}<span class="muted"> ({S.rejoined})</span>{/if}
								{#if b.disconnect}
									<!-- Powód z Socket.IO i stan gry w chwili rozłączenia – widać, przy którym przejściu to się dzieje. -->
									<small class="muted drop">{S.lastDrop(new Date(b.disconnect.at).toLocaleTimeString(data.lang))} <code>{b.disconnect.reason}@{b.disconnect.state}</code>{#if b.disconnect.details} ({b.disconnect.details}){/if}</small>
								{/if}
							</td>
							<td>{#if b.last}{S.question(b.last.q + 1)}: {S.results[b.last.result]}{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>
{/if}

<style>
	h2 { margin-top: 0; }
	.card + .card { margin-top: 1rem; }
	.games { list-style: none; padding: 0; margin: 0 0 1rem; display: grid; gap: 0.5rem; }
	.games li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
	.games a[aria-current] { border-color: var(--accent, currentColor); }
	.games .host-gone { display: block; }
	.games .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
	.games form { margin: 0; }
	.pin input { width: 9rem; }
	.run input { width: 8rem; }
	/* Przycisk ma szerokość dłuższego napisu – zmiana Start ↔ Zatrzymaj nie przesuwa układu. */
	.run button { min-width: 9.5rem; }
	.stats { display: flex; gap: 2rem; flex-wrap: wrap; margin: 0 0 1rem; }
	.stats dt { font-size: 0.9rem; }
	.stats dd { margin: 0; font-size: 1.6rem; font-weight: 700; }
	.errs { margin: 0 0 0.5rem; }
	.drop { display: block; }
	.table-wrap { overflow-x: auto; margin-top: 1rem; }
	table { width: 100%; border-collapse: collapse; }
	th, td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--line, #ddd); }
</style>

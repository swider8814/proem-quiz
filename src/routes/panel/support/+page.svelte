<script lang="ts">
	import { panelDict } from '#lib/i18n/panel.js';
	import Icon from '#lib/Icon.svelte';
	let { data } = $props();
	const D = $derived(panelDict(data.lang));
	const T = $derived(D.tickets);
	const FILTERS = ['open', 'new', 'in_progress', 'closed', 'mine', 'all'] as const;
	const KINDS = ['all', 'bug', 'idea', 'question'] as const;
	// Link pastylki zachowuje drugi filtr (status ↔ rodzaj).
	const href = (status: string, kind: string | null) => {
		const q = new URLSearchParams();
		if (status !== 'open') q.set('status', status);
		if (kind) q.set('kind', kind);
		const s = q.toString();
		return s ? `/panel/support?${s}` : '/panel/support';
	};
	const locale = $derived(data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL');
	const fmt = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
</script>

<svelte:head><title>{T.title} · Proem Quiz</title></svelte:head>

<div class="head">
	<div>
		<h1>{T.title}</h1>
		<p class="intro">{T.intro}</p>
	</div>
	<a class="btn secondary report" href="/panel/support/new"><Icon name="alertCircle" size="1.1em" weight={2} /><span>{T.report}</span></a>
</div>

<nav class="chips" aria-label={T.filter}>
	{#each FILTERS as f (f)}
		<a class="chip" class:on={data.filter === f} href={href(f, data.kind)} aria-current={data.filter === f ? 'page' : undefined}>
			{T.filters[f]}<span>{data.counts[f]}</span>
		</a>
	{/each}
</nav>

<nav class="chips" aria-label={T.kindFilter}>
	{#each KINDS as k (k)}
		{@const on = (data.kind ?? 'all') === k}
		<a class="chip" class:on href={href(data.filter, k === 'all' ? null : k)} aria-current={on ? 'page' : undefined}>
			{k === 'all' ? T.allKinds : D.support.kinds[k]}<span>{data.kindCounts[k]}</span>
		</a>
	{/each}
</nav>

<div class="card list">
	{#if data.tickets.length === 0}
		<p class="empty">{data.total === 0 ? T.empty : T.emptyFilter}</p>
	{:else}
		<table>
			<colgroup><col class="c-no" /><col /><col class="c-who" /><col class="c-date" /><col class="c-status" /></colgroup>
			<thead>
				<tr><th>{T.colNo}</th><th>{T.colTicket}</th><th>{T.colAuthor}</th><th>{T.colDate}</th><th>{T.colStatus}</th></tr>
			</thead>
			<tbody>
				{#each data.tickets as tk (tk.id)}
					<tr>
						<td class="no">#{tk.id}</td>
						<td class="what">
							<a href="/panel/support/{tk.id}">{tk.title}</a>
							<span class="meta"><span class="tag">{D.support.kinds[tk.kind]}</span>{#if tk.awaiting}<strong class="awaiting">{T.awaiting}</strong>{/if}{#if tk.hasShot}<span class="muted shot"><Icon name="image" size="1em" />{T.withShot}</span>{/if}{#if tk.onBehalfOfPlayer}<span class="muted">{T.forPlayer}</span>{/if}</span>
						</td>
						<td class="who">{tk.author ?? T.deletedUser}</td>
						<td class="muted nowrap date">{fmt(tk.createdAt)}</td>
						<td class="stc"><span class="st st-{tk.status}"><span class="dot" aria-hidden="true"></span>{T.statuses[tk.status]}</span></td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</div>

<style>
	.head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 0.75rem 1rem; margin-bottom: 1rem; }
	h1 { margin-bottom: 0.4rem; }
	.intro { margin: 0; color: var(--muted); }
	.report { display: inline-flex; align-items: center; gap: 0.5rem; }
	.chips { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
	.chips + .chips { margin-top: -0.5rem; }
	/* Wymiary jak pastylki folderów na liście quizów (/panel). */
	.chip { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 2.25rem; padding: 0 0.9rem; border-radius: 999px; background: var(--surface); color: var(--text); font-size: 0.93rem; font-weight: 500; border: 1px solid var(--line-strong); text-decoration: none; white-space: nowrap; }
	.chip span { background: var(--soft); border-radius: 999px; padding: 0 0.45rem; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
	@media (hover: hover) { .chip:not(.on):hover { background: var(--soft); } }
	.chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
	.chip.on span { background: rgb(255 255 255 / 0.2); color: inherit; }
	.list { padding: 0.25rem 1rem; overflow-x: auto; }
	.empty { padding: 2rem 1rem; margin: 0; text-align: center; color: var(--muted); }
	table { table-layout: fixed; min-width: 44rem; }
	.c-no { width: 4.5rem; } .c-who { width: 12rem; } .c-date { width: 9.5rem; } .c-status { width: 9rem; }
	.no { color: var(--muted); font-variant-numeric: tabular-nums; }
	.what a { font-weight: 600; color: var(--text); overflow-wrap: anywhere; }
	.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.3rem; }
	.nowrap { white-space: nowrap; }
	/* Telefon: każde zgłoszenie jako karta (nr i status u góry, tytuł, kto i kiedy) – bez przewijania w bok. */
	@media (max-width: 720px) {
		.list { padding: 0 1rem; overflow-x: visible; }
		table { display: block; min-width: 0; table-layout: auto; overflow: visible; }
		colgroup, thead { display: none; }
		tbody { display: block; }
		tr { display: grid; grid-template-columns: auto 1fr; grid-template-areas: 'no st' 'what what' 'who date'; gap: 0.35rem 0.75rem; padding: 0.9rem 0; border-bottom: 1px solid var(--line); }
		tbody tr:last-child { border-bottom: 0; }
		td { display: block; padding: 0; border: 0; min-width: 0; }
		.no { grid-area: no; } .stc { grid-area: st; justify-self: end; } .what { grid-area: what; } .who { grid-area: who; } .date { grid-area: date; justify-self: end; }
		.who, .date { font-size: 0.87rem; color: var(--muted); }
	}
	.awaiting { color: var(--text); font-size: 0.85rem; }
	.shot { display: inline-flex; align-items: center; gap: 0.25rem; }
	.st { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.15rem 0.65rem; border-radius: 999px; font-size: 0.82rem; font-weight: 600; white-space: nowrap; border: 1px solid transparent; }
	.st .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; }
	.st-new { background: var(--accent); color: var(--accent-text); }
	.st-new .dot { background: var(--accent-text); }
	.st-in_progress { background: var(--surface); color: var(--text); border-color: var(--text); }
	.st-in_progress .dot { background: var(--text); }
	.st-closed { background: var(--soft); color: var(--muted); }
	.st-closed .dot { background: var(--muted); }
</style>

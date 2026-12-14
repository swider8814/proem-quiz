<script lang="ts">
	import { panelDict } from '#lib/i18n/panel.js';
	import Icon from '#lib/Icon.svelte';
	let { data } = $props();
	const D = $derived(panelDict(data.lang));
	const T = $derived(D.tickets);
	const S = $derived(D.support);
	const tk = $derived(data.ticket);
	const locale = $derived(data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL');
	const fmt = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
</script>

<svelte:head><title>#{tk.id} {tk.title} · Proem Quiz</title></svelte:head>

<a class="back" href="/panel/support/new"><Icon name="back" size="1em" weight={2} /><span>{S.mineBack}</span></a>

<div class="title">
	<h1>#{tk.id} {tk.title}</h1>
	<span class="st st-{tk.status}"><span class="dot" aria-hidden="true"></span>{T.statuses[tk.status]}</span>
</div>
<p class="muted sub">{[S.kinds[tk.kind], fmt(tk.createdAt), ...(tk.onBehalfOfPlayer ? [T.forPlayer] : [])].join(' · ')}</p>

<div class="stack">
	<div class="card reply" class:none={!tk.reply}>
		<h2>{S.mineReply}</h2>
		<p class="body">{tk.reply || S.mineNoReply}</p>
	</div>

	<div class="card">
		<h2>{T.description}</h2>
		<p class="body">{tk.body}</p>
	</div>

	{#if tk.shot}
		<div class="card">
			<h2>{T.shot}</h2>
			<a class="shot" href={tk.shot} target="_blank" rel="noopener" aria-label={T.shotOpen}><img src={tk.shot} alt="" loading="lazy" /></a>
		</div>
	{/if}

	{#if tk.pin || tk.quiz}
		<div class="card">
			<h2>{T.game}</h2>
			<p class="facts">
				{#if tk.pin}<span>{S.pin} <strong class="pin">{tk.pin}</strong></span>{/if}
				{#if tk.quiz}<span>{S.quiz}: <a href="/panel/quizzes/{tk.quiz.id}">{tk.quiz.title}</a></span>{/if}
			</p>
		</div>
	{/if}
</div>

<style>
	.back { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 44px; color: var(--muted); text-decoration: none; font-size: 0.93rem; }
	@media (hover: hover) { .back:hover { color: var(--text); } }
	.title { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; }
	h1 { margin: 0; overflow-wrap: anywhere; }
	.sub { margin: 0.4rem 0 1rem; }
	.stack { display: flex; flex-direction: column; gap: 1rem; max-width: 40rem; }
	.stack .card { margin: 0; }
	h2 { font-size: 1rem; margin: 0 0 0.6rem; }
	.body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
	.reply { border-left: 3px solid var(--text); }
	.reply.none { border-left-color: var(--line-strong); }
	.reply.none .body { color: var(--muted); }
	.facts { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; margin: 0; }
	.pin { font-variant-numeric: tabular-nums; letter-spacing: 0.06em; }
	.shot { display: inline-block; border-radius: 6px; line-height: 0; }
	.shot img { display: block; max-width: 100%; max-height: 16rem; border: 1px solid var(--line); border-radius: 6px; background: var(--soft); object-fit: contain; }
	.st { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.15rem 0.65rem; border-radius: 999px; font-size: 0.82rem; font-weight: 600; white-space: nowrap; border: 1px solid transparent; }
	.st .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; }
	.st-new { background: var(--accent); color: var(--accent-text); }
	.st-new .dot { background: var(--accent-text); }
	.st-in_progress { background: var(--surface); color: var(--text); border-color: var(--text); }
	.st-in_progress .dot { background: var(--text); }
	.st-closed { background: var(--soft); color: var(--muted); }
	.st-closed .dot { background: var(--muted); }
</style>

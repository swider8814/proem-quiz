<script lang="ts">
	import { enhance } from '$app/forms';
	import { send } from '#lib/forms.js';
	import { panelDict } from '#lib/i18n/panel.js';
	import Icon from '#lib/Icon.svelte';
	let { data, form } = $props();
	const D = $derived(panelDict(data.lang));
	const T = $derived(D.tickets);
	const tk = $derived(data.ticket);
	const locale = $derived(data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL');
	const fmt = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
	const STATUSES = ['new', 'in_progress', 'closed'] as const;

	const evLabel = (h: { action: string; detail: string | null }) =>
		h.action === 'created' ? T.ev.created
		: h.action === 'status' ? T.ev.status(T.statuses[h.detail as (typeof STATUSES)[number]] ?? h.detail ?? '')
		: h.action === 'reply' ? T.ev.reply
		: h.action === 'mail' ? T.ev.mail(h.detail ?? '')
		: h.action;

	let status = $state(data.ticket.status);
	let reply = $state(data.ticket.reply);
	// Po zapisie serwer odsyła nowe dane – pola wracają do zapisanego stanu.
	$effect(() => {
		status = data.ticket.status;
		if (!form?.error) reply = data.ticket.reply;
	});
	let statusEl: HTMLElement | undefined = $state();
	const after = () => statusEl?.focus();
</script>

<svelte:head><title>#{tk.id} {tk.title} · Proem Quiz</title></svelte:head>

<a class="back" href="/panel/support"><Icon name="back" size="1em" weight={2} /><span>{T.back}</span></a>

<div class="title">
	<h1>#{tk.id} {tk.title}</h1>
	<span class="st st-{tk.status}"><span class="dot" aria-hidden="true"></span>{T.statuses[tk.status]}</span>
</div>
<p class="muted sub">
	{[D.support.kinds[tk.kind], (tk.author ?? T.deletedUser) + (tk.authorEmail ? ` (${tk.authorEmail})` : ''), fmt(tk.createdAt), ...(tk.onBehalfOfPlayer ? [T.forPlayer] : [])].join(' · ')}
</p>

<div bind:this={statusEl} tabindex="-1" class="status" role="status">
	{#if form?.saved}<p class="success">{form.saved}</p>{/if}
	{#if form?.error}<p class="error">{form.error}</p>{/if}
</div>

<div class="cols">
	<section class="main">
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

		{#if tk.pin || tk.quiz || tk.quizGone}
			<div class="card">
				<h2>{T.game}</h2>
				<p class="facts">
					{#if tk.pin}<span>{D.support.pin} <strong class="pin">{tk.pin}</strong></span>{/if}
					{#if tk.quiz}<span>{D.support.quiz}: <a href="/panel/quizzes/{tk.quiz.id}">{tk.quiz.title}</a></span>{:else if tk.quizGone}<span class="muted">{D.support.quiz}: {T.quizGone}</span>{/if}
				</p>
			</div>
		{/if}

		{#if tk.tech.length}
			<details class="card tech">
				<summary><span>{T.tech}</span><Icon name="chevronDown" size="1.1em" weight={2} /></summary>
				<dl>
					{#each tk.tech as row (row.k)}
						<dt>{T.techKeys[row.k] ?? row.k}</dt>
						<dd>{row.v}</dd>
					{/each}
				</dl>
			</details>
		{/if}

		<div class="card">
			<h2>{T.history}</h2>
			<ol class="history">
				{#each tk.history as h (h.id)}
					<li><span>{evLabel(h)}</span> <span class="muted">· {h.action === 'mail' ? fmt(h.at) : `${h.actor ?? T.system} · ${fmt(h.at)}`}</span></li>
				{/each}
			</ol>
		</div>
	</section>

	<aside class="side">
		<form method="POST" action="?/save" class="card actions" use:enhance={send({ after })}>
			<label for="tk-status">{T.status}</label>
			<select id="tk-status" name="status" bind:value={status}>
				{#each STATUSES as s (s)}<option value={s}>{T.statuses[s]}</option>{/each}
			</select>
			<label for="tk-reply">{T.reply}</label>
			<textarea id="tk-reply" name="reply" rows="6" maxlength="5000" bind:value={reply}></textarea>
			{#if tk.author}<label class="check notify"><input type="checkbox" name="notify" checked />{T.notify}</label>{/if}
			<div class="buttons">
				{#if tk.status === 'closed'}
					<button formaction="?/reopen">{T.reopen}</button>
				{:else}
					<button formaction="?/close">{T.close}</button>
				{/if}
				<button class="secondary">{T.save}</button>
			</div>
		</form>
		<form method="POST" action="?/delete" class="del" use:enhance={send({ confirm: () => ({ message: T.deleteConfirm(tk.id), confirmLabel: T.delete, icon: 'trash' }) })}>
			<button class="danger"><Icon name="trash" size="1.05em" weight={2} /><span>{T.delete}</span></button>
		</form>
	</aside>
</div>

<style>
	.back { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 44px; color: var(--muted); text-decoration: none; font-size: 0.93rem; }
	@media (hover: hover) { .back:hover { color: var(--text); } }
	.title { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; }
	h1 { margin: 0; overflow-wrap: anywhere; }
	.sub { margin: 0.4rem 0 0.5rem; }
	.status:focus { box-shadow: none; }
	.cols { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 1.25rem; }
	.main { flex: 999 1 28rem; min-width: 0; display: flex; flex-direction: column; gap: 1rem; }
	.side { flex: 1 1 18rem; max-width: 24rem; display: flex; flex-direction: column; gap: 0.75rem; }
	@media (max-width: 720px) { .side { max-width: none; } }
	.main .card { margin: 0; }
	h2 { font-size: 1rem; margin: 0 0 0.6rem; }
	.body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
	.facts { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; margin: 0; }
	.pin { font-variant-numeric: tabular-nums; letter-spacing: 0.06em; }
	.shot { display: inline-block; border-radius: 6px; line-height: 0; }
	.shot img { display: block; max-width: 100%; max-height: 16rem; border: 1px solid var(--line); border-radius: 6px; background: var(--soft); object-fit: contain; }
	.card.tech { padding-block: 0.5rem; }
	.tech dl { margin-bottom: 0.75rem; }
	.tech summary { display: flex; align-items: center; gap: 0.4rem; min-height: 44px; font-weight: 600; cursor: pointer; list-style: none; }
	.tech summary::-webkit-details-marker { display: none; }
	.tech summary :global(.icon) { color: var(--muted); }
	.tech[open] summary :global(.icon) { transform: rotate(180deg); }
	dl { display: grid; grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr); gap: 0.35rem 1rem; margin: 0.5rem 0 0; font-size: 0.9rem; }
	dt { color: var(--muted); }
	dd { margin: 0; overflow-wrap: anywhere; }
	.history { margin: 0; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.93rem; }
	.actions { margin: 0; display: flex; flex-direction: column; }
	.actions label { margin-top: 0.75rem; }
	.actions label:first-child { margin-top: 0; }
	textarea { resize: vertical; min-height: 8rem; }
	.actions .notify { margin-top: 0.6rem; font-size: 0.93rem; }
	.buttons { display: flex; flex-direction: column; gap: 0.6rem; margin-top: 1rem; }
	.del { align-self: flex-start; }
	.del button { display: inline-flex; align-items: center; gap: 0.45rem; }
	.st { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.15rem 0.65rem; border-radius: 999px; font-size: 0.82rem; font-weight: 600; white-space: nowrap; border: 1px solid transparent; }
	.st .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; }
	.st-new { background: var(--accent); color: var(--accent-text); }
	.st-new .dot { background: var(--accent-text); }
	.st-in_progress { background: var(--surface); color: var(--text); border-color: var(--text); }
	.st-in_progress .dot { background: var(--text); }
	.st-closed { background: var(--soft); color: var(--muted); }
	.st-closed .dot { background: var(--muted); }
</style>

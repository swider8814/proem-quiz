<script lang="ts">
	import { enhance } from '$app/forms';
	import { send } from '#lib/forms.js';
	import { panelDict } from '#lib/i18n/panel.js';
	import Icon from '#lib/Icon.svelte';
	let { data, form } = $props();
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
	<div class="card">
		<h2>{T.description}</h2>
		<p class="body">{tk.body}</p>
	</div>

	<div class="card thread">
		<h2>{T.thread}</h2>
		{#if tk.messages.length}
			<ol class="msgs">
				{#each tk.messages as m (m.id)}
					<li class="msg msg-{m.role}">
						<p class="who"><strong>{m.role === 'admin' ? T.roleAdmin : S.mineYou}</strong> <span class="muted">· {fmt(m.at)}</span></p>
						<p class="body">{m.body}</p>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="muted">{S.mineNoReply}</p>
		{/if}
		<form method="POST" action="?/message" class="compose" use:enhance={send({ reset: true })}>
			<label for="mine-msg">{S.mineWrite}</label>
			<p class="hint" id="mine-msg-hint">{S.mineWriteHint}</p>
			<textarea id="mine-msg" name="body" rows="4" maxlength="5000" required aria-describedby="mine-msg-hint" value={form && 'body' in form ? String(form.body ?? '') : ''}></textarea>
			<div class="row">
				<button>{S.mineSend}</button>
				<p class="msg-status" role="status">
					{#if form && 'sent' in form}<span class="success">{form.sent}</span>{:else if form && 'error' in form}<span class="error">{form.error}</span>{/if}
				</p>
			</div>
		</form>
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
	.msgs { list-style: none; margin: 0 0 1rem; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
	.msg { padding: 0.65rem 0.85rem; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); }
	.msg-admin { border-left: 3px solid var(--text); background: var(--soft); }
	.msg .who { margin: 0 0 0.25rem; font-size: 0.9rem; }
	.compose { border-top: 1px solid var(--line); padding-top: 1rem; }
	.compose label { font-weight: 600; }
	.compose .hint { margin: 0.15rem 0 0.4rem; font-size: 0.87rem; color: var(--muted); }
	.compose textarea { width: 100%; box-sizing: border-box; resize: vertical; min-height: 6rem; }
	.compose .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin-top: 0.75rem; }
	.compose button { min-height: 44px; }
	.msg-status { margin: 0; }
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

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { send } from '#lib/forms.js';
	import { panelDict } from '#lib/i18n/panel.js';
	import { DRAFT_PREFIX, draftsAllowed } from '#lib/editor/model.js';
	import Icon from '#lib/Icon.svelte';
	let { data, form } = $props();
	const D = $derived(panelDict(data.lang));
	const S = $derived(D.support);
	const KINDS = ['bug', 'idea', 'question'] as const;
	type Kind = (typeof KINDS)[number];

	// Szkic w tej przeglądarce do chwili wysłania. Prefiks kopii edytora – wylogowanie czyści go razem z nimi.
	const draftKey = `${DRAFT_PREFIX}support:${data.user.id}`;
	const quizIds = new Set(data.quizzes.map((q) => q.id));
	const cleanPin = (v: unknown) => (typeof v === 'string' ? v.replace(/\D/g, '').slice(0, 6) : '');
	const cleanQuiz = (v: unknown) => (typeof v === 'string' && quizIds.has(v) ? v : '');

	// Bez JavaScriptu (błąd po wysłaniu) wartości wracają z serwera; inaczej zostają w polach.
	const start = form?.values;
	const params = page.url.searchParams;
	let kind = $state<Kind>(KINDS.includes(start?.kind as Kind) ? (start!.kind as Kind) : 'bug');
	let title = $state(start?.title ?? '');
	let body = $state(start?.body ?? '');
	let pin = $state(start ? start.pin : cleanPin(params.get('pin')));
	let quiz = $state(start ? start.quiz : cleanQuiz(params.get('quiz')));
	let forPlayer = $state(start?.forPlayer ?? false);
	let gameOpen = $state(!!(pin || quiz || forPlayer || form?.errors?.pin || form?.errors?.quiz));
	let restored = $state(false);
	let statusEl: HTMLElement | undefined = $state();

	onMount(() => {
		if (!start) {
			try {
				const d = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
				if (d && typeof d === 'object') {
					if (KINDS.includes(d.kind)) kind = d.kind;
					if (typeof d.title === 'string') title = d.title;
					if (typeof d.body === 'string') body = d.body;
					if (typeof d.forPlayer === 'boolean') forPlayer = d.forPlayer;
					// Parametry ?pin=&quiz= (link z gry albo quizu) mają pierwszeństwo przed szkicem.
					if (!params.get('pin')) pin = cleanPin(d.pin);
					if (!params.get('quiz')) quiz = cleanQuiz(d.quiz);
					if (pin || quiz || forPlayer) gameOpen = true;
				}
			} catch {
				/* brak dostępu do localStorage albo uszkodzony szkic */
			}
		}
		restored = true;
	});

	$effect(() => {
		const d = { kind, title, body, pin, quiz, forPlayer };
		if (!restored || !draftsAllowed()) return;
		try {
			if (title.trim() || body.trim()) localStorage.setItem(draftKey, JSON.stringify(d));
			else localStorage.removeItem(draftKey);
		} catch {
			/* pełna pamięć albo tryb prywatny */
		}
	});

	function clear() {
		kind = 'bug';
		title = body = pin = quiz = '';
		forPlayer = gameOpen = false;
		try {
			localStorage.removeItem(draftKey);
		} catch {
			/* brak dostępu */
		}
	}

	// Dane techniczne – dokładnie te, które wymienia notka pod formularzem. Strona = skąd tu przyszedłeś (bez parametrów adresu).
	let fromPath = $state('');
	afterNavigate(({ from }) => {
		if (from?.url && from.url.pathname !== page.url.pathname) fromPath = from.url.pathname;
		else if (!fromPath && document.referrer) {
			try {
				const r = new URL(document.referrer);
				if (r.origin === location.origin && r.pathname !== page.url.pathname) fromPath = r.pathname;
			} catch {
				/* nieprawidłowy adres */
			}
		}
	});
	let viewport = $state('');
	const measure = () => (viewport = `${innerWidth}×${innerHeight}`);
	onMount(measure);
	const tech = $derived(
		restored
			? JSON.stringify({
					userAgent: navigator.userAgent,
					page: fromPath || page.url.pathname,
					screen: `${screen.width}×${screen.height}`,
					viewport,
					pixelRatio: devicePixelRatio
				})
			: ''
	);

	const errs = $derived<Partial<Record<'kind' | 'title' | 'body' | 'pin' | 'quiz', string>>>(form?.errors ?? {});
	const after = async (r: { type: string }) => {
		if (r.type === 'success') clear();
		await tick();
		if (r.type === 'failure' && (errs.pin || errs.quiz)) gameOpen = true;
		await tick();
		const bad = document.querySelector<HTMLElement>('.support [aria-invalid="true"]');
		(r.type === 'failure' && bad ? bad : statusEl)?.focus();
	};
</script>

<svelte:head><title>{S.title} · Proem Quiz</title></svelte:head>
<svelte:window onresize={measure} />

<h1>{S.title}</h1>
<p class="intro">{S.intro}</p>

<div bind:this={statusEl} tabindex="-1" class="status" role="status">
	{#if form?.sent}<p class="success">{S.sent(form.sent)}</p>{/if}
	{#if form?.formError}<p class="error">{form.formError}</p>{/if}
</div>

<form method="POST" class="card support" novalidate use:enhance={send({ after })}>
	<fieldset class="kinds" aria-invalid={errs.kind ? 'true' : undefined} aria-describedby={errs.kind ? 'err-kind' : undefined}>
		<legend>{S.kind}</legend>
		<div class="opts">
			{#each KINDS as k}
				<label class="check"><input type="radio" name="kind" value={k} bind:group={kind} />{S.kinds[k]}</label>
			{/each}
		</div>
		{#if errs.kind}<p class="field-error" id="err-kind">{errs.kind}</p>{/if}
	</fieldset>

	<label for="sp-title">{S.subject}</label>
	<input id="sp-title" name="title" type="text" maxlength="120" required bind:value={title} aria-invalid={errs.title ? 'true' : undefined} aria-describedby={errs.title ? 'err-title' : undefined} />
	{#if errs.title}<p class="field-error" id="err-title">{errs.title}</p>{/if}

	<label for="sp-body">{S.body}</label>
	<p class="hint" id="hint-body">{S.bodyHint}</p>
	<textarea id="sp-body" name="body" rows="7" maxlength="5000" required bind:value={body} aria-invalid={errs.body ? 'true' : undefined} aria-describedby={errs.body ? 'hint-body err-body' : 'hint-body'}></textarea>
	{#if errs.body}<p class="field-error" id="err-body">{errs.body}</p>{/if}

	<details class="game" open={gameOpen} ontoggle={(e) => (gameOpen = e.currentTarget.open)}>
		<summary><span>{S.game}</span><Icon name="chevronDown" size="1.1em" weight={2} /></summary>
		<p class="hint">{S.gameHint}</p>
		<div class="pair">
			<div class="cell pin">
				<label for="sp-pin">{S.pin}</label>
				<input id="sp-pin" name="pin" type="text" inputmode="numeric" autocomplete="off" maxlength="6" bind:value={pin} aria-invalid={errs.pin ? 'true' : undefined} aria-describedby={errs.pin ? 'err-pin' : undefined} />
				{#if errs.pin}<p class="field-error" id="err-pin">{errs.pin}</p>{/if}
			</div>
			<div class="cell">
				<label for="sp-quiz">{S.quiz}</label>
				<select id="sp-quiz" name="quiz" bind:value={quiz} aria-invalid={errs.quiz ? 'true' : undefined} aria-describedby={errs.quiz ? 'err-quiz' : undefined}>
					<option value="">{S.noQuiz}</option>
					{#each data.quizzes as q (q.id)}<option value={q.id}>{q.title}</option>{/each}
				</select>
				{#if errs.quiz}<p class="field-error" id="err-quiz">{errs.quiz}</p>{/if}
			</div>
		</div>
		<label class="check"><input type="checkbox" name="forPlayer" bind:checked={forPlayer} />{S.forPlayer}</label>
	</details>

	<input type="hidden" name="tech" value={tech} />
	<button class="submit">{S.submit}</button>
	<p class="muted tech">{S.tech}</p>
</form>

<style>
	h1 { margin-bottom: 0.4rem; }
	.intro { margin: 0 0 1rem; color: var(--muted); max-width: 40rem; }
	.status:focus { box-shadow: none; }
	.card { max-width: 40rem; }
	fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
	legend { padding: 0; font-weight: 600; font-size: 0.87rem; margin-bottom: 0.35rem; }
	.opts { display: flex; flex-wrap: wrap; gap: 0 1.5rem; }
	.hint { margin: 0 0 0.35rem; font-size: 0.87rem; color: var(--muted); }
	textarea { resize: vertical; min-height: 9rem; }
	.field-error { margin: 0.3rem 0 0; color: var(--danger); font-size: 0.87rem; }
	.game { margin-top: 1.25rem; border-top: 1px solid var(--line); padding-top: 0.25rem; }
	summary { display: flex; align-items: center; gap: 0.4rem; min-height: 44px; font-weight: 600; cursor: pointer; list-style: none; }
	summary::-webkit-details-marker { display: none; }
	summary :global(.icon) { color: var(--muted); transition: transform var(--dur-fast, 0.15s); }
	.game[open] summary :global(.icon) { transform: rotate(180deg); }
	@media (prefers-reduced-motion: reduce) { summary :global(.icon) { transition: none; } }
	/* PIN i Quiz obok siebie: etykiety w jednej linii, pola tej samej wysokości (wiersze wspólnej siatki). */
	.pair { display: grid; grid-template-columns: 8.5rem minmax(0, 1fr); grid-template-rows: auto auto auto; column-gap: 0.75rem; }
	.cell { display: grid; grid-row: span 3; grid-template-rows: subgrid; min-width: 0; }
	.cell label { margin-top: 0.4rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.cell input, .cell select { height: 44px; min-height: 44px; }
	.pin input { font-variant-numeric: tabular-nums; letter-spacing: 0.08em; }
	.game .check { margin-top: 0.5rem; }
	.submit { margin-top: 1.5rem; }
	.tech { margin: 1rem 0 0; }
</style>

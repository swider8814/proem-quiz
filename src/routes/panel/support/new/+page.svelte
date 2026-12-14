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

	// ── Zrzut ekranu: wybór pliku, przeciągnięcie albo wklejenie (Ctrl+V). Plik trafia do pola formularza. ──
	const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
	const SHOT_MAX = 5 * 1024 * 1024;
	let shotInput: HTMLInputElement | undefined = $state();
	let pickBtn: HTMLButtonElement | undefined = $state();
	let shot = $state<{ file: File; name: string; size: number; url: string } | null>(null);
	let shotErr = $state('');
	let dragging = $state(false);

	/** Pole formularza zawsze odpowiada temu, co widać w podglądzie (odrzucony plik nie podmienia poprzedniego). */
	function syncInput() {
		if (!shotInput) return;
		const dt = new DataTransfer();
		if (shot) dt.items.add(shot.file);
		shotInput.files = dt.files;
	}
	function setShot(file: File | null | undefined) {
		if (!file) return;
		if (!SHOT_TYPES.includes(file.type)) shotErr = S.errShotType;
		else if (file.size > SHOT_MAX) shotErr = S.errShotSize;
		else {
			shotErr = '';
			if (shot) URL.revokeObjectURL(shot.url);
			shot = { file, name: file.name || S.shot, size: file.size, url: URL.createObjectURL(file) };
		}
		syncInput();
	}
	function removeShot(focus = true) {
		if (shotInput) shotInput.value = '';
		if (shot) URL.revokeObjectURL(shot.url);
		shot = null;
		shotErr = '';
		if (focus) tick().then(() => pickBtn?.focus());
	}
	const imageFrom = (items: DataTransferItemList | undefined) =>
		[...(items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
	function onPaste(e: ClipboardEvent) {
		const file = imageFrom(e.clipboardData?.items);
		if (!file) return; // zwykły tekst wkleja się do pola jak zawsze
		e.preventDefault();
		setShot(file);
	}
	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		setShot(e.dataTransfer?.files?.[0]);
	}
	const fmtSize = (b: number) => {
		const loc = data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL';
		const mb = b >= 1024 * 1024;
		const n = (mb ? b / 1024 / 1024 : Math.max(1, Math.round(b / 1024))).toLocaleString(loc, { maximumFractionDigits: 1 });
		return `${n} ${mb ? 'MB' : 'KB'}`;
	};
	onMount(() => () => shot && URL.revokeObjectURL(shot.url));

	function clear() {
		removeShot(false);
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

	const T = $derived(D.tickets);
	const locale = $derived(data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL');
	const fmtDate = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));

	const errs = $derived<Partial<Record<'kind' | 'title' | 'body' | 'pin' | 'quiz' | 'screenshot', string>>>(form?.errors ?? {});
	const shotError = $derived(shotErr || errs.screenshot || '');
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
<svelte:window onresize={measure} onpaste={onPaste} />

<h1>{S.title}</h1>
<p class="intro">{S.intro}</p>

<div bind:this={statusEl} tabindex="-1" class="status" role="status">
	{#if form?.sent}<p class="success">{S.sent(form.sent)}</p>{/if}
	{#if form?.formError}<p class="error">{form.formError}</p>{/if}
</div>

<form method="POST" enctype="multipart/form-data" class="card support" novalidate use:enhance={send({ after })}>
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

	<div class="shot-field">
		<label for="sp-shot" class="shot-label">{S.shot}</label>
		<p class="hint" id="hint-shot">{S.shotHint}</p>
		<input
			id="sp-shot"
			class="shot-input"
			name="screenshot"
			type="file"
			accept={SHOT_TYPES.join(',')}
			bind:this={shotInput}
			tabindex="-1"
			onchange={(e) => (e.currentTarget.files?.[0] ? setShot(e.currentTarget.files[0]) : syncInput())}
			aria-invalid={shotError ? 'true' : undefined}
			aria-describedby={shotError ? 'hint-shot err-shot' : 'hint-shot'}
		/>
		{#if shot}
			<div class="shot-preview">
				<img src={shot.url} alt={S.shotPreview} />
				<div class="shot-meta">
					<span class="shot-name">{shot.name}</span>
					<span class="muted">{fmtSize(shot.size)}</span>
					<button type="button" class="secondary shot-remove" onclick={() => removeShot()}><Icon name="trash" size="1.1em" />{S.shotRemove}</button>
				</div>
			</div>
		{:else}
			<div
				class="dropzone"
				class:dragging
				role="group"
				aria-labelledby="hint-shot"
				ondragover={(e) => {
					e.preventDefault();
					dragging = true;
				}}
				ondragleave={() => (dragging = false)}
				ondrop={onDrop}
			>
				<Icon name="image" size="1.5em" />
				<span>{S.shotDrop}</span>
				<button type="button" class="secondary" bind:this={pickBtn} onclick={() => shotInput?.click()}>{S.shotPick}</button>
			</div>
		{/if}
		{#if shotError}<p class="field-error" id="err-shot">{shotError}</p>{/if}
	</div>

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

<section class="mine" aria-labelledby="mine-title">
	<h2 id="mine-title">{S.mine}</h2>
	{#if data.mine.length === 0}
		<p class="muted">{S.mineEmpty}</p>
	{:else}
		<ul class="card mine-list">
			{#each data.mine as tk (tk.id)}
				<li>
					<details>
						<summary>
							<span class="no">#{tk.id}</span>
							<span class="t">{tk.title}</span>
							<span class="st st-{tk.status}"><span class="dot" aria-hidden="true"></span>{T.statuses[tk.status]}</span>
							<span class="d muted">{fmtDate(tk.createdAt)}{#if tk.last?.role === 'admin'} · <strong class="new-reply">{S.mineNew}</strong>{/if}</span>
							<Icon name="chevronDown" size="1.1em" weight={2} />
						</summary>
						<div class="more">
							<p class="lbl">{tk.last ? `${S.mineLast} (${tk.last.role === 'admin' ? T.roleAdmin : S.mineYou})` : S.mineLast}</p>
							<p class="reply" class:none={!tk.last}>{tk.last?.body || S.mineNoReply}</p>
							<a href="/panel/support/mine/{tk.id}">{S.mineOpen}</a>
						</div>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
</section>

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
	.shot-field { margin-top: 0.4rem; }
	.shot-label { display: block; }
	/* Pole pliku jest ukryte; plik wybiera się przyciskiem, przeciągnięciem albo wklejeniem. */
	.shot-input { position: absolute; opacity: 0; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.dropzone { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; padding: 0.9rem 1rem; border: 1.5px dashed var(--line-strong); border-radius: var(--radius, 10px); color: var(--muted); }
	.dropzone.dragging { border-color: var(--text); background: var(--soft); color: var(--text); }
	.dropzone span { flex: 1 1 12rem; font-size: 0.93rem; }
	.dropzone button, .shot-remove { min-height: 44px; }
	.shot-preview { display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: flex-start; padding: 0.75rem; border: 1px solid var(--line); border-radius: var(--radius, 10px); }
	.shot-preview img { max-width: min(14rem, 100%); max-height: 9rem; border-radius: 6px; border: 1px solid var(--line); object-fit: contain; background: var(--soft); }
	.shot-meta { display: flex; flex-direction: column; align-items: flex-start; gap: 0.3rem; min-width: 0; flex: 1 1 10rem; }
	.shot-name { font-weight: 600; overflow-wrap: anywhere; }
	.shot-remove { display: inline-flex; align-items: center; gap: 0.4rem; margin-top: 0.2rem; }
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
	.mine { max-width: 40rem; margin-top: 2rem; }
	.mine h2 { font-size: 1.15rem; margin: 0 0 0.6rem; }
	.mine-list { list-style: none; margin: 0; padding: 0 1rem; }
	.mine-list li + li { border-top: 1px solid var(--line); }
	.mine-list summary { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; grid-template-areas: 'no t st ic' '. d d .'; align-items: center; gap: 0.15rem 0.6rem; padding: 0.65rem 0; min-height: 44px; font-weight: 400; }
	.mine-list .no { grid-area: no; color: var(--muted); font-variant-numeric: tabular-nums; }
	.mine-list .t { grid-area: t; font-weight: 600; overflow-wrap: anywhere; }
	.mine-list .st { grid-area: st; }
	.mine-list .d { grid-area: d; font-size: 0.85rem; }
	.mine-list summary :global(.icon) { grid-area: ic; }
	.mine-list details[open] summary :global(.icon) { transform: rotate(180deg); }
	.more { padding: 0 0 0.9rem; }
	.more .lbl { margin: 0 0 0.2rem; font-size: 0.85rem; font-weight: 600; }
	.reply { margin: 0 0 0.5rem; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
	.reply.none { color: var(--muted); }
	.new-reply { color: var(--text); font-weight: 600; }
	.more a { display: inline-flex; align-items: center; min-height: 44px; }
	.st { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.15rem 0.65rem; border-radius: 999px; font-size: 0.82rem; font-weight: 600; white-space: nowrap; border: 1px solid transparent; }
	.st .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; }
	.st-new { background: var(--accent); color: var(--accent-text); }
	.st-new .dot { background: var(--accent-text); }
	.st-in_progress { background: var(--surface); color: var(--text); border-color: var(--text); }
	.st-in_progress .dot { background: var(--text); }
	.st-closed { background: var(--soft); color: var(--muted); }
	.st-closed .dot { background: var(--muted); }
</style>

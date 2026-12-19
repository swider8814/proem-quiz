<script lang="ts">
	import { enhance } from '$app/forms';
	import { send } from '#lib/forms.js';
	import { panelDict } from '#lib/i18n/panel.js';
	let { data, form } = $props();
	const D = $derived(panelDict(data.lang));
	const S = $derived(D.settings);
	// Wybór odbiorców: z serwera, po zapisie odświeżany razem z danymi strony; pola można zmieniać lokalnie.
	let chosen = $derived(data.ticketAdmins.filter((a) => a.chosen).map((a) => a.id));
	// Prośby o dostęp: po błędzie zostaje wpisany tekst, po zapisie – lista z serwera (po jednej domenie w wierszu).
	let accessOn = $derived(data.access.enabled);
	let domains = $derived(form?.domainsDraft ?? data.access.domains.join('\n'));
	// Statystyki: po błędzie zostaje szkic z formularza, po zapisie – wartości z serwera.
	const an = $derived(form?.analyticsDraft ?? data.analytics);
	let anOn = $derived(an.enabled);
	let anCode = $derived(an.code);
	let anDomains = $derived(an.domains);
	let anGame = $derived(an.game);
	let anPanel = $derived(an.panel);
	// Podsumowanie roku: przełącznik „Udostępnij autorom” – stan z serwera, zmieniany lokalnie do zapisu.
	let shareOn = $derived(data.ys.shared);
	const UMAMI_PLACEHOLDER = '<script defer src="https://cloud.umami.is/script.js" data-website-id="…"><\/script>';
	// Dzień 'RRRR-MM-DD' jako „5 grudnia 2027” w języku panelu (bez przesunięcia strefy czasu).
	const fmtDay = (day: string) =>
		new Intl.DateTimeFormat(S.dateLocale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
			Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))
		);
	const gb =(n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);
</script>

<svelte:head><title>{S.title} · Proem Quiz</title></svelte:head>

<h1>{S.title}</h1>
{#if form?.error}<p class="error">{form.error}</p>{/if}

<div class="card mail">
	<h2>{S.mail}</h2>
	{#if data.mail}
		<p><span class="tag ok">{S.configured}</span> {S.sender}: <code>{data.mailFrom}</code></p>
	{:else}
		<p><span class="tag warn">{S.notConfigured}</span> {S.notConfiguredNote}</p>
		<p class="muted">{S.howTo}</p>
	{/if}
</div>

<form method="POST" class="card tickets" use:enhance={send()}>
	<h2>{S.tickets}</h2>
	<input type="hidden" name="section" value="tickets" />
	<fieldset>
		<legend>{S.ticketsIntro}</legend>
		{#each data.ticketAdmins as a (a.id)}
			<label class="check admin"><input type="checkbox" name="recipient" value={a.id} bind:group={chosen} /><span><strong>{a.name}</strong> <span class="muted">{a.email}</span></span></label>
		{/each}
	</fieldset>
	{#if !chosen.length}<p class="note muted">{S.ticketsAll}</p>{/if}
	{#if !data.mail}<p class="note warn-note">{S.ticketsNoMail}</p>{/if}
	<div class="row">
		<button class="save">{D.common.save}</button>
		{#if form?.savedTickets}<p class="success" role="status">{S.ticketsSaved}</p>{/if}
	</div>
</form>

<form method="POST" class="card access" use:enhance={send()}>
	<h2>{S.access}</h2>
	<input type="hidden" name="section" value="access" />
	<p class="muted intro">{S.accessIntro}</p>
	<label class="check"><input type="checkbox" name="enabled" bind:checked={accessOn} /> {S.accessEnabled}</label>
	<label class="domains" for="access-domains">{S.accessDomains}</label>
	<textarea id="access-domains" name="domains" rows="5" spellcheck="false" autocapitalize="off" aria-describedby="access-domains-hint" aria-invalid={form?.accessError ? 'true' : undefined} bind:value={domains}></textarea>
	<p id="access-domains-hint" class="note muted">{S.accessDomainsHint(data.access.maxDomains)}</p>
	{#if form?.accessError}<p class="error" role="alert">{form.accessError}</p>{/if}
	<p class="note muted">{S.accessRecipients}</p>
	{#if !data.mail}<p class="note warn-note">{S.accessNoMail}</p>{/if}
	<div class="row">
		<button class="save">{D.common.save}</button>
		{#if form?.savedAccess}<p class="success" role="status">{S.accessSaved}</p>{/if}
	</div>
</form>

<form method="POST" class="card analytics" use:enhance={send()}>
	<h2>{S.analytics}</h2>
	<input type="hidden" name="section" value="analytics" />
	<p class="muted intro">{S.analyticsIntro}</p>
	<label class="check"><input type="checkbox" name="enabled" bind:checked={anOn} /> {S.analyticsEnabled}</label>
	<label class="field" for="analytics-code">{S.analyticsCode}</label>
	<textarea id="analytics-code" class="code" name="code" rows="5" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder={UMAMI_PLACEHOLDER} aria-describedby="analytics-code-hint" aria-invalid={form?.analyticsError ? 'true' : undefined} bind:value={anCode}></textarea>
	<p id="analytics-code-hint" class="note muted">{S.analyticsCodeHint(data.analytics.maxCode)}</p>
	<label class="field" for="analytics-domains">{S.analyticsDomains}</label>
	<input id="analytics-domains" name="domains" type="text" inputmode="url" spellcheck="false" autocapitalize="off" autocomplete="off" aria-describedby="analytics-domains-hint" bind:value={anDomains} />
	<p id="analytics-domains-hint" class="note muted">{S.analyticsDomainsHint}</p>
	<fieldset class="scope">
		<legend>{S.analyticsScope}</legend>
		<label class="check"><input type="checkbox" name="game" bind:checked={anGame} /> {S.analyticsScopeGame}</label>
		<label class="check"><input type="checkbox" name="panel" bind:checked={anPanel} /> {S.analyticsScopePanel}</label>
	</fieldset>
	{#if form?.analyticsError}<p class="error" role="alert">{form.analyticsError}</p>{/if}
	<div class="row">
		<button class="save">{D.common.save}</button>
		{#if form?.savedAnalytics}<p class="success" role="status">{S.analyticsSaved}</p>{/if}
	</div>
</form>

<div class="card ys">
	<h2>{S.ys.title}</h2>
	{#if data.ys.published}
		{@const p = data.ys.published}
		<p role="status">
			{#if data.ys.shared}<span class="tag ok">{S.ys.published(fmtDay(p.day))}</span>{:else}<span class="tag warn">{S.ys.publishedOff}</span>{/if}
		</p>
		{#if p.unsent.length}
			<details class="unsent">
				<summary>{S.ys.mails(p.sent, p.unsent.length)}</summary>
				<ul>
					{#each p.unsent as u (u.email)}<li><strong>{u.name}</strong> <span class="muted">{u.email}</span></li>{/each}
				</ul>
			</details>
			<form method="POST" class="retry" use:enhance={send({ confirm: () => ({ message: S.ys.retryConfirm(p.unsent.length), confirmLabel: S.ys.send, danger: false }) })}>
				<input type="hidden" name="section" value="summaryRetry" />
				<div class="row">
					<button class="save secondary" disabled={!data.ys.shared} aria-describedby={data.ys.shared ? undefined : 'ys-retry-off'}>{S.ys.retry}</button>
					{#if form?.ysRetried}<p class="success" role="status">{form.ysRetried}</p>{/if}
					{#if form?.ysRetryError}<p class="error" role="alert">{form.ysRetryError}</p>{/if}
				</div>
				{#if !data.ys.shared}<p id="ys-retry-off" class="note muted">{S.ys.retryOff}</p>{/if}
			</form>
		{:else}
			<p class="note">{S.ys.mails(p.sent, 0)}</p>
		{/if}
		<p class="note muted">{S.ys.locked}</p>
	{:else}
		<p role="status">
			{#if !data.ys.shared}<span class="tag warn">{S.ys.off}</span>
			{:else}<span class="tag" class:warn={!data.ys.date}>{data.ys.date ? S.ys.scheduled(fmtDay(data.ys.date)) : S.ys.none}</span>{/if}
		</p>
		<form method="POST" use:enhance={send()}>
			<input type="hidden" name="section" value="summary" />
			<p class="muted intro">{S.ys.intro(data.ys.year)}</p>
			<label class="field" for="ys-date">{S.ys.date}</label>
			<input id="ys-date" name="date" type="date" min={data.ys.today} max="{data.ys.year}-12-31" value={data.ys.date ?? ''} aria-describedby="ys-date-hint" aria-invalid={form?.ysError ? 'true' : undefined} />
			<p id="ys-date-hint" class="note muted">{S.ys.dateHint}</p>
			{#if form?.ysError}<p class="error" role="alert">{form.ysError}</p>{/if}
			{#if !data.mail}<p class="note warn-note">{S.ys.noMail}</p>{/if}
			<div class="row">
				<button class="save">{D.common.save}</button>
				{#if form?.savedYs}<p class="success" role="status">{S.ys.saved}</p>{/if}
			</div>
		</form>
	{/if}
	<!-- „Udostępnij autorom” (#302): po dacie (rok nieopublikowany) włączenie publikuje od razu – najpierw pytanie o maile. -->
	<form method="POST" class="share" use:enhance={send({ confirm: () => (shareOn && !data.ys.shared && data.ys.due ? { message: S.ys.publishNow(data.ys.due.mails), confirmLabel: S.ys.send, danger: false } : null) })}>
		<input type="hidden" name="section" value="summaryShare" />
		<input type="hidden" name="publishNow" value={data.ys.due ? 'yes' : ''} />
		<label class="check"><input type="checkbox" name="enabled" bind:checked={shareOn} aria-describedby="ys-share-hint" /> {S.ys.share(data.ys.year)}</label>
		<p id="ys-share-hint" class="note muted">{S.ys.shareHint}</p>
		{#if form?.ysShareError}<p class="error" role="alert">{form.ysShareError}</p>{/if}
		<div class="row">
			<button class="save">{D.common.save}</button>
			{#if form?.savedShare}<p class="success" role="status">{S.ys.shareSaved}</p>{/if}
		</div>
	</form>
	<form method="POST" class="test" use:enhance={send()}>
		<input type="hidden" name="section" value="summaryTest" />
		<p class="note muted">{S.ys.testHint}</p>
		<div class="row">
			<button class="save secondary">{S.ys.test}</button>
			{#if form?.ysTestSent}<p class="success" role="status">{form.ysTestSent}</p>{/if}
			{#if form?.ysTestError}<p class="error" role="alert">{form.ysTestError}</p>{/if}
		</div>
	</form>
	<!-- Podgląd belki z listy quizów (#310): tylko na ekranie admina, niczego nie publikuje ani nie zapisuje. -->
	<div class="preview">
		<p class="note muted">{S.ys.bannerPreviewHint}</p>
		<div class="row"><a class="btn secondary save" href="/panel?podglad-belki=1">{S.ys.bannerPreview}</a></div>
	</div>
</div>

<div class="card">
	<h2>{S.backup}</h2>
	{#if !data.backup}
		<p><span class="tag warn">—</span> {S.backupNone}</p>
	{:else}
		<p>
			{S.lastBackup}: <strong>{new Date(data.backup.at).toLocaleString(S.dateLocale)}</strong>
			{#if data.backup.snapshotOk}<span class="tag ok">OK</span>{:else}<span class="tag off">✕</span>{/if}
			<span class="muted">· {(data.backup.snapshotBytes / 1024).toFixed(0)} KB</span>
		</p>
		<p>
			{S.driveLabel}:
			{#if data.backup.drive === 'ok'}<span class="tag ok">{S.driveOk}</span>
			{:else if data.backup.drive === 'failed'}<span class="tag off">{S.driveFailed}</span>
			{:else}<span class="tag warn">{S.driveOff}</span>{/if}
		</p>
		{#if !data.backup.snapshotOk}<p class="error">{S.backupFailed}</p>{/if}
		{#if data.backup.stale}<p class="error">{S.backupStale}</p>{/if}
		<p class="muted">{S.nasNote}</p>
	{/if}
</div>

<div class="card about">
	<h2>{S.about}</h2>
	<dl>
		<dt>{S.version}</dt><dd><strong>{data.about.label}</strong></dd>
		<dt>{S.builtAt}</dt><dd>{data.about.builtAt ?? '—'}</dd>
		<dt>{S.commit}</dt><dd>{#if data.about.commitUrl}<a href={data.about.commitUrl} target="_blank" rel="noopener"><code>{data.about.short}</code></a>{:else}—{/if}</dd>
		<dt>{S.startedAt}</dt><dd>{data.about.startedAt}</dd>
		<dt>{S.mediaUsed}</dt><dd>{gb(data.about.media.used)} / {gb(data.about.media.quota)}</dd>
		<dt>{S.diskFree}</dt><dd>{data.about.media.free == null ? '—' : gb(data.about.media.free)}</dd>
		<dt>Node.js</dt><dd>{data.about.node}</dd>
	</dl>
</div>

<style>
	h2 { margin-top: 0; }
	.about dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.35rem 1.25rem; margin: 0; }
	.about dt { color: var(--muted); }
	.about dd { margin: 0; font-variant-numeric: tabular-nums; }
	.card { margin-bottom: 1.5rem; max-width: 40rem; }
	fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
	legend { padding: 0; margin-bottom: 0.4rem; color: var(--muted); }
	.admin { display: flex; align-items: center; gap: 0.6rem; min-height: 44px; }
	.admin > span { min-width: 0; overflow-wrap: anywhere; }
	.note { margin: 0.6rem 0 0; }
	.warn-note { padding: 0.5rem 0.75rem; border-radius: 8px; background: var(--warn-bg); color: var(--warn-text); }
	.tickets .row, .access .row { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
	.tickets .row .save, .access .row .save { margin-top: 1.25rem; }
	.tickets .row .success, .access .row .success { margin: 1.25rem 0 0; }
	.access .intro { margin: 0 0 0.6rem; }
	.access .domains { display: block; margin: 0.9rem 0 0.35rem; }
	.access textarea { width: 100%; box-sizing: border-box; resize: vertical; font-family: inherit; }
	.access .error { margin: 0.6rem 0 0; }
	.analytics .row { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
	.analytics .row .save { margin-top: 1.25rem; }
	.analytics .row .success { margin: 1.25rem 0 0; }
	.analytics .intro { margin: 0 0 0.6rem; }
	.analytics .field { display: block; margin: 0.9rem 0 0.35rem; }
	.analytics textarea, .analytics input[type='text'] { width: 100%; box-sizing: border-box; }
	.analytics textarea { resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
	.ys .row { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
	.ys .row .save { margin-top: 1.25rem; }
	.ys .row .success, .ys .row .error { margin: 1.25rem 0 0; }
	.ys .intro { margin: 0 0 0.6rem; }
	.ys .field { display: block; margin: 0.9rem 0 0.35rem; }
	.ys input[type='date'] { min-height: 44px; }
	.ys .error { margin: 0.6rem 0 0; }
	.ys .test, .ys .share, .ys .preview { margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--line-strong); }	.ys .unsent { margin: 0.6rem 0 0; }
	.ys .unsent summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
	.ys .unsent ul { margin: 0.25rem 0 0; padding-left: 1.25rem; }
	.ys .unsent li { overflow-wrap: anywhere; }
	.analytics .scope { margin-top: 0.9rem; }	.analytics .error { margin: 0.6rem 0 0; }
</style>

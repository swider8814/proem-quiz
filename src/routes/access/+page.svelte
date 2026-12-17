<script lang="ts">
	import { enhance } from '$app/forms';
	import { send } from '#lib/forms.js';
	import BackLink from '#lib/BackLink.svelte';
	import '#lib/styles/panel.css';
	import { page } from '$app/state';
	import { PANEL_LANGS, panelDict } from '#lib/i18n/panel.js';
	import LangSwitch from '#lib/i18n/LangSwitch.svelte';
	let { data, form } = $props();
	const t = $derived(panelDict(page.data.lang));
	const A = $derived(t.accessForm);
</script>

<svelte:head><title>{A.pageTitle} · Proem Quiz</title></svelte:head>

<main class="auth">
	<div class="card">
		<BackLink href="/login" label={t.auth.backToLogin} />
		<h1>{A.title}</h1>
		{#if !data.enabled || form?.disabled}
			<p class="muted" role="status">{A.disabled}</p>
		{:else if form?.sent}
			<p class="success" role="status">{A.sent}</p>
		{:else}
			<p class="muted">{A.intro(data.domains)}</p>
			{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
			<form method="POST" use:enhance={send()}>
				<label for="name">{A.name}</label>
				<input id="name" name="name" type="text" autocomplete="name" maxlength="100" required value={form?.name ?? ''} />
				<label for="email">{t.common.email}</label>
				<input id="email" name="email" type="email" autocomplete="email" maxlength="254" required value={form?.email ?? ''} />
				<label for="locale">{A.language}</label>
				<select id="locale" name="locale">
					{#each PANEL_LANGS as l (l)}
						<option value={l} selected={(form?.locale || page.data.lang) === l}>{panelDict(l).langName}</option>
					{/each}
				</select>
				<!-- Pułapka na boty: ludzie tego pola nie widzą i go nie wypełniają. -->
				<div class="trap" aria-hidden="true">
					<label for="website">{A.trap}</label>
					<input id="website" name="website" type="text" tabindex="-1" autocomplete="off" />
				</div>
				<button class="block">{A.submit}</button>
			</form>
			<p class="muted privacy">{A.privacy}</p>
		{/if}
	</div>
	<div class="lang-row"><LangSwitch /></div>
</main>

<style>
	.trap { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
	.privacy { font-size: 0.85rem; margin: 1rem 0 0; }
</style>

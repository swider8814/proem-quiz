<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import AuthorStories from '#lib/stories/AuthorStories.svelte';
	let { data } = $props();

	// Belka w panelu (#297) pokaże potem „Obejrzyj ponownie”. Zapis po otwarciu stories, nie przy wstępnym ładowaniu danych.
	// Otwarte z podglądu belki (#310, ?podglad-belki=1) – bez zapisu, żeby podgląd nie zmieniał prawdziwej belki.
	onMount(() => {
		if (!data.published || !data.active || page.url.searchParams.has('podglad-belki')) return;
		const body = new FormData();
		fetch('?/seen', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } }).catch(() => {});
	});
</script>

<AuthorStories {data} />

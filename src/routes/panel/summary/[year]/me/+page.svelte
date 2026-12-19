<script lang="ts">
	import { onMount } from 'svelte';
	import AuthorStories from '#lib/stories/AuthorStories.svelte';
	let { data } = $props();

	// Belka w panelu (#297) pokaże potem „Obejrzyj ponownie”. Zapis po otwarciu stories, nie przy wstępnym ładowaniu danych.
	onMount(() => {
		if (!data.published || !data.active) return;
		const body = new FormData();
		fetch('?/seen', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } }).catch(() => {});
	});
</script>

<AuthorStories {data} />

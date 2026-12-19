<script lang="ts">
	import AuthorStories from '#lib/stories/AuthorStories.svelte';
	let { data } = $props();
</script>

<AuthorStories {data} />

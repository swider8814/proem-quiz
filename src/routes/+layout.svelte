<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import type { LayoutProps } from './$types';
	import ConfirmDialog from '#lib/ConfirmDialog.svelte';
	import { crossesAnalyticsBoundary } from '#lib/analytics-scope.js';

	let { children, data }: LayoutProps = $props();

	// Kod statystyk wstawia serwer w <head> (z CSP tego dokumentu). Przejście w aplikacji między stroną z kodem
	// a stroną bez niego (np. edytor → ekran prowadzącego przy zakresie „tylko gra”, panel → Moje konto)
	// robimy pełnym załadowaniem, żeby skrypt pojawił się albo zniknął zgodnie z ustawieniami.
	beforeNavigate((nav) => {
		if (nav.willUnload || !nav.to?.url || nav.to.url.origin !== location.origin) return;
		if (!crossesAnalyticsBoundary(nav.from?.route.id ?? null, nav.to.route.id ?? null, data.analytics)) return;
		nav.cancel();
		location.href = nav.to.url.href;
	});

	// Znacznik zakończonej hydratacji – testy przeglądarkowe czekają na niego przed kliknięciem
	// (klik przed hydratacją trafia w martwy przycisk albo wysyła formularz bez JavaScriptu).
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
	});
</script>

{@render children()}
<ConfirmDialog />

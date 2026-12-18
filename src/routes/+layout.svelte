<script lang="ts">
	import { onMount } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import type { LayoutProps } from './$types';
	import ConfirmDialog from '#lib/ConfirmDialog.svelte';
	import { page } from '$app/state';
	import { analyticsOn, needsAnalyticsReload } from '#lib/analytics-scope.js';

	let { children, data }: LayoutProps = $props();

	// Kod statystyk wstawia serwer w <head> (z CSP tego dokumentu). Przejście w aplikacji między stroną z kodem
	// a stroną bez niego (np. edytor → ekran prowadzącego przy zakresie „tylko gra”, panel → Moje konto)
	// robimy pełnym załadowaniem, żeby skrypt pojawił się albo zniknął zgodnie z ustawieniami.
	// onNavigate, nie beforeNavigate: działa dopiero, gdy żadna strona nie anulowała przejścia (np. edytor
	// najpierw zapisuje zmiany i sam ponawia przejście). Niespełniona obietnica wstrzymuje przejście w aplikacji
	// do chwili, gdy przeglądarka załaduje nową stronę.
	// Czy ten dokument ma kod statystyk – ustalone przy jego załadowaniu i niezmienne do następnego załadowania:
	// po wyłączeniu statystyk w Ustawieniach skrypt i tak działa dalej, więc wyjście na stronę bez kodu
	// (np. konfiguracja 2FA) też musi przeładować stronę.
	const loaded = (() => analyticsOn(page.route.id, data.analytics))();
	onNavigate((nav) => {
		if (!nav.to?.url || nav.to.url.origin !== location.origin) return;
		if (!needsAnalyticsReload(loaded, nav.to.route.id ?? null, data.analytics)) return;
		location.href = nav.to.url.href;
		return new Promise<void>(() => {});
	});

	// Znacznik zakończonej hydratacji – testy przeglądarkowe czekają na niego przed kliknięciem
	// (klik przed hydratacją trafia w martwy przycisk albo wysyła formularz bez JavaScriptu).
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
	});
</script>

{@render children()}
<ConfirmDialog />

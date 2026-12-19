<script lang="ts">
	import { initials } from '#lib/initials.js';
	import { clearAllDrafts } from '#lib/editor/model.js';
	import '#lib/styles/panel.css';
	import { page } from '$app/state';
	import { panelDict } from '#lib/i18n/panel.js';
	import LangSwitch from '#lib/i18n/LangSwitch.svelte';
	import { afterNavigate } from '$app/navigation';
	import Icon from '#lib/Icon.svelte';
	import { slideIn } from '#lib/motion.js';
	let { data, children } = $props();
	const t = $derived(panelDict(data.lang));

	const setupOnly = $derived(data.user.role === 'admin' && !data.user.totpEnabled);
	const links = $derived([
		{ href: '/panel', label: t.nav.quizzes, icon: 'quizzes' as const },
		...(data.user.role === 'admin'
			? [
					{ href: '/panel/themes', label: t.nav.themes, icon: 'palette' as const },
					{ href: '/panel/users', label: t.nav.users, icon: 'users' as const, badge: data.accessRequests, badgeLabel: t.nav.usersRequests(data.accessRequests) },
					{ href: '/panel/settings', label: t.nav.settings, icon: 'settings' as const },
					{ href: '/panel/simulator', label: t.nav.simulator, icon: 'play' as const },
					{ href: '/panel/summary', label: t.nav.summary, icon: 'chart' as const }
				]
			: []),
		{ href: '/panel/security', label: t.nav.security, icon: 'user' as const },
		{ href: '/panel/help', label: t.nav.help, icon: 'help' as const },
		// Admin: „Zgłoszenia” z licznikiem nowych zamiast „Zgłoś problem” (własny problem zgłasza przyciskiem na liście).
		data.user.role === 'admin'
			? { href: '/panel/support', label: t.nav.tickets, icon: 'inbox' as const, badge: data.newTickets, badgeLabel: t.nav.ticketsNew(data.newTickets) }
			: { href: '/panel/support/new', label: t.nav.report, icon: 'alertCircle' as const }
	]);

	// Edytor quizu ma własny pasek (← Quizy, tytuł, zapis) i całą szerokość okna – bez menu bocznego.
	// Podsumowanie w formie stories: pełny ekran, też bez menu.
	const bare = $derived(
		page.route.id === '/panel/quizzes/[id]' ||
			page.route.id === '/panel/summary/[year]/stories' ||
			page.route.id === '/panel/summary/[year]/me' ||
			page.route.id === '/panel/summary/[year]/user/[id]'
	);

	// Telefon: menu chowane pod przyciskiem (hamburger), zamyka się po przejściu na inną stronę.
	let open = $state(false);
	let menuEl: HTMLElement | undefined = $state();
	afterNavigate(() => (open = false));
	// Wysunięcie menu przy otwarciu (Web Animations – działa też w Safari na iOS); chowa się od razu.
	$effect(() => {
		if (open && menuEl) slideIn(menuEl);
	});
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="shell" class:bare>
	{#if !bare}
		<header class="sidebar">
			<!-- Zawsze logo aplikacji (nie logo organizacji z ustawień): panel ma jedną, stałą markę Proem Quiz. -->
			<a class="brand" href="/panel">
				<img src="/icons/icon.svg" alt="" width="32" height="32" />
				<span class="name"><strong>Proem</strong> <span class="app">Quiz</span></span>
			</a>
			<!-- data-tour="help": krok przewodnika po panelu – na telefonie Pomoc jest pod tym przyciskiem (Tour wybiera widoczny element). -->
			<button class="burger" type="button" data-tour="help" aria-expanded={open} aria-controls="panel-menu" aria-label={t.nav.menu} onclick={() => (open = !open)}>
				<span></span><span></span><span></span>
			</button>
			<div class="menu" id="panel-menu" class:open bind:this={menuEl}>
				{#if !setupOnly}
					<nav>
						{#each links as l}
							<a href={l.href} data-tour={l.href === '/panel/help' ? 'help' : undefined} aria-label={l.badge ? l.badgeLabel : undefined} aria-current={(l.href === '/panel' ? page.url.pathname === l.href || page.url.pathname.startsWith('/panel/quizzes') : page.url.pathname.startsWith(l.href)) ? 'page' : undefined}><Icon name={l.icon} size="1.15em" weight={2} /><span>{l.label}</span>{#if l.badge}<span class="badge" aria-hidden="true">{l.badge > 99 ? '99+' : l.badge}</span>{/if}</a>
						{/each}
					</nav>
				{/if}
				<div class="who">
					<!-- Awatar, imię i rola jako jeden link do „Moje konto” (ta sama nazwa co pozycja w menu). -->
					<a class="profile" href="/panel/security" aria-label={t.nav.security} aria-current={page.route.id === '/panel/security' ? 'page' : undefined}>
					<span class="avatar" aria-hidden="true">{initials(data.user.name)}</span>
					<span class="id">
						<strong>{data.user.name}</strong>
						{#if data.user.role === 'admin'}<span class="role">{t.nav.admin}</span>{/if}
					</span>
					</a>
					<span class="acts compact-m">
						<LangSwitch />
						<form method="POST" action="/logout" onsubmit={clearAllDrafts}><button class="secondary">{t.nav.logout}</button></form>
					</span>
				</div>
			</div>
		</header>
	{/if}

	<main>
		<div class="inner">
			{@render children()}
			{#if !bare}
				<footer class="ver">
					Proem Quiz {data.version.label}{#if data.version.builtAt}{' · '}{data.version.builtAt}{/if}{#if data.version.short}{' · '}<a href={data.version.commitUrl} target="_blank" rel="noopener">{data.version.short}</a>{/if}
				</footer>
			{/if}
		</div>
	</main>
</div>

<style>
	.ver { margin-top: 2.5rem; padding-top: 0.75rem; border-top: 1px solid var(--line); font-size: 0.78rem; color: var(--muted); font-variant-numeric: tabular-nums; }
	.ver a { color: inherit; }
	.shell { display: flex; align-items: flex-start; min-height: 100vh; min-height: 100dvh; }
	.sidebar {
		/* Szerokość rośnie o wcięcie „notcha” (iPhone w poziomie, ~59 px) – inaczej zjada miejsce na treść i przyciski wychodzą poza kolumnę.
		   Wysokość 100dvh (widoczna część ekranu): Chrome na Androidzie liczy 100vh jak przy schowanym pasku adresu, więc przy
		   widocznym pasku dół menu (konto, Wyloguj) wychodził poza ekran. */
		flex: none; width: calc(15rem + max(0px, env(safe-area-inset-left) - 1rem)); box-sizing: border-box; position: sticky; top: 0; height: 100vh; height: 100dvh; overflow-y: auto;
		display: flex; flex-direction: column; gap: 1.5rem; padding: 1.5rem 1rem max(1.5rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
		background: var(--surface); border-right: 1px solid var(--line);
	}
	.brand { display: flex; align-items: center; gap: 0.6rem; padding: 0 0.5rem; color: var(--text); text-decoration: none; font-family: var(--display); font-size: 1.15rem; min-width: 0; }
	.brand .name { white-space: nowrap; }
	.brand .app { color: var(--muted); font-weight: 600; }
	.brand img { flex: none; width: 2rem; height: 2rem; display: block; }
	.burger { display: none; }
	.menu { display: flex; flex-direction: column; gap: 1.5rem; flex: 1; min-height: 0; }
	nav { display: flex; flex-direction: column; gap: 2px; }
	nav a { display: flex; align-items: center; min-height: 2.75rem; padding: 0 0.75rem; border-radius: var(--radius-s); color: #4b5064; text-decoration: none; gap: 0.65rem; }
	/* Ikony szare, przy aktywnej pozycji w kolorze tekstu – nie konkurują z kolorowymi odpowiedziami. */
	nav a :global(.icon) { color: #8a8fa3; }
	nav a .badge { margin-left: auto; min-width: 1.5em; height: 1.5em; padding: 0 0.4em; border-radius: 999px; background: var(--text); color: var(--surface); font-size: 0.78em; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; }
	nav a[aria-current='page'] :global(.icon) { color: var(--text); }
	@media (hover: hover) { nav a:hover { background: var(--bg); } }
	nav a[aria-current='page'] { background: var(--soft); color: var(--text); font-weight: 600; }
	.who { margin-top: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.75rem; border: 1px solid var(--line); border-radius: 0.75rem; font-size: 0.9rem; }
	/* Cel dotyku ≥ 44 px; hover tylko przy prawdziwym kursorze – na iOS nie „przykleja się” po dotknięciu. */
	.profile { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.6rem; min-height: 44px; margin: -0.3rem; padding: 0.3rem; border-radius: var(--radius-s); color: inherit; text-decoration: none; }
	@media (hover: hover) { .profile:hover { background: var(--bg); } }
	.profile:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
	.profile[aria-current='page'] { background: var(--soft); }
	.avatar { flex: none; width: 2.25rem; height: 2.25rem; border-radius: 50%; background: var(--gold); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.85rem; letter-spacing: 0.02em; }
	.id { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.id strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.role { color: var(--muted); font-size: 0.85rem; }
	.acts { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; }
	/* Ta sama wysokość co przycisk języka (RowMenu: 2.5rem). */
	.acts button { min-height: 2.5rem; padding: 0.3rem 0.8rem; font-size: 0.87rem; }
	/* Dotyk (telefon w poziomie, tablet): 44 px jak przycisk języka. */
	@media (pointer: coarse) { .acts button { min-height: 44px; } }
	/* Niski ekran (tablet w poziomie, 1024×600): mniejsze odstępy, żeby karta konta z „Wyloguj” mieściła się bez przewijania menu. */
	@media (min-width: 861px) and (max-height: 640px) {
		.sidebar { gap: 1rem; padding-top: 1rem; }
		.menu { gap: 1rem; }
	}
	main { flex: 1; min-width: 0; box-sizing: border-box; padding: 2rem max(clamp(1rem, 4vw, 3rem), env(safe-area-inset-right)) max(3rem, calc(env(safe-area-inset-bottom) + 1.5rem)) clamp(1rem, 4vw, 3rem); }
	.inner { max-width: 65rem; margin: 0 auto; }
	/* Edytor (cała szerokość): wcięcia ekranu (boki – iPhone w poziomie, dół – pasek „home”) na wspólnym kontenerze –
	   obejmują pasek, listę, ustawienia, właściwości i ostatni blok strony, niezależnie od tego, który jest na dole. */
	.bare main { padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
	.bare .inner { max-width: none; }
	@media (max-width: 860px) {
		.shell { display: block; }
		.sidebar { position: sticky; top: 0; z-index: 40; width: auto; height: auto; overflow: visible; flex-direction: row; align-items: center; gap: 0.75rem; padding: 0.6rem max(1rem, env(safe-area-inset-right)) 0.6rem max(1rem, env(safe-area-inset-left)); border-right: 0; border-bottom: 1px solid var(--line); }
		.brand { flex: 1; padding: 0; }
		.burger {
			display: inline-flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 4px;
			margin-left: auto; width: 44px; height: 44px; padding: 0.75rem; background: #fff; border: 1px solid var(--line-strong);
		}
		.burger:hover:not(:disabled) { filter: none; }
		.burger span { display: block; width: 100%; height: 2px; border-radius: 2px; background: var(--text); transition: transform 0.2s, opacity 0.2s; }
		.burger[aria-expanded='true'] span:nth-child(1) { transform: translateY(6px) rotate(45deg); }
		.burger[aria-expanded='true'] span:nth-child(2) { opacity: 0; }
		.burger[aria-expanded='true'] span:nth-child(3) { transform: translateY(-6px) rotate(-45deg); }
		/* Menu na cały ekran pod paskiem: nawigacja u góry, profil, język i wylogowanie na dole. */
		.menu {
			display: none; position: fixed; inset: 4rem 0 0 0; z-index: 40; box-sizing: border-box;
			/* Dół i boki z odstępem od zaokrąglonych rogów i paska „home” (iPhone, aplikacja na ekranie głównym). */
			gap: 1rem; padding: 1rem max(1rem, env(safe-area-inset-right)) max(1rem, calc(env(safe-area-inset-bottom) + 0.5rem)) max(1rem, env(safe-area-inset-left)); overflow-y: auto; background: var(--surface);
		}
		.menu.open { display: flex; }
		.burger span { transition: transform var(--dur) var(--ease-out), opacity var(--dur-fast); }
		nav a { min-height: 3.25rem; font-size: 1.1rem; }
		/* Profil, język i wylogowanie w jednej linii: [D] Imię Nazwisko · EN · Wyloguj */
		.who { flex-wrap: nowrap; border: 0; border-top: 1px solid var(--line); border-radius: 0; padding: 1rem 0 0; }
		.acts { flex: none; flex-basis: auto; justify-content: flex-end; gap: 0.25rem; }
		/* 44 px jak przycisk języka (RowMenu) – nie 2.75rem, bo root ma 15px (= 41,25 px). */
		.acts button { min-height: 44px; }
		main { padding: 1rem max(1rem, env(safe-area-inset-right)) max(2rem, calc(env(safe-area-inset-bottom) + 1rem)) max(1rem, env(safe-area-inset-left)); }
		/* Na telefonie jedna kolumna – stopka z wersją na środku; na komputerze w linii z treścią (do lewej). */
		.ver { text-align: center; }
	}
</style>

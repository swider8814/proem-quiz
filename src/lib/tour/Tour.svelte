<script lang="ts" module>
	import type { TourId } from './ids.js';

	/** Krok przewodnika. selector: najlepiej '[data-tour="…"]'. Teksty to zwykły tekst (bez HTML). */
	export type TourStep = {
		selector: string;
		title: string;
		text: string;
		/** Gdy elementu nie ma (np. slajd nie ma pola czasu): pokaż sam dymek zamiast pomijać krok. */
		keep?: boolean;
	};

	// Wspólne dla wszystkich <Tour> na stronie: dane z layoutu (seen) nie odświeżają się przy przejściach
	// w panelu, więc przewodnik zamknięty w tej karcie zapamiętujemy też tutaj. Naraz działa jeden przewodnik.
	const seenHere = new Set<TourId>();
	let running = false;

	/** Po resecie na koncie (DELETE /panel/api/tours, np. z Pomocy) – przewodnik znowu może wystartować sam w tej karcie. */
	export function forgetTour(id: TourId) {
		seenHere.delete(id);
	}

	/** Czy na stronie działa przewodnik – np. okno prowadzącego wyłącza wtedy swoje skróty klawiszowe. */
	export const tourRunning = () => running;

	const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
</script>

<script lang="ts">
	/**
	 * Przewodnik po ekranie panelu: dymki przy elementach strony (Driver.js, MIT), w stylu kart panelu.
	 * Startuje sam, jeśli przewodniki są włączone (w testach automatycznych nie – TOURS_DISABLED) i użytkownik
	 * jeszcze go nie widział. Zamknięcie w dowolny sposób (Gotowe, Pomiń, X, Esc, kliknięcie w tło)
	 * zapisuje „widziane” na koncie (POST /panel/api/tours). Kroki bez elementu na stronie są pomijane.
	 * Na telefonie (< 640 px) dymek jest panelem od dołu ekranu.
	 *   <Tour id="panel" steps={…} lang={data.lang} enabled={data.tours.enabled} seen={data.tours.seen} />
	 */
	import { mount, onMount, unmount } from 'svelte';
	import 'driver.js/dist/driver.css';
	import Icon from '#lib/Icon.svelte';
	import { panelDict } from '#lib/i18n/panel.js';

	let {
		id,
		steps,
		lang,
		enabled,
		seen,
		autostart = true
	}: { id: TourId; steps: TourStep[]; lang: unknown; enabled: boolean; seen: readonly string[]; autostart?: boolean } = $props();

	const t = $derived(panelDict(lang).tour);

	// Przewodnik tego komponentu. Dymek i nakładka są w <body>, więc przy opuszczeniu strony trzeba je usunąć.
	let active: { destroy: () => void } | null = null;
	let gone = false; // komponent odmontowany (np. Wstecz w przeglądarce)
	let startSeq = 0; // stop() w trakcie ładowania biblioteki unieważnia trwający start

	function markSeen() {
		seenHere.add(id);
		fetch('/panel/api/tours', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
	}

	/** Pierwszy widoczny element kroku. Ten sam data-tour może być na kilku elementach (np. inny przycisk
	 *  na telefonie i na komputerze) – wskazujemy ten, który widać. */
	const target = (s: TourStep): Element | null => {
		try {
			for (const el of document.querySelectorAll(s.selector)) if (el.getClientRects().length > 0) return el;
		} catch {
			// błędny selektor – pomijamy krok
		}
		return null;
	};

	/** Uruchamia przewodnik (także ręcznie, np. „Pokaż przewodnik”). Zwraca false, jeśli nie ma czego pokazać. */
	export async function start(): Promise<boolean> {
		if (!enabled || running || gone) return false;
		const list = steps.flatMap((s) => {
			const el = target(s) ?? undefined;
			return el || s.keep ? [{ ...s, el }] : [];
		});
		if (!list.some((s) => s.el)) return false;
		running = true;
		const seq = ++startSeq;
		let driver: typeof import('driver.js').driver;
		try {
			({ driver } = await import('driver.js'));
		} catch {
			running = false;
			return false;
		}
		// Strona zmieniła się w trakcie ładowania biblioteki albo przewodnik zamknięto z zewnątrz (stop(), np. start
		// gry) – nie pokazujemy dymka na innym widoku.
		if (gone || seq !== startSeq) {
			running = false;
			return false;
		}
		const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		let icons: ReturnType<typeof mount>[] = [];
		const dropIcons = () => {
			for (const i of icons) unmount(i);
			icons = [];
		};

		// Telefon: dymek to arkusz przyklejony do dołu ekranu (CSS niżej), więc Driver.js – który centruje
		// element w całym oknie – zostawia go często pod arkuszem albo pod przyklejonym nagłówkiem. Po każdym
		// kroku przewijamy tak, żeby element był w pasie między nagłówkiem a arkuszem.
		const sheet = matchMedia('(max-width: 639.98px)');
		const topInset = () => {
			let bottom = 0;
			for (const e of document.elementsFromPoint(innerWidth / 2, 4)) {
				if (e.closest('.driver-overlay, .driver-popover')) continue;
				for (let n: Element | null = e; n && n !== document.body; n = n.parentElement) {
					const pos = getComputedStyle(n).position;
					if (pos !== 'sticky' && pos !== 'fixed') continue;
					const r = n.getBoundingClientRect();
					if (r.top <= 4 && r.height < innerHeight * 0.5) bottom = Math.max(bottom, r.bottom);
				}
			}
			return bottom;
		};
		const fitAboveSheet = (el: Element | undefined, d: ReturnType<typeof driver>) => {
			if (!sheet.matches || !(el instanceof HTMLElement)) return;
			const pop = document.querySelector('.driver-popover.pq-tour');
			const bottomLimit = innerHeight - (pop?.getBoundingClientRect().height ?? 0) - 12;
			const top = topInset() + 12;
			const r = el.getBoundingClientRect();
			const room = bottomLimit - top;
			// Mieści się w pasie – środek pasa; wyższy od pasa – górna krawędź tuż pod nagłówkiem.
			const want = r.height <= room ? top + (room - r.height) / 2 : top;
			const delta = r.top - want;
			if (Math.abs(delta) < 4) return;
			// Pozycja bezwzględna (scrollY + r.top) – poprawna także w trakcie przewijania Driver.js, które to zastępuje.
			window.scrollTo({ top: Math.max(0, scrollY + delta), behavior: reduce ? 'auto' : 'smooth' });
			// Wycięcie w nakładce liczy Driver.js – odświeżamy je po przewinięciu.
			const done = () => d.refresh();
			if ('onscrollend' in window && !reduce) window.addEventListener('scrollend', done, { once: true });
			else requestAnimationFrame(done);
		};

		const d = driver({
			steps: list.map((s) => ({ element: s.el, popover: { title: esc(s.title), description: esc(s.text) } })),
			popoverClass: 'pq-tour',
			showButtons: [], // przyciski i licznik kroków rysujemy sami (onPopoverRender)
			showProgress: false,
			allowClose: true, // Esc i kliknięcie w tło zamykają
			allowKeyboardControl: true, // Esc, strzałki
			animate: !reduce,
			smoothScroll: !reduce,
			overlayColor: '#1b1f3b',
			overlayOpacity: 0.55,
			stagePadding: 6,
			stageRadius: 12,
			onPopoverRender: (popover, opts) => {
				dropIcons(); // poprzedni dymek Driver.js już usunął
				const i = opts.driver.getActiveIndex() ?? 0;
				const last = i === list.length - 1;
				const w = popover.wrapper;
				w.setAttribute('role', 'dialog');
				w.setAttribute('aria-modal', 'true');
				w.setAttribute('aria-label', t.label);
				w.setAttribute('aria-describedby', 'pq-tour-text');
				popover.description.id = 'pq-tour-text';

				const button = (cls: string, label: string, onclick: () => void) => {
					const b = document.createElement('button');
					b.type = 'button';
					b.className = cls;
					b.textContent = label;
					b.addEventListener('click', onclick);
					return b;
				};

				const head = document.createElement('div');
				head.className = 'pq-tour-head';
				const count = document.createElement('span');
				count.className = 'pq-tour-count';
				count.textContent = t.step(i + 1, list.length);
				const close = button('pq-tour-close', '', () => d.destroy());
				close.setAttribute('aria-label', t.close);
				icons.push(mount(Icon, { target: close, props: { name: 'close', weight: 2 } }));
				head.append(count, close);
				popover.title.before(head);

				const dots = document.createElement('div');
				dots.className = 'pq-tour-dots';
				dots.setAttribute('aria-hidden', 'true');
				for (let k = 0; k < list.length; k++) {
					const dot = document.createElement('span');
					if (k === i) dot.className = 'on';
					dots.append(dot);
				}

				const skip = document.createElement('button');
				skip.type = 'button';
				skip.className = 'link pq-tour-skip';
				const wide = document.createElement('span');
				wide.className = 'pq-tour-wide';
				wide.textContent = t.skip;
				const narrow = document.createElement('span');
				narrow.className = 'pq-tour-narrow';
				narrow.textContent = t.skipLong;
				skip.append(wide, narrow);
				skip.addEventListener('click', () => d.destroy());

				const back = button('secondary pq-tour-back', t.back, () => d.movePrevious());
				back.disabled = i === 0;
				const next = button('pq-tour-next', last ? t.done : t.next, () => (last ? d.destroy() : d.moveNext()));
				const nav = document.createElement('div');
				nav.className = 'pq-tour-nav';
				nav.append(back, next);

				const foot = document.createElement('div');
				foot.className = 'pq-tour-foot';
				foot.append(skip, nav);
				popover.description.after(dots, foot);

				requestAnimationFrame(() => next.focus({ preventScroll: true }));
			},
			// Po własnym przewinięciu Driver.js (krótka chwila) – dopasowanie do arkusza na telefonie.
			onHighlighted: (el, _step, opts) => void setTimeout(() => fitAboveSheet(el, opts.driver), 60),
			onDestroyed: () => {
				dropIcons();
				running = false;
				if (active === d) active = null;
				// Wyjście ze strony to nie zamknięcie przez użytkownika – nie zapisujemy „widziane”.
				if (gone) return;
				markSeen();
				if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
			}
		});
		active = d;
		d.drive();
		return true;
	}

	/** Start „sam z siebie” (jak przy autostart), gdy elementy pojawiają się później, np. poczekalnia gry
	 *  po połączeniu. Nie startuje, jeśli przewodnik jest już widziany na koncie albo w tej karcie. */
	export function autoStart(): Promise<boolean> {
		if (!enabled || seen.includes(id) || seenHere.has(id)) return Promise.resolve(false);
		return start();
	}

	/** Zamknięcie z zewnątrz (np. start gry) – jak zamknięcie przez użytkownika: zapisuje „widziane”. */
	export function stop() {
		startSeq++;
		active?.destroy();
	}

	onMount(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		if (autostart && enabled && !seen.includes(id) && !seenHere.has(id)) {
			// Po narysowaniu strony – elementy z data-tour muszą już być w DOM.
			timer = setTimeout(() => void start(), 300);
		}
		return () => {
			gone = true;
			clearTimeout(timer);
			if (active) {
				active.destroy();
				active = null;
				running = false;
			}
		};
	});
</script>

<style>
	/* Dymek dołącza Driver.js do <body> – stąd :global. Styl jak karty panelu (panel.css), bez obcych czcionek. */
	:global(.driver-popover.pq-tour) {
		box-sizing: border-box;
		min-width: 18rem;
		max-width: 24rem;
		padding: 1rem 1.25rem 1.1rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 12px 32px rgba(27, 31, 59, 0.18);
	}
	:global(.driver-popover.pq-tour),
	:global(.driver-popover.pq-tour *) {
		font-family: inherit;
	}
	:global(.driver-popover.pq-tour .driver-popover-footer),
	:global(.driver-popover.pq-tour .driver-popover-close-btn) {
		display: none !important;
	}
	:global(.pq-tour .pq-tour-head) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin: -0.25rem -0.5rem 0.25rem 0;
	}
	:global(.pq-tour .pq-tour-count) {
		color: var(--muted);
		font-size: 0.85rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	:global(.pq-tour .pq-tour-close) {
		flex: none;
		width: 44px; /* nie 2.75rem – root panelu ma 15 px (= 41,25 px) */
		height: 44px;
		padding: 0;
		background: none;
		color: var(--muted);
		border: 0;
		font-size: 1.25rem;
	}
	@media (hover: hover) {
		:global(.pq-tour .pq-tour-close:hover) {
			filter: none;
			background: var(--soft);
			color: var(--text);
		}
	}
	:global(.driver-popover.pq-tour .driver-popover-title) {
		margin: 0 0 0.35rem;
		font-family: var(--display);
		font-size: 1.15rem;
		font-weight: 700;
		line-height: 1.25;
		letter-spacing: -0.01em;
	}
	:global(.driver-popover.pq-tour .driver-popover-description) {
		margin: 0;
		color: var(--text);
		font-size: 0.95rem;
		line-height: 1.5;
	}
	:global(.pq-tour .pq-tour-dots) {
		display: flex;
		gap: 0.35rem;
		margin: 0.9rem 0 0.75rem;
	}
	:global(.pq-tour .pq-tour-dots span) {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--line-strong);
	}
	:global(.pq-tour .pq-tour-dots span.on) {
		width: 1.1rem;
		border-radius: 0.25rem;
		background: var(--accent);
	}
	:global(.pq-tour .pq-tour-foot) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	:global(.pq-tour .pq-tour-nav) {
		display: flex;
		gap: 0.5rem;
	}
	/* Cele dotyku ≥ 44 px (panel.css daje button.link tylko 36 px). */
	:global(.pq-tour .pq-tour-skip) {
		min-height: 44px;
		margin-left: -0.65rem;
	}
	:global(.pq-tour .pq-tour-narrow) {
		display: none;
	}
	/* Podświetlony element: obwódka w kolorze akcentu wokół wycięcia w przyciemnionym tle. */
	:global(.driver-active .driver-active-element) {
		outline: 3px solid var(--gold);
		outline-offset: 4px;
		border-radius: var(--radius-s);
	}

	/* Telefon: panel od dołu ekranu, duże Wstecz / Dalej obok siebie, „Pomiń przewodnik” pod nimi.
	   !important – Driver.js ustawia położenie dymka w atrybucie style. */
	@media (max-width: 639.98px) {
		:global(.driver-popover.pq-tour) {
			position: fixed !important;
			top: auto !important;
			right: 0 !important;
			bottom: 0 !important;
			left: 0 !important;
			min-width: 0;
			max-width: none;
			width: 100%;
			padding: 1rem 1.25rem calc(1rem + env(safe-area-inset-bottom));
			border-width: 1px 0 0;
			border-radius: var(--radius) var(--radius) 0 0;
		}
		:global(.driver-popover.pq-tour .driver-popover-arrow) {
			display: none;
		}
		:global(.pq-tour .pq-tour-foot) {
			flex-direction: column-reverse;
			align-items: stretch;
		}
		:global(.pq-tour .pq-tour-nav) {
			display: grid;
			grid-template-columns: 1fr 1fr;
		}
		:global(.pq-tour .pq-tour-nav button) {
			min-height: 3rem;
		}
		:global(.pq-tour .pq-tour-skip) {
			align-self: center;
			margin-left: 0;
		}
		:global(.pq-tour .pq-tour-wide) {
			display: none;
		}
		:global(.pq-tour .pq-tour-narrow) {
			display: inline;
		}
	}
</style>

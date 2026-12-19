<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import RowMenu from '#lib/RowMenu.svelte';
	import HelpTip from '#lib/help/HelpTip.svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import AudioClipEditor from '#lib/editor/AudioClipEditor.svelte';
	import Shape from '#lib/game/Shape.svelte';
	import { BUILTIN_MUSIC, Music, playPodium, type MusicKind, type PodiumSound } from '#lib/game/sounds.js';
	import {
		ANSWER_COLORS, DEFAULT_REVEAL_GRID, EXPLANATION_MAX, QTYPES, REVEAL_GRIDS, canImageReveal, changeType, hasExplanation, newKey, newQuestion, problems, toPayload, uploadFile,
		type EditorQuestion, type Problem, type QType, type RevealGrid
	} from '#lib/editor/model.js';
	import ImageReveal from '#lib/game/ImageReveal.svelte';
	import { panelDict } from '#lib/i18n/panel.js';
	import { ask, choose } from '#lib/dialog.svelte.js';
	import HistoryDialog, { type Revision } from '#lib/editor/HistoryDialog.svelte';
	import { onMount, tick } from 'svelte';
	import { DRAFT_PREFIX, draftsAllowed } from '#lib/editor/model.js';
	import { UNIT_POSITIONS, withUnit, type UnitPosition } from '#lib/game/slider.js';
	import Tour from '#lib/tour/Tour.svelte';
	import { EDITOR_TOUR } from '#lib/tour/ids.js';

	let { data } = $props();
	const t = $derived(panelDict(data.lang));
	// Przewodnik po edytorze: sam przy pierwszym otwarciu edytora (nie w trybie tylko do odczytu). Kroki wskazują
	// elementy z data-tour; Tour wybiera pierwszy widoczny (telefon: pasek „Pytanie 1 z 3” zamiast listy).
	// Quiz bez pytań: rodzaj – pole typu nowego pytania, czas i punkty – karta „brak pytań”.
	// Krok „czas” zostaje także, gdy pierwsze pytanie to slajd (bez pola czasu) – wtedy sam dymek, bez wskazania.
	const tourSteps = $derived(EDITOR_TOUR.map((k) => ({ selector: `[data-tour="${k}"]`, ...t.tour.editor[k], keep: k === 'time' })));
	const S = $derived(t.editor.set);
	const E = $derived(t.editor);
	const problemText = (q: EditorQuestion) => problems(q).map((p) => E.problems[p]).join('. ');

	// Stan edytora (kopiowany z danych serwera raz, przy wejściu).
	type Quiz = typeof data.quiz;
	/** Własny dźwięk bez wybranego pliku: serwer trzyma null, edytor – pusty obiekt (żeby było gdzie wybrać plik).
	 * Porównujemy i zapisujemy postać z null – pusty wybór nie jest „niezapisaną zmianą” (review Codexa). */
	const normQuiz = (qz: Quiz): Quiz => {
		const st = qz.settings;
		return { ...qz, settings: { ...st, podiumAudio: st.podiumAudio?.mediaId ? st.podiumAudio : null, musicAudio: st.musicAudio?.mediaId ? st.musicAudio : null } };
	};
	function withPickers(qz: Quiz): Quiz {
		const st = qz.settings;
		if (st.podiumSound === 'custom' && !st.podiumAudio) st.podiumAudio = { mediaId: '', startMs: 0, endMs: 10_000 };
		if (st.music === 'custom' && !st.musicAudio) st.musicAudio = { mediaId: '', startMs: 0, endMs: 30_000 };
		return qz;
	}
	let quiz = $state(withPickers(structuredClone(data.quiz)));
	let questions = $state<EditorQuestion[]>(
		data.questions.map((q) => {
			const c = structuredClone(q) as unknown as EditorQuestion;
			if (c.data.type === 'audio') c.data.revealEndMs ??= null;
			return { ...c, key: newKey(), promptTranslation: q.promptTranslation ?? null };
		})
	);
	let media = $state<Record<string, { id: string; name: string; durationMs: number | null; kind: string }>>(structuredClone(data.media));
	let selected = $state(0);

	// Podgląd stopniowego odsłaniania obrazka (krótka animacja; w grze kolejność losuje serwer) – z wybraną siatką.
	const PREVIEW_MS = 3000;
	const REVEAL_GRID_KEYS = Object.keys(REVEAL_GRIDS) as RevealGrid[]; // small, medium, large – kolejność przycisków
	let revealPreview = $state<{ key: string; start: number; order: number[]; cols: number; rows: number } | null>(null);
	let revealPreviewTimer: ReturnType<typeof setTimeout> | undefined;
	function previewReveal(key: string, grid: RevealGrid | undefined) {
		const { cols, rows } = REVEAL_GRIDS[grid ?? 'large'];
		const order = [...Array(cols * rows).keys()];
		for (let i = order.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[order[i], order[j]] = [order[j], order[i]];
		}
		clearTimeout(revealPreviewTimer);
		revealPreview = { key, start: Date.now(), order, cols, rows };
		revealPreviewTimer = setTimeout(() => (revealPreview = null), PREVIEW_MS + 1200);
	}
	let saving = $state(false);
	let saveError = $state('');
	let savedSnapshot = $state(JSON.stringify({ quiz: normQuiz(data.quiz), questions: data.questions.map(toPayload as never) }));
	let showSettings = $state(false);
	let addType = $state<QType>('choice');
	// Telefon: lista pytań chowa się pod przyciskiem „Pytanie 2 z 12 · lista”.
	let listOpen = $state(false);
	const QUICK_TIMES = [10, 20, 30, 60];

	const current = $derived(questions[selected]);

	// ── Braki w pytaniu ──────────────────────────────────────────────────────
	// Bursztynowe ostrzeżenie przy polach z brakiem; po nieudanej próbie „Uruchom grę” braki pytań, które
	// wtedy blokowały start, są czerwone. Pole wraca do normy po uzupełnieniu; po odświeżeniu znów bursztyn.
	let redKeys = $state<string[]>([]);
	const curProblems = $derived(current ? problems(current) : []);
	const need = (p: Problem) => curProblems.includes(p);
	const red = $derived(!!current && redKeys.includes(current.key));
	const filledAnswer = (i: number) => {
		const d = current.data;
		if (d.type !== 'choice' && d.type !== 'audio' && d.type !== 'poll') return true;
		return !!d.answers[i]?.trim() || ((d.type === 'choice' || d.type === 'poll') && !!d.images?.[i]);
	};
	/** Pole odpowiedzi do uzupełnienia: pusta poprawna albo (przy za małej liczbie odpowiedzi) pierwsze puste pola. */
	function answerMissing(i: number) {
		const d = current.data;
		if (d.type !== 'choice' && d.type !== 'audio' && d.type !== 'poll') return false;
		if (filledAnswer(i)) return false;
		if (need('emptyCorrect') && d.type !== 'poll' && d.correct.includes(i)) return true;
		if (!need('answers')) return false;
		const empty = d.answers.map((_, j) => j).filter((j) => !filledAnswer(j));
		const k = empty.indexOf(i);
		return k >= 0 && k < 2 - (d.answers.length - empty.length);
	}
	function itemMissing(i: number) {
		const d = current.data;
		if (d.type !== 'order' || !need('items') || d.items[i]?.trim()) return false;
		const empty = d.items.map((_, j) => j).filter((j) => !d.items[j]?.trim());
		return empty.indexOf(i) < 3 - (d.items.length - empty.length);
	}
	function sliderBad(f: 'min' | 'max' | 'step' | 'correct') {
		const d = current.data;
		if (d.type !== 'slider' || !need('slider')) return false;
		if (f === 'min' || f === 'max') return !(d.max > d.min);
		if (f === 'step') return !(d.step > 0);
		return !(d.correct >= d.min && d.correct <= d.max);
	}
	const answerProblems = $derived(curProblems.filter((p) => p === 'answers' || p === 'emptyCorrect' || p === 'noCorrect'));
	/** Po „Pokaż pytanie”: fokus na pierwszym polu z brakiem (po zamknięciu okna, które oddaje fokus przyciskowi). */
	function focusFirstProblem() {
		const el = document.querySelector<HTMLElement>('.editor .q [aria-invalid="true"]');
		if (!el) return;
		const target = el.matches('input, select, textarea, button') ? el : (el.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])') ?? el);
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: 'center' });
	}
	const snapshot = $derived(JSON.stringify({ quiz: normQuiz(quiz), questions: questions.map(toPayload) }));
	const dirty = $derived(snapshot !== savedSnapshot);
	const ro = $derived(!data.canEdit);

	// Wersja startowa edycji; po każdym zapisie aktualizowana z odpowiedzi serwera (nie z `data`).
	// svelte-ignore state_referenced_locally
	let version = data.version;
	// svelte-ignore state_referenced_locally
	const quizId = data.quiz.id;
	const apiUrl = `/panel/api/quizzes/${quizId}`;

	// ── Zapis ────────────────────────────────────────────────────────────────
	// Autozapis: AUTOSAVE_MS po ostatniej zmianie. Do tego kopia na urządzeniu (localStorage) – zmiany
	// przeżywają odświeżenie, zamknięcie karty i brak internetu; po powrocie edytor proponuje ich przywrócenie.
	// Zapis przyjmuje szkice (niekompletne pytania) – kompletność sprawdzamy przy „Uruchom grę”.
	const AUTOSAVE_MS = 2000;
	const RETRY_MS = 10_000;
	// Kopia przypisana do konta: na wspólnym komputerze inna osoba z dostępem do quizu nie dostanie
	// cudzych niezapisanych zmian (review Codexa). Wylogowanie i tak czyści kopie (DRAFT_PREFIX).
	// svelte-ignore state_referenced_locally
	const draftKey = `${DRAFT_PREFIX}${data.user.id}:${quizId}`;
	let inflight: Promise<void> | null = null;
	/** Po konflikcie (ktoś inny zapisał) autozapis czeka na decyzję – ręczny „Zapisz” pyta ponownie. */
	let conflictPaused = $state(false);
	/** Sprawdzono kopię z urządzenia (do tego czasu nie zapisujemy ani nie nadpisujemy kopii). */
	let ready = $state(false);
	/** Wychodzimy celowo (wczytanie cudzej wersji, przywrócenie z historii) – bez pytań i bez kopii. */
	let discarding = false;
	let sentKeepalive = false;
	/** Przywrócona kopia z urządzenia była starsza niż wersja na serwerze: pierwszy zapis jest wymuszony,
	 * żeby w historii powstała osobna pozycja (zastępowana wersja zostaje do odzyskania) – review Codexa. */
	let forceNextSave = false;

	/** Treść żądania zapisu – DOKŁADNIE to, co wysyłamy (zmiany zrobione w trakcie zostają niezapisane). */
	function buildSave(force: boolean) {
		const sentQuiz = normQuiz($state.snapshot(quiz));
		const body = sentQuiz;
		const sentQuestions = $state.snapshot(questions);
		const json = JSON.stringify({ ...body, questions: sentQuestions.map(toPayload), ...(force ? {} : { expectedVersion: version }) });
		return { sentQuiz, sentQuestions, json };
	}

	/** Jeden PUT. Zwraca komunikat konfliktu (409), gdy ktoś inny zapisał quiz w międzyczasie. */
	async function putOnce(force: boolean): Promise<string | null> {
		const { sentQuiz, sentQuestions, json } = buildSave(force);
		const res = await fetch(apiUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: json });
		const out = await res.json().catch(() => ({}));
		if (res.status === 409 && out.conflict) return out.error ?? E.saveFailed;
		if (!res.ok) throw new Error(out.error ?? out.message ?? E.saveFailed);
		version = out.version;
		// ID z serwera przypisujemy po stabilnych kluczach (kolejność mogła się zmienić w trakcie).
		const idByKey = new Map<string, string>(sentQuestions.map((q, i) => [q.key, out.questionIds[i] as string]));
		for (const q of questions) {
			const id = idByKey.get(q.key);
			if (id) q.id = id;
		}
		savedSnapshot = JSON.stringify({ quiz: sentQuiz, questions: sentQuestions.map((q) => toPayload({ ...q, id: idByKey.get(q.key) ?? q.id })) });
		return null;
	}

	function save(): Promise<void> {
		if (ro) return Promise.resolve();
		if (inflight) return inflight;
		inflight = doSave().finally(() => (inflight = null));
		return inflight;
	}

	async function doSave() {
		// Blokada trwa przez CAŁY zapis – także podczas pytania o konflikt i zapisu wymuszonego, żeby drugi
		// zapis (autozapis, przycisk, Ctrl+S) nie wszedł pomiędzy i nie został potem nadpisany starszą migawką.
		saving = true;
		saveError = '';
		try {
			const conflict = await putOnce(forceNextSave);
			if (!conflict) {
				forceNextSave = false;
				conflictPaused = false;
				return;
			}
			conflictPaused = true;
			const c = await choose({
				title: E.conflictTitle,
				message: E.conflictText,
				actions: [
					{ id: 'mine', label: E.conflictMine, kind: 'primary', icon: 'save' },
					{ id: 'theirs', label: E.conflictTheirs, kind: 'danger' },
					{ id: 'later', label: E.conflictLater, kind: 'secondary' }
				]
			});
			if (c === 'mine') {
				const again = await putOnce(true);
				if (again) saveError = again;
				else conflictPaused = false;
			} else if (c === 'theirs') {
				reloadDiscarding();
			} else saveError = conflict;
		} catch (e) {
			// Brak sieci (fetch rzuca TypeError) – zmiany są w kopii na urządzeniu, ponowimy za chwilę.
			saveError = e instanceof TypeError ? E.autosaveOffline : (e as Error).message;
		} finally {
			saving = false;
		}
	}

	function reloadDiscarding() {
		discarding = true;
		clearDraft();
		location.reload();
	}

	// Autozapis po każdej zmianie (po błędzie – ponowienie rzadziej).
	$effect(() => {
		void snapshot;
		if (ro || !ready || !dirty || saving || conflictPaused) return;
		const timer = setTimeout(() => void save(), saveError ? RETRY_MS : AUTOSAVE_MS);
		return () => clearTimeout(timer);
	});

	// ── Kopia na urządzeniu ──────────────────────────────────────────────────
	type Draft = { base: number; at: number; quiz: typeof quiz; questions: EditorQuestion[]; media: typeof media };
	function writeDraft() {
		if (ro || discarding || !draftsAllowed()) return;
		try {
			localStorage.setItem(draftKey, JSON.stringify({ base: version, at: Date.now(), quiz: $state.snapshot(quiz), questions: $state.snapshot(questions), media: $state.snapshot(media) }));
		} catch {
			/* tryb prywatny / brak miejsca */
		}
	}
	function clearDraft() {
		try {
			localStorage.removeItem(draftKey);
		} catch {
			/* nic */
		}
	}
	$effect(() => {
		void snapshot;
		if (ro || !ready) return;
		if (!dirty) {
			clearDraft();
			return;
		}
		const timer = setTimeout(writeDraft, 400);
		return () => clearTimeout(timer);
	});

	/** Porównanie treści bez identyfikatorów pytań (nowe pytania dostają ID dopiero na serwerze). */
	const contentOf = (qz: Quiz, qs: EditorQuestion[]) => JSON.stringify({ quiz: normQuiz(qz), questions: qs.map((q) => ({ ...toPayload(q), id: null })) });
	const dateLocale = $derived(data.lang === 'en' ? 'en-GB' : data.lang === 'uk' ? 'uk-UA' : 'pl-PL');
	function whenText(ms: number) {
		const d = new Date(ms);
		const days = Math.round((new Date(new Date().toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
		const time = new Intl.DateTimeFormat(dateLocale, { hour: '2-digit', minute: '2-digit' }).format(d);
		const txt = days === 0 || days === 1
			? `${new Intl.RelativeTimeFormat(dateLocale, { numeric: 'auto' }).format(-days, 'day')} ${time}`
			: new Intl.DateTimeFormat(dateLocale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
		return txt.charAt(0).toUpperCase() + txt.slice(1);
	}

	onMount(() => {
		void (async () => {
			let d: Draft | null = null;
			try {
				d = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
			} catch {
				d = null;
			}
			const valid = !!d && typeof d.at === 'number' && !!d.quiz && Array.isArray(d.questions);
			if (valid && !ro && contentOf(d!.quiz, d!.questions) !== contentOf($state.snapshot(quiz), $state.snapshot(questions))) {
				const c = await choose({
					title: E.draftTitle,
					message: d!.base === version ? E.draftText(whenText(d!.at)) : E.draftTextNewer(whenText(d!.at)),
					actions: [
						{ id: 'restore', label: E.draftRestore, kind: 'primary', icon: 'history' },
						{ id: 'discard', label: E.draftDiscard, kind: 'secondary' }
					]
				});
				if (c === 'restore') {
					forceNextSave = d!.base !== version;
					quiz = withPickers(d!.quiz);
					questions = d!.questions.map((q) => ({ ...q, key: q.key || newKey() }));
					media = { ...media, ...(d!.media ?? {}) };
					selected = 0;
				}
			}
			// Kopia zgodna z serwerem (np. zapis „w tle” przy zamykaniu karty się udał) – po prostu znika.
			if (!dirty) clearDraft();
			ready = true;
		})();
	});

	// ── Wyjście ze strony ────────────────────────────────────────────────────
	// W aplikacji: najpierw zapis (zwykle trwa chwilę) i przejście bez pytań; okno z wyborem tylko, gdy
	// zapis się nie udał. Wstecz/Dalej powtarzamy przez history.go (bez nowego wpisu w historii).
	let leaving = false;
	beforeNavigate((nav) => {
		const { cancel, type, to } = nav;
		if (leaving || discarding || type === 'leave' || !to) return;
		if (!dirty && !inflight) return;
		cancel();
		void leaveTo(to.url, type === 'popstate' ? (nav.delta ?? 0) : 0);
	});
	/** Po anulowanym „Wstecz” SvelteKit przywraca adres edytora osobnym history.go(); dopóki ten skok trwa, nasz
	 *  history.go(delta) mógłby go przerwać albo zostać przez niego przerwany i edytor zostałby na miejscu
	 *  (niestabilne w CI, #292). Czekamy więc, aż w pasku adresu znów będzie edytor (najwyżej 1 s). */
	async function restored() {
		const here = page.url.pathname;
		for (let i = 0; i < 20 && location.pathname !== here; i++) await new Promise((r) => setTimeout(r, 50));
	}
	async function go(url: URL, delta: number) {
		leaving = true;
		if (delta) {
			await restored();
			history.go(delta);
		}
		else if (url.origin !== location.origin) location.href = url.href;
		else goto(url).finally(() => (leaving = false));
	}
	async function leaveTo(url: URL, delta: number) {
		if (inflight) await inflight;
		if (dirty && !conflictPaused) await save();
		if (!dirty && !saveError) return go(url, delta);
		const c = await choose({
			title: E.leaveTitle,
			message: saveError ? `${E.leaveText}\n\n${saveError}` : E.leaveText,
			actions: [
				{ id: 'save', label: E.saveAndLeave, kind: 'primary', icon: 'save' },
				{ id: 'discard', label: E.leaveDiscard, kind: 'danger' },
				{ id: 'stay', label: E.leaveStay, kind: 'secondary' }
			]
		});
		if (c === 'save') {
			await save();
			if (saveError || dirty) return;
		} else if (c === 'discard') {
			clearDraft();
			discarding = true;
		} else return;
		go(url, delta);
	}

	// Zamknięcie/odświeżenie karty: kopia na urządzeniu od razu i zapis „w tle” (keepalive). Pytanie
	// przeglądarki tylko wtedy, gdy zapis i tak by się nie udał (błąd, konflikt) albo właśnie trwa.
	function flushKeepalive() {
		if (ro || discarding || !dirty || conflictPaused || inflight || sentKeepalive) return;
		// forceNextSave jak w zwykłym autozapisie (przywrócona starsza kopia → osobna pozycja historii).
		const { json } = buildSave(forceNextSave);
		if (json.length > 60_000) return; // limit keepalive – zostaje kopia na urządzeniu
		sentKeepalive = true;
		fetch(apiUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: json, keepalive: true }).catch(() => {});
	}
	$effect(() => {
		const beforeUnload = (e: BeforeUnloadEvent) => {
			if (discarding || !dirty) return;
			writeDraft();
			if (saveError || conflictPaused || inflight) e.preventDefault();
			else flushKeepalive();
		};
		const pageHide = () => {
			if (dirty) {
				writeDraft();
				flushKeepalive();
			}
			leavePresence();
		};
		// Powrót z pamięci podręcznej przeglądarki po zapisie „w tle”: nasza wersja jest nieaktualna.
		const pageShow = (e: PageTransitionEvent) => {
			if (e.persisted && sentKeepalive) location.reload();
		};
		// Przełączenie karty/aplikacji (telefon): zwykły zapis od razu, zamiast czekać na autozapis.
		const visibility = () => {
			if (document.visibilityState === 'hidden') {
				// Po zapisie „w tle” (beforeunload) strona się zamyka – drugi zapis zrobiłby zdublowaną wersję.
				if (dirty && ready && !conflictPaused && !sentKeepalive) {
					writeDraft();
					void save();
				}
			} else void ping();
		};
		addEventListener('beforeunload', beforeUnload);
		addEventListener('pagehide', pageHide);
		addEventListener('pageshow', pageShow);
		document.addEventListener('visibilitychange', visibility);
		return () => {
			removeEventListener('beforeunload', beforeUnload);
			removeEventListener('pagehide', pageHide);
			removeEventListener('pageshow', pageShow);
			document.removeEventListener('visibilitychange', visibility);
		};
	});

	function onKey(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key === 's') {
			e.preventDefault();
			save();
		}
	}

	// ── Kto jeszcze edytuje ──────────────────────────────────────────────────
	const PING_MS = 15_000;
	const tabId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
	let others = $state<{ name: string; me: boolean; canEdit: boolean }[]>([]);
	let newer = $state<{ name: string; version: number } | null>(null);
	async function ping() {
		if (document.visibilityState !== 'visible') return;
		try {
			const res = await fetch(`${apiUrl}/presence`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tab: tabId }) });
			if (!res.ok) return;
			const out = await res.json();
			others = out.others ?? [];
			newer = out.lastSave && !out.lastSave.mine && out.lastSave.version > version ? out.lastSave : null;
		} catch {
			/* bez sieci – spróbujemy przy następnym sygnale */
		}
	}
	function leavePresence() {
		fetch(`${apiUrl}/presence`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tab: tabId }), keepalive: true }).catch(() => {});
	}
	onMount(() => {
		void ping();
		const timer = setInterval(() => void ping(), PING_MS);
		return () => {
			clearInterval(timer);
			leavePresence();
		};
	});
	const uniq = (xs: string[]) => [...new Set(xs)].join(', ');
	const editingNames = $derived(uniq(others.filter((o) => !o.me && o.canEdit).map((o) => o.name)));
	const viewingNames = $derived(uniq(others.filter((o) => !o.me && !o.canEdit).map((o) => o.name)));
	const otherTab = $derived(others.some((o) => o.me));

	// ── Historia wersji ──────────────────────────────────────────────────────
	let historyDlg: ReturnType<typeof HistoryDialog> | undefined = $state();
	/** Bieżące zmiany zapisane? (także po konflikcie – zapis zapyta ponownie). Bez tego przywrócenie wersji
	 * wczytałoby stronę od nowa i niezapisane zmiany by przepadły (review Codexa). */
	async function savedForHistory() {
		if (inflight) await inflight;
		if (dirty) await save();
		return !dirty && !saveError && !conflictPaused;
	}
	async function openHistory() {
		if (await savedForHistory()) historyDlg?.open();
	}
	async function restore(r: Revision, when: string) {
		if (!(await ask({ message: E.historyRestoreAsk(when), confirmLabel: E.historyRestore, icon: 'history' }))) return;
		if (!(await savedForHistory())) {
			historyDlg?.close();
			return;
		}
		const res = await fetch(`${apiUrl}/revisions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: r.id }) }).catch(() => null);
		const out = res ? await res.json().catch(() => ({})) : {};
		if (!res?.ok) {
			historyDlg?.close();
			saveError = out.error ?? E.saveFailed;
			return;
		}
		// Przywrócona wersja jest już zapisana – wczytujemy ją od nowa (bez pytań o niezapisane zmiany).
		reloadDiscarding();
	}

	// ── Uruchom grę ──────────────────────────────────────────────────────────
	// Najpierw zapis, potem sprawdzenie kompletności (szkice są dozwolone tylko w edytorze).
	async function startGame(e: MouseEvent) {
		e.preventDefault();
		if (inflight) await inflight;
		if (dirty) await save();
		if (dirty || saveError) return;
		const bad = questions.findIndex((q) => problems(q).length > 0);
		if (bad >= 0) {
			redKeys = questions.filter((q) => problems(q).length > 0).map((q) => q.key);
			const c = await choose({
				title: E.notReadyTitle,
				message: E.notReadyText(bad + 1, problemText(questions[bad])),
				actions: [
					{ id: 'show', label: E.showQuestion(bad + 1), kind: 'primary' },
					{ id: 'cancel', label: t.common.cancel, kind: 'secondary' }
				]
			});
			if (c === 'show') {
				selected = bad;
				listOpen = false;
				await tick();
				requestAnimationFrame(focusFirstProblem);
			}
			return;
		}
		goto(`/panel/quizzes/${quizId}/host`);
	}

	const PODIUM_OPTIONS: PodiumSound[] = ['fanfare', 'triumph', 'drumroll', 'custom', 'none'];
	let stopPreview: (() => void) | null = null;
	function previewPodium() {
		stopPreview?.();
		const kind = quiz.settings.podiumSound;
		if (kind === 'custom') return; // własny plik odsłuchuje się w edytorze fragmentu
		stopPreview = playPodium(kind, { firstAt: 0 });
	}
	const MUSIC_OPTIONS: MusicKind[] = [...BUILTIN_MUSIC, 'custom', 'none'];
	const previewMusic = new Music();
	let musicPlaying = $state(false);
	let musicTimer: ReturnType<typeof setTimeout> | null = null;
	function toggleMusicPreview() {
		if (musicTimer) clearTimeout(musicTimer);
		if (musicPlaying) {
			previewMusic.stop();
			musicPlaying = false;
			return;
		}
		previewMusic.play(quiz.settings.music);
		musicPlaying = true;
		musicTimer = setTimeout(() => {
			previewMusic.stop();
			musicPlaying = false;
		}, 12_000);
	}
	function chooseMusic() {
		previewMusic.stop();
		musicPlaying = false;
		if (quiz.settings.music === 'custom' && !quiz.settings.musicAudio) quiz.settings.musicAudio = { mediaId: '', startMs: 0, endMs: 30_000 };
	}
	$effect(() => () => previewMusic.stop());

	function choosePodium() {
		if (quiz.settings.podiumSound === 'custom' && !quiz.settings.podiumAudio) {
			quiz.settings.podiumAudio = { mediaId: '', startMs: 0, endMs: 10_000 };
		}
	}

	function add() {
		questions.push(newQuestion(addType, quiz.settings.defaultTimeLimit, quiz.locale));
		selected = questions.length - 1;
		listOpen = false;
	}
	async function remove(i: number) {
		const key = questions[i].key;
		if (!(await ask({ message: E.removeConfirmN(i + 1, questions[i].prompt.trim().slice(0, 60)), confirmLabel: E.remove, danger: true, icon: 'trash' }))) return;
		// Indeks mógł się zmienić, gdy okno było otwarte (np. przeciąganie) – szukamy po kluczu.
		i = questions.findIndex((q) => q.key === key);
		if (i < 0) return;
		questions.splice(i, 1);
		// Usunięcie pytania przed zaznaczonym przesuwa zaznaczenie, żeby edytor został przy tym samym pytaniu.
		if (i < selected) selected--;
		selected = Math.max(0, Math.min(selected, questions.length - 1));
	}
	function duplicate(i: number) {
		const copy = { ...structuredClone($state.snapshot(questions[i])), key: newKey(), id: undefined };
		questions.splice(i + 1, 0, copy);
		selected = i + 1;
	}
	function move(i: number, dir: -1 | 1) {
		const j = i + dir;
		if (j < 0 || j >= questions.length) return;
		// Edytor zostaje przy pytaniu, które było otwarte – także gdy przesuwamy inne z menu ⋯ na liście
		// (review Codexa); przesunięte pytanie „jedzie” razem z zaznaczeniem tylko, gdy to ono jest otwarte.
		const cur = questions[selected];
		[questions[i], questions[j]] = [questions[j], questions[i]];
		selected = questions.indexOf(cur);
	}
	// Przeciąganie pytań na liście (mysz). Strzałki ↑↓ zostają – dla klawiatury i telefonu.
	let dragFrom = $state<number | null>(null);
	let dragOver = $state<number | null>(null);
	function dropAt(to: number) {
		const from = dragFrom;
		dragFrom = null;
		dragOver = null;
		if (from === null || from === to || ro) return;
		const cur = questions[selected];
		const [q] = questions.splice(from, 1);
		questions.splice(to, 0, q);
		selected = questions.indexOf(cur);
	}
	function setType(t: QType) {
		questions[selected] = changeType(current, t);
	}
	function toggleCorrect(i: number) {
		const d = current.data;
		if (d.type !== 'choice' && d.type !== 'audio') return;
		d.correct = d.correct.includes(i) ? d.correct.filter((c: number) => c !== i) : [...d.correct, i].sort();
	}

	let imageError = $state('');
	async function pickImage(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		imageError = '';
		try {
			const m = await uploadFile(file, E.uploadFailed);
			if (m.kind !== 'image') throw new Error(E.notImage);
			media[m.id] = { id: m.id, name: m.name, durationMs: null, kind: 'image' };
			current.imageMediaId = m.id;
		} catch (x) {
			imageError = (x as Error).message;
		}
	}

	let answerImageError = $state('');
	async function pickAnswerImage(e: Event, i: number) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || (current.data.type !== 'choice' && current.data.type !== 'poll')) return;
		answerImageError = '';
		try {
			const m = await uploadFile(file, E.uploadFailed);
			if (m.kind !== 'image') throw new Error(E.notImage);
			media[m.id] = { id: m.id, name: m.name, durationMs: null, kind: 'image' };
			const d = current.data;
			const imgs = d.images ?? d.answers.map(() => null);
			imgs[i] = m.id;
			d.images = imgs;
		} catch (x) {
			answerImageError = (x as Error).message;
		}
	}
	function removeAnswerImage(i: number) {
		if ((current.data.type !== 'choice' && current.data.type !== 'poll') || !current.data.images) return;
		current.data.images[i] = null;
		if (current.data.alts) current.data.alts[i] = null;
		if (!current.data.images.some(Boolean)) {
			delete current.data.images;
			delete current.data.alts;
		}
	}

	function setAnswerAlt(i: number, v: string) {
		if (current.data.type !== 'choice' && current.data.type !== 'poll') return;
		const alts = current.data.alts ?? current.data.answers.map(() => null);
		alts[i] = v;
		current.data.alts = alts;
	}

	const shapes = ['M20 4 L37 34 L3 34 Z', 'M20 2 L38 20 L20 38 L2 20 Z', 'circle', 'square'];
</script>

<!-- Komunikat przy polu z brakiem dla czytnika ekranu (aria-describedby pola). Widocznie: ramka pola + boks „Do uzupełnienia”. -->
{#snippet fieldMsg(id: string, ps: Problem[])}
	{#if ps.length}
		<p class="field-msg" class:bad={red} {id}><span class="mark"><Icon name={red ? 'alertCircle' : 'alertTriangle'} size="1.3rem" weight={2} /></span><span>{ps.map((p) => E.problems[p]).join('. ')}</span></p>
	{/if}
{/snippet}

<svelte:window onkeydown={onKey} />
<HistoryDialog bind:this={historyDlg} {quizId} lang={data.lang} onrestore={restore} />
<Tour id="editor" steps={tourSteps} lang={data.lang} enabled={data.tours.enabled && !ro} seen={data.tours.seen} />
<svelte:head><title>{quiz.title} · {E.title} · Proem Quiz</title></svelte:head>


<div class="ed">
<header class="bar">
	<a class="back" href="/panel"><Icon name="back" /><span>{t.nav.quizzes}</span></a>
	<label class="title-wrap" title={E.quizTitle}>
		<input class="title" bind:value={quiz.title} maxlength="120" aria-label={E.quizTitle} placeholder={E.quizTitle} disabled={ro} />
		{#if !ro}<span class="pen" aria-hidden="true"><Icon name="edit" /></span>{/if}
	</label>
	<!-- Telefon: ustawienia, udostępnianie i raporty w menu ⋯ obok tytułu (na szerokim ekranie – przyciski niżej). -->
	<div class="more-narrow">
		<RowMenu label={E.moreActions}>
			<button type="button" onclick={() => (showSettings = !showSettings)}><Icon name="settings" weight={2} />{E.settings}</button>
			{#if data.canShare}<a href="/panel/quizzes/{data.quiz.id}/share"><Icon name="share" weight={2} />{E.share}</a>{/if}
			<a href="/panel/quizzes/{data.quiz.id}/reports"><Icon name="chart" weight={2} />{E.reports}</a>
			{#if !ro}<button type="button" onclick={openHistory}><Icon name="history" weight={2} />{E.historyTitle}</button>{/if}
		</RowMenu>
	</div>
	<div class="bar-actions" class:ro>
		<!-- Stan zapisu pokazuje sam przycisk „Zapisz”; tu zostaje komunikat dla czytników ekranu i błąd zapisu. -->
		<span class="status" class:sr={!saveError} aria-live="polite">
			{#if saving}{E.saving}{:else if saveError}<span class="err">{saveError}</span>{:else if dirty}{E.unsaved}{:else}{E.saved}{/if}
		</span>
		<button class="secondary wide" type="button" onclick={() => (showSettings = !showSettings)} aria-expanded={showSettings}><Icon name="settings" weight={2} />{E.settings}</button>
		{#if data.canShare}<a class="btn secondary wide" href="/panel/quizzes/{data.quiz.id}/share"><Icon name="share" weight={2} />{E.share}</a>{/if}
		<a class="btn secondary wide" href="/panel/quizzes/{data.quiz.id}/reports"><Icon name="chart" weight={2} />{E.reports}</a>
		{#if !ro}<button class="secondary wide icon-only" type="button" onclick={openHistory} aria-label={E.historyTitle} title={E.historyTitle}><Icon name="history" weight={2} /></button>{/if}
		{#if !ro}
			<button type="button" class="save" class:clean={!dirty && !saving && !saveError} onclick={() => save()} disabled={saving || !dirty}>
				{#if saving}<Icon name="save" weight={2} />{E.saving}
				{:else if dirty || saveError}<Icon name="save" weight={2} />{E.save}
				{:else}<Icon name="check" weight={2.5} />{E.saved}{/if}
			</button>
		{/if}
		<a class="btn start" data-tour="start" href="/panel/quizzes/{data.quiz.id}/host" onclick={startGame} class:disabled={questions.length === 0} aria-disabled={questions.length === 0}>
			<Icon name="play" weight={2} />{E.start}
		</a>
	</div>
</header>

<div class="below">
{#if ro}<p class="notice">{E.readOnly}</p>{/if}
{#if newer && !dirty && !saving}
	<p class="presence newer" role="status"><Icon name="history" weight={2} /><span>{E.newerSaved(newer.name)}</span><button type="button" class="secondary" onclick={reloadDiscarding}>{E.loadNewer}</button></p>
{:else if editingNames || viewingNames || otherTab}
	<p class="presence" role="status"><Icon name="users" weight={2} /><span>{#if editingNames}{E.othersEditing(editingNames)}{/if} {#if viewingNames}{E.othersViewing(viewingNames)}{/if} {#if otherTab}{E.otherTab}{/if}</span></p>
{/if}

{#if showSettings}
	<fieldset class="settings" disabled={ro}>
		<legend class="sr">{E.settingsLegend}</legend>
		<div class="sgrid">

		<section class="sgroup">
			<h3>{S.look}</h3>
			<div class="srow">
				<div class="stext"><label for="s-theme">{E.theme}</label><p class="hint">{S.themeHint}</p></div>
				<div class="sctl">
					<select id="s-theme" bind:value={quiz.themeId}>
						{#each data.themes as th}<option value={th.id}>{th.name}</option>{/each}
					</select>
				</div>
			</div>
			<div class="srow">
				<div class="stext"><label for="s-lang">{E.gameLanguage}</label><p class="hint">{S.langHint}</p></div>
				<div class="sctl">
					<select id="s-lang" bind:value={quiz.locale}>
						<option value="pl">Polski</option><option value="en">English</option><option value="uk">Українська</option>
					</select>
				</div>
			</div>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.playerLang}</span><span class="hint">{S.playerLangHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.playerLanguage} />
			</label>
		</section>

		<section class="sgroup">
			<h3>{S.flow}</h3>
			<div class="srow">
				<div class="stext"><label for="s-time">{E.defaultTime}</label><p class="hint">{S.timeHint}</p></div>
				<div class="sctl"><input id="s-time" type="number" min="5" max="240" bind:value={quiz.settings.defaultTimeLimit} /></div>
			</div>
			<div class="srow">
				<div class="stext"><label for="s-count">{E.countdown}</label><p class="hint">{S.countdownHint}</p></div>
				<div class="sctl">
					<select id="s-count" bind:value={quiz.settings.countdown}>
						<option value={0}>{E.countdownOff}</option>
						{#each [3, 5, 10] as n}<option value={n}>{E.countdownSec(n)}</option>{/each}
					</select>
				</div>
			</div>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.shuffleQ}</span><span class="hint">{S.shuffleQHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.shuffleQuestions} />
			</label>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.shuffleA}</span><span class="hint">{S.shuffleAHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.shuffleAnswers} />
			</label>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.streak}</span><span class="hint">{S.streakHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.streakBonus} />
			</label>
		</section>

		<section class="sgroup">
			<h3>{S.players}</h3>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.avatars}</span><span class="hint">{S.avatarsHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.avatars} />
			</label>
			<div class="srow">
				<div class="stext"><label for="s-nick">{E.nicknames}<HelpTip id="nick" /></label><p class="hint">{S.nickHint}</p></div>
				<div class="sctl">
					<select id="s-nick" bind:value={quiz.settings.nicknameMode}>
						<option value="random-or-custom">{E.nickRandomOrCustom}</option>
						<option value="random-only">{E.nickRandomOnly}</option>
						<option value="custom-only">{E.nickCustomOnly}</option>
					</select>
				</div>
			</div>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.lateJoin}</span><span class="hint">{S.lateJoinHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.lateJoin} />
			</label>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.phoneText}</span><span class="hint">{S.phoneTextHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.phoneAnswerText} />
			</label>
			<label class="srow toggle">
				<span class="stext"><span class="lbl">{S.team}<HelpTip id="team" /></span><span class="hint">{S.teamHint}</span></span>
				<input class="switch" type="checkbox" bind:checked={quiz.settings.teamMode} />
			</label>
			{#if quiz.settings.teamMode}
				<div class="srow sub">
					<div class="stext"><label for="s-talk">{E.teamTalk}</label><p class="hint">{S.teamTalkHint}</p></div>
					<div class="sctl">
						<select id="s-talk" bind:value={quiz.settings.teamTalk}>
							<option value={0}>{E.countdownOff}</option>
							{#each [5, 10, 15, 20] as n}<option value={n}>{E.countdownSec(n)}</option>{/each}
						</select>
					</div>
				</div>
			{/if}
		</section>

		<section class="sgroup">
			<h3>{S.sound}</h3>
			<div class="srow">
				<div class="stext"><label for="s-music">{E.music}</label><p class="hint">{S.musicHint}</p></div>
				<div class="sctl with-btn">
					<select id="s-music" bind:value={quiz.settings.music} onchange={chooseMusic}>
						{#each MUSIC_OPTIONS as o}<option value={o}>{E.musics[o]}</option>{/each}
					</select>
					{#if quiz.settings.music !== 'custom' && quiz.settings.music !== 'none'}
						<button type="button" class="secondary" onclick={toggleMusicPreview}>{musicPlaying ? E.stop : E.podiumPreview}</button>
					{/if}
				</div>
			</div>
		{#if quiz.settings.music === 'custom' && quiz.settings.musicAudio}
			{@const ma = quiz.settings.musicAudio}
			<div class="podium-clip">
				<p class="muted">{E.musicCustomHint}</p>
				{#key ma.mediaId}
					<AudioClipEditor
						mediaId={ma.mediaId}
						mediaName={media[ma.mediaId]?.name ?? null}
						durationMs={media[ma.mediaId]?.durationMs ?? null}
						bind:startMs={ma.startMs}
						bind:endMs={ma.endMs}
						loop={true}
						revealEndMs={null}
						simple
						maxMs={60_000}
						disabled={ro}
						onMedia={(m) => {
							media[m.id] = { ...m, kind: 'audio' };
							ma.mediaId = m.id;
						}}
					/>
				{/key}
			</div>
		{/if}
			<div class="srow">
				<div class="stext"><label for="s-podium-places">{E.podiumPlaces}</label><p class="hint">{S.podiumPlacesHint}</p></div>
				<div class="sctl">
					<select id="s-podium-places" bind:value={quiz.settings.podiumPlaces}>
						{#each [10, 3] as const as o}<option value={o}>{E.podiumPlacesOpts[o]}</option>{/each}
					</select>
				</div>
			</div>
			<div class="srow">
				<div class="stext"><label for="s-podium">{E.podiumSound}</label><p class="hint">{S.podiumHint}</p></div>
				<div class="sctl with-btn">
					<select id="s-podium" bind:value={quiz.settings.podiumSound} onchange={choosePodium}>
						{#each PODIUM_OPTIONS as o}<option value={o}>{E.podiumSounds[o]}</option>{/each}
					</select>
					{#if quiz.settings.podiumSound !== 'custom' && quiz.settings.podiumSound !== 'none'}
						<button type="button" class="secondary" onclick={previewPodium}>{E.podiumPreview}</button>
					{/if}
				</div>
			</div>
		{#if quiz.settings.podiumSound === 'custom' && quiz.settings.podiumAudio}
			{@const pa = quiz.settings.podiumAudio}
			<div class="podium-clip">
				<p class="muted">{E.podiumCustomHint}</p>
				{#key pa.mediaId}
					<AudioClipEditor
						mediaId={pa.mediaId}
						mediaName={media[pa.mediaId]?.name ?? null}
						durationMs={media[pa.mediaId]?.durationMs ?? null}
						bind:startMs={pa.startMs}
						bind:endMs={pa.endMs}
						loop={false}
						revealEndMs={null}
						simple
						maxMs={20_000}
						disabled={ro}
						onMedia={(m) => {
							media[m.id] = { ...m, kind: 'audio' };
							pa.mediaId = m.id;
						}}
					/>
				{/key}
			</div>
		{/if}
		</section>
		</div>
	</fieldset>
{/if}

{#if questions.length}
	<div class="qnav" data-tour="questions">
		<button type="button" class="secondary" onclick={() => (selected = Math.max(0, selected - 1))} disabled={selected === 0} aria-label={E.prevQ}><Icon name="back" /></button>
		<button type="button" class="secondary grow" onclick={() => (listOpen = !listOpen)} aria-expanded={listOpen} aria-controls="q-list">{listOpen ? E.hideList : E.listToggle(selected + 1, questions.length)}</button>
		<button type="button" class="secondary" onclick={() => (selected = Math.min(questions.length - 1, selected + 1))} disabled={selected === questions.length - 1} aria-label={E.nextQ}><Icon name="next" /></button>
		{#if !ro}<button type="button" class="qnav-add" onclick={add} aria-label={E.addQuestion} title={E.addQuestion}><Icon name="plus" /></button>{/if}
	</div>
{/if}

<div class="layout">
	<aside class="list" id="q-list" data-tour="questions" class:open={listOpen || questions.length === 0}>
		<div class="list-in">
		<p class="list-head"><strong>{E.questionsCount(questions.length)}</strong>{#if !ro && questions.length > 1}<span>{E.dragHint}</span>{/if}</p>
		<ol>
			{#each questions as q, i (q.key)}
				<li
					draggable={!ro}
					class:drag-over={dragOver === i && dragFrom !== i}
					class:dragging={dragFrom === i}
					ondragstart={(e) => { dragFrom = i; e.dataTransfer?.setData('text/plain', String(i)); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
					ondragover={(e) => { if (dragFrom !== null) { e.preventDefault(); dragOver = i; } }}
					ondragleave={() => { if (dragOver === i) dragOver = null; }}
					ondrop={(e) => { e.preventDefault(); dropAt(i); }}
					ondragend={() => { dragFrom = null; dragOver = null; }}
				>
					<button type="button" class="item" class:active={i === selected} class:todo={problems(q).length > 0} aria-current={i === selected ? 'true' : undefined} onclick={() => { selected = i; listOpen = false; }}>
						<span class="n">{i + 1}</span>
						<span class="t">{q.prompt || E.noPrompt}</span>
						{#if q.type === 'poll' || q.type === 'slide'}{:else if q.pointsMultiplier === 2}<span class="mult x2" title="{E.points}: {E.pointsDouble}">×2</span>{:else if q.pointsMultiplier === 0}<span class="mult x0" title={E.noPoints}>×0</span>{/if}
						<span class="type">{E.typesShort[q.type]}</span>
						{#if problems(q).length}<span class="warn" title={problemText(q)} aria-label={E.toFill}>!</span>{/if}
					</button>
					{#if !ro}
						<div class="item-menu">
							<RowMenu label={E.questionMenu(i + 1)}>
								<button type="button" onclick={() => duplicate(i)}><Icon name="copy" weight={2} />{E.duplicate}</button>
								<button type="button" onclick={() => move(i, -1)} disabled={i === 0}><Icon name="up" weight={2} />{E.moveUp}</button>
								<button type="button" onclick={() => move(i, 1)} disabled={i === questions.length - 1}><Icon name="down" weight={2} />{E.moveDown}</button>
								<hr />
								<button type="button" class="danger" onclick={() => remove(i)}><Icon name="trash" weight={2} />{E.remove}</button>
							</RowMenu>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
		{#if !ro}
			<div class="add" data-tour={current ? undefined : 'type'}>
				<select bind:value={addType} aria-label={E.newType}>
					{#each QTYPES as qt}<option value={qt}>{E.types[qt]}</option>{/each}
				</select>
				<button type="button" onclick={add}><Icon name="plus" weight={2} />{E.addQuestion}</button>
			</div>
		{/if}
		</div>
	</aside>

	{#if !current}
		<section class="editor">
			<div class="card empty" data-tour="time">
				<p><strong>{E.noQuestions}</strong></p>
				<p class="muted">{E.noQuestionsHint}</p>
			</div>
		</section>
	{:else}
		<section class="editor">
			<fieldset class="q" disabled={ro}>
				<legend class="sr">{E.question(selected + 1)}</legend>
				<label class="prompt">{current.type === 'slide' ? E.slideTitle : E.prompt}
					<input type="text" bind:value={current.prompt} maxlength="200" placeholder={current.type === 'slide' ? E.slidePlaceholder : E.promptPlaceholder}
						class:need={need('prompt')} class:bad={red} aria-invalid={need('prompt') ? 'true' : undefined} aria-describedby={need('prompt') ? 'q-problems' : undefined} />
				</label>
				<!-- Braki: na górze, pod treścią pytania (widoczne bez przewijania także na telefonie). Bez aria-live –
				     czytnik nie odzywa się przy każdym znaku; po nieudanym starcie fokus trafia na pierwsze pole z brakiem. -->
				{#if curProblems.length}
					<div class="q-problems" class:warning={!red} class:error={red} id="q-problems">
						<span class="mark"><Icon name={red ? 'alertCircle' : 'alertTriangle'} size="1.3rem" weight={2} /></span>
						{#if curProblems.length === 1}
							<p><strong>{E.toFill}:</strong> {E.problems[curProblems[0]]}.</p>
						{:else}
							<div><strong>{E.toFill}:</strong><ul>{#each curProblems as p}<li>{E.problems[p]}</li>{/each}</ul></div>
						{/if}
					</div>
				{/if}
				{#if current.data.type === 'poll'}<p class="muted">{E.pollHint}</p>{/if}
				{#if current.data.type === 'slide'}
					{@const d = current.data}
					<p class="muted">{E.slideHint}</p>
					<label>{E.slideText}<textarea bind:value={d.text} maxlength="500" rows="4"></textarea></label>
				{/if}
				{#if current.data.type === 'slider'}
					{@const d = current.data}
					<div class="slider-set">
						<label>{E.sliderMin}<input type="number" bind:value={d.min} step="any" class:need={sliderBad('min')} class:bad={red} aria-invalid={sliderBad('min') ? 'true' : undefined} aria-describedby={sliderBad('min') ? 'fp-slider' : undefined} /></label>
						<label>{E.sliderMax}<input type="number" bind:value={d.max} step="any" class:need={sliderBad('max')} class:bad={red} aria-invalid={sliderBad('max') ? 'true' : undefined} aria-describedby={sliderBad('max') ? 'fp-slider' : undefined} /></label>
						<label>{E.sliderStep}<input type="number" bind:value={d.step} min="0" step="any" class:need={sliderBad('step')} class:bad={red} aria-invalid={sliderBad('step') ? 'true' : undefined} aria-describedby={sliderBad('step') ? 'fp-slider' : undefined} /></label>
						<label>{E.sliderCorrect}<input type="number" bind:value={d.correct} step="any" class:need={sliderBad('correct')} class:bad={red} aria-invalid={sliderBad('correct') ? 'true' : undefined} aria-describedby={sliderBad('correct') ? 'fp-slider' : undefined} /></label>
						<label>{E.sliderUnit}<input type="text" value={d.unit ?? ''} oninput={(e) => (d.unit = (e.currentTarget as HTMLInputElement).value || undefined)} maxlength="12" /></label>
						<label>{E.sliderUnitPosition}
							<select value={d.unitPosition ?? 'after-space'} onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value as UnitPosition; d.unitPosition = v === 'after-space' ? undefined : v; }}>
								{#each UNIT_POSITIONS as p}<option value={p}>{withUnit(Number.isFinite(d.correct) ? String(d.correct) : '850', d.unit || '$', p)}</option>{/each}
							</select>
						</label>
						<label>{E.sliderMargin}
							<select bind:value={d.margin}>
								{#each ['none', 'low', 'medium', 'high'] as const as m}<option value={m}>{E.margins[m]}</option>{/each}
							</select>
						</label>
					</div>
					{@render fieldMsg('fp-slider', need('slider') ? ['slider'] : [])}
				{/if}

				{#if current.data.type === 'audio'}
					<div class="audio-field" class:need={need('audio')} class:bad={red} id="q-audio" role="group" tabindex="-1"
						aria-invalid={need('audio') ? 'true' : undefined} aria-describedby={need('audio') ? 'fp-audio' : undefined}>
					{#key current.key + current.data.audioMediaId}
						<AudioClipEditor
							mediaId={current.data.audioMediaId}
							mediaName={media[current.data.audioMediaId]?.name ?? null}
							durationMs={media[current.data.audioMediaId]?.durationMs ?? null}
							bind:startMs={current.data.startMs}
							bind:endMs={current.data.endMs}
							bind:loop={current.data.loop}
							bind:revealEndMs={current.data.revealEndMs}
							disabled={ro}
							onMedia={(m) => {
								media[m.id] = { ...m, kind: 'audio' };
								if (current.data.type === 'audio') current.data.audioMediaId = m.id;
							}}
						/>
					{/key}
					</div>
					{@render fieldMsg('fp-audio', need('audio') ? ['audio'] : [])}
				{/if}

				{#if current.data.type === 'choice' || current.data.type === 'audio' || current.data.type === 'poll'}
					{@const d = current.data}
					<!-- Braki odpowiedzi nad siatką – bez obramowania kolorowych kafelków (bursztyn na żółtym jest niewidoczny). -->
					{@render fieldMsg('fp-answers', answerProblems)}
					<div class="answers">
						{#each d.answers as _, i}
							<div class="answer" class:correct={d.type !== 'poll' && d.correct.includes(i)} style:background={ANSWER_COLORS[i]}>
								<span class="shape" aria-hidden="true">
									<svg width="20" height="20" viewBox="0 0 40 40">
										{#if shapes[i] === 'circle'}<circle cx="20" cy="20" r="16" fill="currentColor" />
										{:else if shapes[i] === 'square'}<rect x="5" y="5" width="30" height="30" fill="currentColor" />
										{:else}<path d={shapes[i]} fill="currentColor" />{/if}
									</svg>
								</span>
								<input type="text" bind:value={d.answers[i]} maxlength="80" placeholder={(d.type !== 'audio' && d.images?.[i] ? E.caption : E.answer(String.fromCharCode(65 + i))) + (i >= 2 || (d.type !== 'audio' && d.images?.[i]) ? E.optional : '')} aria-label={E.answer(String.fromCharCode(65 + i))}
									aria-invalid={answerMissing(i) ? 'true' : undefined} aria-describedby={answerMissing(i) ? 'fp-answers' : undefined} />
								<!-- Drugi wiersz: „poprawna” i obrazek – pole odpowiedzi ma całą szerokość (podpowiedź nie jest ucięta). -->
								<div class="ans-img">
									{#if d.type !== 'poll'}
										{@const markCorrect = need('noCorrect') || (need('emptyCorrect') && d.correct.includes(i) && !filledAnswer(i))}
										<label class="check small" class:need={markCorrect} class:bad={red}><input type="checkbox" checked={d.correct.includes(i)} onchange={() => toggleCorrect(i)}
											aria-invalid={need('noCorrect') ? 'true' : undefined} aria-describedby={markCorrect ? 'fp-answers' : undefined} /> {E.correct}</label>
									{/if}
									{#if d.type === 'choice' || d.type === 'poll'}
										{#if d.images?.[i]}
											<img src="/media/{d.images[i]}" alt={d.alts?.[i] || E.answerImage(String.fromCharCode(65 + i))} />
											<button type="button" class="link" onclick={() => removeAnswerImage(i)} disabled={ro}>{E.removeImage}</button>
											<!-- Opis obrazka dla czytnika ekranu (VoiceOver/TalkBack) – bez niego, gdy nie ma podpisu, słychać tylko literę. -->
											<input type="text" class="img-alt" maxlength="150" value={d.alts?.[i] ?? ''} oninput={(e) => setAnswerAlt(i, (e.currentTarget as HTMLInputElement).value)} placeholder={E.answerAltPh} aria-label={E.imageAltFor(String.fromCharCode(65 + i))} disabled={ro} />
											{#if !d.answers[i]?.trim() && !d.alts?.[i]?.trim()}<span class="img-alt-hint">{E.imageAltMissing}</span>{/if}
										{:else if !ro}
											<label class="link file-link"><Icon name="plus" weight={2} size="0.95em" />{E.addAnswerImage}<input type="file" accept="image/*" onchange={(e) => pickAnswerImage(e, i)} /></label>
										{/if}
									{/if}
								</div>
							</div>
						{/each}
					</div>
					{#if answerImageError}<p class="error">{answerImageError}</p>{/if}
				{:else if current.data.type === 'truefalse'}
					{@const d = current.data}
					<!-- Dwa duże kafelki jak w grze (Prawda = a1, Fałsz = a0). Pod spodem prawdziwe radio buttony
					     (strzałki, czytnik ekranu) rozciągnięte na cały kafelek – klikalny jest cały kafelek. -->
					<div class="tf" role="radiogroup" aria-label={E.correctAnswer}>
						{#each [true, false] as v (v)}
							{@const sel = d.correct === v}
							<label class="tf-tile" class:correct={sel} class:dim={d.correct !== null && !sel} style:background={ANSWER_COLORS[v ? 1 : 0]}>
								<input type="radio" class="tf-radio" name="tf-{current.key}" checked={sel} onchange={() => (d.correct = v)} />
								<span class="tf-face" aria-hidden="true">
									{#if d.thumbs}<Icon name={v ? 'thumbUp' : 'thumbDown'} size="2.6rem" />{:else}<Shape i={v ? 1 : 0} size={36} color="currentColor" />{/if}
								</span>
								<span class="tf-label">{v ? E.tfTrue : E.tfFalse}</span>
								{#if sel}<span class="tf-badge"><Icon name="check" weight={3} size="1.05em" />{E.correctBadge}</span>{/if}
							</label>
						{/each}
					</div>
				{:else if current.data.type === 'text'}
					{@const d = current.data}
					<p class="muted">{E.acceptedIntro}</p>
					{#each d.accepted as _, i}
						<div class="row">
							<input type="text" bind:value={d.accepted[i]} maxlength="80" aria-label={E.accepted(i + 1)}
								class:need={need('accepted')} class:bad={red} aria-invalid={need('accepted') ? 'true' : undefined} aria-describedby={need('accepted') ? 'fp-accepted' : undefined} />
							{#if d.accepted.length > 1}<button type="button" class="secondary" onclick={() => d.accepted.splice(i, 1)} aria-label={E.remove}><Icon name="close" /></button>{/if}
						</div>
					{/each}
					{@render fieldMsg('fp-accepted', need('accepted') ? ['accepted'] : [])}
					{#if d.accepted.length < 10}<button type="button" class="link" onclick={() => d.accepted.push('')}><Icon name="plus" weight={2} size="0.95em" />{E.addVariant}</button>{/if}
					<label>{E.typos}
						<select bind:value={d.typoTolerance}>
							<option value={0}>{E.typos0}</option><option value={1}>{E.typos1}</option><option value={2}>{E.typos2}</option>
						</select>
					</label>
				{:else if current.data.type === 'order'}
					{@const d = current.data}
					<p class="muted">{E.orderIntro}</p>
					{#each d.items as _, i}
						<div class="row">
							<span class="n">{i + 1}.</span>
							<input type="text" bind:value={d.items[i]} maxlength="60" aria-label={E.item(i + 1)}
								class:need={itemMissing(i)} class:bad={red} aria-invalid={itemMissing(i) ? 'true' : undefined} aria-describedby={itemMissing(i) ? 'fp-items' : undefined} />
							{#if d.items.length > 3}<button type="button" class="secondary" onclick={() => d.items.splice(i, 1)} aria-label={E.remove}><Icon name="close" /></button>{/if}
						</div>
					{/each}
					{@render fieldMsg('fp-items', need('items') ? ['items'] : [])}
					{#if d.items.length < 6}<button type="button" class="link" onclick={() => d.items.push('')}><Icon name="plus" weight={2} size="0.95em" />{E.addItem}</button>{/if}
					<label class="check"><input type="checkbox" bind:checked={d.partialCredit} /> {E.partial}</label>
				{/if}

				{#if hasExplanation(current.type)}
					{@const d = current.data}
					<!-- Wyjaśnienie poprawnej odpowiedzi (#126): ekran i telefony pokazują je dopiero w fazie reveal. -->
					<label class="explanation">{E.explanation}
						<textarea rows="2" maxlength={EXPLANATION_MAX} value={d.explanation ?? ''} oninput={(e) => (d.explanation = (e.currentTarget as HTMLTextAreaElement).value || null)} placeholder={E.explanationPlaceholder} aria-describedby="q-expl-hint"></textarea>
					</label>
					<p class="muted expl-meta" id="q-expl-hint"><span>{E.explanationHint}</span><span>{E.charCount((d.explanation ?? '').length, EXPLANATION_MAX)}</span></p>
					{#if current.promptTranslation || d.explanationTranslation}
						<label class="explanation">{E.explanationTranslation}
							<textarea rows="2" maxlength={EXPLANATION_MAX} value={d.explanationTranslation ?? ''} oninput={(e) => (d.explanationTranslation = (e.currentTarget as HTMLTextAreaElement).value || null)} placeholder={E.translationPlaceholder}></textarea>
						</label>
						<p class="muted expl-meta"><span></span><span>{E.charCount((d.explanationTranslation ?? '').length, EXPLANATION_MAX)}</span></p>
					{/if}
				{/if}

			</fieldset>
		</section>

		<aside class="props-wrap">
			<fieldset class="props" disabled={ro}>
				<legend class="sr">{E.question(selected + 1)}</legend>
				<label data-tour="type">{E.type}
					<select value={current.type} onchange={(e) => setType((e.currentTarget as HTMLSelectElement).value as QType)}>
						{#each QTYPES as qt}<option value={qt}>{E.types[qt]}</option>{/each}
					</select>
				</label>
				{#if current.type !== 'slide'}
					<div class="field" data-tour="time">
						<label for="q-time">{E.time}</label>
						<div class="time">
							<div class="seg" role="group" aria-label={E.time}>
								{#each QUICK_TIMES as n}
									<button type="button" class="secondary" aria-pressed={current.timeLimit === n} onclick={() => (current.timeLimit = n)}>{n}</button>
								{/each}
							</div>
							<!-- Własny czas: puste, gdy wybrany jest jeden z przycisków (wcześniej wyglądało jak piąty przycisk z tą samą liczbą). -->
							<input id="q-time" type="number" min="5" max="240" inputmode="numeric" placeholder={E.timeOther} aria-label={E.timeOtherLabel}
								value={QUICK_TIMES.includes(current.timeLimit) ? '' : current.timeLimit}
								oninput={(e) => { const v = Number((e.currentTarget as HTMLInputElement).value); if (v >= 5 && v <= 240) current.timeLimit = Math.round(v); }} />
						</div>
					</div>
				{/if}
				{#if current.type !== 'slide' && current.type !== 'poll'}
					<div class="field">
						<span class="lbl" id="q-points">{E.points}<HelpTip id="points" /></span>
						<div class="seg" role="group" aria-labelledby="q-points">
							<button type="button" class="secondary" aria-pressed={current.pointsMultiplier === 0} onclick={() => (current.pointsMultiplier = 0)}>{E.pointsNone}</button>
							<button type="button" class="secondary" aria-pressed={current.pointsMultiplier === 1} onclick={() => (current.pointsMultiplier = 1)}>{E.pointsNormal}</button>
							<button type="button" class="secondary" aria-pressed={current.pointsMultiplier === 2} onclick={() => (current.pointsMultiplier = 2)}>{E.pointsDouble}</button>
						</div>
					</div>
				{/if}
				{#if current.data.type === 'truefalse'}
					{@const d = current.data}
					<label class="check thumbs"><input type="checkbox" checked={!!d.thumbs} onchange={(e) => (d.thumbs = (e.currentTarget as HTMLInputElement).checked || undefined)} /> <span class="thumbs-ic" aria-hidden="true"><Icon name="thumbUp" /><Icon name="thumbDown" /></span> <span>{E.thumbs}</span></label>
				{/if}
				<label>{E.translation}<HelpTip id="translation" />
					<input type="text" value={current.promptTranslation ?? ''} oninput={(e) => (current.promptTranslation = (e.currentTarget as HTMLInputElement).value || null)} maxlength="200" placeholder={E.translationPlaceholder} />
				</label>
				<div class="image">
					{#if current.imageMediaId}
						{#if revealPreview?.key === current.key}
							<ImageReveal src="/media/{current.imageMediaId}" cols={revealPreview.cols} rows={revealPreview.rows} order={revealPreview.order} start={revealPreview.start} duration={PREVIEW_MS} maxHeight="120px" />
						{:else}
							<img src="/media/{current.imageMediaId}" alt={E.imageAlt} />
						{/if}
						<button type="button" class="link" onclick={() => (current.imageMediaId = null)}>{E.removeImage}</button>
						{#if canImageReveal(current.data)}
							{@const d = current.data}
							<div class="reveal-opt">
								<!-- Włączenie: siatka średnia (#144); wyłączenie usuwa wybór. Stare pytania bez pola mają 8×6 (large). -->
								<label class="check"><input type="checkbox" checked={!!d.imageReveal} onchange={(e) => {
									const on = (e.currentTarget as HTMLInputElement).checked;
									d.imageReveal = on || undefined;
									d.imageRevealGrid = on ? DEFAULT_REVEAL_GRID : undefined;
								}} /> {E.imageReveal}</label>
								{#if d.imageReveal}
									<div class="field reveal-grid">
										<span class="lbl" id="q-reveal-grid">{E.revealGrid}</span>
										<div class="seg" role="group" aria-labelledby="q-reveal-grid">
											{#each REVEAL_GRID_KEYS as g}
												<button type="button" class="secondary" title={E.revealGridTips[g]} aria-pressed={(d.imageRevealGrid ?? 'large') === g} onclick={() => (d.imageRevealGrid = g)}>{E.revealGridOpts[g]}</button>
											{/each}
										</div>
									</div>
									<button type="button" class="secondary" onclick={() => previewReveal(current.key, d.imageRevealGrid)}><Icon name="play" weight={2} />{E.imageRevealPreview}</button>
									<p class="muted">{E.imageRevealHint}</p>
								{/if}
							</div>
						{/if}
					{:else}
						<label class="btn secondary file">{E.addImage}
							<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onchange={pickImage} />
						</label>
						<span class="muted formats">{E.imageFormats}</span>
					{/if}
					{#if imageError}<p class="error">{imageError}</p>{/if}
				</div>


				<div class="q-tools">
					<button type="button" class="secondary" onclick={() => move(selected, -1)} disabled={selected === 0} aria-label={E.moveUp}><Icon name="up" /></button>
					<button type="button" class="secondary" onclick={() => move(selected, 1)} disabled={selected === questions.length - 1} aria-label={E.moveDown}><Icon name="down" /></button>
					<button type="button" class="secondary grow" onclick={() => duplicate(selected)}><Icon name="copy" weight={2} />{E.duplicate}</button>
					<button type="button" class="danger grow" onclick={() => remove(selected)}><Icon name="trash" weight={2} />{E.remove}</button>
				</div>
			</fieldset>
		</aside>
		{#if !ro}
			<!-- Telefon: lista pytań jest zwinięta, więc dodawanie kolejnego pytania jest też na dole edytora. -->
			<div class="add add-mobile">
				<select bind:value={addType} aria-label={E.newType}>
					{#each QTYPES as qt}<option value={qt}>{E.types[qt]}</option>{/each}
				</select>
				<button type="button" onclick={add}><Icon name="plus" weight={2} />{E.addQuestion}</button>
			</div>
		{/if}
	{/if}
</div>
</div>
</div>
<style>
	.ed { min-height: 100vh; display: flex; flex-direction: column; }
	.bar { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; padding: 0.6rem 1.25rem; background: var(--surface); border-bottom: 1px solid var(--line); }
	.back { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 2.75rem; padding: 0 0.6rem; border-radius: var(--radius-s); color: #4b5064; font-weight: 600; text-decoration: none; }
	@media (hover: hover) { .back:hover { background: var(--soft); } }
	/* Nazwa quizu: wyraźnie edytowalna (ołówek), cała szerokość na telefonie. */
	.title-wrap { flex: 1 1 14rem; min-width: 0; display: flex; align-items: center; gap: 0.4rem; margin: 0; padding: 0 0.6rem; border-radius: var(--radius-s); background: var(--bg); border: 1px solid transparent; }
	@media (hover: hover) { .title-wrap:hover { border-color: var(--link); } }
	.title-wrap:focus-within { border-color: var(--link); }
	.title { flex: 1; min-width: 0; width: 100%; min-height: 2.75rem; font-family: var(--display); font-size: 1.3rem; font-weight: 700; border: 0; border-radius: 0; background: transparent; padding: 0; box-shadow: none; outline: none; }
	.title:focus { box-shadow: none; }
	.pen { color: #767b8c; display: inline-flex; }
	.title-wrap:focus-within .pen { color: var(--link); }
	.bar-actions { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-left: auto; }
	.status { font-size: 0.87rem; font-weight: 600; color: var(--muted); display: inline-flex; align-items: center; gap: 0.4rem; }
	/* „Zapisano” w przycisku: wyłączony, ale czytelny (zielony), a nie wyszarzony jak zwykły disabled. */
	.save.clean:disabled { opacity: 1; background: #effaf3; border-color: #cfe9d9; color: #1f6b3a; }
	.more-narrow { display: none; }
	.err { color: var(--danger); }
	.start.disabled { opacity: 0.4; pointer-events: none; }
	.icon-only { width: 2.75rem; padding: 0; justify-content: center; }
	/* Kto jeszcze edytuje / nowsza wersja na serwerze. */
	.presence { display: flex; align-items: center; gap: 0.6rem; margin: 0.75rem 1.25rem 0; padding: 0.6rem 0.9rem; border-radius: var(--radius-s); background: #eef4ff; color: #1b3a7a; font-size: 0.9rem; font-weight: 500; }
	.presence :global(svg) { flex: none; }
	.presence span { flex: 1; min-width: 0; }
	.presence.newer { background: #fff7e3; color: #6b4a00; }
	.presence button { flex: none; min-height: 2.25rem; padding: 0.3rem 0.9rem; }
	.below { flex: 1; display: flex; flex-direction: column; }
	.below > .notice { margin: 1rem 1.25rem; }
	/* Ustawienia: grupy (karty) z wierszami „opis po lewej, kontrolka po prawej”; na telefonie jedno pod drugim. */
	.settings { margin: 1rem 1.25rem; padding: 0; border: 0; min-width: 0; }
	/* Grupy jako osobne karty (bez drugiej ramki dookoła): 1 kolumna na telefonie, 2 na laptopie, więcej na dużym ekranie. */
	.sgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 30rem), 1fr)); align-items: start; gap: 1rem; max-width: 70rem; margin: 0 auto; }
	.sgroup { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.25rem 1.25rem 0.75rem; background: var(--surface); box-shadow: var(--shadow); min-width: 0; }
	.sgroup h3 { margin: 1rem 0 0.25rem; font-size: 1rem; font-family: var(--display); }
	.srow { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.7rem 0; border-top: 1px solid #ecedf2; margin: 0; font-weight: 400; font-size: 1rem; }
	.sgroup h3 + .srow { border-top: 0; }
	.srow.sub { padding-left: 1rem; border-top-style: dashed; }
	.stext { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; }
	.stext label, .stext .lbl { font-weight: 600; margin: 0; font-size: 1rem; }
	.hint { margin: 0; color: var(--muted); font-size: 0.85rem; line-height: 1.35; }
	/* Wiersz z listą lub polem: opis nad kontrolką, kontrolka na całą szerokość – nazwy opcji nie są ucinane,
	   a opis nie ściska się w wąskiej kolumnie. Przełączniki zostają po prawej (są małe). */
	.srow:not(.toggle) { flex-direction: column; align-items: stretch; gap: 0.5rem; }
	.sctl { min-width: 0; }
	.sctl select, .sctl input[type='number'] { width: 100%; }
	.sctl.with-btn { display: flex; gap: 0.5rem; }
	.sctl.with-btn select { flex: 1; min-width: 0; }
	.sctl.with-btn button { flex: none; }
	.toggle { cursor: pointer; }
	.switch { appearance: none; -webkit-appearance: none; flex: none; width: 2.75rem; height: 1.6rem; border-radius: 999px; background: #c9ccd8; position: relative; cursor: pointer; transition: background 0.15s; margin: 0; padding: 0; border: 0; }
	.switch::after { content: ''; position: absolute; top: 0.2rem; left: 0.2rem; width: 1.2rem; height: 1.2rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform 0.15s; }
	.switch:checked { background: #26890c; }
	.switch:checked::after { transform: translateX(1.15rem); }
	.switch:focus-visible { box-shadow: var(--focus); }
	.switch:disabled { opacity: 0.5; }
	.podium-clip { padding: 0 0 0.75rem; }
	.podium-clip p { margin: 0.5rem 0; }
		.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

	/* Trzy panele: lista pytań | pytanie | właściwości. */
	.layout { flex: 1; display: flex; align-items: stretch; align-content: flex-start; flex-wrap: wrap; }
	.qnav { display: none; }
	.grow { flex: 1; min-width: 0; }
	.list { flex: 0 0 17rem; box-sizing: border-box; background: var(--surface); border-right: 1px solid var(--line); min-width: 0; }
	.list-in { position: sticky; top: 4.1rem; box-sizing: border-box; max-height: calc(100vh - 4.1rem); overflow: auto; padding: 1rem; }
	.list-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.25rem 0.75rem; margin: 0 0.25rem 0.6rem; font-size: 0.75rem; color: var(--muted); }
	.list-head strong { text-transform: uppercase; letter-spacing: 0.05em; }
	.list ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.4rem; }
	li[draggable='true'] { cursor: grab; }
	li.dragging { opacity: 0.4; }
	li.drag-over { box-shadow: 0 -3px 0 var(--link); }
	.item { width: 100%; min-height: 3.25rem; display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.6rem; background: #fff; color: var(--text); border: 1px solid var(--line); border-radius: 0.75rem; font-weight: 600; font-size: 0.93rem; text-align: left; min-width: 0; }
	@media (hover: hover) { .item:hover:not(:disabled) { filter: none; background: var(--bg); } }
	.item.todo { border-color: var(--warn-line); background: var(--warn-bg); }
	.item.active { border: 2px solid var(--accent); background: var(--soft); padding: calc(0.5rem - 1px) calc(0.6rem - 1px); }
	/* Wiersz listy: pytanie + menu ⋯ (duplikuj, przesuń, usuń) – na telefonie lista to jedyne miejsce
	   pod ręką, bo panel z przyciskami pytania jest na samym dole edytora. */
	.list li { display: flex; align-items: center; gap: 0.25rem; min-width: 0; }
	.list li .item { flex: 1; }
	.item-menu { flex: none; display: flex; }
	.item-menu :global(.trigger:not(.on)) { background: transparent; border-color: transparent; color: var(--muted); }
	@media (hover: hover) { .item-menu :global(.trigger:not(.on):hover:not(:disabled)) { background: var(--bg); color: var(--text); } }
	.n { width: 1.4rem; flex: none; font-weight: 700; }
	.t { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.type { flex: none; font-size: 0.68rem; font-weight: 700; color: #4b5064; background: #fff; border: 1px solid var(--line-strong); padding: 0.1rem 0.35rem; border-radius: 0.3rem; }
	.mult { flex: none; font-size: 0.68rem; font-weight: 800; color: #1b1f3b; padding: 0.1rem 0.35rem; border-radius: 0.3rem; border: 1px solid #1b1f3b; }
	.mult.x2 { background: var(--gold); }
	.mult.x0 { background: #eef0f5; border-color: var(--line-strong); color: #4b5064; }
	.warn { flex: none; background: var(--warn-bg); color: var(--warn-text); border: 1px solid var(--warn-line); box-sizing: border-box; border-radius: 50%; width: 1.3rem; height: 1.3rem; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.8rem; }
	.add { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.75rem; padding-top: 0.75rem; border-top: 1px dashed var(--line-strong); }
	/* Po regule .add (ta sama waga selektora) – inaczej blok z telefonu pokazywał się na komputerze jako czwarta kolumna. */
	.add.add-mobile { display: none; }
	.editor { flex: 999 1 26rem; min-width: 0; box-sizing: border-box; padding: 1.5rem clamp(1rem, 3vw, 2.5rem) 2rem; }
	.q { max-width: 52rem; margin: 0 auto; border: 1px solid var(--line); background: var(--surface); border-radius: 1.25rem; box-shadow: var(--shadow); padding: clamp(1rem, 3vw, 2rem); display: flex; flex-direction: column; gap: 0.75rem; min-width: 0; }
	.q > label, .q :global(label) { margin-top: 0; }
	.prompt input { min-height: 4rem; font-family: var(--display); font-size: clamp(1.25rem, 2.2vw, 1.75rem); font-weight: 700; text-align: center; border-radius: 0.75rem; }
	.slider-set { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 0.75rem 0.8rem; align-items: end; }
	.slider-set label { display: flex; flex-direction: column; gap: 0.35rem; margin: 0; }
	.slider-set label > :global(input), .slider-set label > select { margin: 0; }
	/* Lista tolerancji ma długie opcje („Mała (±5% zakresu)”) – osobny wiersz na całą szerokość, żeby nie były ucięte.
	   Nie „span 2”: przy jednej kolumnie (telefon) tworzyło niejawną drugą kolumnę i siatka wychodziła poza kartę. */
	.slider-set label:has(select) { grid-column: 1 / -1; }
	/* Akcje tekstowe pod polami („+ dodaj wariant”) przy lewej krawędzi, a nie na środku. */
	.q > :global(button.link) { align-self: flex-start; margin-left: -0.65rem; }
	textarea { width: 100%; }

	/* Odpowiedzi: duże kolorowe pola jak na ekranie gry; poprawna ma twardy cień. */
	.answers { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr)); gap: 0.9rem; margin-top: 0.5rem; }
	.answer { display: flex; flex-wrap: wrap; align-items: center; align-content: flex-start; gap: 0.5rem 0.75rem; min-height: 4.5rem; box-sizing: border-box; border: 3px solid var(--accent); border-radius: 0.9rem; padding: 0.5rem 0.9rem; color: #0b0d1a; min-width: 0; }
	.answer.correct { box-shadow: 5px 5px 0 var(--accent); }
	.answer input[type='text'] { flex: 1 1 calc(100% - 3rem); min-width: 0; border: 0; padding: 0.3rem 0; background: transparent; font-size: 1.15rem; font-weight: 700; color: #0b0d1a; box-shadow: none; }
	.answer input[type='text']::placeholder { color: rgba(11, 13, 26, 0.72); font-weight: 500; }
	.answer input[type='text']:focus { box-shadow: 0 2px 0 #0b0d1a; border-radius: 0; }
	.shape { display: flex; flex: none; color: #0b0d1a; }
	.check.small { flex: none; gap: 0.45rem; min-height: 2rem; margin: 0; padding: 0 0.65rem 0 0.45rem; border-radius: 0.5rem; background: #fff; color: var(--text); font-size: 0.85rem; font-weight: 700; white-space: nowrap; }
	.ans-img { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
	/* Opis obrazka: osobny, mały biały wiersz – czytelny na każdym kolorze odpowiedzi (nie dziedziczy dużego pola podpisu). */
	.answer .ans-img input.img-alt[type='text'] { flex: 1 1 100%; min-width: 0; margin: 0; padding: 0.4rem 0.6rem; border: 0; border-radius: 0.5rem; background: rgba(255, 255, 255, 0.92); color: #0b0d1a; font-size: 0.85rem; font-weight: 500; }
	.answer .ans-img input.img-alt[type='text']::placeholder { color: rgba(11, 13, 26, 0.6); }
	.answer .ans-img input.img-alt[type='text']:focus { box-shadow: 0 0 0 2px #0b0d1a; border-radius: 0.5rem; }
	.img-alt-hint { flex-basis: 100%; font-size: 0.78rem; font-weight: 600; color: #fff; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45); }
	.ans-img img { height: 64px; max-width: 120px; object-fit: contain; border-radius: 0.4rem; background: #fff; border: 2px solid var(--accent); }
	.ans-img :global(button.link), .file-link { position: relative; cursor: pointer; display: inline-flex; align-items: center; gap: 0.3rem; min-height: 2rem; padding: 0 0.65rem; border-radius: 0.5rem; background: #fff; color: var(--text); text-decoration: none; font-size: 0.85rem; font-weight: 600; margin: 0; }
	@media (hover: hover) { .ans-img :global(button.link:hover:not(:disabled)), .file-link:hover { background: var(--soft); } }
	.file-link:focus-within { box-shadow: 0 0 0 2px #0b0d1a; }
	.file-link input { position: absolute; width: 1px; height: 1px; opacity: 0; }
	/* Prawda/Fałsz: dwa kafelki jak w grze. Ciemny tekst (biały na różowym ma za mały kontrast). */
	.tf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem; margin-top: 0.5rem; }
	.tf-tile { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.4rem; min-height: 8rem; box-sizing: border-box; margin: 0; padding: 0.9rem; border: 3px solid var(--accent); border-radius: 0.9rem; color: #0b0d1a; text-align: center; cursor: pointer; transition: opacity 0.15s, filter 0.15s; }
	.tf-tile.correct { box-shadow: 5px 5px 0 var(--accent); }
	.tf-tile.dim { opacity: 0.6; filter: saturate(0.5); }
	.tf-tile:has(.tf-radio:focus-visible) { outline: 3px solid #0b0d1a; outline-offset: 3px; }
	.tf-radio { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
	.tf-tile:has(.tf-radio:disabled), .tf-radio:disabled { cursor: default; }
	.tf-face { display: flex; }
	.tf-label { font-family: var(--display); font-size: 1.4rem; font-weight: 700; }
	.tf-badge { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.2rem 0.65rem; border-radius: 999px; background: #fff; color: #0b0d1a; font-size: 0.85rem; font-weight: 700; }
	@media (max-width: 380px) {
		.tf { grid-template-columns: minmax(0, 1fr); }
		.tf-tile { min-height: 5.5rem; }
	}
	.props label.thumbs { display: flex; align-items: center; gap: 0.5rem; font-size: 0.87rem; font-weight: 600; }
	.props label.thumbs > input { margin-top: 0; flex: none; }
	.thumbs-ic { display: inline-flex; gap: 0.15rem; flex: none; }
	.row { display: flex; gap: 0.5rem; align-items: center; }
	.explanation { margin-top: 1rem; }
	.explanation textarea { resize: vertical; }
	.expl-meta { display: flex; justify-content: space-between; gap: 1rem; margin: 0.25rem 0 0; font-size: 0.85rem; }
	.expl-meta > span:last-child { white-space: nowrap; font-variant-numeric: tabular-nums; }

	/* Braki: bursztyn (--warn-*) przy edycji, czerwień (--danger) po nieudanej próbie startu. Zawsze znacznik + tekst. */
	.q-problems { display: flex; align-items: flex-start; gap: 0.6rem; margin: 0; font-size: 0.95rem; }
	.q-problems.error { border: 1px solid var(--danger); }
	.q-problems p, .q-problems ul { margin: 0; }
	.q-problems ul { padding-left: 1.2rem; margin-top: 0.2rem; }
	.mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 1.3rem; height: 1.3rem; }
	/* Tekst przy polu tylko dla czytnika ekranu (aria-describedby): ta sama lista jest już w boksie „Do uzupełnienia”
	   nad polami, a pole ma ramkę – widoczny duplikat tylko zaśmiecał edytor. */
	.field-msg { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; margin: 0; }
	.field-msg.bad { color: var(--danger); }
	.q input.need { border-color: var(--warn-line); box-shadow: 0 0 0 1px var(--warn-line); }
	.q input.need.bad { border-color: var(--danger); box-shadow: 0 0 0 1px var(--danger); }
	.q input.need:focus { box-shadow: 0 0 0 1px var(--warn-line), var(--focus); }
	.q input.need.bad:focus { box-shadow: 0 0 0 1px var(--danger), var(--focus); }
	.audio-field { border-radius: 0.75rem; }
	.audio-field.need { outline: 2px dashed var(--warn-line); outline-offset: 4px; }
	.audio-field.need.bad { outline-color: var(--danger); }
	.audio-field:focus-visible { box-shadow: var(--focus); }
	/* Biały przycisk „poprawna” (a nie kolorowy kafelek) dostaje obwódkę – widoczna na każdym kolorze odpowiedzi. */
	.check.small.need { box-shadow: 0 0 0 2px var(--warn-line); }
	.check.small.need.bad { box-shadow: 0 0 0 2px var(--danger); }

	.props-wrap { flex: 1 1 19rem; max-width: 100%; box-sizing: border-box; background: var(--surface); border-left: 1px solid var(--line); }
	.props { position: sticky; top: 4.1rem; margin: 0; border: 0; padding: 1.25rem; display: flex; flex-direction: column; gap: 1.1rem; min-width: 0; }
	.props label, .props .lbl { display: block; margin: 0; font-size: 0.87rem; font-weight: 600; }
	.props label > select, .props label > input { margin-top: 0.4rem; }
	.field { display: flex; flex-direction: column; gap: 0.4rem; }
	.time { display: flex; gap: 0.4rem; }
	.time input { width: 4.75rem; flex: none; }
	.seg { flex: 1; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 0.35rem; }
	.seg button { padding: 0 0.4rem; font-weight: 500; font-size: 0.9rem; }
	.seg button[aria-pressed='true'] { border: 2px solid var(--accent); background: var(--soft); font-weight: 700; }
	.image { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
	.image img { max-height: 120px; max-width: 100%; border-radius: 0.5rem; border: 1px solid var(--line); }
	.reveal-opt { flex-basis: 100%; display: flex; align-items: center; gap: 0.5rem 0.75rem; flex-wrap: wrap; }
	.reveal-opt p { flex-basis: 100%; margin: 0; }
	.reveal-opt .reveal-grid { flex-basis: 100%; }
	/* Przełącznik odsłaniania: pole i tekst w jednej linii (reguła „.props label { display: block }” zrzucała tekst niżej). */
	.props .reveal-opt label.check { display: flex; align-items: center; gap: 0.5rem; }
	.props .reveal-opt label.check > input { margin-top: 0; flex: none; }
	/* display: flex – inaczej reguła „.props label { display: block }” zdejmuje wyśrodkowanie tekstu w przycisku. */
	.props label.file { display: flex; position: relative; overflow: hidden; flex: 1; font-size: 0.93rem; border-style: dashed; border-color: #9ea3b5; }
	.file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
	.props label.file:focus-within { box-shadow: var(--focus); }
	.formats { flex-basis: 100%; margin-top: -0.35rem; font-size: 0.8rem; }
	.q-tools { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: auto; padding-top: 1rem; border-top: 1px solid var(--line); }
	.q-tools button { padding-inline: 0.7rem; }
	.q-tools .grow { flex: 1 1 5.5rem; }
	.empty { text-align: center; padding: 3rem; max-width: 40rem; margin: 0 auto; }

	@media (max-width: 1100px) {
		.props-wrap { border-left: 0; border-top: 1px solid var(--line); }
		.props { position: static; }
	}
	@media (max-width: 860px) {
		/* Pasek zostaje przyklejony także na telefonie: iOS 26 (aplikacja z ekranu głównego) barwi pasek statusu
		   przyklejonym nagłówkiem – bez niego pod paskiem statusu widać szare rozmycie. Przy okazji Zapisz / Uruchom grę zawsze pod ręką. */
		.bar { padding: 0.6rem 1rem; }
		.back span { display: none; }
		.back { border: 1px solid var(--line-strong); width: 44px; min-height: 44px; padding: 0; justify-content: center; }
		/* Telefon/tablet: rząd 1 – wróć, tytuł, ⋯; rząd 2 – Zapisz i Uruchom grę po połowie. */
		.bar { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; }
		.title-wrap { flex-basis: auto; }
		.more-narrow { display: block; }
		.bar-actions { grid-column: 1 / -1; margin-left: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.bar-actions.ro { grid-template-columns: minmax(0, 1fr); }
		.bar-actions .wide { display: none; }
		.bar-actions .status:not(.sr) { grid-column: 1 / -1; }
		.bar-actions .save, .bar-actions .start { width: 100%; min-height: 44px; justify-content: center; }
		.settings, .below > .notice { margin-inline: 1rem; }
		.qnav { display: flex; gap: 0.5rem; padding: 0.6rem 1rem; background: var(--surface); border-bottom: 1px solid var(--line); }
		.qnav button:not(.grow) { width: 44px; padding: 0; flex: none; }
		.qnav .qnav-add { font-size: 1.5rem; font-weight: 700; line-height: 1; }
		.add.add-mobile { display: flex; flex: 1 1 100%; margin: 0; padding: 1rem; border-top: 1px dashed var(--line-strong); background: var(--surface); }
		.list { display: none; flex: 1 1 100%; border-right: 0; border-bottom: 1px solid var(--line); }
		.list-in { position: static; max-height: none; }
		.list.open { display: block; }
		.editor { padding: 1rem; }
		.q { padding: 1rem; border-radius: 1rem; }
		.answer { min-height: 4rem; }
	}
</style>

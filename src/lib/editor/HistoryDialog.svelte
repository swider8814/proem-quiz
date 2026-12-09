<script lang="ts">
	/**
	 * Historia wersji quizu: lista zapisów (kto, kiedy, ile pytań, pierwsze pytania) i przywracanie.
	 * Przywrócenie robi rodzic (`onrestore`) – musi najpierw zapisać bieżące zmiany i zapytać o zgodę.
	 * Wygląd jak okno z pytaniem (ConfirmDialog), żeby wszystkie okna w aplikacji były spójne.
	 */
	import Icon from '#lib/Icon.svelte';
	import { panelDict } from '#lib/i18n/panel.js';

	export type Revision = {
		id: string; userName: string | null; restoredFrom: number | null; questionCount: number;
		createdAt: number; updatedAt: number; title: string; prompts: string[];
	};

	let { quizId, lang, onrestore }: { quizId: string; lang: string; onrestore: (r: Revision, when: string) => void } = $props();
	const t = $derived(panelDict(lang));
	const E = $derived(t.editor);

	let el: HTMLDialogElement | undefined = $state();
	let revisions = $state<Revision[] | null>(null);
	let failed = $state(false);

	export async function open() {
		revisions = null;
		failed = false;
		el?.showModal();
		try {
			const res = await fetch(`/panel/api/quizzes/${quizId}/revisions`);
			if (!res.ok) throw new Error();
			revisions = (await res.json()).revisions;
		} catch {
			failed = true;
		}
	}
	export function close() {
		el?.close();
	}

	const locale = $derived(lang === 'en' ? 'en-GB' : lang === 'uk' ? 'uk-UA' : 'pl-PL');
	const time = (ms: number) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(ms);
	/** „dziś 14:20”, „wczoraj 9:05” albo „3 lis 2026, 14:20”. */
	function when(ms: number) {
		const d = new Date(ms);
		const today = new Date();
		const dayDiff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
		const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
		if (dayDiff === 0 || dayDiff === 1) return `${rel.format(-dayDiff, 'day')} ${time(ms)}`;
		return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms);
	}
	function range(r: Revision) {
		return r.updatedAt - r.createdAt > 60_000 ? `${when(r.createdAt)}–${time(r.updatedAt)}` : when(r.updatedAt);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="hist" bind:this={el} aria-labelledby="hist-title" onclick={(e) => e.target === el && close()} onkeydown={(e) => e.stopPropagation()}>
	<div class="head">
		<h2 id="hist-title"><Icon name="history" weight={2} />{E.historyTitle}</h2>
		<button type="button" class="x" onclick={close} aria-label={E.close} title={E.close}><Icon name="close" /></button>
	</div>
	<p class="hint">{E.historyHint}</p>
	<div class="body">
		{#if failed}
			<p class="err" role="alert">{E.historyFailed}</p>
		{:else if !revisions}
			<p class="muted">{E.historyLoading}</p>
		{:else if !revisions.length}
			<p class="muted">{E.historyEmpty}</p>
		{:else}
			<ol>
				{#each revisions as r, i (r.id)}
					<li class:current={i === 0}>
						<div class="meta">
							<strong>{range(r)}</strong>
							{#if i === 0}<span class="tag now">{E.historyCurrent}</span>{/if}
							<span class="who">{r.userName ?? E.historyBaseline}</span>
							<span class="muted">· {t.list.questions(r.questionCount)}</span>
							{#if r.restoredFrom}<span class="tag">{E.historyRestoredFrom(when(r.restoredFrom))}</span>{/if}
						</div>
						<p class="prompts">
							<span class="ttl">{r.title}</span>{#if r.prompts.length}: {r.prompts.slice(0, 3).map((p, n) => `${n + 1}. ${p || E.noPrompt}`).join(' · ')}{r.prompts.length > 3 ? ' …' : ''}{/if}
						</p>
						{#if i > 0}
							<button type="button" class="restore" onclick={() => onrestore(r, range(r))}><Icon name="history" weight={2} />{E.historyRestore}</button>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</dialog>

<style>
	.hist {
		box-sizing: border-box; width: min(40rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); padding: 0;
		border: 1px solid #d5d8e2; border-radius: 1rem; background: #fff; color: #1b1f3b;
		box-shadow: 0 24px 60px rgba(27, 31, 59, 0.25); font-size: 15px; line-height: 1.45;
	}
	.hist[open] { display: flex; flex-direction: column; animation: hist-in 160ms cubic-bezier(0.22, 1, 0.36, 1); }
	.hist::backdrop { background: rgba(27, 31, 59, 0.45); }
	@keyframes hist-in { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
	@media (prefers-reduced-motion: reduce) { .hist[open] { animation: none; } }
	.head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 1.1rem 1.4rem 0.3rem; }
	h2 { display: flex; align-items: center; gap: 0.5rem; margin: 0; font-size: 1.2rem; }
	.x { width: 2.5rem; min-height: 2.5rem; padding: 0; flex: none; background: #fff; color: #1b1f3b; border: 1px solid #d5d8e2; }
	.hint { margin: 0; padding: 0 1.4rem 0.8rem; color: #5b6072; font-size: 0.87rem; border-bottom: 1px solid #e3e5ec; }
	.body { overflow: auto; padding: 0.6rem 1.4rem 1.2rem; overscroll-behavior: contain; }
	ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
	li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.2rem 0.8rem; align-items: center; padding: 0.75rem 0; border-bottom: 1px solid #e3e5ec; }
	li:last-child { border-bottom: 0; }
	.meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 0.5rem; }
	.who { font-weight: 600; }
	.muted { color: #5b6072; }
	.tag { font-size: 0.75rem; font-weight: 700; padding: 0.05rem 0.45rem; border-radius: 999px; background: #eef0f6; color: #5b6072; }
	.tag.now { background: #effaf3; color: #1f6b3a; }
	.prompts { grid-column: 1; margin: 0; color: #5b6072; font-size: 0.87rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.ttl { color: #1b1f3b; font-weight: 600; }
	.restore { grid-column: 2; grid-row: 1 / span 2; background: #fff; color: #1b1f3b; border: 1px solid #d5d8e2; }
	@media (hover: hover) { .restore:hover:not(:disabled) { background: #f4f5f8; filter: none; } }
	.err { color: #a3102a; }
	@media (max-width: 560px) {
		li { grid-template-columns: minmax(0, 1fr); }
		.restore { grid-column: 1; grid-row: auto; justify-self: start; margin-top: 0.3rem; }
	}
	@media (max-width: 720px), (pointer: coarse) { .x, .restore { min-height: 44px; } .x { width: 44px; } }
</style>

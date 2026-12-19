<script lang="ts">
	import { panelDict } from '#lib/i18n/panel.js';
	import Icon from '#lib/Icon.svelte';
	let { data } = $props();
	const t = $derived(panelDict(data.lang));
	const S = $derived(t.summary);
	const s = $derived(data.summary);

	// Dzień 'RRRR-MM-DD' jako data UTC – formatowanie bez przesunięć strefy (dzień już jest liczony w Polsce).
	const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);
	const fmtDay = (day: string) => new Intl.DateTimeFormat(S.dateLocale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(dayDate(day));
	const fmtListDate = (ms: number) =>
		new Intl.DateTimeFormat(S.dateLocale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' }).format(ms);
	const fmtNum = (n: number) => n.toLocaleString(S.dateLocale);
	const fmtPct = (n: number | null) => (n == null ? '–' : `${n.toLocaleString(S.dateLocale, { maximumFractionDigits: 1 })}%`);
	const fmtSec = (ms: number | null) => (ms == null ? '–' : S.seconds((ms / 1000).toLocaleString(S.dateLocale, { maximumFractionDigits: 1 })));
	const monthName = (y: number, m: number) => new Intl.DateTimeFormat(S.dateLocale, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(y, m, 15));

	// Miesiące, w których były gry – każdy jako siatka Pn–Nd (puste komórki przed pierwszym dniem miesiąca).
	const months = $derived.by(() => {
		const ms = [...new Set(Object.keys(s.calendar).map((d) => d.slice(0, 7)))].sort();
		return ms.map((ym) => {
			const [y, m] = ym.split('-').map(Number);
			const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
			const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
			const days = Array.from({ length: count }, (_, i) => {
				const day = `${ym}-${String(i + 1).padStart(2, '0')}`;
				return { day, n: i + 1, stat: s.calendar[day] ?? null, off: !!s.statsStart && day < s.statsStart, future: day > s.today };
			});
			return { key: ym, name: monthName(y, m - 1), pads: Array.from({ length: lead }, (_, i) => i), days };
		});
	});
	const level = (players: number) => (players > 60 ? 'high' : players > 30 ? 'mid' : 'low');
</script>

<svelte:head><title>{S.title} · Proem Quiz</title></svelte:head>

<header class="head">
	<h1>{S.title}</h1>
	<nav class="chips" aria-label={S.yearNav}>
		{#each data.years as y}
			<a class="chip" class:on={y === s.year} href="/panel/summary?year={y}" aria-current={y === s.year ? 'page' : undefined}>{y}</a>
		{/each}
	</nav>
</header>
<p class="intro">{S.intro}</p>

{#if s.games === 0}
	<p class="empty">{S.empty(s.year)}</p>
	<!-- Quizy i autorzy liczą się niezależnie od gier – pokazujemy je także w roku bez gier. -->
	{#if s.quizzesCreated || s.activeAuthors}
		<section class="card solo" aria-labelledby="sum-facts">
			<h2 id="sum-facts">{S.facts}</h2>
			<dl class="facts">
				<div><dt>{S.quizzesCreated}</dt><dd><strong>{fmtNum(s.quizzesCreated)}</strong></dd></div>
				<div><dt>{S.activeAuthors}</dt><dd><strong>{fmtNum(s.activeAuthors)}</strong></dd></div>
			</dl>
		</section>
	{/if}
{:else}
	<div class="grid">
		<!-- Liczby przed kalendarzem w DOM: na telefonie (jedna kolumna) są na górze, a kolejność czytania zgadza się z ekranem. -->
		<aside class="side">
			<div class="hero">
				<strong>{fmtNum(s.players)}</strong>
				<span>{S.players(s.players)}</span>
				<p>{S.gamesDays(s.games, s.days)}</p>
				<a class="watch" href="/panel/summary/{s.year}/stories"><Icon name="play" size="1em" weight={2} />{S.stories.watch}</a>
			</div>

			<section class="card" aria-labelledby="sum-facts">
				<h2 id="sum-facts">{S.facts}</h2>
				<dl class="facts">
					{#if s.record}
						<div><dt>{S.record}</dt><dd><strong>{fmtNum(s.record.players)} {S.players(s.record.players)}</strong><span>{s.record.title}, {fmtDay(s.record.day)}</span></dd></div>
					{/if}
					{#if s.bestDay}
						<div><dt>{S.bestDay}</dt><dd><strong>{fmtDay(s.bestDay.day)}</strong><span>{S.topMeta(s.bestDay.games, s.bestDay.players)}</span></dd></div>
					{/if}
					<div><dt>{S.quizzesCreated}</dt><dd><strong>{fmtNum(s.quizzesCreated)}</strong></dd></div>
					<div><dt>{S.activeAuthors}</dt><dd><strong>{fmtNum(s.activeAuthors)}</strong></dd></div>
					<div><dt>{S.audio}</dt><dd><strong>{fmtPct(s.audioPct)}</strong></dd></div>
					<div><dt>{S.correct}</dt><dd><strong>{fmtPct(s.correctPct)}</strong></dd></div>
					<div><dt>{S.avgTime}</dt><dd><strong>{fmtSec(s.avgAnswerMs)}</strong></dd></div>
				</dl>
			</section>

			{#if s.top.length}
				<section class="card" aria-labelledby="sum-top">
					<h2 id="sum-top">{S.top}</h2>
					<ol class="top">
						{#each s.top as q, i}
							<li>
								<span class="rank" aria-hidden="true">{i + 1}</span>
								<span class="tq"><strong>{q.title}</strong><span>{S.topMeta(q.games, q.players)} · {q.author ?? S.noAuthor}</span></span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}
		</aside>

		<div class="main">
			<section class="card" aria-labelledby="sum-cal">
				<h2 id="sum-cal">{S.calendar}</h2>
				<div class="months">
					{#each months as m (m.key)}
						<div class="month">
							<h3>{m.name}</h3>
							<ol class="cal">
								{#each S.weekdays as w}<li class="wd" aria-hidden="true">{w}</li>{/each}
								{#each m.pads as p (p)}<li class="pad" aria-hidden="true"></li>{/each}
								{#each m.days as d (d.day)}
									{#if d.stat}
										<li class="day {level(d.stat.players)}" title={S.dayLabel(fmtDay(d.day), d.stat.players, d.stat.games)}>
											<span class="vh">{S.dayLabel(fmtDay(d.day), d.stat.players, d.stat.games)}</span>
											<span class="dn" aria-hidden="true">{d.n}</span>
											<strong aria-hidden="true">{fmtNum(d.stat.players)}</strong>
											<span class="dg" aria-hidden="true">{S.dayGames(d.stat.games)}</span>
										</li>
									{:else}
										<li class="day" class:off={d.off || d.future} aria-hidden="true"><span class="dn">{d.n}</span></li>
									{/if}
								{/each}
							</ol>
						</div>
					{/each}
				</div>
				<ul class="legend">
					<li><i class="low"></i>{S.legendLow}</li>
					<li><i class="mid"></i>{S.legendMid}</li>
					<li><i class="high"></i>{S.legendHigh}</li>
					<li><i class="off"></i>{S.legendOff}</li>
				</ul>
			</section>

			<section class="card" aria-labelledby="sum-all">
				<h2 id="sum-all">{S.allGames}</h2>
				<table class="games">
					<thead><tr><th scope="col">{S.colDate}</th><th scope="col">{S.colQuiz}</th><th scope="col" class="num">{S.colPlayers}</th></tr></thead>
					<tbody>
						{#each s.list as g (g.id)}
							<tr><td class="when">{fmtListDate(g.startedAt)}</td><td class="title">{g.title}</td><td class="num">{fmtNum(g.players)}</td></tr>
						{/each}
					</tbody>
				</table>
			</section>
		</div>
	</div>
{/if}

<section class="card authors" aria-labelledby="sum-authors">
	<h2 id="sum-authors">{S.stories.authors}</h2>
	<p class="muted-note">{S.stories.authorsIntro}</p>
	<ul class="people">
		<li><a href="/panel/summary/{s.year}/me"><Icon name="play" size="0.9em" weight={2} />{S.stories.mine}</a></li>
		{#each data.authors as a (a.id)}
			<li><a href="/panel/summary/{s.year}/user/{encodeURIComponent(a.id)}">{a.name}</a></li>
		{/each}
	</ul>
</section>

<style>
	.authors { margin-top: 1.25rem; }
	.muted-note { margin: -0.5rem 0 0.75rem; color: var(--muted); font-size: 0.9rem; }
	.people { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.5rem; }
	.people a { display: inline-flex; align-items: center; gap: 0.4rem; min-height: 2.25rem; padding: 0 0.9rem; border-radius: 999px; border: 1px solid var(--line-strong); color: var(--text); text-decoration: none; font-size: 0.93rem; overflow-wrap: anywhere; }
	@media (hover: hover) { .people a:hover { background: var(--soft); } }
	@media (pointer: coarse) { .people a { min-height: 44px; } }
	.head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; }
	.head h1 { margin: 0; }
	.chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
	.chip { display: inline-flex; align-items: center; min-height: 2.25rem; padding: 0 0.9rem; border-radius: 999px; background: var(--surface); color: var(--text); font-size: 0.93rem; font-weight: 500; border: 1px solid var(--line-strong); text-decoration: none; font-variant-numeric: tabular-nums; }
	@media (hover: hover) { .chip:not(.on):hover { background: var(--soft); } }
	.chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
	@media (pointer: coarse) { .chip { min-height: 44px; } }
	.intro { color: var(--muted); margin: 0.5rem 0 1.25rem; }
	.empty { padding: 1.5rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); color: var(--muted); }
	.solo { max-width: 20rem; margin-top: 1.25rem; }

	/* W DOM liczby (.side) są przed kalendarzem; na szerokim ekranie stoją w prawej kolumnie. */
	.grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem); grid-template-areas: 'main side'; gap: 1.25rem; align-items: start; }
	.main { grid-area: main; }
	.side { grid-area: side; }
	.main, .side { display: flex; flex-direction: column; gap: 1.25rem; min-width: 0; }
	@media (max-width: 1100px) { .grid { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'side' 'main'; } }
	.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 1.25rem; min-width: 0; }
	.card h2 { margin: 0 0 1rem; font-size: 1.1rem; }

	.months { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)); gap: 1.25rem; }
	.month h3 { margin: 0 0 0.5rem; font-size: 0.95rem; text-transform: capitalize; }
	.cal { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
	.wd { text-align: center; font-size: 0.72rem; color: var(--muted); padding-bottom: 0.15rem; }
	.day { position: relative; aspect-ratio: 1; min-width: 0; border-radius: 0.35rem; background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; font-variant-numeric: tabular-nums; }
	.dn { position: absolute; top: 2px; left: 4px; font-size: 0.62rem; color: var(--muted); }
	.day strong { font-size: 1rem; line-height: 1; margin-top: 0.35rem; }
	.dg { font-size: 0.55rem; line-height: 1.1; margin-top: 1px; white-space: nowrap; }
	.day.low, .legend .low { background: #fff1c2; }
	.day.mid, .legend .mid { background: var(--gold); }
	.day.high, .legend .high { background: var(--accent); color: #fff; }
	.day.high .dn { color: rgb(255 255 255 / 0.75); }
	.day.mid .dn, .day.low .dn { color: #6b4300; }
	.day.off, .legend .off { background: repeating-linear-gradient(135deg, var(--line) 0 3px, var(--soft) 3px 6px); }
	.day.off .dn { opacity: 0.6; }
	.legend { list-style: none; margin: 1rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; font-size: 0.85rem; color: var(--muted); }
	.legend li { display: inline-flex; align-items: center; gap: 0.4rem; }
	.legend i { width: 0.9rem; height: 0.9rem; border-radius: 0.2rem; border: 1px solid var(--line-strong); }
	/* Wąski telefon: liczba gier w komórce się nie mieści – zostaje w opisie dnia (dla czytnika i po najechaniu). */
	@media (max-width: 420px) { .dg { display: none; } .day strong { font-size: 0.9rem; } }

	.games { width: 100%; border-collapse: collapse; font-size: 0.93rem; table-layout: fixed; }
	.games th { text-align: left; font-size: 0.8rem; color: var(--muted); font-weight: 600; padding: 0 0.5rem 0.4rem 0; }
	.games td { padding: 0.45rem 0.5rem 0.45rem 0; border-top: 1px solid var(--line); vertical-align: top; }
	.games .when { width: 9.5rem; white-space: nowrap; color: var(--muted); font-variant-numeric: tabular-nums; }
	.games th.num { width: 4.5rem; }
	.games .num { text-align: right; padding-right: 0; font-variant-numeric: tabular-nums; }
	.games .title { overflow-wrap: anywhere; }
	@media (max-width: 560px) { .games .when { width: 6.5rem; white-space: normal; } }

	.hero { background: var(--accent); color: #fff; border-radius: var(--radius); padding: 1.5rem 1.25rem; }
	.hero strong { display: block; font-family: var(--display); font-size: 3rem; line-height: 1; font-variant-numeric: tabular-nums; }
	.hero span { font-size: 1.05rem; }
	.hero p { margin: 0.75rem 0 0; color: rgb(255 255 255 / 0.8); }
	.watch { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; margin-top: 1rem; padding: 0 1.1rem; border-radius: 999px; background: var(--gold); color: var(--accent); font-weight: 700; text-decoration: none; }
	@media (hover: hover) { .watch:hover { filter: brightness(1.05); } }
	.watch:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
	.facts { margin: 0; display: flex; flex-direction: column; }
	.facts div { padding: 0.6rem 0; border-top: 1px solid var(--line); }
	.facts div:first-child { border-top: 0; padding-top: 0; }
	.facts dt { font-size: 0.82rem; color: var(--muted); }
	.facts dd { margin: 0.1rem 0 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
	.facts dd strong { font-variant-numeric: tabular-nums; }
	.facts dd span { font-size: 0.87rem; color: var(--muted); }
	ol.top { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.75rem; }
	ol.top li { display: flex; gap: 0.75rem; align-items: flex-start; }
	.rank { flex: none; width: 1.75rem; height: 1.75rem; border-radius: 50%; background: var(--soft); display: inline-flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.85rem; }
	.tq { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
	.tq span { font-size: 0.85rem; color: var(--muted); }

	.vh { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>

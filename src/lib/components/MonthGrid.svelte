<script lang="ts">
import {
	actorDayHref,
	monthKey,
	previewPosition,
	weekLabel,
} from "#lib/calendar.ts";
import Flyer from "#lib/components/Flyer.svelte";
import Picture from "#lib/components/Picture.svelte";
import { dayKey, eventDays, formatTime, formatWhen } from "#lib/date.ts";
import { flyerStyle } from "#lib/flyer.ts";
import { collapseByActor } from "#lib/group.ts";
import type { EventSummary } from "#lib/types.ts";
import { page } from "$app/state";

let {
	year,
	month,
	grid,
	events,
	compact = false,
	week = false,
	anchorDays,
	anchorHref = "",
	titled = false,
	vacant,
	vacantHref = "",
}: {
	year: number;
	month: number;
	grid: string[][];
	events: EventSummary[];
	compact?: boolean;
	// 週の表示（/calendar の既定）。grid は 1 週だけで、その日の会を省かずに全部並べる。year・month は月の表示へ切り替えるときの行き先
	week?: boolean;
	// 同じページの一覧（DayList）に出ている日。狭い画面では、その日の升を押すと一覧のその日へ飛ぶ
	anchorDays?: Set<string>;
	// 一覧が別のタブにあるとき、そのタブへの行き先（ハコのページの "?tab=timeline"）
	anchorHref?: string;
	// 見出しと前後の移動を、ページの側が升目の上に出している（ハコのページ）。いつの升かは見出しで分かる
	titled?: boolean;
	// ハコの空いている日（src/lib/vacancy.ts）と、押したときの行き先（店の窓口）
	vacant?: Set<string>;
	vacantHref?: string;
} = $props();

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const MAX_VISIBLE = $derived(week ? Infinity : compact ? 2 : 3);

const byDay = $derived.by(() => {
	const map = new Map<string, EventSummary[]>();
	// 複数日にまたがる会は、かかる日の升のそれぞれに出す
	for (const e of events)
		for (const k of eventDays(e)) map.set(k, [...(map.get(k) ?? []), e]);
	return map;
});
const thisMonth = $derived(monthKey(year, month));
// 留めているテープに書く、いつの升か（週は「12/20〜26」、月は「12月」。今年でなければ年も）。
// 見出しをページの側が出しているとき（titled）は書かない（同じことを 2 度言わない）
const tapeLabel = $derived.by(() => {
	if (titled) return undefined;
	const thisYear = Number(dayKey(new Date()).slice(0, 4));
	if (!week) return `${year === thisYear ? "" : `${year}年`}${month}月`;
	const [y1, m1, d1] = grid[0][0].split("-").map(Number);
	const [, m2, d2] = grid[0][6].split("-").map(Number);
	return `${y1 === thisYear ? "" : `${y1}/`}${m1}/${d1}〜${m2 === m1 ? "" : `${m2}/`}${d2}`;
});
const today = $derived(dayKey(new Date()));
// 今日のある升目では、過ぎた日を一段沈めて、今日から先に目が行くようにする（過ぎた週や月を開いたときは、全部が沈むので沈めない）
const hasToday = $derived(grid.some((row) => row.includes(today)));

// マウスを載せた会のプレビュー（壁と同じビラ）。タッチの端末では出さず、押せば会のページへ
let preview = $state<{ event: EventSummary; anchor: DOMRect } | null>(null);
let popup = $state<HTMLElement>();
let timer: ReturnType<typeof setTimeout> | undefined;
function showPreview(e: PointerEvent, event: EventSummary) {
	if (e.pointerType !== "mouse") return;
	const anchor = (e.currentTarget as HTMLElement).getBoundingClientRect();
	clearTimeout(timer);
	// 升の上を通り過ぎただけでは出さない。もう出ていれば、すぐ差し替える
	timer = setTimeout(() => (preview = { event, anchor }), preview ? 0 : 250);
}
function hidePreview() {
	clearTimeout(timer);
	preview = null;
}
// 出してから大きさを測り、画面に収まる位置に置く（升の箱は overflow-hidden なので、画面に対して置く）
$effect(() => {
	if (!preview || !popup) return;
	const { left, top } = previewPosition(
		preview.anchor,
		{ width: popup.offsetWidth, height: popup.offsetHeight },
		{ width: window.innerWidth, height: window.innerHeight },
	);
	popup.style.left = `${left}px`;
	popup.style.top = `${top}px`;
});
</script>

<svelte:window onscroll={hidePreview} onresize={hidePreview} />

{#if !titled}
	<!-- みんなのカレンダー（/calendar）は見出しを出さず、週・月の切り替えと前後の移動はページの側が見せ方の切り替えと同じ行に置く。
	     いつの升かは、最初の升と毎月 1 日の「12/1」で分かる。見出しは読み上げにだけ残す -->
	<h2 class="sr-only">{week ? weekLabel(grid[0]) : `${year}年${month}月`}</h2>
{/if}

<!-- 名刺のカードと同じ、黒い段ボールの板（中芯の筋）。上辺をガムテープでアスファルトに留め、テープにいつの升かを書く -->
<div class="cal-board" data-tape={tapeLabel}>
<div class="cal-sheet overflow-hidden rounded-lg border border-line bg-surface/50 backdrop-blur-[15px]">
	<div class="grid grid-cols-7 border-b border-line pt-1.5 text-center">
		{#each WEEKDAYS as w, i (w)}
			<div class="label py-2 {i === 0 ? 'text-accent-ink' : ''}">{w}</div>
		{/each}
	</div>
	{#each grid as row (row[0])}
		<div class="grid grid-cols-7 border-b border-line last:border-b-0">
			{#each row as day, i (day)}
				<!-- 月の升に出るのは 2〜3 件。何日も続く会の 2 日目から先（週の頭を除く）は後ろへ回し、その日に始まる会を先に見せる -->
				{@const dayEvents = byDay.get(day) ?? []}
				{@const late = (e: EventSummary) => !week && i !== 0 && dayKey(e.startsAt) !== day}
				{@const items = collapseByActor([...dayEvents.filter((e) => !late(e)), ...dayEvents.filter(late)], 3)}
				{@const inMonth = week || day.startsWith(thisMonth)}
				{@const count = byDay.get(day)?.length ?? 0}
				<div
					class="relative min-h-[3.5rem] border-r border-line p-1 last:border-r-0 sm:p-1.5 {week ? (compact ? 'sm:min-h-[12rem]' : 'sm:min-h-[22rem]') : compact ? 'sm:min-h-[5.5rem]' : 'sm:min-h-[7rem]'} {inMonth ? (hasToday && day < today ? 'opacity-55' : '') : 'opacity-40'}"
				>
					<p class="mb-1 text-xs {i === 0 ? 'text-accent-ink' : 'text-muted'}">
						<span
							class="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums {day === today ? 'tape rounded-none px-1.5 font-bold' : ''}"
							>{!titled && (day.endsWith('-01') || day === grid[0][0]) ? `${Number(day.slice(5, 7))}/` : ''}{Number(day.slice(-2))}</span
						>
					</p>
					<!-- 狭い画面の升には題が 2〜3 文字しか入らないので、件数だけを出す。押すと下の一覧のその日へ -->
					{#if count === 0 && inMonth && vacant?.has(day)}
						<a href={vacantHref} class="vacant" rel="noopener" aria-label="{Number(day.slice(5, 7))}月{Number(day.slice(-2))}日は空いています。ここで開けたい人は声をかけてください">空き</a>
					{/if}
					{#if count > 0}
						{#if inMonth && anchorDays?.has(day)}
							<a href="{anchorHref}#d-{day}" class="day-tap" aria-label="{Number(day.slice(5, 7))}月{Number(day.slice(-2))}日の間 {count} 件"><span>{count}</span></a>
						{:else}
							<span class="day-tap"><span>{count}</span><span class="sr-only">件</span></span>
						{/if}
					{/if}
					<div class="hidden sm:block">
					{#each items.slice(0, MAX_VISIBLE) as item, j (item.kind === 'event' ? item.event.id : `g-${item.actor.handle}-${j}`)}
						{#if item.kind === 'event'}
							{@const event = item.event}
							<!-- 何日も続く会の 2 日目から先は、薄い字の 1 行に縮める（同じ題が毎日の升の頭を埋めないように）。
							     週の頭の升では、前の週から続く会も題が読めるよう、そのまま出す -->
							{@const cont = i !== 0 && dayKey(event.startsAt) !== day}
							<a
								href="/e/{event.id}"
								title={cont ? event.title : undefined}
								class="block rounded-[3px] px-1 py-0.5 text-2xs leading-tight hover:bg-accent-soft sm:text-xs {cont ? 'truncate text-dim' : 'text-text'} {week && !cont ? 'week-item mb-1.5' : cont && week ? 'mb-1.5' : 'mb-0.5 truncate'}"
								onpointerenter={(e) => showPreview(e, event)}
								onpointerleave={hidePreview}
								onclick={hidePreview}
							>
								{#if !item.event.allDay && dayKey(item.event.startsAt) === day}<span class="hidden tabular-nums text-muted {week ? 'sm:block' : 'sm:inline'}">{formatTime(item.event.startsAt)}</span>{/if}
								{item.event.title}
							</a>
						{:else}
							<a
								href={actorDayHref(item.actor.handle, day)}
								class="block rounded-[3px] px-1 py-0.5 text-2xs leading-tight font-semibold text-accent-ink hover:bg-accent-soft sm:text-xs {week ? 'week-item mb-1.5' : 'mb-0.5 truncate'}"
								title="{item.actor.name} の間 {item.events.length} 件"
							>
								{item.events.length}件 {item.actor.name}
							</a>
						{/if}
					{/each}
					{#if items.length > MAX_VISIBLE}
						<p class="px-1 text-2xs text-muted">+{items.length - MAX_VISIBLE}</p>
					{/if}
					</div>
				</div>
			{/each}
		</div>
	{/each}
</div>
</div>

<!-- ビラに題・日時・場所・主催が刷ってあるので、それだけを見せる。上げた画像は読めるとは限らないので、題と日時・場所を添える -->
{#if preview}
	{@const e = preview.event}
	{@const place = e.space?.name ?? e.locationName}
	<div bind:this={popup} class="cal-preview" style="left: -9999px; top: 0" aria-hidden="true">
		<div class="flyer-pin" style="--tilt: {flyerStyle(e.id).tilt / 2}deg">
			{#if e.flyerUrl}
				<Picture src={e.flyerUrl} alt="" sizes="15rem" />
			{:else}
				<Flyer id={e.id} title={e.title} startsAt={e.startsAt} endsAt={e.endsAt} allDay={e.allDay} {place} host={e.hosts[0]?.name ?? null} look={e.flyerLook} url="{page.url.origin}/e/{e.id}" />
			{/if}
		</div>
		{#if e.flyerUrl}
			<p class="mt-4 font-bold leading-snug">{e.title}</p>
			<p class="mt-1 text-xs text-muted">{formatWhen(e)}{#if place} · {place}{/if}</p>
		{/if}
	</div>
{/if}

<style>
	.cal-board {
		position: relative;
		/* はみ出すテープのぶん、上の操作の行から離す */
		margin-top: 1.1rem;
	}
	/* 中芯の波の筋: 山の明るみと、谷の影（layout.css の .profile-card と同じ） */
	.cal-sheet {
		background-image: repeating-linear-gradient(
			90deg,
			transparent 0 6px,
			rgb(255 255 255 / 0.035) 6px 8px,
			transparent 8px 9px,
			rgb(0 0 0 / 0.16) 9px 11px
		);
	}
	/* 空いている日。会の札と違って、点線の枠だけ（まだ何も貼られていない） */
	.vacant {
		display: block;
		border: 1px dashed var(--color-accent-border);
		border-radius: 3px;
		padding: 0.1rem 0.25rem;
		text-align: center;
		font-size: var(--text-2xs);
		line-height: 1.3;
		color: var(--color-accent-ink);
	}
	.vacant:hover {
		background: var(--color-accent-soft);
	}
	.cal-preview {
		position: fixed;
		z-index: 40;
		width: 15rem;
		padding: 1.25rem 1rem 1rem;
		background: var(--color-surface);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-md);
		/* 見せるだけ。下の升の操作を妨げない */
		pointer-events: none;
	}
	/* 週の升は縦に長いので、題を切らずに折る（時刻を入れて 4 行まで） */
	.week-item {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		overflow-wrap: anywhere;
	}
	/* 升いっぱいを押せる面にして、件数は下に小さなテープの切れ端で出す */
	.day-tap {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding-bottom: 0.4rem;
	}
	.day-tap > span:first-child {
		min-width: 1.5rem;
		padding: 0.05rem 0.3rem;
		border-radius: 2px;
		background: var(--color-accent-soft);
		color: var(--color-accent-ink);
		font-size: var(--text-2xs);
		font-weight: 700;
		line-height: 1.4;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	a.day-tap:active {
		background: var(--color-accent-soft);
	}
	@media (min-width: 40rem) {
		.day-tap {
			display: none;
		}
	}
</style>

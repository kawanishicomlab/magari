<script lang="ts">
import { onDestroy, tick, untrack } from "svelte";
import {
	areaFilter,
	emptyTitle,
	inArea,
	inQuery,
	inWish,
} from "#lib/area-filter.svelte.ts";
import DayList from "#lib/components/DayList.svelte";
import Empty from "#lib/components/Empty.svelte";
import EventRow from "#lib/components/EventRow.svelte";
import EventViews from "#lib/components/EventViews.svelte";
import { dayKey, weekBack } from "#lib/date.ts";
import { nearView } from "#lib/near-view.ts";
import { eventText } from "#lib/search.ts";
import { keepTabState, tabKey, takeTabState } from "#lib/tab-scroll.ts";
import { tagHref } from "#lib/tags.ts";
import { type EventSummary, pastBefore } from "#lib/types.ts";
import type { PageProps, Snapshot } from "./$types";

let { data }: PageProps = $props();
const area = $derived(areaFilter.value);
// 絞っている間は、先を読み込んでいる途中でも「無い」と伝える（絞り込みのせいだと分かるように）
const filtered = $derived(area.length > 0 || !!areaFilter.query.trim());
// 始まった会は「これから」から外れるので、いま開いているものを日付の並びの先頭に置く
const openEvents = $derived(inWish(inQuery(inArea(data.open), eventText)));

const openNow = $derived(new Set(data.open.map((e) => e.id)));

type Paging = "idle" | "end" | "error";
const WEEK_MS = 7 * 86_400_000;
// 取り直しや復元で範囲がずれても、同じ会を 2 度並べない
const uniq = (list: EventSummary[]) => [
	...new Map(list.map((e) => [e.id, e])).values(),
];
const getEvents = async (from: Date, to: Date) => {
	const res = await fetch(
		`/api/events?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`,
	).catch(() => null);
	return res?.ok ? ((await res.json()) as EventSummary[]) : null;
};

// これからの間。下の端に近づくたびに、次の 7 日ぶんを足す
let more = $state<EventSummary[]>([]);
let moreWeeks = $state(0);
// タグで絞ったときは、この先をまとめて取ってあるので足さない（+page.ts）
let moreState = $state<Paging>(untrack(() => data.group) ? "end" : "idle");
const comingEvents = $derived(
	inWish(inQuery(inArea(uniq([...data.events, ...more])), eventText)),
);
async function loadMore() {
	const from = new Date(new Date(data.to).getTime() + moreWeeks * WEEK_MS);
	const got = await getEvents(from, new Date(from.getTime() + WEEK_MS));
	if (!got) {
		moreState = "error";
		return;
	}
	more = [...more, ...got];
	moreWeeks += 1;
	// 7 日ぶん何も無ければそこで止めて、その先はカレンダーに任せる
	moreState = got.length ? "idle" : "end";
}

// これまでの間。最初だけ押してもらい、あとは上の端に近づくたびに 7 日ぶんずつさかのぼって足す
// （最初から自動にすると、開いた途端に上へ足されてしまう）
let past = $state<EventSummary[]>([]);
let weeks = $state(0);
let pastState = $state<Paging>("idle");
// 「これから」の見出し。これまでの間は、この上に足していく
let head: HTMLElement;
const pastEvents = $derived.by(() => {
	// いま開いている会は下の「今開いている」に出ているので、こちらには重ねない
	return inWish(
		inQuery(inArea(uniq(past).filter((e) => !openNow.has(e.id))), eventText),
	);
});
async function loadPast() {
	const now = new Date();
	const { from, to } = weekBack(weeks, now);
	const all = await getEvents(from, to);
	if (!all) {
		pastState = "error";
		return;
	}
	// 最初の回は次の正時まで取っているので、まだ始まっていない会（下に出ている）を落とす
	const got = all.filter((e) => new Date(e.startsAt) < now);
	const top = head.getBoundingClientRect().top;
	past = [...got, ...past];
	weeks += 1;
	// 7 日ぶん何も無ければ、記録の始まりまで来たものとする
	pastState = got.length ? "idle" : "end";
	// 足したぶんだけ送って、見ていた所を動かさない。新しいほう（きのう）がすぐ上に来て、上へ送るほど昔になる
	await tick();
	scrollBy(0, head.getBoundingClientRect().top - top);
}

// タグを替えたら、足したぶんは前のタグのものなので捨てる（同じページのまま中身だけ替わる）
let shownGroup = untrack(() => data.group);
$effect.pre(() => {
	if (data.group === shownGroup) return;
	shownGroup = data.group;
	more = [];
	moreWeeks = 0;
	moreState = data.group ? "end" : "idle";
	past = [];
	weeks = 0;
	pastState = "idle";
});

// 会を開いて戻ってきたとき、足したぶんを元に戻す（送っていた位置にそのまま帰れる）
export const snapshot: Snapshot = {
	capture: () => ({ more, moreWeeks, moreState, past, weeks, pastState }),
	restore: (v) => {
		({ more, moreWeeks, moreState, past, weeks, pastState } = v);
	},
};
// フライヤーやカレンダーへ替えて戻ってきたときも、同じように戻す（tab-scroll.ts。送っていた位置は +layout.svelte が戻す）
const kept = takeTabState<ReturnType<typeof snapshot.capture>>(
	tabKey("/events", shownGroup),
);
if (kept) snapshot.restore(kept);
onDestroy(() =>
	keepTabState(tabKey("/events", shownGroup), snapshot.capture()),
);
</script>

<svelte:head>
	<title>これからの間 | イベントカレンダー◱</title>
	<meta name="description" content="これから 7 日のあいだに開く間。間借り店舗・日替わり店長・ライブ・自助会・オフ会を一箇所で。" />
</svelte:head>

<EventViews>
	<!-- 記録の入口。さかのぼる前は、見せ方の切り替えと同じ行に置く（最初だけ押してもらう） -->
	{#if weeks === 0 && !data.group}
		<p class="text-sm text-muted">
			<button type="button" class="more" onclick={loadPast}>‹ これまで<span class="max-sm:sr-only">の間を見る</span></button>
			{#if pastState === 'error'}<span class="ml-3">取得できませんでした。</span>{/if}
		</p>
	{/if}
</EventViews>
<!-- さかのぼった後。古いほうが上に来るので、続きを足す所は並びの上に置く -->
{#if weeks > 0}
	<div class="section-head">
		<h2 class="section-title">これまでの間</h2>
	</div>
	<p class="mb-8 text-sm text-muted">
		{#if pastState === 'end'}
			ここより前の記録はありません。
		{:else if pastState === 'error'}
			<button type="button" class="more" onclick={loadPast}>‹ さらに前の 7 日</button>
			<span class="ml-3">取得できませんでした。</span>
		{:else}
			<span use:nearView={loadPast}>さかのぼっています…</span>
		{/if}
	</p>
{/if}
<DayList events={pastEvents} to={dayKey(pastBefore())} level={2} />
<!-- 「これからの間」の見出しは、これまでの間を上に足したときの区切りにだけ出す（ふだんは切り替えの「タイムライン」が兼ねる。読み上げには残す） -->
<div class={weeks > 0 ? 'section-head' : ''} bind:this={head}>
	<h1 class={weeks > 0 ? 'section-title' : 'sr-only'}>これからの間</h1>
</div>

{#if comingEvents.length === 0 && openEvents.length === 0 && (moreState === 'end' || filtered)}
	<Empty title={emptyTitle(area.length ? `${area.join('・')}では、まだ誰もくねくねしていません。` : 'まだ誰もくねくねしていません。', true)} hint={data.group ? (area.length ? 'このタグの会は、選んだエリアにはありません。エリアを変えてみてください。' : undefined) : 'エリアを変えるか、カレンダーで先を見てみてください。'} />
{/if}
{#if openEvents.length}
	<section class="day mb-10">
		<h2 class="day-rule day-now mb-3">今開いている<span class="day-dash" aria-hidden="true"></span></h2>
		<div class="rule-list times">
			{#each openEvents as event (event.id)}
				<EventRow {event} />
			{/each}
		</div>
	</section>
{/if}
<DayList events={comingEvents} from={dayKey(new Date())} todayLabel="今日これから" {openNow} level={2} />
<!-- 下の端。近づくと次の 7 日ぶんを足し、予定が尽きたらカレンダーへ送る -->
<p class="mt-2 text-sm text-muted">
	{#if moreState === 'end'}
		{#if comingEvents.length}ここまでです。<a href={tagHref('/events/calendar', data.group)} class="more">カレンダーで見る ›</a>{/if}
	{:else if moreState === 'error'}
		取得できませんでした。<button type="button" class="more ml-3" onclick={loadMore}>もう一度</button>
	{:else}
		<span use:nearView={loadMore}>この先を読み込んでいます…</span>
	{/if}
</p>

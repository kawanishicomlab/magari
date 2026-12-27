<script lang="ts">
import { inArea, inQuery, inWish } from "#lib/area-filter.svelte.ts";
import {
	monthKey,
	parseDay,
	shiftDay,
	shiftMonth,
	weekLabel,
} from "#lib/calendar.ts";
import DateJump from "#lib/components/DateJump.svelte";
import DayList from "#lib/components/DayList.svelte";
import Empty from "#lib/components/Empty.svelte";
import EventViews from "#lib/components/EventViews.svelte";
import MonthGrid from "#lib/components/MonthGrid.svelte";
import { dayKey, eventDays } from "#lib/date.ts";
import { eventText } from "#lib/search.ts";
import { tagHref } from "#lib/tags.ts";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { _warm } from "./+page.ts";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const events = $derived(inWish(inQuery(inArea(data.events), eventText)));
// スマホではグリッドの題が読めないので、この月（週）の間を下に並べる
const ym = $derived(monthKey(data.year, data.month));
const from = $derived(data.week ? data.week[0] : `${ym}-01`);
const to = $derived(data.week ? data.week[6] : `${ym}-31`);
// 下の一覧は、今日のある週（月）では今日から並べる（過ぎた日を送らないと今日に着かない、とならないように）
const today = dayKey(new Date());
const listFrom = $derived(from <= today && today <= to ? today : from);
const shown = (d: string) => d >= listFrom && d <= to;
const monthEvents = $derived(events.filter((e) => eventDays(e).some(shown)));
const anchorDays = $derived(
	new Set(monthEvents.flatMap(eventDays).filter(shown)),
);
const span = $derived(data.week ? "週" : "月");
// 前後の週（月）と、週・月の切り替えの行き先。週は開いている月の 1 日の週へ（今月なら今週へ）、月は開いている週の月へ
const mk = (m: { year: number; month: number }) => monthKey(m.year, m.month);
const prev = $derived(
	data.week
		? shiftDay(data.week[0], -7)
		: mk(shiftMonth(data.year, data.month, -1)),
);
const next = $derived(
	data.week
		? shiftDay(data.week[0], 7)
		: mk(shiftMonth(data.year, data.month, 1)),
);
// 前後の週（月）を先に読んでおく。送ったときに、待たずに切り替わる
$effect(() => {
	_warm(prev, data.group);
	_warm(next, data.group);
});
// 日付の欄に出す日。URL で開いた日（無ければ今日）、月の表示ならその月の 1 日
const picked = $derived(
	data.week
		? (parseDay(page.params.when ?? "") ?? dayKey(new Date()))
		: `${ym}-01`,
);
// 日付を選んで、その日を含む週（月）へ飛ぶ
function jump(day: string) {
	if (!day) return;
	goto(
		tagHref(
			`/events/calendar/${data.week ? day : day.slice(0, 7)}`,
			data.group,
		),
		{
			reset: false,
		},
	);
}
const weekHref = $derived(
	dayKey(new Date()).startsWith(ym)
		? "/events/calendar"
		: `/events/calendar/${ym}-01`,
);
</script>

<svelte:head>
	<title>{data.week ? weekLabel(data.week) : `${data.year}年${data.month}月`} | イベントカレンダー◱</title>
</svelte:head>

<!-- 題は切り替えの「カレンダー」が兼ねる。読み上げには残す -->
<h1 class="sr-only">{data.week ? weekLabel(data.week) : `${data.year}年${data.month}月`}のカレンダー</h1>
<EventViews>
	<nav class="flex flex-wrap items-center justify-end gap-2 text-sm" aria-label="{span}の移動" data-sveltekit-reset="false">
		<span class="views mr-2">
			<a href={tagHref(data.week ? page.url.pathname : weekHref, data.group)} aria-current={data.week ? 'page' : undefined}>週</a>
			<a href={tagHref(`/events/calendar/${ym}`, data.group)} aria-current={data.week ? undefined : 'page'}>月</a>
		</span>
		<a href={tagHref(`/events/calendar/${prev}`, data.group)} class="btn btn-sm" aria-label="前の{span}">‹</a>
		<a href={tagHref(data.week ? '/events/calendar' : '/events/calendar/month', data.group)} class="btn btn-sm">今日</a>
		<a href={tagHref(`/events/calendar/${next}`, data.group)} class="btn btn-sm" aria-label="次の{span}">›</a>
		<DateJump value={picked} onpick={jump} />
	</nav>
</EventViews>
<MonthGrid year={data.year} month={data.month} grid={data.grid} week={!!data.week} {events} {anchorDays} />

<section class="mt-10 sm:hidden">
	<h2 class="section-sub">この{span}の間</h2>
	{#if monthEvents.length === 0}
		<div class="mt-6"><Empty title="この{span}の間はまだありません。" hint="前後の{span}を見てみてください。" /></div>
	{/if}
	<div class="mt-6">
		<DayList events={monthEvents} from={listFrom} {to} />
	</div>
</section>

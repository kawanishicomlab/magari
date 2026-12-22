<script lang="ts">
import EventRow from "#lib/components/EventRow.svelte";
import GroupRow from "#lib/components/GroupRow.svelte";
import { dayKey, eventDays, formatDay } from "#lib/date.ts";
import { collapseByActor, ownedBy } from "#lib/group.ts";
import type { EventSummary } from "#lib/types.ts";

// 複数日にまたがる会は、かかる日のそれぞれに並べる。from・to（JST の日付、その日を含む）を渡すと、その外の日には並べない
// todayLabel: 今日の区切りを、日付の代わりにこの言葉で出す（これからの会だけを並べる一覧で「今日これから」）
// compact: 1 枚に詰めて並べる（人・団体・ハコのページ）。日付は行の左に置き、日ごとの区切りとカードは作らない
// openNow: いま開いている会の ID。上の「今開いている」に出ているので、今日の区切りには重ねない（あすからの日には並べる）
let {
	events,
	collapse = true,
	compact = false,
	page,
	from,
	to,
	todayLabel,
	openNow,
	level = 3,
}: {
	events: EventSummary[];
	collapse?: boolean;
	compact?: boolean;
	page?: string;
	from?: string;
	to?: string;
	todayLabel?: string;
	openNow?: ReadonlySet<string>;
	// 日付の見出しの段。上に h2 の節が無いページ（h1 のすぐ下に並べる所）では 2
	level?: 2 | 3;
} = $props();
const today = dayKey(new Date());
// 詰めた並びで、ほかの人の会（顔つき）が 1 件も混ざらないときだけ、顔を省く。混ざるときは、行の頭を揃えるためにどの行にも顔を出す
const bare = $derived(compact && events.every((e) => ownedBy(e, page)));

const days = $derived.by(() => {
	const map = new Map<string, EventSummary[]>();
	for (const e of events) {
		const all = eventDays(e);
		const keys =
			all.length > 1
				? all.filter((k) => (!from || k >= from) && (!to || k <= to))
				: all;
		for (const k of keys)
			if (k !== today || !openNow?.has(e.id))
				map.set(k, [...(map.get(k) ?? []), e]);
	}
	// 渡された並び（古い順か新しい順か）に、日の並びを揃える
	const sign =
		events.length > 1 && events[0].startsAt > events[events.length - 1].startsAt
			? -1
			: 1;
	const entries = [...map.entries()].sort(
		([a], [b]) => (a < b ? -1 : 1) * sign,
	);
	return entries.map(([key, list]) => ({
		key,
		// 「12月11日」と「金」。区切りでは曜日を小さく添える
		label: formatDay(`${key}T00:00:00+09:00`).match(/^(.+)\((.)\)$/),
		list,
		items: collapse
			? collapseByActor(list)
			: list.map((event) => ({ kind: "event" as const, event })),
	}));
});
</script>

{#snippet rows(day: (typeof days)[number])}
	{#each day.items as item, i (item.kind === 'event' ? item.event.id : `g-${item.actor.handle}-${i}`)}
		{#if item.kind === 'event'}
			<EventRow event={item.event} {page} day={day.key} {bare} />
		{:else}
			<GroupRow actor={item.actor} events={item.events} day={day.key} />
		{/if}
	{/each}
{/snippet}

{#if compact && days.length}
	<div class="rule-list day-lines mb-10">
		{#each days as day (day.key)}
			<section class="day-line" id="d-{day.key}">
				<svelte:element this={`h${level}`} class="day-lead">{day.label?.[1]}<span class="day-week">{day.label?.[2]}曜日</span></svelte:element>
				<div class="min-w-0">{@render rows(day)}</div>
			</section>
		{/each}
	</div>
{/if}
{#each compact ? [] : days as day (day.key)}
	<section class="day mb-10" id="d-{day.key}">
		<svelte:element this={`h${level}`} class="day-rule mb-3">{#if todayLabel && day.key === today}{todayLabel}{:else}{day.label?.[1]}<span class="day-week">{day.label?.[2]}曜日</span>{/if}<span class="day-dash" aria-hidden="true"></span></svelte:element>
		<div class="rule-list times">
			{@render rows(day)}
		</div>
	</section>
{/each}

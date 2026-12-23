<script lang="ts">
import type { Snippet } from "svelte";
import { PRIMARY_AREAS } from "#lib/area.ts";

// items は会でもハコでも、エリアを持つものなら何でも。value は選んだエリアの配列。空なら絞らない
// lead・children: 同じ行の頭と後ろに並べる物（探すボタン、タグ）。絞り込みを 1 行にまとめて、一覧を上へ寄せる
let {
	items,
	value = $bindable([]),
	center = false,
	lead,
	children,
}: {
	items: { area: string | null }[];
	value: string[];
	center?: boolean;
	lead?: Snippet;
	children?: Snippet;
} = $props();

// 件数のあるエリアだけ。主要都市を先に、残りは件数順。
// 選んでいるエリアは、このページに 1 件も無くても出す（別のページで選んだものを外せるように）
const areas = $derived.by(() => {
	const counts = new Map<string, number>(value.map((a) => [a, 0]));
	for (const e of items)
		if (e.area) counts.set(e.area, (counts.get(e.area) ?? 0) + 1);
	const primary = PRIMARY_AREAS.filter((a) => counts.has(a)).map((a) => ({
		area: a,
		count: counts.get(a) as number,
	}));
	const rest = [...counts.entries()]
		.filter(([a]) => !PRIMARY_AREAS.includes(a))
		.sort((a, b) => b[1] - a[1])
		.map(([area, count]) => ({ area, count }));
	return [...primary, ...rest];
});

// 主要都市と件数の多いエリアだけ出し、残りは開いて見る
let expanded = $state(false);
const visible = $derived(
	expanded
		? areas
		: areas.filter(
				(a) =>
					PRIMARY_AREAS.includes(a.area) ||
					a.count >= 10 ||
					value.includes(a.area),
			),
);
const hiddenCount = $derived(areas.length - visible.length);

function toggle(area: string) {
	value = value.includes(area)
		? value.filter((a) => a !== area)
		: [...value, area];
}
function clear() {
	value = [];
}
</script>

{#if areas.length > 1 || lead || children}
	<div class="pills {center ? 'pills-center' : ''}">
		{@render lead?.()}
		{#if areas.length > 1}
			<div class="contents" role="group" aria-label="エリアで絞る">
				<button type="button" class="chip {value.length === 0 ? 'chip-tape' : 'chip-plain'}" aria-pressed={value.length === 0} onclick={clear}>すべて</button>
				{#each visible as a (a.area)}
					{@const on = value.includes(a.area)}
					<button type="button" class="chip {on ? 'chip-tape' : 'chip-plain'}" aria-pressed={on} onclick={() => toggle(a.area)}>
						{a.area} <span class="ml-1 opacity-70">{a.count}</span>
					</button>
				{/each}
				{#if hiddenCount > 0 || expanded}
					<button type="button" class="chip chip-plain" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
						{expanded ? '閉じる' : `ほか ${hiddenCount} エリア ›`}
					</button>
				{/if}
			</div>
		{/if}
		{@render children?.()}
	</div>
{/if}

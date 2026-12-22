<script lang="ts">
import DayList from "#lib/components/DayList.svelte";
import Empty from "#lib/components/Empty.svelte";
import { dayKey } from "#lib/date.ts";
import { nearView } from "#lib/near-view.ts";
import { type ActorPast, pastBefore } from "#lib/types.ts";
import type { PageProps, Snapshot } from "./$types";

let { data }: PageProps = $props();
// 下の端に近づくたびに、続き（さらに前）を足していく。別のページへ移ったら、そのページの頭からに戻る
let events = $derived(data.events);
let next = $derived(data.next);
let failed = $state(false);
async function loadMore() {
	const cursor = next;
	if (!cursor) return;
	const res = await fetch(
		`/api/actors/${data.actor.handle}/past?before=${encodeURIComponent(cursor)}`,
	).catch(() => null);
	if (!res?.ok) {
		failed = true;
		return;
	}
	const page = (await res.json()) as ActorPast;
	// 待っている間に別の呼び出しが同じ続きを足していたら、重ねない
	if (next !== cursor) return;
	events = [...events, ...page.events];
	next = page.next;
	failed = false;
}

// 会を開いて戻ってきたとき、足したぶんを元に戻す（送っていた位置にそのまま帰れる）
export const snapshot: Snapshot = {
	capture: () => ({ events, next }),
	restore: (v) => {
		({ events, next } = v);
	},
};
</script>

<svelte:head>
	<title>{data.actor.name} のこれまでの間 | イベントカレンダー◱</title>
	{#if data.unofficial}<meta name="robots" content="noindex" />{/if}
</svelte:head>

<div class="mt-4 mb-8">
	<p class="label"><a href="/@{data.actor.handle}" class="hover:text-accent-ink">‹ {data.actor.name} · @{data.actor.handle}</a></p>
	<h1 class="mt-2 text-2xl">これまでの間</h1>
</div>

{#if events.length === 0}
	<Empty title="これまでの間はまだありません。" />
{/if}
<DayList {events} collapse={false} compact page={data.actor.handle} to={dayKey(pastBefore())} level={2} />

<!-- 続きは押さなくても足される。リンクのままにしてあるので、スクリプトが動かなくても次のページへ進める -->
<nav class="mt-4 mb-12 flex flex-wrap items-center gap-2" aria-label="ページ送り">
	{#if !data.first}<a href="/@{data.actor.handle}/past" class="btn">‹ 新しいほうへ戻る</a>{/if}
	{#if next}
		{#if failed}
			<a href="/@{data.actor.handle}/past?before={encodeURIComponent(next)}" class="btn" onclick={(e) => { e.preventDefault(); loadMore(); }}>さらに前 ›</a>
			<span class="text-sm text-muted">取得できませんでした。</span>
		{:else}
			<a href="/@{data.actor.handle}/past?before={encodeURIComponent(next)}" class="btn" use:nearView={loadMore} onclick={(e) => { e.preventDefault(); loadMore(); }}>さらに前 ›</a>
		{/if}
	{/if}
</nav>

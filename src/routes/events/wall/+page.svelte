<script lang="ts">
import {
	areaFilter,
	emptyTitle,
	inArea,
	inQuery,
	inWish,
	wallView,
} from "#lib/area-filter.svelte.ts";
import Empty from "#lib/components/Empty.svelte";
import EventViews from "#lib/components/EventViews.svelte";
import FlyerFilter from "#lib/components/FlyerFilter.svelte";
import FlyerWall from "#lib/components/FlyerWall.svelte";
import { firstOfRepeats } from "#lib/group.ts";
import { eventText } from "#lib/search.ts";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const area = $derived(areaFilter.value);

// 壁の見せ方（この端末に覚える。area-filter.svelte.ts）
const { once, uploaded, cols } = $derived(wallView);

const filtered = $derived(
	inWish(inQuery(inArea(data.events), eventText)).filter(
		(e) => !uploaded || e.flyerUrl,
	),
);
const events = $derived(once ? firstOfRepeats(filtered) : filtered);
</script>

<svelte:head>
	<title>フライヤー | イベントカレンダー◱</title>
	<meta name="description" content="これからの間のフライヤーを貼った壁。" />
</svelte:head>

<EventViews>
<FlyerFilter />
</EventViews>
<section class="pt-4">
	<!-- 見出しは上の切り替え（EventViews）の「フライヤー」が兼ねる。読み上げにだけ残す -->
	<h1 class="sr-only">フライヤー</h1>
	{#if events.length === 0}
		<Empty title={emptyTitle(uploaded ? '画像のフライヤーを上げた間は、まだありません。' : area.length ? `${area.join('・')}では、まだ誰もくねくねしていません。` : 'まだ誰もくねくねしていません。', true)} />
	{:else}
		<!-- まとめのビラも自動のビラなので、画像だけのときは畳まない -->
		<FlyerWall {events} columns={cols} collapse={!uploaded} />
	{/if}
</section>

<script lang="ts">
import { page } from "$app/state";

const notFound = $derived(page.status === 404);
// ハコ・団体・人のページ（/@handle）で迷った人は、ハコの一覧へ送る
const actorPage = $derived(page.url.pathname.startsWith("/@"));
// 自前で書いた 404 の言葉（「そのタグはありません」など）があれば、それを出す
const said = $derived(
	page.error?.message && page.error.message !== "Not Found"
		? page.error.message
		: null,
);
</script>

<svelte:head><title>{notFound ? '道がくねくねしすぎました' : 'つまずきました'} | イベントカレンダー◱</title></svelte:head>

<section class="mt-10 py-16">
	<p class="label">{page.status}</p>
	<h1 class="headline mt-3 text-[clamp(1.8rem,5vw,2.8rem)]">
		{#if notFound}道がくねくねしすぎて、<br />そこには辿り着けませんでした。{:else}途中で<span class="tape mx-1 px-3">つまずき</span>ました。{/if}
	</h1>
	<p class="mt-5 text-muted">
		{#if notFound}{said ?? (actorPage ? 'そのページは、はじめから無かったか、いまは出ていないのかもしれません。' : '間はもう終わったか、はじめから無かったのかもしれません。')}{:else}{page.error?.message ?? 'もう一度試してください。'}{/if}
	</p>
	<div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
		{#if notFound && actorPage}
			<a href="/spaces" class="btn btn-primary">ハコの一覧へ</a>
			<a href="/events" class="more">これからの間 ›</a>
		{:else}
			<a href="/events" class="btn btn-primary">これからの間へ</a>
			<a href="/events/calendar" class="more">カレンダー ›</a>
		{/if}
	</div>
</section>

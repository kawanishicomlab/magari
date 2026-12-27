<script lang="ts">
import type { Snippet } from "svelte";
import { type Tag, tagHref } from "#lib/tags.ts";
import { page } from "$app/state";

// children: その見せ方だけのボタン（壁の絞り込みなど）。切り替えの下の行の右に置く
let { children }: { children?: Snippet } = $props();

// イベントの見せ方の切り替え。一覧・フライヤー・カレンダーは同じイベントの別の見せ方で、それぞれ URL を持つ。
// タイムラインは /events、ほかはその下（tab-url.ts）
const views = [
	{ href: "/events", label: "タイムライン" },
	{ href: "/events/wall", label: "フライヤー" },
	{ href: "/events/calendar", label: "カレンダー" },
];
// タグ（団体）。選んだタグは URL の ?group= に持ち、見せ方を替えても引き継ぐ（タグのチップは、エリアと同じ行に +layout.svelte が出す）
const tags = $derived((page.data.tags ?? []) as Tag[]);
const group = $derived((page.data.group ?? null) as string | null);
const current = $derived(tags.find((t) => t.handle === group));
</script>

<!-- タグで絞った一覧は、絞らない一覧と中身が重なるので検索に載せない -->
<svelte:head>{#if group}<meta name="robots" content="noindex" />{/if}</svelte:head>
<!-- 替えても履歴は足さない（戻るボタンでタブをたどらせない。ハコの一覧・各ページのタブと同じ）。送っていた位置はタブごとに覚えている（tab-scroll.ts）。
     絞り込み（エリアのチップ）とは別の物なので、形を変える。X や Misskey のタブと同じく、幅いっぱいに等分して、いまいる所の下に線を一本（.tabs）。
     その見せ方だけのボタンは、タブの下の行の右に置く（何も無ければ行ごと消す） -->
<nav class="tabs mt-5 mb-6" aria-label="見せ方">
	{#each views as v (v.href)}
		{@const active = v.href === '/events' ? page.url.pathname === v.href : page.url.pathname.startsWith(v.href)}
		<a href={tagHref(v.href, group)} aria-current={active ? 'page' : undefined} data-sveltekit-replacestate>{v.label}</a>
	{/each}
</nav>
<div class="feed mb-6 flex flex-wrap items-center justify-end gap-x-4 gap-y-3 [&:not(:has(*))]:hidden">
{@render children?.()}
</div>
{#if group}
	<!-- 絞っているタグを見出しにして、その右から団体のページへ（この先の会が無いタグは上の並びに無いので、名前は @ID で出す） -->
	<div class="section-head">
		<h2 class="section-sub">{current?.name ?? `@${group}`}</h2>
		<a href="/@{group}" class="more text-sm">ページを見る ›</a>
	</div>
{/if}

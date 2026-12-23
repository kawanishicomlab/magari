<script lang="ts">
import {
	areaFilter,
	emptyTitle,
	inArea,
	inQuery,
	spaceSort,
} from "#lib/area-filter.svelte.ts";
import ActorFace from "#lib/components/ActorFace.svelte";
import Empty from "#lib/components/Empty.svelte";
import FloorPlan from "#lib/components/FloorPlan.svelte";
import Picture from "#lib/components/Picture.svelte";
import { planRooms, planSeats } from "#lib/floor-plan.ts";
import { spaceText } from "#lib/search.ts";
import { sortSpaces } from "#lib/space-sort.ts";
import { lead } from "#lib/text.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const area = $derived(areaFilter.value);
const sort = $derived(spaceSort.value);
// タグ（団体）。選んだタグは URL の ?group= に持つ（チップは、エリアと同じ行に +layout.svelte が出す）
const group = $derived(page.url.searchParams.get("group"));
const spaces = $derived(
	sortSpaces(
		inQuery(inArea(data.spaces), spaceText).filter(
			(s) => !group || s.group?.handle === group,
		),
		sort,
	),
);
// 見せ方。指定が無ければ看板
const TABS = [
	{ id: "board", label: "看板" },
	{ id: "list", label: "一覧" },
	{ id: "plan", label: "間取り" },
] as const;
const tab = $derived(
	TABS.find((t) => t.id === page.url.searchParams.get("tab"))?.id ?? "board",
);
// タグ（?group=）は持ち越す
function tabHref(id: (typeof TABS)[number]["id"]) {
	const q = new URLSearchParams(page.url.search);
	if (id === "board") q.delete("tab");
	else q.set("tab", id);
	return q.size ? `?${q}` : page.url.pathname;
}
// 間取りを載せているハコ（読めない記法は、無いものとして扱う）
const planned = $derived(
	spaces
		.map((s) => ({ ...s, rooms: planRooms(s.floorPlan) }))
		.filter((s) => s.rooms.length)
		.map((s) => ({ ...s, seats: planSeats(s.rooms) })),
);
// 店名は語の切れ目でだけ折り返す（「エデン本/店」のように語の途中で切れない）
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const words = (name: string) =>
	Array.from(segmenter.segment(name), (x) => x.segment);
</script>

<svelte:head>
	<title>ハコ | イベントカレンダー◱</title>
	<meta name="description" content="間が開かれる店や会場（ハコ）の一覧。" />
	{#if group}<meta name="robots" content="noindex" />{/if}
</svelte:head>

<!-- 一覧の上は、イベントと同じ並び: 絞り込みの行（+layout.svelte。虫めがね・並べ替え・エリア・タグ）、その下に見せ方のタブ、タブの下の行の右に添えるリンク。
     見せ方は「看板」「一覧」「間取り」。いまの見せ方は URL の ?tab= に持つ（ハコのページのタブと同じ）。見出しは出さない（ナビの「ハコ」が兼ねる。読み上げには残す） -->
<nav class="tabs mt-5 mb-6" aria-label="見せ方">
	{#each TABS as t (t.id)}
		<a href={tabHref(t.id)} aria-current={tab === t.id ? 'page' : undefined} data-sveltekit-reset="false" data-sveltekit-replacestate>{t.label}</a>
	{/each}
</nav>
<section>
	{#if group}
		<!-- タグで絞っているあいだは、その団体を見出しにして、右から団体のページへ -->
		<div class="section-head">
			<h1 class="section-sub">{data.spaces.find((s) => s.group?.handle === group)?.group?.name ?? `@${group}`} のハコ</h1>
			<a href="/@{group}" class="more text-sm">ページを見る ›</a>
		</div>
	{:else}
		<h1 class="sr-only">ハコ</h1>
		<p class="mb-6 text-right text-sm"><a href="/spaces/new" class="more">自分のハコを載せる ›</a></p>
	{/if}
	{#if spaces.length === 0}
		<Empty title={emptyTitle(area.length ? `${area.join('・')}のハコはまだありません。` : 'ハコはまだありません。')} hint={group && area.length ? 'このタグのハコは、選んだエリアにはありません。エリアを変えるか、上のタグをもう一度押して外してください。' : undefined} />
	{:else if tab === 'list'}
		<!-- 一覧: 名前・エリア・これからの間の数だけを詰めて並べる（看板は 1 画面に数軒しか入らないので、見渡す用） -->
		<div class="rule-list">
			{#each spaces as s (s.handle)}
				<a href="/@{s.handle}" class="group flex items-center gap-3 border-b border-line px-4 py-2.5 transition-colors last:border-b-0 hover:bg-text/5">
					<span class="relative block h-9 w-9 shrink-0"><ActorFace actor={{ handle: s.handle, name: s.name, kind: 'space', avatarUrl: s.avatarUrl }} fallbackUrl={s.headerUrl} /></span>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-md font-bold leading-snug group-hover:text-accent-ink">{s.name}</span>
						<span class="block truncate text-sm text-muted">{[s.area, s.hasManager ? null : '非公式'].filter(Boolean).join(' · ')}</span>
					</span>
					<span class="text-sm whitespace-nowrap text-muted tabular-nums"><span class="font-bold text-text">{s.upcoming}</span> 件</span>
				</a>
			{/each}
		</div>
		{#if spaces.some((s) => !s.hasManager)}
			<p class="mt-10 text-xs text-dim">「非公式」は、運営者がまだいないページです。店の方は<a href="/owners" class="underline underline-offset-2 hover:text-accent-ink">お店・団体の方へ</a>をご覧ください。</p>
		{/if}
	{:else if tab === 'plan'}
		<!-- 間取り: 見取り図を載せているハコだけ。中の広さと席の並びで見比べる -->
		{#if planned.length === 0}
			<Empty title="間取りを載せているハコは、まだありません。" hint={area.length || group ? 'エリアやタグを変えてみてください。' : undefined} />
		{:else}
			<div class="grid gap-6 sm:grid-cols-2">
				{#each planned as s (s.handle)}
					<a href="/@{s.handle}?tab=plan" class="panel group block p-4 transition-colors hover:border-line-strong">
						<span class="flex items-baseline gap-3">
							<span class="min-w-0 truncate text-md font-bold group-hover:text-accent-ink">{s.name}</span>
							{#if s.area}<span class="text-sm text-muted">{s.area}</span>{/if}
							{#if s.seats}<span class="ml-auto text-sm whitespace-nowrap text-muted tabular-nums">{s.seats} 席</span>{/if}
						</span>
						<span class="mt-4 flex justify-center"><FloorPlan rooms={s.rooms} maxHeight={16} /></span>
					</a>
				{/each}
			</div>
			{#if planned.length < spaces.length}<p class="mt-6 text-sm text-muted">間取りを載せているのは、{spaces.length} 軒のうち {planned.length} 軒です。</p>{/if}
		{/if}
	{:else}
		<!-- 段ボールの看板を壁に貼って並べる。上辺のテープがはみ出すので縦の間隔を広めに。狭い画面でも 2 列（1 列だと 1 枚で画面が埋まり、見渡せない）。同じ段の看板は高さを揃え、下端の行を底に寄せる（店名の行数で段が揺れない） -->
		<div class="grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-3">
			{#each spaces as s (s.handle)}
				<a href="/@{s.handle}" class="cardboard group flex flex-col p-2 transition-transform sm:p-3 hover:-translate-y-1 active:translate-y-0" data-tape={s.area}>
					{#if s.headerUrl}
						<!-- 写真は焼いたプリントを貼ったように、白い縁を付ける -->
						<Picture src={s.headerUrl} alt="" sizes="(min-width: 40rem) 24rem, 50vw" lazy class="space-photo aspect-[16/9] w-full object-cover" />
					{/if}
					<div class="flex-1 px-1 sm:px-1.5 {s.headerUrl ? 'pt-3' : 'pt-4'} pb-1.5">
						<div class="min-w-0">
							<h2 class="font-serif text-[0.95rem] leading-snug sm:text-[1.15rem] font-bold text-balance [word-break:keep-all] [overflow-wrap:anywhere] group-hover:text-accent-ink">{#each words(s.name) as w, i (i)}{w}<wbr />{/each}</h2>
							{#if s.catch ?? lead(s.summary)}
								<p class="mt-1 line-clamp-1 text-meta leading-relaxed text-muted">{s.catch ?? lead(s.summary)}</p>
							{/if}
						</div>
					</div>
					<!-- 下端: これからの間の数と、非公式の判 -->
					<div class="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-dashed border-line px-1 pt-2 text-meta sm:px-1.5">
						{#if s.upcoming > 0}
							<p><span class="text-base font-bold tabular-nums">{s.upcoming}</span> 件の間</p>
						{:else}
							<p class="text-dim">いまは予定なし</p>
						{/if}
						{#if !s.hasManager}<span class="stamp" title="運営者がまだいない非公式のページ">非公式</span>{/if}
					</div>
				</a>
			{/each}
		</div>
		{#if spaces.some((s) => !s.hasManager)}
			<p class="mt-10 text-xs text-dim">「非公式」は、運営者がまだいないページです。店の方は<a href="/owners" class="underline underline-offset-2 hover:text-accent-ink">お店・団体の方へ</a>をご覧ください。</p>
		{/if}
	{/if}
</section>

<style>
	/* 貼ったプリント: 白い縁と、紙の厚みの影 */
	/* img は Picture の中にあるので :global で当てる */
	.cardboard :global(.space-photo) {
		border: 3px solid #f3eee2;
		border-radius: 1px;
		box-shadow:
			0 1px 2px rgb(0 0 0 / 0.3),
			0 0 0 1px rgb(42 30 19 / 0.12);
	}
	/* 看板は上辺のテープ一枚で留まっている。hover で持ち上がるとき、そこを軸に少し振れる（隣どうしは逆へ） */
	a.cardboard {
		transform-origin: 50% 0;
	}
	@media (hover: hover) {
		a.cardboard:hover {
			rotate: 0.6deg;
		}
		a.cardboard:nth-child(even):hover {
			rotate: -0.6deg;
		}
	}
	/* 判子: 枠だけの小さな字を少し傾けて押す */
	.stamp {
		padding: 0.05rem 0.4rem;
		border: 1.5px solid currentColor;
		border-radius: 2px;
		color: #682d15;
		font-size: var(--text-2xs);
		font-weight: 800;
		letter-spacing: 0.14em;
		transform: rotate(-3deg);
		opacity: 0.85;
	}
</style>

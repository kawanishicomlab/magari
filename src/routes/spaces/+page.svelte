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
		<!-- 店の前の路上に出す立て看板（木枠の黒板を開いて立てる A 型の看板）を並べる。木の枠の中に黒板、下に脚が 2 本、足もとに影。
		     黒板には上から、マグネットの札のエリア、貼った写真（あれば）、名前と一言、線の下に「これからの間の数」と「非公式」の札。
		     狭い画面でも 2 列（1 列だと 1 枚で画面が埋まり、見渡せない）。同じ段の看板は高さを揃え、下端の行を底に寄せる（店名の行数で段が揺れない） -->
		<div class="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-3">
			{#each spaces as s (s.handle)}
				<a href="/@{s.handle}" class="sign group">
					<span class="sign-board">
						{#if s.area}<span class="sign-area">{s.area}</span>{/if}
						{#if s.headerUrl}
							<Picture src={s.headerUrl} alt="" sizes="(min-width: 40rem) 24rem, 50vw" lazy class="space-photo aspect-[16/9] w-full object-cover" />
						{/if}
						<span class="block flex-1 px-1 pt-3 pb-1.5">
							<h2 class="text-[0.95rem] leading-snug font-bold text-balance [word-break:keep-all] [overflow-wrap:anywhere] group-hover:text-accent-ink sm:text-[1.15rem]">{#each words(s.name) as w, i (i)}{w}<wbr />{/each}</h2>
							{#if s.catch ?? lead(s.summary)}
								<span class="mt-1 line-clamp-1 text-meta leading-relaxed text-muted">{s.catch ?? lead(s.summary)}</span>
							{/if}
						</span>
						<!-- 下端: これからの間の数と、非公式の札 -->
						<span class="mx-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-dashed border-line pt-2 text-meta">
							{#if s.upcoming > 0}
								<span><span class="text-base font-bold tabular-nums">{s.upcoming}</span> 件の間</span>
							{:else}
								<span class="text-dim">いまは予定なし</span>
							{/if}
							{#if !s.hasManager}<span class="stamp" title="運営者がまだいない非公式のページ">非公式</span>{/if}
						</span>
					</span>
				</a>
			{/each}
		</div>
		{#if spaces.some((s) => !s.hasManager)}
			<p class="mt-10 text-xs text-dim">「非公式」は、運営者がまだいないページです。店の方は<a href="/owners" class="underline underline-offset-2 hover:text-accent-ink">お店・団体の方へ</a>をご覧ください。</p>
		{/if}
	{/if}
</section>

<style>
	/* 立て看板: 木の枠。板目の筋と、上から当たる明かり。足もとのアスファルトに影を落とす */
	.sign {
		--wood: #8f5f33;
		position: relative;
		display: flex;
		padding: 6px;
		border-radius: 3px;
		isolation: isolate;
		background-color: var(--wood);
		background-image:
			repeating-linear-gradient(
				92deg,
				transparent 0 7px,
				rgb(40 20 5 / 0.14) 7px 8px,
				transparent 8px 19px,
				rgb(255 225 180 / 0.07) 19px 20px
			),
			linear-gradient(rgb(255 230 190 / 0.2), transparent 30%, rgb(0 0 0 / 0.22));
		box-shadow:
			inset 0 0 0 1px rgb(40 20 5 / 0.45),
			inset 0 1px 0 rgb(255 235 200 / 0.3),
			0 22px 16px -16px rgb(0 0 0 / 0.9);
		transition: translate 0.15s;
	}
	/* 脚: 枠の下から 2 本、少し開いて地面に着く */
	.sign::before,
	.sign::after {
		content: "";
		position: absolute;
		z-index: -1;
		bottom: -17px;
		width: 11px;
		height: 22px;
		border-radius: 0 0 2px 2px;
		background: linear-gradient(90deg, #6f4623, var(--wood) 45%, #5c3819);
		box-shadow: 0 3px 4px rgb(0 0 0 / 0.6);
	}
	.sign::before {
		left: 9%;
		transform: skewX(7deg);
	}
	.sign::after {
		right: 9%;
		transform: skewX(-7deg);
	}
	/* 黒板: 消し跡の白い曇りが少し残る。字はチョーク（地の色のトークンのまま読める） */
	.sign-board {
		display: flex;
		flex: 1;
		flex-direction: column;
		padding: 0.5rem;
		border-radius: 1px;
		background-color: #1b1f1d;
		background-image:
			radial-gradient(60% 40% at 30% 20%, rgb(255 255 255 / 0.05), transparent),
			radial-gradient(50% 35% at 75% 80%, rgb(255 255 255 / 0.04), transparent);
		box-shadow:
			inset 0 0 0 1px rgb(0 0 0 / 0.6),
			inset 0 3px 8px rgb(0 0 0 / 0.5);
	}
	@media (min-width: 40rem) {
		.sign {
			padding: 8px;
		}
		.sign-board {
			padding: 0.75rem;
		}
	}
	/* エリアは、黒板に付けたマグネットの札: ヘアライン仕上げの金属の小さな板に、刻んだ黒い字。
	   樹脂のつやは使わない。横の細い筋（ヘアライン）、斜めに走る鈍い照り返し、面取りした縁、黒板に落ちる影で、薄い金属の板に見せる。
	   字が載る小さな物なので傾けない */
	.sign-area {
		align-self: center;
		margin-bottom: 0.6rem;
		padding: 0.34rem 0.6rem;
		border-radius: 2px;
		background-color: #b9bcbd;
		background-image:
			linear-gradient(
				105deg,
				transparent 30%,
				rgb(255 255 255 / 0.5) 46%,
				transparent 60%
			),
			repeating-linear-gradient(
				0deg,
				rgb(255 255 255 / 0.1) 0 1px,
				rgb(0 0 0 / 0.07) 1px 2px
			),
			linear-gradient(#cfd2d3, #8e9294);
		color: #17181a;
		font-size: var(--text-meta);
		font-weight: 800;
		line-height: 1;
		letter-spacing: 0.24em;
		/* 字間のぶん右へずれるのを戻す */
		text-indent: 0.24em;
		/* 刻んだ字: 下の縁に明かりが当たる */
		text-shadow: 0 1px 0 rgb(255 255 255 / 0.45);
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.75),
			inset 0 -1px 0 rgb(0 0 0 / 0.4),
			inset 1px 0 0 rgb(255 255 255 / 0.25),
			inset -1px 0 0 rgb(0 0 0 / 0.2),
			0 1px 0 #4a4d4f,
			0 2px 2px rgb(0 0 0 / 0.6),
			0 5px 7px rgb(0 0 0 / 0.5);
	}
	/* 黒板に貼ったプリント: 白い縁と、紙の厚みの影 */
	/* img は Picture の中にあるので :global で当てる */
	.sign :global(.space-photo) {
		border: 3px solid #f3eee2;
		border-radius: 1px;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
	}
	@media (hover: hover) {
		.sign:hover {
			translate: 0 -3px;
		}
	}
	.sign:active {
		translate: 0 0;
	}
	/* 非公式の札: 赤いチョークで囲んだ小さな字 */
	.stamp {
		padding: 0.05rem 0.4rem;
		border: 1.5px solid currentColor;
		border-radius: 2px;
		color: #e39a86;
		font-size: var(--text-2xs);
		font-weight: 800;
		letter-spacing: 0.14em;
		transform: rotate(-3deg);
	}
</style>

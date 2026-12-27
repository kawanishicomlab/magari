<script lang="ts">
import {
	areaFilter,
	emptyTitle,
	filterHref,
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
import type { SpaceSummary } from "#lib/types.ts";
import { viewer } from "#lib/viewer.svelte.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const area = $derived(areaFilter.value);
const sort = $derived(spaceSort.value);
// タグ（団体）。選んだタグは URL の ?group= に持つ（チップは、エリアと同じ行に +layout.svelte が出す）
const group = $derived(page.url.searchParams.get("group"));
// 運営者には、一覧に出さないハコ（ページだけ・URL を知っている人だけ）も並べる。
// HTML は全員に同じものを配るので、運営者のブラウザだけが、あとから取り直す
let everything = $state<SpaceSummary[] | null>(null);
$effect(() => {
	if (!viewer.admin) {
		everything = null;
		return;
	}
	// 取れなければ、ふつうの一覧のまま
	fetch("/api/spaces/all")
		.then(async (res) => {
			everything = res.ok ? ((await res.json()) as SpaceSummary[]) : null;
		})
		.catch(() => {});
});
const HIDDEN_LABEL = { home: "ページだけ", unlisted: "URL 限定" } as const;
const spaces = $derived(
	sortSpaces(
		inQuery(inArea(everything ?? data.spaces), spaceText).filter(
			(s) => !group || s.groups.some((g) => g.handle === group),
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
// いまの見せ方は URL の 2 段目に持つ（/spaces/list、/spaces/plan。看板は /spaces。tab-url.ts）
const tab = $derived(TABS.find((t) => t.id === page.params.tab)?.id ?? "board");
// タグ（?group=）と、いまの絞り込み（?area= ?q= ?sort=）は持ち越す
const tabHref = (id: (typeof TABS)[number]["id"]) =>
	filterHref({
		pathname: id === "board" ? "/spaces" : `/spaces/${id}`,
		search: group ? `?group=${group}` : "",
	});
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
     見せ方は「看板」「一覧」「間取り」。いまの見せ方は URL の 2 段目に持つ（ハコのページのタブと同じ）。見出しは出さない（ナビの「ハコ」が兼ねる。読み上げには残す） -->
<nav class="tabs mt-5 mb-6" aria-label="見せ方">
	{#each TABS as t (t.id)}
		<a href={tabHref(t.id)} aria-current={tab === t.id ? 'page' : undefined} data-sveltekit-reset="false" data-sveltekit-replacestate>{t.label}</a>
	{/each}
</nav>
<section>
	{#if group}
		<!-- タグで絞っているあいだは、その団体を見出しにして、右から団体のページへ -->
		<div class="section-head">
			<h1 class="section-sub">{data.spaces.flatMap((s) => s.groups).find((g) => g.handle === group)?.name ?? `@${group}`} のハコ</h1>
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
				<a href="/@{s.handle}" data-item class="group flex items-center gap-3 border-b border-line px-4 py-2.5 transition-colors last:border-b-0 hover:bg-text/5">
					<span class="relative block h-9 w-9 shrink-0"><ActorFace actor={{ handle: s.handle, name: s.name, kind: 'space', avatarUrl: s.avatarUrl }} fallbackUrl={s.headerUrl} /></span>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-md font-bold leading-snug group-hover:text-accent-ink">{s.name}</span>
						<span class="block truncate text-sm text-muted">{[s.area, s.hasManager ? null : '非公式', s.visibility && HIDDEN_LABEL[s.visibility]].filter(Boolean).join(' · ')}</span>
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
					<a href="/@{s.handle}/plan" data-item class="panel group block p-4 transition-colors hover:border-line-strong">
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
		<!-- 店の前の路上に出す立て看板（A 型の黒板）を並べる。色と素材は足さず、ほかのカードと同じ暗い面に、チョークで書く。
		     看板らしさは輪郭だけ: 細い脚が 2 本と、足もとの影。上から、写真（あれば）、チョークで書いたエリア、名前と一言、破線の下に「これからの間の数」と「非公式」。
		     狭い画面でも 2 列（1 列だと 1 枚で画面が埋まり、見渡せない）。同じ段の看板は高さを揃え、下端の行を底に寄せる（店名の行数で段が揺れない） -->
		<div class="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-3">
			{#each spaces as s (s.handle)}
				<a href="/@{s.handle}" class="sign group">
					<span class="sign-board">
						{#if s.headerUrl}
							<Picture src={s.headerUrl} alt="" sizes="(min-width: 40rem) 24rem, 50vw" lazy class="space-photo aspect-[16/9] w-full object-cover" />
						{/if}
						<span class="block flex-1 px-3 pt-3 pb-2 sm:px-4">
							{#if s.area}<span class="sign-area">{s.area}</span>{/if}
							<h2 class="text-[0.95rem] leading-snug font-bold text-balance [word-break:keep-all] [overflow-wrap:anywhere] group-hover:text-accent-ink sm:text-[1.15rem]">{#each words(s.name) as w, i (i)}{w}<wbr />{/each}</h2>
							{#if s.catch ?? lead(s.summary)}
								<span class="mt-1 line-clamp-1 text-meta leading-relaxed text-muted">{s.catch ?? lead(s.summary)}</span>
							{/if}
						</span>
						<!-- 下端: これからの間の数と、非公式の札 -->
						<span class="mx-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-dashed border-line pt-2 pb-2.5 text-meta sm:mx-4">
							{#if s.upcoming > 0}
								<span><span class="text-base font-bold tabular-nums">{s.upcoming}</span> 件の間</span>
							{:else}
								<span class="text-dim">いまは予定なし</span>
							{/if}
							{#if !s.hasManager}<span class="stamp" title="運営者がまだいない非公式のページ">非公式</span>{/if}
							{#if s.visibility}<span class="text-dim" title="一覧には出していないハコ（運営者にだけ見えている）">{HIDDEN_LABEL[s.visibility]}</span>{/if}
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
	/* 立て看板: 木の枠・金具・紙の縁といった別の素材は持ち込まない（この画面だけ色と質感が増えて、浮いていた）。
	   会のカードと同じ暗い面と 1px の線で、看板らしさは細い脚と足もとの影だけで出す */
	.sign {
		position: relative;
		display: flex;
		isolation: isolate;
		filter: drop-shadow(0 18px 10px rgb(0 0 0 / 0.55));
		transition: translate 0.15s;
	}
	/* 脚: 板の下から 2 本、少し開いて地面に着く。線と同じ色の細い棒 */
	.sign::before,
	.sign::after {
		content: "";
		position: absolute;
		z-index: -1;
		bottom: -13px;
		width: 3px;
		height: 16px;
		border-radius: 0 0 1px 1px;
		background: #4a4844;
	}
	.sign::before {
		left: 11%;
		transform: skewX(9deg);
	}
	.sign::after {
		right: 11%;
		transform: skewX(-9deg);
	}
	/* 黒板: 消し跡の白い曇りが少し残る。字はチョーク（地の色のトークンのまま読める） */
	.sign-board {
		display: flex;
		flex: 1;
		flex-direction: column;
		overflow: hidden;
		border: 1px solid var(--color-line);
		border-radius: var(--radius-md);
		background-color: #1c1c1c;
		background-image:
			radial-gradient(60% 40% at 30% 20%, rgb(255 255 255 / 0.045), transparent),
			radial-gradient(50% 35% at 75% 80%, rgb(255 255 255 / 0.035), transparent);
		box-shadow: var(--edge-light);
		transition: border-color 0.15s;
	}
	/* エリアは、黒板の隅にチョークで書く。下に、右へかすれる線を一本（トップの「ハコ」「エリア」の線と同じチョーク）。
	   字が載る小さな物なので傾けない */
	.sign-area {
		display: block;
		width: fit-content;
		margin-bottom: 0.45rem;
		padding-bottom: 0.2rem;
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1.2;
		letter-spacing: 0.18em;
		color: color-mix(in srgb, var(--color-text) 82%, transparent);
		background: linear-gradient(
				90deg,
				rgb(241 239 233 / 0.6),
				rgb(241 239 233 / 0.12)
			)
			left bottom / calc(100% + 0.9rem) 1.5px no-repeat;
		padding-right: 0.9rem;
	}
	/* 写真は、板の上の端いっぱいに置く（白い縁は付けない）。下の端だけ、板の色へ少し沈める */
	/* img は Picture の中にあるので :global で当てる */
	.sign :global(.space-photo) {
		border-bottom: 1px solid var(--color-line);
	}
	@media (hover: hover) {
		.sign:hover {
			translate: 0 -3px;
		}
		.sign:hover .sign-board {
			border-color: var(--color-line-strong);
		}
	}
	.sign:active {
		translate: 0 0;
	}
	/* 非公式の札: 赤いチョークで囲んだ小さな字。字が載る小さな物なので傾けない */
	.stamp {
		padding: 0.05rem 0.4rem;
		border: 1.5px solid currentColor;
		border-radius: 2px;
		color: #e39a86;
		font-size: var(--text-2xs);
		font-weight: 800;
		letter-spacing: 0.14em;
	}
</style>

<script lang="ts">
import {
	areaFilter,
	emptyTitle,
	inArea,
	inQuery,
	spaceSort,
} from "#lib/area-filter.svelte.ts";
import Empty from "#lib/components/Empty.svelte";
import Picture from "#lib/components/Picture.svelte";
import { faceSrc } from "#lib/media.ts";
import { spaceText } from "#lib/search.ts";
import { spaceGroups } from "#lib/space-groups.ts";
import { SPACE_SORTS, sortSpaces } from "#lib/space-sort.ts";
import { tagHref } from "#lib/tags.ts";
import { lead } from "#lib/text.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const area = $derived(areaFilter.value);
const sort = $derived(spaceSort.value);
// タグ（団体）。選んだタグは URL の ?group= に持つ
const group = $derived(page.url.searchParams.get("group"));
const spaces = $derived(
	sortSpaces(
		inQuery(inArea(data.spaces), spaceText).filter(
			(s) => !group || s.group?.handle === group,
		),
		sort,
	),
);
// 界隈の帯。選んだエリアにハコのある団体だけ（探す欄の語では絞らない）
// 選んでいるタグは、エリアにハコが無くても残す（押して外せるように）
const groups = $derived(
	spaceGroups(data.spaces, [
		...inArea(data.spaces),
		...data.spaces.filter((s) => group && s.group?.handle === group),
	]),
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

<!-- イベントの「見せ方」と同じ段に、並べ替えを置く -->
<div class="pills mt-4 mb-6" role="group" aria-label="並べ替え">
	{#each SPACE_SORTS as o (o.key)}
		<button type="button" class="chip {sort === o.key ? 'chip-tape' : 'chip-plain'}" aria-pressed={sort === o.key} onclick={() => (spaceSort.value = o.key)}>{o.label}</button>
	{/each}
</div>
{#if groups.length}
	<!-- タグ: ハコを束ねている団体（界隈・系列）。札の升目には混ぜず、1 行の帯に並べる。押すと絞り、もう一度押すと外れる -->
	<nav class="pills mb-6" aria-label="タグで絞る">
		{#each groups as g (g.handle)}
			{@const on = g.handle === group}
			<a href={tagHref('/spaces', g.handle, group)} class="chip gap-1.5 {on ? 'chip-tape' : 'chip-plain'}" aria-current={on ? 'true' : undefined} data-sveltekit-reset="false">
				{#if g.avatarUrl}<Picture src={faceSrc(g.avatarUrl)} alt="" sizes="1rem" lazy class="h-4 w-4 shrink-0 rounded-full object-cover" />{/if}
				{g.name}<span class="tabular-nums opacity-70">{g.count} 軒</span>
			</a>
		{/each}
	</nav>
{/if}
<section>
	<div class="section-head">
		<!-- タグで絞っているあいだは、その団体を見出しにして、右から団体のページへ -->
		{#if group}
			<h1 class="section-title">{data.spaces.find((s) => s.group?.handle === group)?.group?.name ?? `@${group}`} のハコ</h1>
			<a href="/@{group}" class="more text-sm">ページを見る ›</a>
		{:else}
			<h1 class="section-title">ハコ</h1>
			<a href="/spaces/new" class="more text-sm">自分のハコを載せる ›</a>
		{/if}
	</div>
	{#if spaces.length === 0}
		<Empty title={emptyTitle(area.length ? `${area.join('・')}のハコはまだありません。` : 'ハコはまだありません。')} hint={group && area.length ? 'このタグのハコは、選んだエリアにはありません。エリアを変えるか、上のタグをもう一度押して外してください。' : undefined} />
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

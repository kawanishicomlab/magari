<script lang="ts">
import { tick } from "svelte";
import { ADDRESS_HIDDEN, fullAddress } from "#lib/area.ts";
import { wallView } from "#lib/area-filter.svelte.ts";
import {
	gridRange,
	monthGrid,
	monthKey,
	parseMonth,
	shiftDay,
	shiftMonth,
	weekLabel,
	weekOf,
	weekRange,
} from "#lib/calendar.ts";
import Blocks from "#lib/components/Blocks.svelte";
import DateJump from "#lib/components/DateJump.svelte";
import DayList from "#lib/components/DayList.svelte";
import Empty from "#lib/components/Empty.svelte";
import FloorPlan from "#lib/components/FloorPlan.svelte";
import FlyerFilter from "#lib/components/FlyerFilter.svelte";
import FlyerWall from "#lib/components/FlyerWall.svelte";
import MonthGrid from "#lib/components/MonthGrid.svelte";
import Picture from "#lib/components/Picture.svelte";
import { dayKey, eventDays } from "#lib/date.ts";
import { planSeats } from "#lib/floor-plan.ts";
import { flyerStyle } from "#lib/flyer.ts";
import { firstOfRepeats } from "#lib/group.ts";
import { actorJsonLd, jsonLdScript } from "#lib/jsonld.ts";
import { faceSrc } from "#lib/media.ts";
import { photoTouch } from "#lib/photo-touch.ts";
import { PRINT_ICON, printSheet } from "#lib/print-flyer.ts";
import { actorSns, SNS_ICON, SNS_NAME } from "#lib/sns.ts";
import { actorTabHref } from "#lib/tab-url.ts";
import { lead } from "#lib/text.ts";
import { type EventSummary, KIND_LABEL, pastBefore } from "#lib/types.ts";
import { vacantDays } from "#lib/vacancy.ts";
import { viewer } from "#lib/viewer.svelte.ts";
import { reach } from "#lib/visibility.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const actor = $derived(data.actor);
// ハコの公開範囲で、検索とリンクカードに出すかが決まる（人と団体は public）
const r = $derived(reach(actor.visibility));
// 複数日にまたがる会は、今日から先を「これから」に、きのうまでを「これまで」に並べる
const today = $derived(dayKey(new Date()));
const yesterday = $derived(dayKey(pastBefore()));
const upcoming = $derived.by(() => {
	const now = Date.now();
	return data.events.filter(
		(e) =>
			new Date(e.startsAt).getTime() >= now - 86_400_000 ||
			(eventDays(e).at(-1) as string) >= today,
	);
});
// フライヤーのタブに貼る会。見せ方は壁のページと同じものを使う
const flyers = $derived.by(() => {
	const list = upcoming.filter((e) => !wallView.uploaded || e.flyerUrl);
	return wallView.once ? firstOfRepeats(list) : list;
});
// 下の一覧に出ている日（カレンダーの升から飛べる日）
const anchorDays = $derived(
	new Set([...upcoming, ...data.past].flatMap(eventDays)),
);
const canEdit = $derived(viewer.managed.includes(actor.handle));
// 運営者は、引き取られたハコ・団体のページの中身を直せる（管理者・予定表・壁は触れない）。管理者のいないハコは、ポスターだけ替えられる
const canEditAsOperator = $derived(
	!canEdit &&
		!!viewer.admin &&
		// 管理者のいないページは、ハコのポスターだけ
		(actor.hasManager ? actor.kind !== "person" : actor.kind === "space"),
);

// カレンダーで見ている週（月）。移っても、ページは替えずにこの升目だけを替える。開いたときは今月。
// 今月の升目の先頭から先の会は data.events にぜんぶ入っている。それより前だけ、そのぶんを取ってくる
type Span = { week: string[] | null; year: number; month: number };
let moved = $state<(Span & { handle: string; past: EventSummary[] }) | null>(
	null,
);
// 週の月は、週のまんなかの日の月（月の表示へ切り替えるときの行き先）
const weekSpan = (day: string): Span => {
	const week = weekOf(day);
	return {
		week,
		...(parseMonth(week[3].slice(0, 7)) as { year: number; month: number }),
	};
};
// ほかのページへ移ったら今月に戻す（同じ部品のまま中身だけ替わる）
const shown = $derived(moved?.handle === actor.handle ? moved : null);
const span = $derived<Span>(
	shown ?? { week: null, year: data.calendar.year, month: data.calendar.month },
);
const grid = $derived(
	span.week ? [span.week] : monthGrid(span.year, span.month),
);
const isPast = (first: string) => first < data.calendar.grid[0][0];
const thisMonth = $derived(
	monthKey(span.year, span.month) === today.slice(0, 7),
);
// 前後の週（月）と、週・月の切り替えの行き先。週は開いている月の 1 日の週へ（今月なら今週へ）、月は開いている週の月へ
const step = (delta: number): Span =>
	span.week
		? weekSpan(shiftDay(span.week[0], delta * 7))
		: { week: null, ...shiftMonth(span.year, span.month, delta) };
const toWeek = () =>
	weekSpan(thisMonth ? today : `${monthKey(span.year, span.month)}-01`);
const toMonth = (): Span => ({ ...span, week: null });
// 日付を選んで、その日を含む週（月）へ飛ぶ
const jump = (day: string): Span | null => {
	const ym = parseMonth(day.slice(0, 7));
	return ym && (span.week ? weekSpan(day) : { week: null, ...ym });
};
async function move(to: Span | null) {
	const { handle } = actor;
	if (!to) {
		moved = null;
		return;
	}
	moved = { handle, ...to, past: [] };
	const { from, to: until } = to.week
		? weekRange(to.week)
		: gridRange(to.year, to.month);
	if (!isPast(dayKey(from))) return;
	const res = await fetch(
		`/api/events?${new URLSearchParams({ actor: handle, from: from.toISOString(), to: until.toISOString(), ongoing: "1" })}`,
	);
	// 取ってくる間にさらに移っていたら、捨てる
	if (
		res.ok &&
		moved?.handle === handle &&
		moved.week?.[0] === to.week?.[0] &&
		moved.year === to.year &&
		moved.month === to.month
	)
		moved = { ...moved, past: await res.json() };
}
const hasAccess = $derived(
	!!(
		actor.address ||
		actor.access ||
		actor.hours ||
		actor.closedDays ||
		actor.operator ||
		actor.groups.length
	),
);
// 管理者のいないハコ・団体は、店や団体の公式ページではない。名前とリンクと店の写真だけを出す（アイコンと紹介文はサーバーが落とす）
const unofficial = $derived(actor.kind !== "person" && !actor.hasManager);
// 都道府県から書いた住所。Google マップで場所を特定しやすくする
const address = $derived(fullAddress(actor.region, actor.address));
const mapUrl = $derived(
	address
		? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
		: null,
);
// 地図と口コミは Google マップに任せる（API は使わずリンクだけ）
const reviewsUrl = $derived(
	`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
		[actor.name, address].filter(Boolean).join(" "),
	)}`,
);
// タイムライン・フライヤー・カレンダー・間取りは、同じ場所で切り替えて見せる（縦に並べると長い）。
// 並びはイベントの一覧（EventViews）と揃える。
// いまの見せ方は URL の 2 段目に持つ（/@handle/wall。tab-url.ts）。2 段目が無ければタイムライン（初めて来た人がまず知りたいのは、ここで何が開かれるか）。
// 会がひとつも無いハコは、空のタイムラインの下に間取りを添える
const tabs = $derived(
	[
		{ id: "timeline", label: "タイムライン" },
		{ id: "wall", label: "フライヤー" },
		{ id: "calendar", label: "カレンダー" },
		actor.rooms.length > 0 && { id: "plan", label: "間取り" },
	].filter((t): t is { id: string; label: string } => !!t),
);
const tab = $derived(
	tabs.find((t) => t.id === page.params.tab)?.id ?? "timeline",
);
// SNS はアイコン付きのバッジで上に、それ以外のリンクは下に
const social = $derived(actorSns(actor));
const seats = $derived(planSeats(actor.rooms));
// 間取りを立体で見ているか
let solid = $state(false);
let modelReady = $state(false);
const description = $derived(actor.catch ?? lead(actor.summary) ?? undefined);

// ポスターだけを紙 1 枚に刷る
// 空いている日（管理者のいるハコが、出すと決めた曜日だけ）。HTML は全員に同じものを配るので、今日がいつかはブラウザで決める
let vacant = $state<Set<string>>();
$effect(() => {
	vacant = new Set(
		unofficial
			? []
			: vacantDays(data.events, actor.handle, actor.openDays, actor.busyDays),
	);
});
// 検索エンジン向けの構造化データ（ハコと団体だけ）
const ld = $derived(actorJsonLd(actor, page.url.origin));
// ポスターを押すと、ページを移らずに、暗くした上に大きく見せる（<dialog>。Esc でも閉じる）。
// 指では、横に送るとめくれ、下へ引くと閉じ、つまむと拡大する（photo-touch.ts）。
// スクリプトが無ければ、リンクのまま元の画像が開く
let zoom = $state<HTMLDialogElement>();
let viewing = $state<number | null>(null);
function view(e: MouseEvent, i: number) {
	// 新しいタブで開く操作は、そのまま通す
	if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
	e.preventDefault();
	viewing = i;
	zoom?.showModal();
}
// 左右へ 1 枚。端まで行ったら反対の端へ
function turn(by: number) {
	const n = actor.posterUrls.length;
	if (viewing !== null) viewing = (viewing + by + n) % n;
}
// 刷るのは 1 枚ずつ。刷っている 1 枚にだけ print-sheet を付ける
let sheets = $state<HTMLElement[]>([]);
let printing = $state<number | null>(null);
async function printPoster(i: number) {
	printing = i;
	await tick();
	await printSheet(sheets[i], () => {
		printing = null;
	});
}
</script>

<svelte:head>
	<title>{actor.name} | イベントカレンダー◱</title>
	<!-- URL を知っている人だけのハコは、貼られても名前と紹介がカードから広がらないよう、無地にする -->
	{#if description && r.share}<meta name="description" content={description} />{/if}
	<meta property="og:title" content={r.share ? actor.name : 'ハコ'} />
	{#if description && r.share}<meta property="og:description" content={description} />{/if}
	<!-- 非公式のページは、店の名前で検索した人に公式より先に見せない。引き取られたら載る -->
	{#if unofficial || !r.index}<meta name="robots" content="noindex" />{:else if ld}{@html jsonLdScript(ld)}{/if}
</svelte:head>

<!-- 人・団体・ハコとも同じ名刺のカード（.profile-card）。上から、名前、紹介、リンクと設備、アクセス、声のかけ方。列には分けない（中身の量で左右の釣り合いが崩れるため） -->
<!-- 上辺のテープに、何のページか（場・人・団体）を書く。名前の下の行では繰り返さない -->
<header class="profile-card mt-6 mb-8 p-5 sm:p-6" data-tape={KIND_LABEL[actor.kind]}>
	<!-- 名刺の部分は X や Misskey のプロフィールと同じ並び: カードの上辺いっぱいにバナー、その下端に重ねて左に丸い顔、右にボタン、下に名前と @ID。
	     写真が無ければ、地より一段沈めた低い帯（顔が半分掛かる高さ。何も無い帯を 3:1 のまま残すと、空きが目立つ）。顔の縁取りはカードの地の色 -->
	<div class="profile-banner relative -mx-5 -mt-5 {actor.headerUrl ? 'aspect-[3/1]' : 'h-16 sm:h-20'} overflow-hidden rounded-t-(--radius-lg) sm:-mx-6 sm:-mt-6">
		{#if actor.headerUrl}<Picture src={actor.headerUrl} alt="" sizes="(min-width: 64rem) 60rem, 100vw" class="h-full w-full object-cover" /><span class="profile-fade"></span>{/if}
	</div>
	<div class="flex items-start justify-between gap-3">
		<div class="profile-ring relative -mt-10 shrink-0 rounded-full p-1 sm:-mt-14">
			{#if actor.avatarUrl}
				<Picture src={actor.avatarUrl} alt="" sizes="7rem" class="h-20 w-20 rounded-full object-cover sm:h-28 sm:w-28" />
			{:else}
				<span class="grid h-20 w-20 place-items-center rounded-full bg-surface text-4xl text-accent-ink sm:h-28 sm:w-28" aria-hidden="true">{[...actor.name][0]}</span>
			{/if}
		</div>
		{#if canEdit || canEditAsOperator}
			<div class="mt-3 flex flex-wrap justify-end gap-2">
				{#if canEdit}
					<a href="/@{actor.handle}/edit" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">ページを編集</a>
					<a href="/@{actor.handle}/moderation" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">モデレーション</a>
				{:else}
					<a href="/@{actor.handle}/edit" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">{actor.hasManager ? '運営として直す' : '運営としてポスターを替える'}</a>
				{/if}
			</div>
		{/if}
	</div>
	<h1 class="mt-3 text-[clamp(1.5rem,3vw,2rem)] leading-tight">{actor.name}</h1>
	<p class="mt-1 text-sm text-muted">
		@{actor.handle}{#if unofficial}<span class="badge-unofficial ml-2 align-middle">非公式</span>{/if}
	</p>
	{#if actor.catch}<p class="mt-3 text-lg text-accent-ink">{actor.catch}</p>{/if}
	<!-- 紹介（Bio）は 1 つだけ。短いひとことも、長い案内（## 見出し、- 箇条書き）も、名前の下のここに出す -->
	{#if actor.summary}<div class="mt-3 max-w-[40em]"><Blocks text={actor.summary} /></div>{/if}
	{#if unofficial}
		<p class="mt-3 max-w-[34em] text-xs text-muted">
			非公式のページです。運営者の方は<a href="/claim/{actor.handle}" class="underline underline-offset-2 hover:text-accent-ink">引き取り</a>か<a href="/takedown/{actor.handle}" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">取り下げ</a>ができます。
		</p>
	{/if}
	<div class="pills mt-4 [&:not(:has(*))]:hidden">
		<!-- 住所があれば、下のアクセスの表に地図・口コミへのリンクと並べて出す -->
		{#if !address && actor.region}<span class="chip chip-plain">{actor.region}</span>{/if}
		{#if actor.url}<a href={actor.url} class="chip" rel="noopener">{actor.url.replace(/^https?:\/\//, '')}</a>{/if}
		{#each social.sns as s (s.url)}
			<a href={s.url} class="chip gap-1.5" rel="noopener" aria-label="{SNS_NAME[s.kind]} {s.label}" title={SNS_NAME[s.kind]}>
				<svg viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON[s.kind]} /></svg>
				{s.label}
			</a>
		{/each}
		<!-- SNS のほかのリンク（予約のページ、通販など）も、ここに並べる。前はページのいちばん下に「リンク」の節で置いていて、一覧の下まで送らないと見つからなかった -->
		{#each social.rest as l (l.url)}<a href={l.url} class="chip" rel="noopener">{l.label} ›</a>{/each}
		{#if actor.kind === 'space' && !actor.address}<a href={reviewsUrl} class="chip" rel="noopener">Google マップの口コミ ›</a>{/if}
	</div>
	<!-- X のフォロー数の行にあたる所。これからの間の数と、予定表の購読 -->
	<p class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
		<span><span class="font-bold tabular-nums text-text">{upcoming.length}</span> これからの間</span>
		<a href="webcal://{page.url.host}/@{actor.handle}/feed.ics" class="more">カレンダーで購読</a>
	</p>
	{#if actor.facilities.length}
		<div class="pills mt-3">
			{#each actor.facilities as f (f)}<span class="chip chip-plain">{f}</span>{/each}
		</div>
	{/if}
	{#if hasAccess}
		<!-- アクセスは、見出しと中身の組を並べる。広い画面では 2 組ずつ（.defs-cols）。組の数が少なくても、空いた列ができない -->
		<dl class="defs-cols mt-4 border-t border-line pt-4 text-sm">
			{#if actor.address}
				<!-- 住所は 1 行まるごと使う（半分の幅だと、後ろの「地図」「口コミ」が次の行に落ちる） -->
				<div class="md:col-span-2"><dt>住所</dt>
				<dd><span class="mr-3 inline-block">{address ?? ADDRESS_HIDDEN}</span>{#if mapUrl}<a href={mapUrl} class="whitespace-nowrap text-accent-ink hover:underline" rel="noopener">地図 ›</a>{/if}{#if actor.kind === 'space'}<a href={reviewsUrl} class="ml-3 whitespace-nowrap text-accent-ink hover:underline" rel="noopener">口コミ ›</a>{/if}</dd></div>
			{/if}
			{#if actor.access}<div><dt>行き方</dt><dd class="whitespace-pre-line">{actor.access}</dd></div>{/if}
			{#if actor.hours}<div><dt>営業時間</dt><dd class="whitespace-pre-line">{actor.hours}</dd></div>{/if}
			{#if actor.closedDays}<div><dt>定休日</dt><dd class="whitespace-pre-line">{actor.closedDays}</dd></div>{/if}
			{#if actor.operator}<div><dt>運営</dt><dd>{actor.operator}</dd></div>{/if}
			{#if actor.groups.length}<div><dt>界隈</dt><dd class="flex flex-wrap gap-1.5">{#each actor.groups as g (g.handle)}<a href="/spaces?group={g.handle}" class="chip">{g.name}</a>{/each}</dd></div>{/if}
		</dl>
	{/if}
	{#if actor.kind === 'space' && !unofficial}
		<!-- 料金表より先に、誰に声をかければいいか -->
		<div class="mt-4 border-t border-line pt-4">
			<p class="text-sm font-semibold">ここで開けたい人は、まず声をかけてみてください。</p>
			{#if actor.hostGuide}<p class="mt-2 whitespace-pre-line text-sm text-muted">{actor.hostGuide}</p>{/if}
			<div class="pills mt-3">
				{#if actor.xHandle}<a href="https://x.com/{actor.xHandle}" class="chip chip-tape gap-1.5" rel="noopener" aria-label="X で @{actor.xHandle} に声をかける"><svg viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON.x} /></svg>で @{actor.xHandle} に声をかける ›</a>{/if}
				<a href="/new?space={actor.handle}" class="chip">日が決まっていたら、ここでまがりする ›</a>
			</div>
		</div>
	{/if}
</header>

{#if actor.spaces.length}
	<!-- 団体が束ねているハコ。下の一覧には、ここで開かれる会も並ぶ -->
	<section class="mb-8">
		<div class="section-head">
			<h2 class="section-sub">ハコ</h2>
			<span class="chip">{actor.spaces.length} 軒</span>
		</div>
		<div class="pills">
			{#each actor.spaces as s (s.handle)}
				<a href="/@{s.handle}" class="chip gap-1.5">
					{#if s.avatarUrl}<Picture src={faceSrc(s.avatarUrl)} alt="" sizes="1rem" lazy class="h-4 w-4 shrink-0 rounded-full object-cover" />{/if}
					{s.name}{#if s.region}<span class="text-muted">{s.region}</span>{/if}
				</a>
			{/each}
		</div>
	</section>
{/if}

{#if canEdit && actor.kind === 'space' && !actor.rooms.length}
	<!-- 見取り図は任意だが、管理者には載せるよう促す -->
	<p class="mb-8 notice">間取りがまだありません。どこを借りられるかが伝わるよう、<a href="/@{actor.handle}/edit">見取り図を描きましょう ›</a></p>
{/if}

{#if actor.posterUrls.length}
	<!-- ポスターは看板の下、見せ方のタブの上に、上げた順に横に並べて貼る。
	     狭い画面では折り返さず、画面の端まで使って横に送る（次の 1 枚が端にのぞく）。広い画面では、入りきらなければ折り返す -->
	<div class="-mx-4 mb-10 flex snap-x scroll-px-4 items-start gap-x-6 overflow-x-auto px-4 pt-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:gap-x-8 sm:gap-y-10 sm:overflow-visible sm:px-0 sm:pt-3 sm:pb-0 [&::-webkit-scrollbar]:hidden">
		{#each actor.posterUrls as url, i (url)}
			<div class="w-60 shrink-0 snap-start">
				<!-- 押すと、その場で大きく見せる -->
				<a href={url} onclick={(e) => view(e, i)} class="flyer-pin" class:print-sheet={printing === i} style="--tilt: {flyerStyle(url).tilt / 2}deg" bind:this={sheets[i]}>
					{#if printing === i}
						<!-- 刷るときは、縮小版でなく元の画像 -->
						<img src={url} alt="" />
					{:else}
						<Picture src={url} alt="{actor.name} のポスター{actor.posterUrls.length > 1 ? ` ${i + 1} 枚目` : ''}" sizes="16rem" />
					{/if}
				</a>
				<p class="mt-6 text-center"><button type="button" class="btn gap-2" onclick={() => printPoster(i)}><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d={PRINT_ICON} /></svg>{actor.posterUrls.length > 1 ? 'この 1 枚を印刷する' : 'ポスターを印刷する'}</button></p>
			</div>
		{/each}
	</div>
	<!-- 大きく見せる窓。ポスターとボタンのほかを押すと閉じる。
	     ボタンはポスターに重ねない: 狭い画面では上下を、広い画面では左右を、ボタンのぶん空けておく -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions （キーでは Esc で閉じ、← → でめくる） -->
	<dialog
		bind:this={zoom}
		class="poster-viewer m-0 h-dvh max-h-none w-screen max-w-none items-center justify-center bg-transparent p-0 backdrop:bg-black/75 open:flex"
		aria-label="{actor.name} のポスター"
		onclose={() => (viewing = null)}
		onclick={(e) => (e.target as Element).closest('img, button') || zoom?.close()}
		onkeydown={(e) => e.key === 'ArrowLeft' ? turn(-1) : e.key === 'ArrowRight' && turn(1)}
		use:photoTouch={{ turn: actor.posterUrls.length > 1 ? turn : undefined }}
	>
		{#if viewing !== null}
			{#key viewing}
				<Picture src={actor.posterUrls[viewing]} alt="{actor.name} のポスター" sizes="100vw" class="h-auto max-h-[calc(100dvh-8rem)] w-auto max-w-[94vw] sm:max-h-[92dvh] sm:max-w-[calc(100vw-8rem)]" />
			{/key}
			<button type="button" class="poster-viewer-btn right-3 top-3" aria-label="閉じる" onclick={() => zoom?.close()}>×</button>
			{#if actor.posterUrls.length > 1}
				<button type="button" class="poster-viewer-btn bottom-3 left-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2" aria-label="前のポスター" onclick={() => turn(-1)}>‹</button>
				<button type="button" class="poster-viewer-btn bottom-3 right-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2" aria-label="次のポスター" onclick={() => turn(1)}>›</button>
				<!-- 枚数は幅いっぱいに取るので、下に並ぶボタンへの操作を遮らないようにする -->
				<p class="pointer-events-none absolute inset-x-0 bottom-6 text-center sm:bottom-3 text-sm tabular-nums text-white">{viewing + 1} / {actor.posterUrls.length}</p>
			{/if}
		{/if}
	</dialog>
{/if}

<!-- 切り替えても、見ている位置は動かさない。戻るボタンでタブをたどらせない。
     タブは X や Misskey のプロフィールと同じ: 幅いっぱいに等分して、選んでいるタブの下に線を一本（.tabs。みんなの一覧の EventViews と同じ） -->
<nav class="tabs mb-6" aria-label="見せ方">
	{#each tabs as t (t.id)}
		<a href={actorTabHref(actor.handle, t.id)} aria-current={tab === t.id ? 'page' : undefined} data-sveltekit-reset="false" data-sveltekit-replacestate>{t.label}</a>
	{/each}
</nav>
{#if tab === 'wall'}<div class="mb-6 flex justify-end"><FlyerFilter /></div>{/if}

<!-- タブの中身も X や Misskey に寄せる: 一覧は日ごとに罫線で区切った 1 枚の流れ（フライヤーは、テープで貼った壁のまま）。.feed は中の道具（ボタン）を丸くする -->
<div class="feed">
{#if tab === 'plan'}
	<!-- 間取り: ハコの中の区画。間はこのどれかで開かれる -->
	<section class="mb-12" aria-label="間取り">
		<!-- 見出しは置かない（上のタブが「間取り」）。その位置に、立体への切り替えを置く。
		     立体は、寸法を測って書いた間取り（実寸）にだけ出す。押したときに初めて three.js を読む -->
		<div class="section-head">
			{#if actor.rooms[0].site}
				<button type="button" class="btn btn-sm" aria-pressed={solid} onclick={() => {
					solid = !solid;
					modelReady = false;
				}}>{solid ? '平面図に戻す' : '立体で見る'}</button>
			{:else}<span></span>{/if}
			{#if seats}<span class="text-sm tabular-nums text-muted">{seats} 席</span>{/if}
		</div>
		<!-- 平面図は置いたまま、立体を同じ升に重ねる（切り替えで下の中身が動かない）。立体が描けたら、平面図を隠す -->
		<div class="grid">
			<div class="col-start-1 row-start-1" class:invisible={solid && modelReady}>
				<FloorPlan rooms={actor.rooms} maxHeight={42} />
			</div>
			{#if solid}
				{#await import('#lib/components/FloorModel.svelte') then { default: FloorModel }}
					<div class="col-start-1 row-start-1">
						<FloorModel rooms={actor.rooms} maxHeight={42} onready={() => (modelReady = true)} onfail={() => (solid = false)} />
					</div>
				{/await}
			{/if}
		</div>
	</section>
{:else if tab === 'calendar'}
	<!-- 升を押すと、タイムラインのその日へ -->
	<section class="mb-12">
		<div class="section-head">
			<h2 class="section-sub">{span.week ? weekLabel(span.week) : `${span.year}年${span.month}月`}</h2>
			<nav class="flex flex-wrap items-center justify-end gap-2 text-sm" aria-label="{span.week ? '週' : '月'}の移動">
				<span class="views mr-2">
					<button type="button" aria-pressed={!!span.week} onclick={() => span.week || move(toWeek())}>週</button>
					<button type="button" aria-pressed={!span.week} onclick={() => span.week && move(toMonth())}>月</button>
				</span>
				<button type="button" class="btn btn-sm" aria-label="前の{span.week ? '週' : '月'}" onclick={() => move(step(-1))}>‹</button>
				<button type="button" class="btn btn-sm" onclick={() => move(span.week ? weekSpan(today) : null)}>今日</button>
				<button type="button" class="btn btn-sm" aria-label="次の{span.week ? '週' : '月'}" onclick={() => move(step(1))}>›</button>
				<DateJump value={span.week ? span.week[0] : `${monthKey(span.year, span.month)}-01`} onpick={(d) => d && move(jump(d))} />
			</nav>
		</div>
		<MonthGrid year={span.year} month={span.month} {grid} week={!!span.week} events={shown && isPast(grid[0][0]) ? shown.past : data.events} {anchorDays} anchorHref="/@{actor.handle}" compact titled {vacant} vacantHref={actor.xHandle ? `https://x.com/${actor.xHandle}` : `/new?space=${actor.handle}`} />
	</section>
{:else if tab === 'wall'}
	<!-- これからの間のフライヤーを貼った壁。ここの会だけなので、まとめのビラには畳まない -->
	<section class="mb-12 pt-4">
		<h2 class="sr-only">フライヤー</h2>
		{#if flyers.length === 0}
			<Empty title={wallView.uploaded && upcoming.length ? '画像のフライヤーを上げた間は、まだありません。' : 'これからの間はまだありません。'} />
		{:else}
			<FlyerWall events={flyers} columns={wallView.cols} collapse={false} />
		{/if}
	</section>
{:else}
	<!-- 見出しは置かない（X や Misskey のタイムラインと同じ。件数と購読は名刺のカードにある）。読み上げにだけ残す -->
	<section class="mb-12">
	<h2 class="sr-only">これからの間</h2>

	{#if upcoming.length === 0}
		<Empty title="これからの間はまだありません。" hint="くねくねし始めたらここに出ます。" />
	{/if}
	<DayList events={upcoming} collapse={false} compact page={actor.handle} from={today} />
	<!-- 会がひとつも無いハコは、空のままにせず、間取りを添える -->
	{#if upcoming.length === 0 && data.past.length === 0 && actor.rooms.length > 0}
		<a href={actorTabHref(actor.handle, 'plan')} class="mt-8 block" aria-label="間取りを見る" data-sveltekit-reset="false" data-sveltekit-replacestate>
			<FloorPlan rooms={actor.rooms} maxHeight={42} />
		</a>
	{/if}
	</section>

	<!-- どんな会を開いてきたか。新しいほうから数件だけ出し、続きは /@handle/past -->
	{#if data.past.length}
		<section class="mb-12">
			<h2 class="sr-only">これまでの間</h2>
			<DayList events={data.past} collapse={false} compact page={actor.handle} to={yesterday} />
			{#if data.morePast}<p class="text-right text-sm"><a href="/@{actor.handle}/past" class="more">これまでの間をすべて見る ›</a></p>{/if}
		</section>
	{/if}
{/if}
</div>

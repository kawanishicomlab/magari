<script lang="ts">
import { onMount, tick } from "svelte";
import {
	applyUrlFilter,
	areaFilter,
	filterHref,
	inArea,
	inQuery,
	readWish,
	restoreFilters,
	saveFilters,
	spaceSort,
	wishFilter,
	wishResult,
	wishStale,
} from "#lib/area-filter.svelte.ts";
import favicon from "#lib/assets/favicon.svg";
import logo from "#lib/assets/logo.svg";
import AreaFilter from "#lib/components/AreaFilter.svelte";
import Graffiti from "#lib/components/Graffiti.svelte";
import InstallHint from "#lib/components/InstallHint.svelte";
import Picture from "#lib/components/Picture.svelte";
import PullRefresh from "#lib/components/PullRefresh.svelte";
import Shortcuts from "#lib/components/Shortcuts.svelte";
import { faceSrc } from "#lib/media.ts";
import { keptView, VIEW_KEY } from "#lib/saved-filter.ts";
import { eventText } from "#lib/search.ts";
import { MISSKEY_ICON } from "#lib/sns.ts";
import { spaceGroups } from "#lib/space-groups.ts";
import { SPACE_SORTS, type SpaceSort } from "#lib/space-sort.ts";
import { swipeArrived, swipeTabs, swiping } from "#lib/swipe-tabs.ts";
import { arriveTab, leaveTab, tabKey } from "#lib/tab-scroll.ts";
import { isEventList, isGroupList, isSpaceList } from "#lib/tab-url.ts";
import { type GroupSummary, type Tag, tagHref } from "#lib/tags.ts";
import type { EventSummary, SpaceSummary } from "#lib/types.ts";
import { refreshViewer, viewer } from "#lib/viewer.svelte.ts";
import { reportView } from "#lib/views.ts";
import {
	afterNavigate,
	beforeNavigate,
	goto,
	onNavigate,
} from "$app/navigation";
import { navigating, page } from "$app/state";
import type { LayoutProps } from "./$types";
import "./layout.css";

let { children, data }: LayoutProps = $props();
const follow = $derived(data.follow);
// だれが見ているかは HTML に入っていない（公開ページは全員に同じものを配る）。開いた直後と、ページを移るたびに Cookie から読む
// Cookie を読むまでは、ログインしているか分からない（ログイン中の人に「ログイン」を一瞬見せない）
let viewerKnown = $state(false);
let main = $state<HTMLElement>();
// イベントの見せ方（タイムライン・フライヤー・カレンダー）を替えても、それぞれを送っていた位置に戻す（tab-scroll.ts）。
// 戻る・進むは、今までどおり SvelteKit が位置を戻す
const viewKey = (url: URL | undefined) =>
	url && isEventList(url.pathname)
		? tabKey(url.pathname, url.searchParams.get("group"))
		: null;
beforeNavigate((navigation) => {
	const from = viewKey(navigation.from?.url);
	const to = viewKey(navigation.to?.url);
	if (from && to && from !== to && navigation.type !== "popstate")
		leaveTab(from, to, scrollY);
});
afterNavigate((navigation) => {
	const y = arriveTab(viewKey(navigation.to?.url) ?? "");
	if (y) scrollTo(0, y);
	// 最後に見ていた見せ方を覚える。ホーム画面から開いたとき、そこから始める（app.html の script）
	const view = keptView(location.pathname);
	try {
		if (view) localStorage.setItem(VIEW_KEY, view);
		else if (view === null) localStorage.removeItem(VIEW_KEY);
	} catch {
		// 覚えられなくても、次はタイムラインから始まるだけ
	}
	// 指で送ってタブを替えたのなら、中身を送った向きから入れる
	swipeArrived(main);
	// 絞り込みを URL に書き直しただけ（下の $effect）。ページは移っていない
	if (navigation.shallow) return;
	// サイトの中のリンクでも、絞り込みの載った URL に来たら、それを選ぶ。
	// 開いた直後は restoreFilters が読む。戻る・進むでは選び直さない（絞り込みはページを移っても同じものを使う）
	if (navigation.to && ["link", "goto", "form"].includes(navigation.type))
		applyUrlFilter(navigation.to.url);
	refreshViewer();
	viewerKnown = true;
	// 見られた回数（管理者に見せる）。載せる側が自分で見たぶんは数えない
	if (!viewer.loggedIn) reportView(location.pathname);
});
// 回線が切れているあいだ出ているのは、前に見たときの中身（src/service-worker/index.ts）。そのことを言う
let offline = $state(false);
const checkOnline = () => {
	offline = !navigator.onLine;
};
// ナビの時計。会の時刻はどれも日本時間なので、見ている人の場所によらず日本時間で出す。
// HTML は全員に同じものを配るので、時刻はブラウザで入れる
const clockFormat = new Intl.DateTimeFormat("ja-JP", {
	timeZone: "Asia/Tokyo",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});
let clock = $state("");
onMount(() => {
	const tick = () => {
		clock = clockFormat.format(new Date());
	};
	tick();
	const timer = setInterval(tick, 10_000);
	return () => clearInterval(timer);
});
onMount(() => {
	checkOnline();
	// はじめて開いたページは、Service Worker が動き出す前に読み込まれている。
	// いま開いているページと読み込んだファイルを知らせて、次はオフラインでも出せるようにする
	if (!("serviceWorker" in navigator)) return;
	// このページ自体が Service Worker を通って来たなら、もう取ってある。
	// navigator.serviceWorker.controller では見分けられない（読み込みの途中で動き出すと、ここに来るまでに入っている）
	const [entry] = performance.getEntriesByType("navigation");
	if ((entry as PerformanceNavigationTiming | undefined)?.workerStart) return;
	navigator.serviceWorker.ready.then((registration) =>
		registration.active?.postMessage({
			type: "warm",
			urls: [
				location.href,
				...performance.getEntriesByType("resource").map((e) => e.name),
			],
		}),
	);
});
// 絞り込み（エリア・検索語・壁の見せ方・ハコの並べ替え）をブラウザに覚える。HTML は全員に同じものを配るので、戻すのはブラウザで。
// 戻し終わるまで一覧は隠してある（app.html の script と layout.css の data-restoring）。絞る前の姿を一瞬見せない
let restored = $state(false);
$effect(() => {
	if (restored) return saveFilters();
	restoreFilters();
	restored = true;
	tick().then(() => delete document.documentElement.dataset.restoring);
});
// ページ遷移: 前のページを画面に残したまま次を組み、見えている画像が出せるようになってから一度に差し替える。
// フェードはしない（前のページが透けて重なる）。対応していないブラウザでは何もしない。
// 指で送ってタブを替えたときは挟まない（中身はもう画面の外へ送り出してあり、次の中身は横から入る）
onNavigate((navigation) => {
	if (navigation.shallow || swiping() || !document.startViewTransition) return;
	return new Promise((resolve) => {
		document.startViewTransition(async () => {
			resolve();
			await navigation.complete;
			await imagesReady();
		});
	});
});
// 画面に入っている画像の読み込みと復号を待つ。初めての画像で遷移が止まって見えないよう、待つのは短い間だけ
function imagesReady() {
	const pending = [...document.images]
		.filter((img) => {
			const r = img.getBoundingClientRect();
			return r.bottom > 0 && r.top < innerHeight;
		})
		.map((img) => {
			img.loading = "eager";
			return img.decode().catch(() => {});
		});
	return Promise.race([
		Promise.all(pending),
		new Promise((r) => setTimeout(r, 300)),
	]);
}
// フォームはページごと送り直す（次のページが出るまで少し間が空く）。そのあいだ送るボタンを押せなくして、二度送りを防ぐ。
// 確認で取りやめた送信（preventDefault）には付けない。戻るで前の画面が出直したときは外す
const markBusy = (e: SubmitEvent) => {
	if (!e.defaultPrevented)
		(e.target as HTMLFormElement).setAttribute("data-busy", "");
};
const clearBusy = () => {
	for (const f of document.querySelectorAll("form[data-busy]"))
		f.removeAttribute("data-busy");
};
// いまいる所（ナビの「イベント」「ハコ」、選んでいるタブ）をもう一度押したら、一番上へ戻る（X や Misskey と同じ）。
// SvelteKit がリンクを受けるより先に見る（同じページへ移り直させない）
onMount(() => {
	const toTop = (e: MouseEvent) => {
		if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const a = (e.target as Element).closest<HTMLAnchorElement>(
			"header nav a[aria-current], nav.tabs > a[aria-current]",
		);
		// ナビの「イベント」は、フライヤーやカレンダーにいる間はタイムラインへ行くリンク（そのまま移る）
		if (!a || (a.closest("header") && a.pathname !== location.pathname)) return;
		e.preventDefault();
		scrollTo({
			top: 0,
			behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
				? "auto"
				: "smooth",
		});
	};
	document.addEventListener("click", toTop, true);
	return () => document.removeEventListener("click", toTop, true);
});
const nav = [
	// icon は 24×24 の線画（svg の path）。イベントは切符、ハコは店先、グループは人の並び
	{
		href: "/events",
		label: "イベント",
		icon: "M3 9a3 3 0 0 0 0 6v2a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2a3 3 0 0 0 0-6V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2zM14 5v2M14 11v2M14 17v2",
	},
	{
		href: "/spaces",
		label: "ハコ",
		icon: "M3 10l2-6h14l2 6M3 10h18M5 10v10h14V10M10 20v-6h4v6",
	},
	{
		href: "/groups",
		label: "グループ",
		icon: "M17 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1a4 4 0 0 0-3-3.9M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
	},
];
const REPO = "https://github.com/kawanishicomlab/magari";
// タイムライン・フライヤー・カレンダーはイベントの見せ方（EventViews）で、どれも /events の下にある。どれにいてもナビは「イベント」
// 本文がナビの下に入ったら、ナビに地の色を敷く
// 0（一番上）〜 1。スクロールし始めの 120px で、地の色を少しずつ濃くする
let tint = $state(0);
const onScroll = () => {
	tint = Math.min(window.scrollY / 120, 1);
};
// 途中までスクロールした位置で開き直したときも、最初から敷く
$effect(onScroll);
const isActive = (href: string) =>
	href === "/events"
		? isEventList(page.url.pathname)
		: page.url.pathname.startsWith(href);
// エリアの絞り込みは、イベントの各ページとハコ・グループの一覧で同じ位置（ナビのすぐ下）に出す。絞る対象はそのページのデータ
const filterItems = $derived<{ area: string | null }[] | undefined>(
	isEventList(page.url.pathname)
		? page.data.events
		: isSpaceList(page.url.pathname)
			? page.data.spaces
			: isGroupList(page.url.pathname)
				? // グループは、ハコや会のあるエリアをいくつも持つ。エリアごとに 1 件と数える
					((page.data.groups ?? []) as GroupSummary[]).flatMap((g) =>
						g.areas.map((area) => ({ area })),
					)
				: undefined,
);
// タグ（団体）で絞るチップ。会の各ページとハコの一覧で、エリアと同じ行の後ろに並べる。選んだタグは URL の ?group= に持つ。
// ハコの一覧では、選んだエリアにハコのある団体だけ（探す欄の語では絞らない）。選んでいるタグは、エリアにハコが無くても残す（押して外せるように）
const group = $derived(page.url.searchParams.get("group"));
const tags = $derived.by(() => {
	if (!isSpaceList(page.url.pathname))
		return ((page.data.tags ?? []) as Tag[]).map((t) => ({
			...t,
			count: String(t.upcoming),
		}));
	const all = (page.data.spaces ?? []) as SpaceSummary[];
	return spaceGroups(all, [
		...inArea(all),
		...all.filter((s) => group && s.groups.some((g) => g.handle === group)),
	]).map((g) => ({ ...g, count: `${g.count} 軒` }));
});
// タグを押した行き先。いまの見せ方はパスにあるので、そのまま持ち越される
const chipHref = (handle: string) => tagHref(page.url.pathname, handle, group);
// 探す欄は、虫めがねを押すまで畳んでおく（一覧を上へ寄せる）。語句が入っているあいだは開いたまま
let searching = $state(false);
let searchInput = $state<HTMLInputElement>();
const searchOpen = $derived(searching || areaFilter.query.trim() !== "");
// キー（/）で探す欄へ。欄のあるページ（一覧）でだけ
let shortcuts = $state<Shortcuts>();
async function focusSearch() {
	if (!filterItems) return;
	searching = true;
	await tick();
	searchInput?.focus();
}
async function toggleSearch() {
	searching = !searchOpen;
	if (!searching) {
		areaFilter.query = "";
		return;
	}
	await tick();
	searchInput?.focus();
}
// いまの絞り込みを URL に載せる（?area= ?q= ?sort=）。その URL を渡せば、踏んだ人にも同じ絞り込みで出る。
// ページは移らず、履歴も足さない（URL を書き直すだけ）。打っている途中は待つ（書き直しの回数に上限のあるブラウザがある）
$effect(() => {
	if (!restored || !filterItems) return;
	const href = filterHref(page.url);
	const timer = setTimeout(() => {
		if (href !== location.pathname + location.search)
			goto(href + location.hash, {
				shallow: true,
				replace: true,
				state: page.state,
			});
	}, 250);
	return () => clearTimeout(timer);
});
// 言葉で絞れるのは会だけ（ハコとグループの一覧には出さない）
const wishable = $derived(isEventList(page.url.pathname));
const wish = $derived(wishResult());
// 言葉で絞ったあとでエリアを選び直したら、読んでいないエリアの会を読み直す
$effect(() => {
	if (wishable && wishStale()) readWish();
});
// 打った語句ではこのページの会が 1 件も当たらない（文を打って、まだ送っていないとき）。送れば言葉として読めると伝える
const wordless = $derived(
	wishable &&
		areaFilter.query.trim() !== "" &&
		!!filterItems?.length &&
		inQuery(filterItems as EventSummary[], eventText).length === 0,
);
</script>

<svelte:window onscroll={onScroll} ononline={checkOnline} onoffline={checkOnline} onsubmit={markBusy} onpageshow={clearBusy} />

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
	<meta name="theme-color" content="#151617" />
	<meta property="og:site_name" content="イベントカレンダー◱" />
	<!-- ページが ogImage（会のフライヤー、ハコの写真）を返せばそれを、無ければ既定の画像 -->
	<meta property="og:image" content="{page.url.origin}{page.data.ogImage ?? '/og.png'}" />
	<meta name="twitter:card" content="summary_large_image" />
	<!-- 絞り込みの載った URL は、絞らない一覧と HTML が同じなので検索に載せない（タグで絞った一覧は、各ページがもう付けている） -->
	{#if filterItems && !group && ['area', 'q', 'sort'].some((k) => page.url.searchParams.has(k))}<meta name="robots" content="noindex" />{/if}
</svelte:head>

<a href="#main" class="skip-link btn btn-primary">本文へ</a>
{#if navigating.to}<div class="progress" role="progressbar" aria-label="読み込み中"></div>{/if}

<!-- 図像と字だけのナビ。上に固定するが帯は見せない。下を流れる本文は、下端へ向けて消えるぼかしで溶かす（.site-header） -->
<header class="site-header fixed inset-x-0 top-0 z-50 h-header" style:--nav-tint={tint}>
	<!-- 画面の幅いっぱいに使う。図像は左端、顔は右端。あいだのナビは、広い画面では本文の左端に揃える -->
	<div class="flex h-full items-center px-4 text-meta sm:text-sm">
		<a href="/" class="-m-2 flex shrink-0 items-center p-2" aria-label="イベントカレンダー◱"><img src={logo} alt="" class="h-7 w-7" /></a>
		<!-- 左の余白: 本文の左端（幅の半分 − 本文の半分）から、図像の幅（28px）と左右の詰め物の差を引いたもの。狭い画面ではただの間隔 -->
		<nav class="ml-[max(0.75rem,calc(50%-28rem-12px))] flex gap-5 font-medium whitespace-nowrap sm:ml-[max(1.5rem,calc(50%-28rem-12px))] sm:gap-6">
			{#each nav as item (item.href)}
				{@const active = isActive(item.href)}
				<a href={item.href} class="nav-link -my-3 flex items-center gap-1.5 py-3 transition hover:text-text {active ? 'text-text' : 'text-muted'}" aria-current={active ? 'page' : undefined} aria-label={item.label} title={item.label}>
					<!-- 狭い画面ではアイコンだけのボタンにする（タブが 3 つになり、字では右の「まがり」「ログイン」まで入りきらない） -->
					<svg viewBox="0 0 24 24" class="h-[1.375rem] w-[1.375rem] sm:h-4 sm:w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={item.icon} /></svg>
					<span class="hidden sm:inline">{item.label}</span>
				</a>
			{/each}
		</nav>
		<div class="ml-auto flex shrink-0 items-center gap-3 pl-3 sm:gap-5">
			<!-- 狭い画面では時計を出さない（ナビと「まがり」で幅を使い切る） -->
			{#if clock}<time class="hidden text-muted tabular-nums sm:block" title="日本時間">{clock} JST</time>{/if}
			<!-- このサイトの主な動作なので、ナビでここだけテープ（primary）にする。開ける画面にいる間は字に戻す -->
			{#if isActive('/new')}
				<a href="/new" class="font-medium text-text" aria-current="page">まがり</a>
			{:else}
				<!-- テープは小さいまま、押せる範囲だけナビの高さいっぱいに広げる -->
				<a href="/new" class="-mx-2 -my-3 flex px-2 py-3"><span class="btn btn-primary min-h-0 px-3 py-1 text-xs sm:text-meta">まがり</span></a>
			{/if}
			{#if viewer.loggedIn}
				<!-- 通知の一覧はまだ無い。行き先は、自分のページの通知の設定 -->
				<a href="/me#notifications" class="-m-1.5 rounded-full p-1.5 text-muted transition hover:text-text" aria-label="通知" title="通知">
					<svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
				</a>
				<a href="/me" class="-m-1.5 rounded-full p-1.5" aria-label={viewer.me?.name ?? '自分'} title={viewer.me?.name ?? '自分'} aria-current={isActive('/me') ? 'page' : undefined}>
					{#if viewer.me?.avatarUrl}
						<img src={viewer.me.avatarUrl} alt="" class="h-7 w-7 rounded-full object-cover" />
					{:else}
						<!-- 顔が無ければ、ページ（/@handle）と同じく名前の 1 文字目 -->
						<span class="grid h-7 w-7 place-items-center rounded-full bg-accent-soft text-sm leading-none text-accent-ink" aria-hidden="true">{[...(viewer.me?.name ?? '')][0] ?? ''}</span>
					{/if}
				</a>
			{:else if viewerKnown}
				<!-- 開ける気は無く、入りたいだけの人の入口（「まがり」はログインを挟まず /new に着く）。顔の出る位置に字で置く -->
				<a href="/login" class="-mx-2 -my-3 px-2 py-3 font-medium whitespace-nowrap transition hover:text-text {isActive('/login') ? 'text-text' : 'text-muted'}" aria-current={isActive('/login') ? 'page' : undefined}>ログイン</a>
			{/if}
		</div>
	</div>
</header>

<PullRefresh />
<Shortcuts bind:this={shortcuts} onsearch={focusSearch} />
<Graffiti />

<main id="main" class="mx-auto max-w-content px-4 pt-6 pb-20" bind:this={main} use:swipeTabs data-restores={filterItems ? '' : undefined}>
	{#if offline}
		<p class="mt-4 notice" role="status">オフラインです。出ているのは、前に見たときの内容です。行く前に、つながる所で確かめてください。</p>
	{/if}
	<InstallHint show={!!filterItems} />
	{#if filterItems}
		<!-- 探す欄は 1 つ。ふだんは畳んでおき、下の行の虫めがねで開く（横いっぱいの 1 行）。見た目はほかの入力欄とボタンに揃える。
			打っている間は語句で絞り、会の一覧では、送る（Enter か右のボタン）と言葉として読んで絞る（wishFilter） -->
		{#if searchOpen}
		<form id="search" class="mt-4" onsubmit={(e) => { e.preventDefault(); if (wishable) readWish(); }}>
			<div class="flex items-center gap-2">
				<input type="search" class="input min-w-0 flex-1 text-base" maxlength="200" enterkeyhint="search" placeholder={wishable ? '名前や場所、言葉で探す' : '名前や場所で探す'} aria-label={wishable ? '名前や場所、言葉で探す' : '名前や場所で探す'} bind:value={areaFilter.query} bind:this={searchInput} oninput={() => { if (wishFilter.state === 'error') wishFilter.state = 'idle'; }} />
				{#if wishable}
					<!-- 押すものはテープ（ほかの送るボタンと同じ） -->
					<button class="btn btn-primary btn-sm" disabled={!areaFilter.query.trim() || wishFilter.state === 'reading'}>言葉で探す</button>
				{/if}
			</div>
			{#if wishable}
				<p class="mt-2 text-xs text-muted empty:hidden" role="status">
					{#if wishFilter.state === 'reading'}
						読んでいます…
					{:else if wishFilter.state === 'error'}
						{wishFilter.error}。
					{:else if wish}
						「{wish.wish}」に合いそうな間は、{wish.areas.length ? `${wish.areas.join('・')}で、` : ''}この先 {wish.days} 日に {wish.ids.size} 件。
					{:else if wordless}
						語句では見つかりません。「言葉で探す」を押すと、言葉として読んで探します。
					{/if}
				</p>
			{/if}
		</form>
		{/if}
		<!-- 絞り込みは 1 行: 虫めがね・エリア・タグ（狭い画面では横に送る） -->
		<div class={searchOpen ? 'mt-3' : 'mt-4'}>
			<AreaFilter items={filterItems} bind:value={areaFilter.value}>
				{#snippet lead()}
					<button type="button" class="chip {searchOpen ? 'chip-tape' : 'chip-plain'} px-2" aria-expanded={searchOpen} aria-controls="search" aria-label={wishable ? '名前や場所、言葉で探す' : '名前や場所で探す'} onclick={toggleSearch}>
						<svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.500-3.500" /></svg>
					</button>
				{#if isSpaceList(page.url.pathname)}
						<!-- ハコの並べ替え。絞り込みと同じ行に置く（見せ方の切り替えではないので、タブにはしない） -->
						<select class="chip chip-plain sort-chip" aria-label="並べ替え" value={spaceSort.value} onchange={(e) => (spaceSort.value = e.currentTarget.value as SpaceSort)}>
							{#each SPACE_SORTS as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
						</select>
					{/if}
				{/snippet}
				{#if tags.length}
					<!-- タグ: 団体（界隈）で絞る。押すと絞り、もう一度押すと外れる。エリアとのあいだに線を 1 本（横に送る狭い画面だけ。折り返す広い画面では、線が行の端に残る） -->
					<span class="my-0.5 w-px shrink-0 self-stretch bg-line sm:hidden" aria-hidden="true"></span>
					<nav class="contents" aria-label="タグで絞る">
						{#each tags as t (t.handle)}
							{@const on = t.handle === group}
							<a href={chipHref(t.handle)} class="chip gap-1.5 {on ? 'chip-tape' : 'chip-plain'}" aria-current={on ? 'true' : undefined} data-sveltekit-reset="false">
								{#if t.avatarUrl}<Picture src={faceSrc(t.avatarUrl)} alt="" sizes="1rem" lazy class="h-4 w-4 shrink-0 rounded-full object-cover" />{/if}
								{t.name}<span class="tabular-nums opacity-70">{t.count}</span>
							</a>
						{/each}
					</nav>
				{/if}
			</AreaFilter>
		</div>
	{/if}
	{@render children()}
</main>

<!-- 奥付。ナビと同じものは繰り返さない。境界線は本文の幅に収める。左に載っている店と主催あての説明と規約類、右に連絡とソース（図像）。© は置かない -->
<footer class="mx-auto w-full max-w-content px-4">
	<nav aria-label="フッター" class="border-t border-line pt-4 pb-20 text-meta font-medium text-muted sm:pb-6">
		<div class="flex flex-wrap items-center gap-x-5 gap-y-2">
			<a href="/" class="footer-link -m-2.5 p-2.5" aria-label="イベントカレンダー◱"><img src={logo} alt="" class="h-5 w-5" /></a>
			<!-- 知らないうちに載っていた人が、どのページからでも事情を読めるように -->
			<a href="/owners" class="footer-link -my-2.5 py-2.5">お店の方へ</a>
			<a href="/eventers" class="footer-link -my-2.5 py-2.5">会を開く方へ</a>
			<a href="/policy" class="footer-link -my-2.5 py-2.5">掲載方針</a>
			<a href="/terms" class="footer-link -my-2.5 py-2.5">利用規約</a>
			<a href="/privacy" class="footer-link -my-2.5 py-2.5">プライバシー</a>
			<!-- キーボードのある端末（マウスで使う画面）にだけ、キー操作の一覧の入口を出す -->
			<button type="button" class="footer-link -my-2.5 hidden py-2.5 [@media(pointer:fine)]:block" onclick={() => shortcuts?.open()}>キー操作</button>
			<div class="ml-auto flex items-center gap-4">
				<a href="/contact" class="footer-link -mx-2 -my-3 px-2 py-3" aria-label="連絡" title="連絡">
					<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18v12H3zM3 7l9 6 9-6" /></svg>
				</a>
				{#if follow.x}
				<a href={follow.x.url} class="footer-link -mx-2 -my-3 px-2 py-3" rel="noopener" aria-label="X（@{follow.x.account}）" title="X（@{follow.x.account}）">
					<svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" /></svg>
				</a>
				{/if}
				{#if follow.misskey}
				<a href={follow.misskey.url} class="footer-link -mx-2 -my-3 px-2 py-3" rel="noopener" aria-label="Misskey（@{follow.misskey.account}）" title="Misskey（@{follow.misskey.account}）">
					<svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d={MISSKEY_ICON} /></svg>
				</a>
				{/if}
				<a href={REPO} class="footer-link -mx-2 -my-3 px-2 py-3" rel="noopener" aria-label="ソース（GitHub）" title="ソース（GitHub）">
					<svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2.1c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" /></svg>
				</a>
			</div>
		</div>
	</nav>
</footer>

<style>
	/* いまいる所の印。字の明るさだけに頼らず、下にテープを一本引く */
	.nav-link {
		position: relative;
	}
	.nav-link[aria-current]::after {
		content: "";
		position: absolute;
		inset: auto 0 0.45rem;
		height: 2px;
		background: var(--color-accent);
		transform: rotate(-1deg);
	}
	.footer-link {
		transition: color 0.15s;
	}
	.footer-link:hover {
		color: var(--color-text);
	}
</style>

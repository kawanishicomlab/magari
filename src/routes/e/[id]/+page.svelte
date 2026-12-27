<script lang="ts">
import { tick } from "svelte";
import ActorFace from "#lib/components/ActorFace.svelte";
import FloorPlan from "#lib/components/FloorPlan.svelte";
import Flyer from "#lib/components/Flyer.svelte";
import Picture from "#lib/components/Picture.svelte";
import PostEmbed from "#lib/components/PostEmbed.svelte";
import { dayKey, eventDays, formatDay, formatWhen } from "#lib/date.ts";
import { eventClaimX } from "#lib/event-claim.ts";
import { flyerStyle, flyerTitleChunks } from "#lib/flyer.ts";
import { eventJsonLd, jsonLdScript } from "#lib/jsonld.ts";
import { linkify } from "#lib/linkify.ts";
import { photoTouch } from "#lib/photo-touch.ts";
import { postEmbed } from "#lib/post-embed.ts";
import { PRINT_ICON, printSheet } from "#lib/print-flyer.ts";
import {
	addMentions,
	eventPlace,
	eventShareText,
	mentionParts,
	misskeyShareText,
	misskeyShareUrl,
	xQuoteUrl,
	xShareText,
	xShareUrl,
} from "#lib/share.ts";
import { MISSKEY_ICON, SNS_ICON } from "#lib/sns.ts";
import { viewer } from "#lib/viewer.svelte.ts";
import { reach } from "#lib/visibility.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const event = $derived(data.event);
// 終わった会（最後の日がきのうより前）。配る HTML は誰にも同じなので、ブラウザで開いたときに確かめる。
// あとから X などで着いた人を、同じハコ（無ければ主催）のこれからの間へ送る
let ended = $state(false);
$effect(() => {
	ended = (eventDays(event).at(-1) as string) < dayKey(new Date());
});
const next = $derived(event.space ?? event.hosts[0] ?? null);
// ?opened を付けずに貼る
const cleanUrl = $derived(page.url.origin + page.url.pathname);
// 共有したことが主催とハコに届くよう、メンションを足す。告知が X のポストなら、X ではその引用にする
// （引用は文の最後の URL に付くので、会のページの URL は文の中へ移す。誰かが知らせた、確かめられていない告知は引用しない）
// ハコも足す（管理者のいるハコだけ。いないハコは event.mentions に入ってこない）
const hostHandles = $derived([
	...event.hosts.map((h) => h.handle),
	...(event.space ? [event.space.handle] : []),
]);
const quote = $derived(event.urlUnverified ? null : xQuoteUrl(event.url));
const xText = $derived(
	addMentions(
		xShareText(eventShareText(event), event.mentions),
		hostHandles,
		event.mentions,
		"x",
	),
);
const shareUrl = $derived(
	quote
		? xShareUrl(`${xText}\n${cleanUrl}`, quote)
		: xShareUrl(xText, cleanUrl),
);
const misskeyUrl = $derived(
	misskeyShareUrl(
		addMentions(
			misskeyShareText(eventShareText(event), event.mentions),
			hostHandles,
			event.mentions,
			"fediverse",
		),
		cleanUrl,
	),
);
// 主催（本人か、管理しているハコ・団体）なら編集できる。取り込んだ会は元のカレンダーが正なので編集しない。
// ハコが載せたほかの人の会は、そのハコの管理者が直す（運営が代わりに載せた会は、運営者が直す）
const canEdit = $derived(
	!event.source &&
		(event.byOperator
			? !!viewer.admin
			: event.postedBySpace
				? !!event.space && viewer.managed.includes(event.space.handle)
				: event.hosts.some((h) => viewer.managed.includes(h.handle))),
);
// 界隈（団体）を変えられる人: 本人の会を直せる人は入れる・抜ける、入っている団体の管理者は外す。写した会は題の語で入るので変えない
const canGroup = $derived(
	!event.source &&
		((canEdit && (!event.postedBySpace || !!event.group)) ||
			(!!event.group && viewer.managed.includes(event.group.handle))),
);
// 告知の URL が X のポストか Misskey のノートなら、会のページに埋め込む（どの会でも）
// くわしい中身を告知のポストに置いている会は、埋め込まない（読める人は、ポストの公開範囲が決める）
const embed = $derived(event.detailsInPost ? null : postEmbed(event.url));
// 写した、これからの会で、告知がまだポストでなければ、誰でも告知のポストを載せられる（/e/{id}/announce）
const canAnnounce = $derived(
	!!event.source &&
		!event.source.endsWith("/manual") &&
		!event.announceClosed &&
		(!embed || event.urlUnverified) &&
		new Date(event.startsAt).getTime() > Date.now() - 86_400_000,
);
// 写した会の告知の URL を差し替えられる人（その会のハコの管理者と運営者）
const canReplaceUrl = $derived(
	!!event.source &&
		(!!viewer.admin ||
			(!!event.space && viewer.managed.includes(event.space.handle))),
);
// 写した会の告知が X のアカウントなら、その本人が引き取れる
const claimX = $derived(eventClaimX(event));
// 開けた直後（/new からの ?opened）。あとは貼るだけ、を先頭に出す
const opened = $derived(
	page.url.searchParams.has("opened") && event.status === "published",
);
// 共有する前にカード画像を作らせておく（撮るのに数秒かかり、X のクローラは待ってくれない）。
// 同じタブで X へ移るので、keepalive で取りに行かせたままにする
// X には横長の版、ほかには中央の版（+page.ts）。Browser Run は 10 秒に 1 回までなので、行き先のぶんだけ作らせる
function warmCard(e?: Event) {
	const src =
		e?.currentTarget instanceof HTMLAnchorElement &&
		e.currentTarget.href.startsWith("https://x.com/")
			? data.xImage
			: data.ogImage;
	if (src) fetch(src, { keepalive: true });
}
let copied = $state(false);
async function copyLink() {
	warmCard();
	await navigator.clipboard.writeText(cleanUrl);
	copied = true;
}
// 端末の共有シートで共有する（LINE やメモなど、X と Misskey のほかへも渡せる）。
// フライヤーの画像があって、画像ファイルを渡せる端末（主にスマホ）なら、画像を添える（X や Misskey の共有画面は、文とリンクしか受け取れない）。
// 画像が無い会では、指で使う端末でだけ、文とリンクを渡すボタンを出す（ボタンを増やすのは、共有シートがふだんの渡し方の端末だけ）
let canShareFlyer = $state(false);
let canShareText = $state(false);
let flyerFile: File | null = null;
// 画像を取るのに時間がかかり、端末に「押した直後ではない」と断られた。画像は取れているので、もう一度押せば開く
let shareAgain = $state(false);
$effect(() => {
	canShareFlyer = !!navigator.canShare?.({
		files: [new File([], "f.jpg", { type: "image/jpeg" })],
	});
	canShareText = !!navigator.share && matchMedia("(pointer: coarse)").matches;
});
const withFlyer = $derived(canShareFlyer && !!event.flyerUrl);
async function share() {
	warmCard();
	try {
		if (!withFlyer || !event.flyerUrl) {
			await navigator.share({ text: eventShareText(event), url: cleanUrl });
			return;
		}
		if (!flyerFile) {
			const blob = await (await fetch(event.flyerUrl)).blob();
			flyerFile = new File([blob], `flyer.${blob.type.split("/")[1]}`, {
				type: blob.type,
			});
		}
		// 画像を添えるとリンクを落とす共有先があるので、リンクは文に入れる
		await navigator.share({
			files: [flyerFile],
			text: `${eventShareText(event)}\n${cleanUrl}`,
		});
		shareAgain = false;
	} catch (e) {
		// 共有シートを閉じただけ（AbortError）なら何もしない
		shareAgain = e instanceof DOMException && e.name === "NotAllowedError";
	}
}
// 公開範囲で、共有（RN に当たる）と検索に出すかが決まる
const r = $derived(reach(event.visibility));
// 中止は題の頭に出す（X のカードや検索結果でも分かるように）。
// URL を知っている人だけの会は、どこかに貼られても題・日時・場所がカードから広がらないよう、無地にする
const cardTitle = $derived(
	!r.share
		? "間"
		: event.status === "cancelled"
			? `【中止】${event.title}`
			: event.title,
);
// リンクカードの説明: 日時と場所を先頭に、続けて説明文
const cardDescription = $derived(
	!r.share
		? "URL を知っている人にだけ見せている間です。"
		: [
				[formatWhen(event), eventPlace(event)].filter(Boolean).join(" · "),
				event.description?.slice(0, 100),
			]
				.filter(Boolean)
				.join(" — "),
);

// 題の下の「いつ・どこ」。左に小さな札、右に 2 行。
// いつ: 1 日の会は上に日付、下に時刻。複数日にまたがる会は 1 行にまとめて出す
const when = $derived.by(() => {
	const all = formatWhen(event);
	const day = formatDay(event.startsAt);
	const [, month, date] = day.match(/^(\d+)月(\d+)日/) ?? [];
	return eventDays(event).length > 1
		? { month, date, main: all, sub: null }
		: { month, date, main: day, sub: all.slice(day.length + 1) };
});
// どこ: 上にハコ（無ければ場所の名前）、下に区画と住所。詳しい場所を伏せている会は、住所の代わりにそう書く
const where = $derived.by(() => {
	const address = event.locationAddress ?? event.spaceAddress;
	const name =
		event.space?.name ??
		event.locationName ??
		(event.onlineUrl ? "オンライン" : event.detailsInPost ? "場所" : null);
	if (!name) return null;
	const sub = [
		event.space && event.room,
		event.space && event.locationName,
		event.detailsInPost ? "詳しい場所は告知のポストで" : address,
	].filter(Boolean);
	return {
		name,
		sub: sub.join(" · ") || null,
		// 行く人が最後に見るページなので、ここから地図を開けるようにする（API は使わずリンクだけ）
		mapUrl: address
			? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
			: null,
	};
});

// 貼る紙。上げた画像（告知のポストに何枚か付いていれば、付いた順に）。無ければ自動のビラを 1 枚
const flyers = $derived<(string | null)[]>(
	event.flyerUrl ? [event.flyerUrl, ...(event.moreFlyerUrls ?? [])] : [null],
);
const many = $derived(flyers.length > 1);

// 上げた画像のフライヤーを押すと、ページを移らずに、暗くした上に大きく見せる（ハコのポスターと同じ窓。<dialog>、Esc でも閉じる）。
// スクリプトが無ければ、リンクのまま元の画像が開く。自動のビラは画像でないので、押せない。
// 指では、横に送るとめくれ、下へ引くと閉じ、つまむと拡大する（photo-touch.ts）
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
	const n = flyers.length;
	if (viewing !== null) viewing = (viewing + by + n) % n;
}

// フライヤーだけを紙 1 枚に刷る。刷るのは 1 枚ずつで、刷っている 1 枚にだけ print-sheet を付ける
let sheets = $state<HTMLElement[]>([]);
let printing = $state<number | null>(null);
async function printFlyer(i: number) {
	printing = i;
	await tick();
	await printSheet(sheets[i], () => {
		printing = null;
	});
}
</script>

<svelte:head>
	<title>{cardTitle} | イベントカレンダー◱</title>
	<meta property="og:title" content={cardTitle} />
	<meta property="og:type" content="article" />
	<meta name="description" content={cardDescription} />
	<meta property="og:description" content={cardDescription} />
	<meta name="twitter:card" content="summary_large_image" />
	{#if data.xImage}<meta name="twitter:image" content="{page.url.origin}{data.xImage}" />{/if}
	<!-- 写した会と、ハコが載せたほかの人の会は元の告知が正。検索には元を出してもらう。URL を知っている人だけの会も載せない -->
	{#if event.source || event.postedBySpace || !r.index}<meta name="robots" content="noindex" />{/if}
	<!-- 検索に載せる会には、検索エンジン向けの構造化データを添える -->
	{#if !event.source && !event.postedBySpace && r.index && event.status !== 'draft' && !event.hidden}{@html jsonLdScript(eventJsonLd(event, page.url.origin))}{/if}
</svelte:head>

<!-- small: 題の下の、小さいボタンの 1 行に並べるとき -->
{#snippet flyerShare(small = false)}
	{#if withFlyer || canShareText}
		<button type="button" class={small ? 'btn btn-sm' : 'btn'} onclick={share}>{shareAgain ? 'もう一度押して共有' : withFlyer ? '画像つきで共有' : '共有'}</button>
	{/if}
{/snippet}

<article class="mt-4">
	{#if opened}
		<div class="panel mt-4 p-5">
			<p class="text-lg font-bold">{r.share ? '開けました。あとは貼るだけ。' : '開けました。URL を渡した人だけが見られます。'}</p>
			<div class="mt-3 flex flex-wrap gap-3">
				{#if r.share}
					<a href={shareUrl} class="btn btn-primary" rel="noopener" onclick={warmCard} aria-label="X に貼る"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON.x} /></svg>に貼る</a>
					<a href={misskeyUrl} class="btn" rel="noopener" onclick={warmCard} aria-label="Misskey に貼る"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={MISSKEY_ICON} /></svg>に貼る</a>
					{@render flyerShare()}
				{/if}
				<button type="button" class={r.share ? 'btn' : 'btn btn-primary'} onclick={copyLink}>{copied ? 'コピーしました' : 'リンクをコピー'}</button>
			</div>
		</div>
	{/if}

	{#if event.hidden}
		<p class="mt-4 notice">運営が非表示にしています。あなたにだけ見えています。心当たりが無ければ<a href="/contact?kind=other&about=/e/{event.id}" class="ml-1">運営に連絡</a>してください。</p>
	{/if}
	{#if event.status === 'cancelled'}
		<p class="mt-4 notice">中止になりました。</p>
	{:else if event.status === 'draft'}
		<p class="mt-4 notice">下書きです。あなたにだけ見えています。</p>
	{:else if ended}
		<p class="mt-4 notice">この間は終わりました。{#if next}<a href="/@{next.handle}" class="ml-1">{next.name}のこれからの間 ›</a>{/if}</p>
	{/if}

	<!-- 左にフライヤー（上げた画像が無ければ自動のビラ）、右に会の情報 -->
	<div class="detail-cols mt-8">
		<!-- フライヤーが何枚かあれば、広い画面では下へ並べ（左に留めず、一緒に流す）、
		     狭い画面ではハコのポスターと同じく、折り返さずに横に送る（次の 1 枚が端にのぞく） -->
		<div class="detail-flyer {many ? 'max-md:-mx-4 max-md:flex max-md:min-w-0 max-md:snap-x max-md:scroll-px-4 max-md:items-start max-md:gap-x-6 max-md:overflow-x-auto max-md:px-4 max-md:pt-4 max-md:pb-3 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden md:static md:grid md:gap-y-10' : ''}">
			{#each flyers as src, i (src ?? '')}
				<div class={many ? 'max-md:w-60 max-md:shrink-0 max-md:snap-start' : ''}>
					{#if src}
						<!-- 押すと、その場で大きく見せる -->
						<a href={src} onclick={(e) => view(e, i)} class="flyer-pin {many ? '' : 'mx-auto w-full max-w-[20rem] md:max-w-none'}" class:print-sheet={printing === i} data-tape="イベント" style="--tilt: {flyerStyle(i ? (src ?? '') : event.id).tilt / 2}deg" bind:this={sheets[i]}>
							{#if printing === i}
								<!-- 刷るときは、縮小版でなく元の画像 -->
								<img {src} alt="" />
							{:else}
								<Picture {src} alt="{event.title} のフライヤー{many ? ` ${i + 1} 枚目` : ''}" sizes="(min-width: 48rem) 25rem, {many ? '15rem' : '20rem'}" />
							{/if}
						</a>
					{:else}
						<div class="flyer-pin {many ? '' : 'mx-auto w-full max-w-[20rem] md:max-w-none'}" class:print-sheet={printing === i} data-tape="イベント" style="--tilt: {flyerStyle(i ? (src ?? '') : event.id).tilt / 2}deg" bind:this={sheets[i]}>
							<Flyer id={event.id} title={event.title} startsAt={event.startsAt} endsAt={event.endsAt} allDay={event.allDay} place={event.space?.name ?? event.locationName} host={event.hosts[0]?.name ?? null} look={event.flyerLook} url={cleanUrl} />
						</div>
					{/if}
					<p class="mt-7 text-center"><button type="button" class="btn gap-2" onclick={() => printFlyer(i)}><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d={PRINT_ICON} /></svg>{many ? 'この 1 枚を印刷する' : 'フライヤーを印刷する'}</button></p>
				</div>
			{/each}
		</div>
		{#if event.flyerUrl}
			<!-- 大きく見せる窓。フライヤーとボタンのほかを押すと閉じる。
			     ボタンはフライヤーに重ねない: 狭い画面では上下を、広い画面では左右を、ボタンのぶん空けておく -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions （キーでは Esc で閉じ、← → でめくる） -->
			<dialog
				bind:this={zoom}
				class="poster-viewer m-0 h-dvh max-h-none w-screen max-w-none items-center justify-center bg-transparent p-0 backdrop:bg-black/75 open:flex"
				aria-label="{event.title} のフライヤー"
				onclose={() => (viewing = null)}
				onclick={(e) => (e.target as Element).closest('img, button') || zoom?.close()}
				onkeydown={(e) => e.key === 'ArrowLeft' ? turn(-1) : e.key === 'ArrowRight' && turn(1)}
				use:photoTouch={{ turn: many ? turn : undefined }}
			>
				{#if viewing !== null}
					{#key viewing}
						<Picture src={flyers[viewing] ?? ''} alt="{event.title} のフライヤー" sizes="100vw" class="h-auto max-h-[calc(100dvh-8rem)] w-auto max-w-[94vw] sm:max-h-[92dvh] sm:max-w-[calc(100vw-8rem)]" />
					{/key}
					<button type="button" class="poster-viewer-btn right-3 top-3" aria-label="閉じる" onclick={() => zoom?.close()}>×</button>
					{#if many}
						<button type="button" class="poster-viewer-btn bottom-3 left-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2" aria-label="前のフライヤー" onclick={() => turn(-1)}>‹</button>
						<button type="button" class="poster-viewer-btn bottom-3 right-3 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2" aria-label="次のフライヤー" onclick={() => turn(1)}>›</button>
						<!-- 枚数は幅いっぱいに取るので、下に並ぶボタンへの操作を遮らないようにする -->
						<p class="pointer-events-none absolute inset-x-0 bottom-6 text-center sm:bottom-3 text-sm tabular-nums text-white">{viewing + 1} / {flyers.length}</p>
					{/if}
				{/if}
			</dialog>
		{/if}
		<div class="min-w-0">
			<h1 class="title-chunks text-[clamp(1.7rem,3.5vw,2.4rem)]">{#each mentionParts(event.title, event.mentions) as part, i (i)}{#if part.href}<a href={part.href} class="text-accent-ink hover:underline" rel="noopener">{part.text}</a>{:else}{#each flyerTitleChunks(part.text) as c, j (j)}{#if j}<wbr />{/if}{c}{/each}{/if}{/each}</h1>
			<div class="facts mt-5">
				<div class="fact">
					<span class="fact-tile fact-cal" aria-hidden="true"><span>{when.month}月</span><span>{when.date}</span></span>
					<p><span class="fact-main">{when.main}</span>{#if when.sub}<span class="fact-sub tabular-nums">{when.sub}</span>{/if}</p>
				</div>
				{#if where}
					<div class="fact">
						<span class="fact-tile" aria-hidden="true"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6" /></svg></span>
						<p>{#if event.space}<a href="/@{event.space.handle}" class="fact-main hover:text-accent-ink">{where.name}</a>{:else}<span class="fact-main">{where.name}</span>{/if}{#if where.sub}<span class="fact-sub">{where.sub}{#if where.mapUrl}<a href={where.mapUrl} class="ml-3 whitespace-nowrap text-accent-ink hover:underline" rel="noopener">地図 ›</a>{/if}</span>{/if}</p>
					</div>
				{/if}
			</div>
			{#if canEdit}
				<a href="/e/{event.id}/edit" class="btn btn-sm mt-5">この間を編集</a>
			{/if}
			<!-- 開けた直後は、上の「あとは貼るだけ」が同じ役目なので出さない -->
			{#if !opened}
				<!-- 押すものは小さくして 1 行に収める（主役は上の「いつ・どこ」） -->
				<!-- 端末の共有シートのボタンが出る狭い画面では、X と Misskey は図像だけにする（右の「共有」が字を兼ねる。読み上げには残る） -->
				<div class="mt-6 flex flex-wrap gap-2 max-sm:[&>.btn]:px-3">
					{#if r.share}
						<a href={shareUrl} class="btn btn-sm btn-primary" rel="noopener" onclick={warmCard} aria-label="X で共有"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON.x} /></svg><span class={withFlyer || canShareText ? 'max-sm:hidden' : ''}>で共有</span></a>
						<a href={misskeyUrl} class="btn btn-sm" rel="noopener" onclick={warmCard} aria-label="Misskey で共有"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={MISSKEY_ICON} /></svg><span class={withFlyer || canShareText ? 'max-sm:hidden' : ''}>で共有</span></a>
						{@render flyerShare(true)}
					{/if}
					<!-- 狭い画面では短くして、共有のボタンと 1 行に収める -->
					{#if event.status !== 'draft' && !event.hidden}<a href="/e/{event.id}/event.ics" class="btn btn-sm" download>カレンダー<span class="max-sm:sr-only">に入れる</span></a>{/if}
				</div>
			{/if}
			<dl class="defs mt-8">
				{#if event.hosts.length}
					<!-- 主語は人。主催は顔と一緒に並べる -->
					<dt class="pt-[1.35rem]">主催</dt>
					<dd class="flex flex-wrap gap-x-5 gap-y-2">{#each event.hosts as h (h.handle)}<a href="/@{h.handle}" class="relative flex min-h-9 items-center pl-11 font-bold transition-colors hover:text-accent-ink"><ActorFace actor={h} />{h.name}</a>{/each}</dd>
				{/if}
				{#if event.series}
					{@const s = event.series}
					<dt>繰り返し</dt>
					<dd>
						{s.label}{#if s.until}<span class="ml-2 text-sm text-muted">{formatDay(s.until)} まで</span>{/if}
						{#if s.prev || s.next.length}
							<!-- 前後の回。別の日を探している人が、そのまま移れるように -->
							<span class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
								{#if s.prev}<span>前は <a href="/e/{s.prev.id}" class="text-accent-ink hover:underline">{formatDay(s.prev.startsAt)}</a>{#if s.prev.cancelled}（中止）{/if}</span>{/if}
								{#if s.next.length}<span>次は {#each s.next as o, i (o.id)}{#if i > 0}、{/if}<a href="/e/{o.id}" class="text-accent-ink hover:underline">{formatDay(o.startsAt)}</a>{#if o.cancelled}（中止）{/if}{/each}</span>{/if}
							</span>
						{/if}
					</dd>
				{/if}
				{#if event.group}
					<!-- 同じ名前であちこちで開かれる会のまとめ（団体のページ） -->
					<dt>界隈</dt>
					<!-- タグ: 押すと、一覧をこの団体で絞る -->
					<dd><a href="/events?group={event.group.handle}" class="chip">{event.group.name}</a></dd>
				{/if}
				<!-- ハコと場所は、題の下の「どこ」に出してある。ここには間取りだけ -->
				{#if event.space && event.plan.length}
					<dt>間取り</dt>
					<dd><FloorPlan rooms={event.plan} highlight={event.room} /></dd>
				{/if}
				{#if event.url || canReplaceUrl}
					<dt>告知</dt>
					<dd>
						{#if event.url}<a href={event.url} class="block truncate text-accent-ink hover:underline" rel="noopener">{event.url.replace(/^https?:\/\//, '').slice(0, 60)}</a>{/if}
						<!-- 差し替えられる人（ハコの管理者と運営者）にだけ、告知のすぐ下に出す -->
						{#if canReplaceUrl}<a href="/e/{event.id}/url" class="inline-block text-xs text-muted underline underline-offset-2 hover:text-accent-ink" class:mt-1={!!event.url}>告知の URL を差し替える</a>{/if}
					</dd>
				{/if}
				{#if event.onlineUrl}
					<dt>URL</dt>
					<dd class="break-all"><a href={event.onlineUrl} class="text-accent-ink hover:underline" rel="noopener">{event.onlineUrl}</a></dd>
				{/if}
				{#if event.feeText}
					<dt>料金</dt>
					<dd>{event.feeText}</dd>
				{/if}
			</dl>
			{#if event.description}
				<!-- 説明の中の URL は押せるようにする。載せた人や店が書いたリンクなので、検索エンジンには辿らせない -->
				<div class="mt-8 whitespace-pre-line break-words text-md leading-[2]">{#each linkify(event.description) as part, i (i)}{#if part.url}<a href={part.url} class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow noopener ugc">{part.text}</a>{:else}{part.text}{/if}{/each}</div>
			{/if}
			{#if event.detailsInPost && event.url}
				<!-- 中身はここで預かっていない。フォローも承認も、告知のポストのある X / Misskey の側で -->
				<div class="panel mt-8 p-5">
					<p class="text-sm leading-relaxed">くわしいことは、告知のポストにあります。フォロワーにだけ見せているポストなら、読めるのはフォロワーの方です。</p>
					<p class="mt-3"><a href={event.url} class="btn btn-primary" rel="noopener">告知のポストを開く</a></p>
				</div>
			{/if}
			{#if embed}
				<!-- 本人が載せたものでないことと連絡先は、すぐ下の但し書きにまとめて書く -->
				<PostEmbed {embed} />
			{/if}
			{#if canGroup}<p class="mt-4 text-sm"><a href="/e/{event.id}/group" class="text-accent-ink hover:underline">{event.group ? '界隈を変える・外す' : '界隈に入れる'}</a></p>{/if}
			<!-- 写した会で、告知がまだポストでなければ、誰でも知らせられる。確かめられていないポストが載っていれば、誰でも外せる（埋め込みやフライヤーが出なくても見えるよう、埋め込みの外に置く） -->
			{#if canAnnounce && embed}<p class="mt-4 text-xs leading-relaxed text-dim">告知とフライヤーは、誰かが知らせてくれたポストのものです（主催やお店のポストとは確かめられていません）。この会の告知でなければ、<a href="/e/{event.id}/announce" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">外せます</a>。</p>
			{:else if canAnnounce}
				<!-- 探す → 貼る → 送るを、この場で済ませる（/e/{id}/announce へ行かなくてよい。送り先は同じ） -->
				<div class="mt-4 text-sm">
					<p>告知のポストを知っていたら、教えてください。</p>
					{#if event.announceSearch}
						<p class="mt-1 text-xs text-muted">
							X で探す:
							{#if event.announceSearch.byDate}<a href={event.announceSearch.byDate} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener nofollow" target="_blank">日付から</a> ・ {/if}<a href={event.announceSearch.byTitle} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener nofollow" target="_blank">会の名前から</a>{#if event.announceSearch.byMedia} ・ <a href={event.announceSearch.byMedia} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener nofollow" target="_blank">画像から</a>{/if}
						</p>
					{/if}
					<form method="POST" action="/e/{event.id}/announce?/set" class="mt-2 flex max-w-md gap-2">
						<input name="url" required class="input min-w-0 flex-1" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://x.com/…/status/…" aria-label="告知のポストの URL" />
						<button type="submit" class="btn shrink-0">知らせる</button>
					</form>
					<p class="mt-1 text-xs text-dim">主催かお店が、この会について出しているポストの URL を貼ってください。ログインは要らず、すぐ載ります。<a href="/e/{event.id}/announce" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">くわしく</a></p>
				</div>
			{/if}
			<!-- イベントカレンダー◱は載せる場所で、内容を確かめてはいない。行く前の確認先を必ず出す -->
			<p class="mt-8 text-xs leading-relaxed text-dim">
				{#if event.source?.endsWith('/manual')}{event.space?.name ?? event.hosts[0]?.name ?? '主催'}の告知をもとに、イベントカレンダー◱が載せた情報です（ご本人の掲載ではありません）。{:else if event.source}{event.space?.name ?? event.hosts[0]?.name ?? '主催'}の公開の予定表から写した情報です（ご本人の掲載ではありません）。{:else if event.byOperator}イベントカレンダー◱が載せた情報です（ご本人の掲載ではありません）。{:else if event.postedBySpace}{event.space?.name ?? 'ハコ'}が載せた情報です。{:else}載せた人が書いた内容です。{/if}行く前に、{#if event.url}<a href={event.url} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener">主催の告知</a>{:else}主催の告知{/if}で確かめてください。
				掲載に問題があれば<a href="/contact?kind=takedown&about=/e/{event.id}" class="underline underline-offset-2 hover:text-accent-ink">運営に連絡</a>できます。
				<!-- 会を開く方・お店の方への案内は、どのページにもあるフッターに任せる -->
				{#if claimX}X の @{claimX} の方は、<a href="/e/{event.id}/claim" class="underline underline-offset-2 hover:text-accent-ink">引き取り</a>・<a href="/login?next={encodeURIComponent(`/e/${event.id}/announce`)}" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">告知の差し替え</a>・<a href="/takedown" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">取り下げ</a>ができます。{/if}
			</p>
		</div>
	</div>
</article>

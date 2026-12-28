<script lang="ts">
import { onDestroy } from "svelte";
import { areaFilter, emptyTitle, inQuery } from "#lib/area-filter.svelte.ts";
import ActorFace from "#lib/components/ActorFace.svelte";
import Empty from "#lib/components/Empty.svelte";
import Picture from "#lib/components/Picture.svelte";
import {
	type Body,
	type Spring,
	seed,
	settle,
	step,
} from "#lib/force-layout.ts";
import { faceSrc } from "#lib/media.ts";
import type { ActorRef, SpaceSummary } from "#lib/types.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
// 見せ方は「プラカード」「一覧」「相関図」。いまの見せ方は URL の 2 段目に持つ（既定のプラカードは 2 段目なし。src/lib/tab-url.ts）
const TABS = [
	{ id: "placard", label: "プラカード", href: "/groups" },
	{ id: "list", label: "一覧", href: "/groups/list" },
	{ id: "map", label: "相関図", href: "/groups/map" },
] as const;
const tab = $derived(
	TABS.find((t) => t.id === page.params.tab)?.id ?? "placard",
);
const count = (g: { spaces: number; upcoming: number }) =>
	[
		g.spaces ? `ハコ ${g.spaces} 軒` : null,
		g.upcoming ? `${g.upcoming} 件の間` : null,
	]
		.filter(Boolean)
		.join(" · ");
// 絞り込みはナビの下の行（+layout.svelte）。グループはエリアをいくつも持つので、選んだエリアのどれかにあれば出す
const area = $derived(areaFilter.value);
const groups = $derived(
	inQuery(
		area.length
			? data.groups.filter((g) => g.areas.some((a) => area.includes(a)))
			: data.groups,
		(g) => [g.name, g.handle, ...g.areas],
	),
);
// 相関図: グループとハコを 1 枚の図に置く。置き方は力学（src/lib/force-layout.ts。misspace と同じ、斥力・ばね・重力）:
// ハコは入っているグループへばねで引かれるので、いくつものグループに入っているハコはそのあいだに落ち着き、
// ハコを分け合うグループどうしは近くに、つながりの無いグループは離れて並ぶ
const HUB = 58;
const NODE = 40;
const PAD = 36;
// 狭い画面では、横向きの重力を強めて縦に長く並べる（横に送らなくても、ページを縦に送れば全部見える）。
// サーバーは幅を知らないので広い画面の配置で出し、狭い画面ではブラウザで置き直す
let narrow = $state(false);
// 狭い画面では、置き直すまで図を見せない（広い画面の配置が一瞬出て、跳ぶため）
let placed = $state(false);
$effect(() => {
	const q = matchMedia("(max-width: 39.99rem)");
	const set = () => {
		narrow = q.matches;
	};
	set();
	placed = true;
	q.addEventListener("change", set);
	return () => q.removeEventListener("change", set);
});
const squeeze = $derived(narrow ? 9 : 1);
// 狭い画面では、左右に壁を立てて、図を画面の幅に収める（重なりを解くと外へ押し出され、絞るだけでは名前が画面から切れる）。
// 壁から離す距離は、下にぶら下げる名前の幅の半分（グループの名前は、狭い画面では 10.5rem まで）
let vw = $state(0);
// 広い画面でも壁は立てる（グループが増えると横へ広がり、端のグループが画面の外へ出る）。サーバーは幅を知らないので、
// 1024px の幅で出し、それより狭い画面ではブラウザで置き直す
const WIDE = 1024;
const wall = $derived(vw && vw < WIDE ? vw / 2 : WIDE / 2);
const HUB_HALF = 90;
const NODE_HALF = 46;
// ばねの長さ（グループの顔からハコまで）。束ねているハコが多いほど長く（輪に並びきるように）。
// 短くても、グループの名前がハコに被らないだけ離す
const reach = (spaces: number) => Math.max(124, spaces * 12.5);
// グループの顔は、束ねているハコが多いほど大きく（64〜88px）
const hubSize = (spaces: number) => 64 + Math.min(spaces, 10) * 2.4;
// ハコの名前は、グループの名前と重なる頭を落とす（「イベントバーエデン難波」→「難波」。同じ字が輪に並ぶと読めない）。
// いくつものグループに入るハコは、そのまま
const shortName = (s: SpaceSummary) => {
	const [g] = s.groups;
	if (s.groups.length !== 1 || !g || !s.name.startsWith(g.name)) return s.name;
	return s.name.slice(g.name.length).trim() || s.name;
};
// 図の中の名前は、字の種類が変わる所でだけ折る（「かわにし / コミュニティラボ」「エデン / 池袋総本店」。語の途中で切らない）。
// かなへ変わる所では折らない（送りがなや助詞が、行の頭に来る）
const BREAKS =
	/(?<=[^\p{sc=Katakana}ー])(?=\p{sc=Katakana})|(?<=\P{sc=Han})(?=\p{sc=Han})|(?<=\P{sc=Latin})(?=\p{sc=Latin})/u;
const chunks = (name: string) => name.split(BREAKS);
// 指しているもの（そのつながりだけを浮かせ、ほかは沈める）。グループを指せばそのグループ、
// ハコを指せば入っているグループ（線は、そのハコのものだけを光らせる）
type Focus = { groups: string[]; space?: string };
let focus = $state<Focus | null>(null);
const faded = (handles: string[]) =>
	focus !== null && !handles.some((h) => focus?.groups.includes(h));
const lit = (group: string, space: string) =>
	focus?.groups.includes(group) && (!focus.space || focus.space === space);
const ofGroup = (handle: string): Focus => ({ groups: [handle] });
const ofSpace = (s: SpaceSummary): Focus => ({
	groups: s.groups.map((g) => g.handle),
	space: s.handle,
});
// マウスは載せたとき、キーボードは Tab で来たとき（押して付いたフォーカスでは浮かせない）
const hover = (e: PointerEvent, f: Focus | null) => {
	if (e.pointerType === "mouse") focus = f;
};
const tabbed = (e: FocusEvent, f: Focus) => {
	if ((e.currentTarget as HTMLElement).matches(":focus-visible")) focus = f;
};
const world = $derived.by(() => {
	const shown = new Set(groups.map((g) => g.handle));
	const members = data.spaces.filter((s) =>
		s.groups.some((g) => shown.has(g.handle)),
	);
	const size = new Map(groups.map((g) => [g.handle, g.spaces]));
	// グループは縄張りを持ち、よそのハコとグループを内側に入れない（グループの境が見える。ハコを分け合うグループは重なる）。
	// ハコは、入っているグループの輪の上から始める。狭い画面では、グループを縦 1 列に積んで始める
	// つながり（会が、よそのグループのハコでよく開かれている）は、ゆるいばねで相手の縄張りの縁まで寄せる。
	// 縄張りの中には入れない（ハコを分け合う仲とは別）。互いに結び合う 2 つは、1 本にする
	const turf = (handle: string) => {
		const spaces = size.get(handle);
		return spaces ? reach(spaces) + 20 : undefined;
	};
	const ties: Spring[] = groups.flatMap((g) =>
		g.ties
			.filter(
				(t) =>
					shown.has(t.handle) &&
					!(
						g.handle > t.handle &&
						groups
							.find((o) => o.handle === t.handle)
							?.ties.some((b) => b.handle === g.handle)
					),
			)
			.map((t) => ({
				a: `g:${g.handle}`,
				b: `g:${t.handle}`,
				length: (turf(g.handle) ?? HUB) + (turf(t.handle) ?? HUB) + 28,
				loose: true,
			})),
	);
	// ハコを持たないグループは、会がいちばん多く開かれているグループのそばから始める。
	// 狭い画面では、縦の列で相手のすぐ上か下に積む（輪の上から始めると、次のグループとのあいだに割り込んで絡む）
	const host = (g: (typeof groups)[number]) =>
		g.spaces ? undefined : ties.find((t) => t.a === `g:${g.handle}`);
	const guests = (handle: string) =>
		groups.filter((g) => host(g)?.b === `g:${handle}`);
	const stacked = groups
		.filter((g) => !host(g))
		.flatMap((g) => {
			const [above, below] = [1, 0].map((odd) =>
				guests(g.handle).filter((_, i) => i % 2 === odd),
			);
			return [...above, g, ...below];
		});
	const bodies = seed(
		[
			...(narrow ? stacked : groups).map((g) => {
				const tie = narrow ? undefined : host(g);
				return {
					id: `g:${g.handle}`,
					r: HUB,
					half: HUB_HALF,
					turf: turf(g.handle),
					near: tie?.b,
					far: tie?.length,
				};
			}),
			...members.map((s) => {
				const home = s.groups.find((g) => shown.has(g.handle))?.handle ?? "";
				return {
					id: `s:${s.handle}`,
					r: NODE,
					half: NODE_HALF,
					near: `g:${home}`,
					far: reach(size.get(home) ?? 0),
				};
			}),
		],
		narrow,
	);
	const springs: Spring[] = members.flatMap((s) =>
		s.groups
			.filter((g) => shown.has(g.handle))
			.map((g) => ({
				a: `g:${g.handle}`,
				b: `s:${s.handle}`,
				length: reach(size.get(g.handle) ?? 0),
			})),
	);
	const forces = [...springs, ...ties];
	settle(bodies, forces, squeeze, wall);
	// 図の大きさは、落ち着いた配置で決める（掴んで動かしても変えない）
	const ys = bodies.map((b) => b.y);
	// 図は壁から壁まで（狭い画面では、画面の幅ちょうど）
	const left = -wall;
	const top = Math.min(...ys) - HUB - PAD;
	return {
		bodies,
		springs,
		ties,
		forces,
		members,
		left,
		top,
		width: wall * 2,
		height: Math.max(...ys) + HUB + PAD + 24 - top,
	};
});
// 掴んで動かしているあいだと、放して落ち着くまでは、こま送りで力学を回す（live）。止まれば、動かしたあとの配置のまま
let live = $state.raw<Body[] | null>(null);
$effect(() => {
	world;
	live = null;
});
const at = $derived(
	new Map((live ?? world.bodies).map((b) => [b.id, b] as const)),
);
const spot = (id: string) => {
	const b = at.get(id);
	return { x: (b?.x ?? 0) - world.left, y: (b?.y ?? 0) - world.top };
};
let stage = $state<HTMLElement>();
let held: { id: string; moved: boolean; x: number; y: number } | null = null;
let touch = false;
let heat = 0;
let frame = 0;
function tick() {
	if (!live) return;
	const next = live.map((b) => ({ ...b }));
	step(next, world.forces, heat, squeeze, wall);
	live = next;
	if (!held) heat *= 0.94;
	frame = heat > 0.02 || held ? requestAnimationFrame(tick) : 0;
}
const point = (e: PointerEvent) => {
	const box = stage?.getBoundingClientRect();
	return {
		x: e.clientX - (box?.left ?? 0) + world.left,
		y: e.clientY - (box?.top ?? 0) + world.top,
	};
};
function grab(e: PointerEvent, id: string) {
	touch = e.pointerType === "touch";
	if (e.button !== 0) return;
	// 指で掴めるのは顔だけ（顔は touch-action: none。名前に触れたときは、ページを送る）
	if (touch && !(e.target as Element).closest(".cosmos-face")) return;
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	held = { id, moved: false, x: e.clientX, y: e.clientY };
}
function drag(e: PointerEvent) {
	if (!held) return;
	if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 5)
		return;
	held.moved = true;
	const id = held.id;
	const p = point(e);
	live = (live ?? world.bodies).map((b) =>
		b.id === id ? { ...b, ...p, held: true } : { ...b },
	);
	heat = 0.5;
	frame ||= requestAnimationFrame(tick);
}
function drop() {
	if (!held) return;
	const id = held.id;
	// 動かしたあとの click（リンク）は、1 度だけ止める
	if (!held.moved) held = null;
	else setTimeout(() => (held = null));
	live = live?.map((b) => (b.id === id ? { ...b, held: false } : b)) ?? null;
}
const stay = (e: MouseEvent) => {
	if (held?.moved) e.preventDefault();
};
// 指では載せられないので、グループは 1 度目でつながりを浮かせ、2 度目で開く。ほかの所に触れたら戻す
function open(e: MouseEvent, handle: string) {
	stay(e);
	if (!touch || (focus && !focus.space && focus.groups[0] === handle)) return;
	e.preventDefault();
	focus = ofGroup(handle);
}
function away(e: PointerEvent) {
	if (e.pointerType !== "touch" || !focus) return;
	if (!(e.target as Element).closest?.(".cosmos-hub")) focus = null;
}
onDestroy(() => {
	if (frame) cancelAnimationFrame(frame);
});
// はじめは、図の真ん中が見えるように送っておく（狭い画面では図のほうが広い）
let scroller = $state<HTMLElement>();
$effect(() => {
	if (!scroller) return;
	scroller.scrollLeft = (world.width - scroller.clientWidth) / 2;
});
</script>

<!-- 大きい顔（プラカードと相関図）。ActorFace は一覧用の 36px なので、画像があれば大きい版を直に出し、無ければ印を枠いっぱいに広げる -->
{#snippet bigFace(actor: ActorRef, fallbackUrl: string | null = null)}
	{@const src = actor.avatarUrl ?? fallbackUrl}
	{#if src}
		<Picture src={faceSrc(src)} alt="" sizes="5rem" lazy class="h-full w-full rounded-full object-cover" />
	{:else}
		<ActorFace {actor} />
	{/if}
{/snippet}

<svelte:window onpointerdown={away} bind:innerWidth={vw} />

<svelte:head>
	<title>グループ | イベントカレンダー◱</title>
	<meta name="description" content="ハコや会を束ねる団体（系列・界隈・会のシリーズ）の一覧。" />
	<!-- 並ぶのは、ほとんどが管理者のいない非公式のページ（運営が括った名前もある）なので、検索には載せない -->
	<meta name="robots" content="noindex" />
</svelte:head>

<!-- 団体の一覧。見出しは出さない（ナビの「グループ」が兼ねる。読み上げには残す）。
     非公式の団体は紹介文を出せないので、どの見せ方も名前と数（相関図は束ねているハコ）だけを出す -->
<nav class="tabs mt-5 mb-6" aria-label="見せ方">
	{#each TABS as t (t.id)}
		<a href={t.href} aria-current={tab === t.id ? 'page' : undefined} data-sveltekit-reset="false" data-sveltekit-replacestate>{t.label}</a>
	{/each}
</nav>
<section>
	<h1 class="sr-only">グループ</h1>
	<p class="mb-6 text-right text-sm"><a href="/spaces/new" class="more">自分のグループを載せる ›</a></p>
	{#if groups.length === 0}
		<Empty title={emptyTitle(area.length ? `${area.join('・')}のグループはまだありません。` : 'グループはまだありません。')} />
	{:else if tab === 'list'}
		<div class="rule-list">
			{#each groups as g (g.handle)}
				<a href="/@{g.handle}" class="group flex items-center gap-3 border-b border-line px-4 py-2.5 transition-colors last:border-b-0 hover:bg-text/5">
					<span class="relative block h-9 w-9 shrink-0"><ActorFace actor={{ handle: g.handle, name: g.name, kind: 'group', avatarUrl: g.avatarUrl }} /></span>
					<span class="min-w-0 flex-1">
						<span class="block truncate text-md font-bold leading-snug group-hover:text-accent-ink">{g.name}</span>
						<span class="block truncate text-sm text-muted">{[g.spaces ? `ハコ ${g.spaces} 軒` : null, ...g.areas, g.unofficial ? '非公式' : null].filter(Boolean).join(' · ')}</span>
					</span>
					{#if g.upcoming}<span class="text-sm whitespace-nowrap text-muted tabular-nums"><span class="font-bold text-text">{g.upcoming}</span> 件</span>{/if}
				</a>
			{/each}
		</div>
	{:else if tab === 'map'}
		<!-- 相関図: 界隈のつながりを、黒板にチョークで描いた 1 枚の図にする。グループとハコを力学で置き、入っているグループへ線で結ぶ。
		     グループごとに、薄い明かりの円（縄張り）を敷いてまとまりを見せる。グループを指すと、そのつながりだけが浮く。
		     顔は掴んで動かせる（放すと、ばねと重力で落ち着く） -->
		<div class="cosmos" class:placed bind:this={scroller}>
			<div class="cosmos-stage" bind:this={stage} style="width: {world.width}px; height: {world.height}px">
				{#each groups as g (g.handle)}
					{@const p = spot(`g:${g.handle}`)}
					{@const r = g.spaces ? reach(g.spaces) + 52 : 84}
					<span class="cosmos-turf" class:faded={faded([g.handle])} style="left: {p.x}px; top: {p.y}px; width: {r * 2}px; height: {r * 2}px"></span>
				{/each}
				<svg class="cosmos-lines" width={world.width} height={world.height} aria-hidden="true">
					{#each world.springs as l (l.a + l.b)}
						{@const p = spot(l.a)}
						{@const q = spot(l.b)}
						<line x1={p.x} y1={p.y} x2={q.x} y2={q.y} class:lit={lit(l.a.slice(2), l.b.slice(2))} class:faded={faded([l.a.slice(2)])} />
					{/each}
					{#each world.ties as l (l.a + l.b)}
						{@const p = spot(l.a)}
						{@const q = spot(l.b)}
						{@const ends = [l.a.slice(2), l.b.slice(2)]}
						<line x1={p.x} y1={p.y} x2={q.x} y2={q.y} class="tie" class:lit={!focus?.space && ends.some((h) => focus?.groups.includes(h))} class:faded={faded(ends)} />
					{/each}
				</svg>
				{#each world.members as m (m.handle)}
					{@const p = spot(`s:${m.handle}`)}
					<a href="/@{m.handle}" class="cosmos-node group" class:faded={faded(m.groups.map((g) => g.handle))} style="left: {p.x}px; top: {p.y}px" title={m.name} aria-label={m.name} draggable="false" onpointerenter={(e) => hover(e, ofSpace(m))} onpointerleave={(e) => hover(e, null)} onfocus={(e) => tabbed(e, ofSpace(m))} onblur={() => (focus = null)} onpointerdown={(e) => grab(e, `s:${m.handle}`)} onpointermove={drag} onpointerup={drop} onpointercancel={drop} onclick={stay}>
						<span class="big-face cosmos-face relative block h-11 w-11">{@render bigFace({ handle: m.handle, name: m.name, kind: 'space', avatarUrl: m.avatarUrl }, m.headerUrl)}</span>
						<span class="cosmos-label group-hover:text-accent-ink">{#each chunks(shortName(m)) as w, i (i)}{#if w.length > 7 && !/\s/.test(w)}<span class="cosmos-long">{w}</span>{:else}{w}{/if}<wbr />{/each}</span>
					</a>
				{/each}
				{#each groups as g (g.handle)}
					{@const p = spot(`g:${g.handle}`)}
					<a href="/@{g.handle}" class="cosmos-node cosmos-hub group" class:lit={focus?.groups.includes(g.handle)} class:faded={faded([g.handle])} style="left: {p.x}px; top: {p.y}px" draggable="false" onpointerenter={(e) => hover(e, ofGroup(g.handle))} onpointerleave={(e) => hover(e, null)} onfocus={(e) => tabbed(e, ofGroup(g.handle))} onblur={() => (focus = null)} onpointerdown={(e) => grab(e, `g:${g.handle}`)} onpointermove={drag} onpointerup={drop} onpointercancel={drop} onclick={(e) => open(e, g.handle)}>
						<span class="big-face cosmos-face relative block" style="width: {hubSize(g.spaces)}px; height: {hubSize(g.spaces)}px">{@render bigFace({ handle: g.handle, name: g.name, kind: 'group', avatarUrl: g.avatarUrl })}</span>
						<span class="cosmos-caption">
							<span class="cosmos-name group-hover:text-accent-ink">{#each chunks(g.name) as w, i (i)}{w}<wbr />{/each}</span>
							<span class="cosmos-meta">
								{count(g) || 'いまは予定なし'}{#if g.unofficial}<span aria-hidden="true"> · </span>非公式{/if}
							</span>
						</span>
					</a>
				{/each}
			</div>
		</div>
		<p class="mt-3 text-center text-xs text-dim">顔は掴んで動かせます。<span class="tap-hint">グループに触れるとつながりが浮き、もう一度で開きます。</span>線は、ハコが入っているグループです。{#if world.ties.length}点線は、会がよく開かれているハコのグループです。{/if}</p>
	{:else}
		<!-- プラカード: 集まりの目印に掲げる札（ハコが店先の立て看板なら、グループは人が持って集まる札）。
		     ほかのカードと同じ暗い面の板に、名前を標語のように大きく置き、板の下へ細い持ち手を長く出す。素材は足さず、輪郭と字の大きさで見せる。
		     板の中は X のプロフィールと同じ並び（上にバナー、左下に重ねた顔、その下に名前）。同じ段の札は高さを揃える。
		     「非公式」は顔の右（X ならフォローのボタンの所）、エリアは名前の下の底、下端は数だけの 1 行（狭い札でも折り返さない） -->
		<div class="grid grid-cols-2 gap-x-3 gap-y-14 pb-10 sm:gap-x-6 sm:gap-y-16 lg:grid-cols-3">
			{#each groups as g (g.handle)}
				<a href="/@{g.handle}" class="placard group">
					<span class="placard-board">
						<!-- X のプロフィールと同じ並び: 上にバナー、その下の端に顔を左へ重ね、名前は顔の下に左寄せ -->
						<span class="placard-banner">
							{#if g.headerUrl}
								<Picture src={g.headerUrl} alt="" sizes="(min-width: 40rem) 24rem, 50vw" lazy class="h-full w-full object-cover" />
							{:else if g.avatarUrl}
								<!-- バナーが無ければ、顔をぼかして敷く（どの札も同じ空の帯にしない。顔と同じ画像なので、読み込みは増えない） -->
								<Picture src={faceSrc(g.avatarUrl)} alt="" sizes="5rem" lazy class="placard-blur h-full w-full object-cover" />
							{/if}
						</span>
						<span class="relative flex min-h-0 flex-1 flex-col px-3 pb-2 sm:px-4 sm:pb-3">
							<span class="flex items-end justify-between gap-2">
								<span class="big-face placard-face relative -mt-8 block h-16 w-16 shrink-0 sm:-mt-10 sm:h-20 sm:w-20">{@render bigFace({ handle: g.handle, name: g.name, kind: 'group', avatarUrl: g.avatarUrl })}</span>
								{#if g.unofficial}<span class="stamp mb-0.5" title="運営者がまだいない非公式のページ">非公式</span>{/if}
							</span>
							<h2 class="placard-name mt-2 group-hover:text-accent-ink">{g.name}</h2>
							{#if g.areas.length}<span class="placard-area">{g.areas.join('・')}</span>{/if}
						</span>
						<span class="relative block truncate border-t border-line px-3 py-1.5 text-xs tracking-wide text-muted sm:px-4 sm:py-2">{count(g) || 'いまは予定なし'}</span>
					</span>
				</a>
			{/each}
		</div>
	{/if}
	{#if groups.some((g) => g.unofficial)}
		<p class="mt-10 text-xs text-dim">「非公式」は、運営者がまだいないページです。団体の方は<a href="/owners" class="underline underline-offset-2 hover:text-accent-ink">お店・団体の方へ</a>をご覧ください。</p>
	{/if}
</section>

<style>
	/* プラカード: ハコの立て看板（/spaces の .sign）と同じく、別の素材は持ち込まない。会のカードと同じ暗い面の板で、
	   プラカードらしさは輪郭で出す: 板の下へ長く出る細い持ち手、持つ手でわずかに傾いた板、標語のように大きく置いた名前 */
	.placard {
		position: relative;
		display: flex;
		isolation: isolate;
		rotate: var(--lean, -1deg);
		transform-origin: 50% 130%;
		filter: drop-shadow(0 16px 12px rgb(0 0 0 / 0.55));
		transition:
			translate 0.2s,
			rotate 0.2s;
	}
	/* 並べた札は、傾きを一枚ずつ変える（同じ傾きが並ぶと機械的に見える） */
	.placard:nth-child(3n + 2) {
		--lean: 0.8deg;
	}
	.placard:nth-child(4n + 3) {
		--lean: -0.3deg;
	}
	/* 持ち手: 板の下へ長く出る細い棒。立て看板の脚と同じ色で、下へ向かって闇に消える */
	.placard::after {
		content: "";
		position: absolute;
		z-index: -1;
		top: calc(100% - 2px);
		left: calc(50% - 3px);
		width: 6px;
		height: 40px;
		border-radius: 0 0 3px 3px;
		background: linear-gradient(#6a6761, #4a4844 30%, rgb(74 72 68 / 0.15));
	}
	/* 板: 切った板なので角は丸めない。上の辺に、差し色の細い線を一本。
	   どの札も同じ形（名前の長さやバナーの有無で、大きさと形を変えない。長い名前は 2 行で切る）。
	   広い画面では真四角、2 列に並ぶ狭い画面では中身（名前 2 行とエリア）が入りきるよう縦長 */
	.placard-board {
		position: relative;
		display: flex;
		flex: 1;
		aspect-ratio: 3 / 4;
		flex-direction: column;
		overflow: hidden;
		border: 1px solid var(--color-line-strong);
		border-top: 2px solid var(--color-accent);
		border-radius: 2px;
		background-color: #1a1a1a;
		background-image: radial-gradient(
			120% 80% at 50% 0%,
			rgb(255 255 255 / 0.06),
			transparent 70%
		);
		box-shadow: var(--edge-light);
		transition: border-color 0.2s;
	}
	@media (min-width: 40rem) {
		.placard-board {
			aspect-ratio: 1;
		}
	}
	/* バナー: 写真が無ければ、板より少し明るい面に、差し色の薄い明かり */
	.placard-banner {
		display: block;
		flex: none;
		aspect-ratio: 3;
		overflow: hidden;
		border-bottom: 1px solid var(--color-line);
		background:
			radial-gradient(
				90% 140% at 85% 0%,
				color-mix(in srgb, var(--color-accent) 22%, transparent),
				transparent 70%
			),
			#242424;
	}
	.placard-banner :global(.placard-blur) {
		scale: 1.6;
		filter: blur(14px) saturate(1.2) brightness(0.6);
	}
	/* 顔は、バナーの下の端に重ねる。板の色で縁を取る */
	.placard-face {
		border-radius: 999px;
		box-shadow: 0 0 0 3px #1a1a1a;
	}
	/* 名前は大きく、字間を詰めて置く */
	.placard-name {
		font-size: clamp(1.05rem, 4.6vw, 1.5rem);
		font-weight: 900;
		line-height: 1.2;
		letter-spacing: -0.01em;
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow-wrap: anywhere;
		transition: color 0.2s;
	}
	/* エリア: 名前の下、板の底に寄せて 1 行（名前の行数で位置が揺れない） */
	.placard-area {
		display: block;
		overflow: hidden;
		margin-top: auto;
		padding-top: 0.25rem;
		color: var(--color-muted);
		font-size: var(--text-2xs);
		font-weight: 700;
		line-height: 1.4;
		letter-spacing: 0.12em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (hover: hover) {
		.placard:hover {
			translate: 0 -8px;
			rotate: 0deg;
		}
		.placard:hover .placard-board {
			border-color: var(--color-accent-border, var(--color-line-strong));
			border-top-color: var(--color-accent);
		}
	}
	.placard:active {
		translate: 0 0;
	}
	/* 相関図: 枠も面も持たず、アプリの地（アスファルト）にそのまま描く。本文の幅から出て、画面の幅いっぱいを使う。
	   図のほうが広ければ横に送る（縦はページごと送る）。線はチョーク（トップの線と同じ白） */
	.cosmos {
		width: 100vw;
		margin-left: calc(50% - 50vw);
		overflow-x: auto;
		scrollbar-width: none;
		transition: opacity 0.2s;
	}
	/* 隠すのは、置き直しを待つあいだだけ。スクリプトが動かなくても、しばらくすれば出る（広い画面の配置のまま） */
	@media (max-width: 63.99rem) {
		.cosmos:not(.placed) {
			animation: cosmos-wait 2.5s;
		}
	}
	@keyframes cosmos-wait {
		from,
		to {
			opacity: 0;
		}
	}
	.cosmos-stage {
		position: relative;
		margin-inline: auto;
	}
	/* 画面が図より狭ければ、図は画面の幅ちょうど。端のグループの明かりが、横の送りを作らないように切る */
	@media (max-width: 63.99rem) {
		.cosmos-stage {
			overflow-x: clip;
		}
	}
	/* 縄張り: グループのまわりに敷く薄い明かり。真ん中が差し色で、ハコの輪のあたりで消える。輪の位置に、細い破線を一本 */
	.cosmos-turf {
		position: absolute;
		translate: -50% -50%;
		border-radius: 999px;
		background: radial-gradient(
			closest-side,
			color-mix(in srgb, var(--color-accent) 18%, transparent),
			rgb(255 255 255 / 0.035) 62%,
			transparent
		);
		pointer-events: none;
		transition: opacity 0.25s;
	}
	.cosmos-lines {
		position: absolute;
		inset: 0;
		overflow: visible;
		fill: none;
		stroke: rgb(241 239 233 / 0.28);
		stroke-width: 1;
		stroke-linecap: round;
		pointer-events: none;
	}
	.cosmos-lines line {
		transition:
			stroke 0.25s,
			opacity 0.25s;
	}
	/* つながり（会がよく開かれている）は、点線 */
	.cosmos-lines .tie {
		stroke-dasharray: 2 7;
		stroke-width: 1.5;
	}
	.cosmos-lines .lit {
		stroke: var(--color-accent);
		stroke-width: 1.5;
	}
	/* 指していないグループのつながりは沈める */
	.faded {
		opacity: 0.25;
	}
	/* 顔の真ん中を、力学の点に置く。名前は顔の下へぶら下げる（点の位置に数えない） */
	.cosmos-node {
		position: absolute;
		display: flex;
		flex-direction: column;
		align-items: center;
		translate: -50% -50%;
		text-align: center;
		cursor: grab;
		user-select: none;
		-webkit-user-drag: none;
		-webkit-touch-callout: none;
		transition: opacity 0.25s;
	}
	.tap-hint {
		display: none;
	}
	@media (pointer: coarse) {
		.tap-hint {
			display: inline;
		}
	}
	.cosmos-node:active {
		cursor: grabbing;
	}
	.cosmos-hub {
		z-index: 1;
	}
	/* 顔は、線の上に載るよう地の色で縁を取る */
	.cosmos-face {
		border-radius: 999px;
		box-shadow:
			0 0 0 2px var(--color-bg),
			0 0 0 3px rgb(241 239 233 / 0.28);
		transition:
			scale 0.15s,
			box-shadow 0.25s;
	}
	/* 顔は指でも掴める: 顔の上から始めた指は、ページを送らず（タブの切り替えや引っぱって更新も始めず）顔を動かす */
	.cosmos-face,
	.cosmos-face :global(*) {
		touch-action: none;
	}
	/* グループの顔は差し色の輪。明かりは、指しているグループにだけ灯す（どれも光っていると、どれも目立たない） */
	.cosmos-hub .cosmos-face {
		box-shadow:
			0 0 0 3px var(--color-bg),
			0 0 0 5px var(--color-accent),
			0 6px 28px 4px transparent;
	}
	.cosmos-hub.lit .cosmos-face {
		box-shadow:
			0 0 0 3px var(--color-bg),
			0 0 0 5px var(--color-accent),
			0 6px 28px 4px color-mix(in srgb, var(--color-accent) 30%, transparent);
	}
	.cosmos-face :global(img) {
		pointer-events: none;
	}
	/* 字は面を敷かず、地の色の影で縁を取る（下を通る線に負けない） */
	.cosmos-caption,
	.cosmos-label {
		text-shadow:
			0 0 3px var(--color-bg),
			0 0 6px var(--color-bg),
			0 0 10px var(--color-bg);
	}
	.cosmos-caption {
		position: absolute;
		top: calc(100% + 0.55rem);
		display: grid;
		gap: 0.2rem;
		width: max-content;
		max-width: 13rem;
	}
	@media (max-width: 39.99rem) {
		.cosmos-caption {
			max-width: 10.5rem;
		}
	}
	.cosmos-name {
		font-size: var(--text-lg);
		font-weight: 900;
		line-height: 1.15;
		letter-spacing: -0.01em;
		text-wrap: balance;
		/* 折るのは、字の種類が変わる所（chunks の <wbr>）だけ。入りきらない長い語は、今までどおり途中で折る */
		word-break: keep-all;
		overflow-wrap: anywhere;
		transition: color 0.2s;
	}
	.cosmos-meta {
		color: var(--color-muted);
		font-size: var(--text-2xs);
		letter-spacing: 0.04em;
	}
	.cosmos-label {
		position: absolute;
		top: calc(100% + 0.35rem);
		display: -webkit-box;
		overflow: hidden;
		/* 隣のハコとの間隔（NODE の 2 倍）に収め、輪の上で名前どうしを重ねない */
		width: 5.5rem;
		text-wrap: balance;
		word-break: keep-all;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		color: var(--color-text);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: 1.25;
		overflow-wrap: anywhere;
		transition: color 0.2s;
	}
	/* 1 行に入らない長い語（切れ目の無いカタカナ）は、中で折ってよい。長音や小さい字を行の頭に送らない */
	.cosmos-long {
		word-break: normal;
		line-break: strict;
	}
	@media (hover: hover) {
		.cosmos-node:hover > .cosmos-face {
			scale: 1.08;
		}
	}
	/* 画像の無い顔の印（ActorFace）を、枠いっぱいに広げる */
	.big-face :global(.face) {
		width: 100%;
		height: 100%;
	}
	/* 非公式の札: 赤いチョークで囲んだ小さな字（ハコの一覧と同じ） */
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

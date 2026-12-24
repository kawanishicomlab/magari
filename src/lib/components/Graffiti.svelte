<script lang="ts">
import { onMount, untrack } from "svelte";
import {
	COLOR_NAMES,
	COLORS,
	encodeStrokes,
	MAX_POINTS,
	MAX_STROKES,
	ORIGIN_X,
	OVERPAINT,
	parseStrokes,
	type Scribble,
	SIZES,
	type Stroke,
	type Tool,
	VISIBLE,
	WALL_H,
	WALL_W,
} from "#lib/graffiti.ts";
import { drawStroke, shapes, TOOLS, WIDTH } from "#lib/graffiti-draw.ts";
import { hand } from "#lib/graffiti-hand.svelte.ts";
import { page } from "$app/state";
import GraffitiTools from "./GraffitiTools.svelte";

// 地面（アスファルト）の落書き。どのページでも同じ 1 枚の地面で、ページの中身はその上に載っている。
// ページ（ハコ・団体・人）と会は、そこだけの壁になり（ページの load が返す wall が、その壁の鍵）、
// 管理者か運営が閉じていれば描けない無地のアスファルト（wall が null。チョークも出さない）。ほかのページは共有の地面（wall が無い）。
// 右下のチョークを持つと、画面のどこでも描ける。描いた線は少し置いてから勝手に残る（残すボタンは無い）。
// 線は中身の後ろ（z-index: -1 の canvas）に描く。チョークを持っている間だけ、中身の前へ出す。canvas は画面とその上下ぶんの大きさでページの中に置き、
// スクロールで端が近づいたら置き直す（スクロールのたびに描き直すと、ブラウザの流れに 1 コマ遅れて絵が揺れる）。

// canvas は画面より上下に PAD 倍ずつ広く描いて、ページの中に置く（スクロールはブラウザが滑らかに流す）
const PAD = 0.5;
const MAX_PIXELS = 12_000_000;
// 描き終えてから残すまでの間（続けて描いた線をまとめて送る）
const SAVE_AFTER_MS = 2500;
// スプレーを止めたままにすると、この間隔で垂れが伸びる（MAX_DWELL 回まで）
const DWELL_MS = 280;
const MAX_DWELL = 6;
// 上塗りの跡の、帯の幅（px）
const ROLLER = 130;

let canvas: HTMLCanvasElement;
let ctx: CanvasRenderingContext2D | null = null;
// 持っている道具は、フライヤーの紙（FlyerDraw）からも読む
const holding = $derived(hand.holding);
const tool = $derived(hand.tool);
const color = $derived(hand.color);
const size = $derived(hand.size);
let dpr = 1;
// いま canvas を置いている所（ページの上端から）
let base = 0;
// いま出している壁の鍵（空なら共有の地面、null なら壁が無い）
const shown = (): string | null =>
	page.data.wall === undefined ? "" : page.data.wall;
let wall = shown();
// 壁の無いページ（落書きできない）
const closed = $derived(page.data.wall === null);
// 壁の無いページでチョークを持てるのは、フライヤーの紙がある間だけ
$effect(() => {
	if (closed && !hand.papers) hand.holding = false;
});
let scribbles = $state.raw<Scribble[]>([]);
// まだ残していない線
let pending = $state.raw<Stroke[]>([]);
let notice = $state("");

// 道具箱は、上のつまみを持って動かせる（描きたい所に重なったら、どかす）。画面の外へは出さない
let palette = $state<HTMLElement>();
let grabbed: { x: number; y: number; from: [number, number] } | null = null;
function shiftTo(x: number, y: number) {
	if (!palette) return;
	const r = palette.getBoundingClientRect();
	// 動かす前の置き場所から、画面の端（8px 手前）までの幅に収める
	const left = r.left - hand.shift[0];
	const top = r.top - hand.shift[1];
	hand.shift = [
		Math.min(Math.max(x, 8 - left), innerWidth - 8 - left - r.width),
		Math.min(Math.max(y, 8 - top), innerHeight - 8 - top - r.height),
	];
}
// 画面の大きさが変わったときと、道具箱を出し直したときは、置き場所を画面の中へ戻す
const refit = () => shiftTo(hand.shift[0], hand.shift[1]);
$effect(() => {
	if (palette) untrack(refit);
});
// 置いた所は端末に覚えておき、読み込み直しても同じ所に出す。保存できない環境では、その場かぎり
const SHIFT_KEY = "graffiti-shift";
function drop() {
	if (!grabbed) return;
	grabbed = null;
	try {
		localStorage.setItem(SHIFT_KEY, hand.shift.map(Math.round).join(","));
	} catch {}
}
function grab(e: PointerEvent) {
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	grabbed = { x: e.clientX, y: e.clientY, from: hand.shift };
}
function drag(e: PointerEvent) {
	if (!grabbed) return;
	shiftTo(
		grabbed.from[0] + e.clientX - grabbed.x,
		grabbed.from[1] + e.clientY - grabbed.y,
	);
}
// マウスの位置に、いまの太さの輪を出す（お絵描きアプリの筆先）
let tip = $state<[number, number] | null>(null);
const tipSize = $derived(Math.max(WIDTH[tool] * SIZES[size], 6));
const toolLabel = $derived(TOOLS.find(([t]) => t === tool)?.[1]);
// いま引いている線
let current: Stroke | null = null;
let frame = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let dwellTimer: ReturnType<typeof setTimeout> | undefined;
// ほかの人がいま描いている線（送り主と線の番号 → 線）。WebSocket で届くそばから足す。
// 残された線は、次に取り直したとき scribbles として届くので、ここはそれまでの仮置き
const remote = new Map<string, Stroke>();
const MAX_REMOTE = 400;
let live: WebSocket | undefined;
let liveTimer: ReturnType<typeof setInterval> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryAfter = 2000;
// いま引いている線の番号と、もう送った点の数
let strokeNo = 0;
let sent = 0;
// 画面に置いている指（pointerId → 縦の位置）。2 本目が来たら描かずに地面を動かす
const fingers = new Map<number, number>();

const visible = $derived(
	scribbles.flatMap((s) => {
		const strokes = parseStrokes(s.d);
		if (!strokes) return [];
		const ys = strokes.flatMap((st) => st.points.map((p) => p[1]));
		return [
			{ id: s.id, strokes, top: Math.min(...ys), bottom: Math.max(...ys) },
		];
	}),
);

// 画面とその上下（画面の高さの PAD 倍ずつ）を描き直す
function paint() {
	frame = 0;
	const w = canvas.clientWidth;
	const vh = innerHeight;
	const h = Math.round(vh * (1 + 2 * PAD));
	base = Math.max(0, Math.round(scrollY - vh * PAD));
	// 大きい画面で canvas が重くなりすぎないよう、画素の数に上限を置く
	dpr = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (w * h)));
	// 高さだけ変わったとき（スマホでアドレスバーが引っ込む）も作り直す。古い高さのままだと、絵が縦に引き伸ばされる
	if (
		canvas.width !== Math.round(w * dpr) ||
		canvas.height !== Math.round(h * dpr) ||
		!ctx
	) {
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
		canvas.style.height = `${h}px`;
		ctx = canvas.getContext("2d");
	}
	if (!ctx) return;
	canvas.style.top = `${base}px`;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	// 以後は地面の座標のまま描く（横は画面の中央が ORIGIN_X、縦はページの上端から）
	ctx.setTransform(dpr, 0, 0, dpr, dpr * (w / 2 - ORIGIN_X), -dpr * base);
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	// 上塗りの跡。ローラーの幅の帯を、帯ごとに少し濃さを変えて並べる（塗った壁は、塗る前と同じ色には戻らない）
	if (painted) {
		ctx.globalCompositeOperation = "source-over";
		ctx.fillStyle = COLORS[0];
		for (let i = 0; i * ROLLER < WALL_W; i++) {
			ctx.globalAlpha = 0.04 + 0.02 * ((i * 7) % 4);
			ctx.fillRect(i * ROLLER, base, ROLLER, h);
		}
	}
	for (const [i, s] of visible.entries()) {
		if (s.bottom < base - 20 || s.top > base + h + 20) continue;
		// 新しい落書きが重なるほど、古いものは擦れて薄くなる
		const fade = Math.max(0.3, 1 - (0.7 * (visible.length - 1 - i)) / VISIBLE);
		for (const stroke of s.strokes) drawStroke(ctx, stroke, fade);
	}
	for (const stroke of remote.values()) drawStroke(ctx, stroke);
	for (const stroke of pending) drawStroke(ctx, stroke);
	if (current) drawStroke(ctx, current, 1, true);
	// ざらつき（mask）は地面に貼り付ける（canvas を置き直しても粒が動かないように）
	canvas.style.maskPosition = `${Math.round(w / 2)}px ${-(base % 240)}px`;
}

// スクロールでは描き直さない。canvas はページと一緒に流れるので、描いてある範囲の端が近づいたときだけ置き直す
function scrolled() {
	const edge = innerHeight * PAD * 0.4;
	if (
		(base > 0 && scrollY < base + edge) ||
		scrollY + innerHeight > base + canvas.clientHeight - edge
	)
		schedule();
}

// 上塗りされた壁か（塗った跡を描く）
const painted = $derived(scribbles.some((s) => s.d === OVERPAINT));

function schedule() {
	if (!frame) frame = requestAnimationFrame(paint);
}

$effect(() => {
	visible;
	pending;
	schedule();
});

// 自分が最後に描き残した時刻。一覧はキャッシュから 60 秒古いものが来うるので、描いた直後だけ別の URL で取り直す
// （そうしないと、開き直したときに自分の線がいったん消える）。保存できない環境では、古い一覧で我慢する
const DREW_KEY = "graffiti-drew";
const STALE_MS = 60_000;
function drew(): number {
	try {
		return Number(localStorage.getItem(DREW_KEY)) || 0;
	} catch {
		return 0;
	}
}
function load() {
	const of = wall;
	if (of === null) return;
	const at = drew();
	const query = new URLSearchParams();
	if (of) query.set("wall", of);
	if (Date.now() - at < STALE_MS) query.set("after", String(at));
	fetch(query.size ? `/api/graffiti?${query}` : "/api/graffiti")
		.then((res) => (res.ok ? res.json() : scribbles))
		.then((rows) => {
			// 待っている間に別の壁のページへ移っていたら、捨てる
			if (of === wall) scribbles = rows as Scribble[];
		})
		.catch(() => {});
}

// ほかの人が描いている線を受ける。つながらない環境（vite dev には部屋が無い）では、何もしない
function connect() {
	clearTimeout(retryTimer);
	if (live || wall === null || document.visibilityState === "hidden") return;
	const ws = new WebSocket(
		`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/graffiti/live${wall ? `?wall=${wall}` : ""}`,
	);
	live = ws;
	let opened = false;
	ws.onopen = () => {
		opened = true;
		retryAfter = 2000;
	};
	ws.onmessage = (e) => {
		const data = String(e.data);
		const at = data.indexOf(" ");
		const key = data.slice(0, at);
		const part = parseStrokes(data.slice(at + 1))?.[0];
		if (!part) return;
		const stroke = remote.get(key);
		if (stroke) {
			stroke.points.push(...part.points);
			shapes.delete(stroke);
		} else {
			remote.set(key, part);
			if (remote.size > MAX_REMOTE)
				remote.delete(remote.keys().next().value as string);
		}
		schedule();
	};
	ws.onclose = () => {
		if (live !== ws) return;
		live = undefined;
		// 一度もつながらなかったら、部屋が無い。つながっていたのが切れたなら、間を空けてつなぎ直す
		if (!opened) return;
		retryTimer = setTimeout(connect, retryAfter);
		retryAfter = Math.min(retryAfter * 2, 60_000);
	};
}

// いま引いている線の、まだ送っていない点を送る
function send() {
	if (!current || live?.readyState !== WebSocket.OPEN) return;
	const d = encodeStrokes([{ ...current, points: current.points.slice(sent) }]);
	if (!d) return;
	sent = current.points.length;
	live.send(`${strokeNo} ${d}`);
}

// ページを移って壁が変わったら、残していない線を前の壁に送ってから、新しい壁を取り直す
$effect(() => {
	const next = shown();
	if (next === wall) return;
	untrack(() => {
		save(true);
		wall = next;
		if (next === null) hand.holding = false;
		pending = [];
		scribbles = [];
		remote.clear();
		live?.close();
		live = undefined;
		load();
		connect();
	});
});

onMount(() => {
	try {
		const [x, y] = (localStorage.getItem(SHIFT_KEY) ?? "")
			.split(",")
			.map(Number);
		// 画面の中に収めるのは、道具箱を出したとき（refit）
		if (Number.isFinite(x) && Number.isFinite(y)) hand.shift = [x, y];
	} catch {}
	// ページの表示は待たせない。落書きは後から浮かぶ
	load();
	connect();
	addEventListener("scroll", scrolled, { passive: true });
	addEventListener("resize", schedule);
	addEventListener("resize", refit);
	const seen = () => {
		if (document.visibilityState === "hidden") {
			// 閉じる・離れる前に、残していない線を送る。見ていない間はつながない
			save(true);
			clearTimeout(retryTimer);
			live?.close();
			live = undefined;
			return;
		}
		// 戻ってきたら、見ていなかった間のぶんを取り直す
		remote.clear();
		load();
		connect();
	};
	document.addEventListener("visibilitychange", seen);
	return () => {
		removeEventListener("scroll", scrolled);
		removeEventListener("resize", schedule);
		removeEventListener("resize", refit);
		document.removeEventListener("visibilitychange", seen);
		clearTimeout(retryTimer);
		live?.close();
		live = undefined;
	};
});

function at(e: PointerEvent): [number, number] {
	const x = e.clientX - document.documentElement.clientWidth / 2 + ORIGIN_X;
	const y = e.clientY + scrollY;
	return [
		Math.min(WALL_W, Math.max(0, Math.round(x))),
		Math.min(WALL_H, Math.max(0, Math.round(y))),
	];
}

// スプレーを動かさずにいる間、同じ点を足していく（その数だけ垂れが伸びる）
function dwell() {
	clearTimeout(dwellTimer);
	if (current?.tool !== "spray") return;
	dwellTimer = setTimeout(() => {
		if (!current) return;
		const pts = current.points;
		const last = pts[pts.length - 1];
		const held = pts.findLastIndex((p) => p[0] !== last[0] || p[1] !== last[1]);
		if (pts.length - 1 - held > MAX_DWELL) return;
		pts.push([last[0], last[1]]);
		schedule();
		dwell();
	}, DWELL_MS);
}

function down(e: PointerEvent) {
	if (!ctx) return;
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	fingers.set(e.pointerId, e.clientY);
	// 2 本目の指: 描きかけの線は捨てて、地面を動かす
	if (fingers.size > 1) {
		clearTimeout(dwellTimer);
		clearInterval(liveTimer);
		current = null;
		schedule();
		return;
	}
	// 壁の無いページでは、地面には描けない（描けるのはフライヤーの紙だけ）
	if (closed) return;
	clearTimeout(saveTimer);
	notice = "";
	current = { tool, color, size, points: [at(e)] };
	strokeNo++;
	sent = 0;
	clearInterval(liveTimer);
	liveTimer = setInterval(send, 90);
	dwell();
	schedule();
}

function move(e: PointerEvent) {
	if (fingers.size > 1) {
		const y = fingers.get(e.pointerId);
		if (y === undefined) return;
		fingers.set(e.pointerId, e.clientY);
		scrollBy({ top: (y - e.clientY) / fingers.size, behavior: "instant" });
		return;
	}
	if (!current || !ctx) return;
	const p = at(e);
	const last = current.points[current.points.length - 1];
	if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3) return;
	// 1 本が長すぎたら、そこで切って次の線として続ける
	if (current.points.length >= MAX_POINTS / 2) {
		send();
		pending = [...pending, current];
		current = { ...current, points: [last] };
		strokeNo++;
		sent = 0;
	}
	current.points.push(p);
	dwell();
	schedule();
}

function up(e: PointerEvent) {
	fingers.delete(e.pointerId);
	clearTimeout(dwellTimer);
	clearInterval(liveTimer);
	if (!current) return;
	send();
	pending = [...pending, current];
	current = null;
	clearTimeout(saveTimer);
	saveTimer = setTimeout(save, SAVE_AFTER_MS);
}

// 残していない線を、1 回に送れる量ずつ送る
async function save(leaving = false) {
	clearTimeout(saveTimer);
	if (saving || pending.length === 0) return;
	let count = 0;
	let points = 0;
	for (const s of pending) {
		if (count >= MAX_STROKES || points + s.points.length > MAX_POINTS) break;
		count++;
		points += s.points.length;
	}
	const d = encodeStrokes(pending.slice(0, count));
	const to = wall;
	saving = true;
	const res = await fetch("/api/graffiti", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(to ? { d, wall: to } : { d }),
		// ページを離れても送り切る
		keepalive: leaving,
	}).catch(() => null);
	saving = false;
	// 送っている間に別の壁のページへ移っていたら、いまの壁の線には触らない
	if (to !== wall) return;
	if (res?.ok) {
		const { id } = (await res.json()) as { id: string };
		scribbles = [...scribbles, { id, d }];
		try {
			localStorage.setItem(DREW_KEY, String(Date.now()));
		} catch {}
		pending = pending.slice(count);
		if (pending.length > 0 && !current) save();
		return;
	}
	// 形が不正と言われた線と、閉じた壁への線は、送り直しても通らないので捨てる。ほかは少し待ってもう一度
	if (res?.status === 400 || res?.status === 404) {
		pending = pending.slice(count);
		return;
	}
	if (res?.status === 429) notice = "描きすぎ。少し休むと、また残せます。";
	saveTimer = setTimeout(save, 15_000);
}

function toggle() {
	hand.holding = !hand.holding;
	notice = "";
	fingers.clear();
	if (!holding) save();
}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && holding && toggle()} />

<div class="ground" class:holding aria-hidden="true"><canvas bind:this={canvas}></canvas></div>

{#if holding}
	<!-- チョークを持っている間だけ、画面全体で指やマウスを受ける（ヘッダーはこの上にあるので、持ったままページを移れる） -->
	<div
		class="catch"
		role="presentation"
		onpointerdown={down}
		onpointermove={(e) => {
			tip = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null;
			move(e);
		}}
		onpointerleave={() => (tip = null)}
		onpointerup={up}
		onpointercancel={up}
	></div>
	{#if tip}
		<span class="tip" style="left: {tip[0]}px; top: {tip[1]}px; width: {tipSize}px; height: {tipSize}px; border-color: {tool === 'eraser' ? 'var(--color-text)' : COLORS[color]}"></span>
	{/if}
{/if}

{#if !closed || hand.papers}
<div class="hand">
	{#if holding}
		<div class="palette" bind:this={palette} style="translate: {hand.shift[0]}px {hand.shift[1]}px">
		<GraffitiTools bind:tool={hand.tool} bind:color={hand.color} bind:size={hand.size}>
			{#snippet grip()}
				<!-- つまみ。持って動かす（押す物ではないので、読み上げには出さない） -->
				<div class="grip" title="つまんで動かす" aria-hidden="true" onpointerdown={grab} onpointermove={drag} onpointerup={drop} onpointercancel={drop}><span></span></div>
			{/snippet}
			<p class="status {notice ? 'text-accent-ink' : 'text-muted'}" role="status">{notice || (closed ? `${toolLabel}。フライヤーの紙に描けます。` : `${toolLabel}。描いた線はそのまま残ります。`)}{#if !notice}<span class="touch">指 2 本で地面を動かせます。</span>{/if}</p>
		</GraffitiTools>
		</div>
	{/if}
	<button type="button" class="chalk" class:holding aria-pressed={holding} aria-label={holding ? 'チョークを置く' : '落書きする'} title={holding ? 'チョークを置く' : '落書きする'} onclick={toggle}>
		<!-- 白墨と、引いた線。持つと白墨が立って、いまの色になる -->
		<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
			<path d="M3.5 19.5c2.2-2.6 3.6 1.6 5.8-.6 1.6-1.6 2.6.4 4.2-.4" stroke="#f4f1ea" stroke-width="1.6" stroke-linecap="round" />
			<rect class="stick" x="8.5" y="7.2" width="13" height="4.6" rx="1" fill="#f4f1ea" stroke="#2a1e13" stroke-width="1" style={holding ? `fill: ${COLORS[color]}` : undefined} />
		</svg>
	</button>
</div>
{/if}

<style>
	/* body を重なりの基準にして、z-index: -1 の地面が「body の地の上・中身の下」に入るようにする。
	   地面はページ全体に敷く（position: relative の body いっぱい）。はみ出した canvas でページが伸びないよう切る */
	:global(body) {
		position: relative;
		isolation: isolate;
	}
	.ground {
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		pointer-events: none;
	}
	/* チョークを持っている間は、地面を中身の前へ出し（ヘッダーと道具箱よりは下）、中身には薄い暗がりを掛ける。
	   描いている線が、本文やカードに隠れず、それより明るく見える */
	.ground.holding {
		z-index: 44;
	}
	/* 暗がりは、画面の大きさの 1 枚を別に敷いて、濃さだけを変える。
	   前は地面（ページ全体の高さがある）の地の色を変えていたので、長いページほど塗り直しが重く、暗くなる・明るくなるのが遅れた */
	.ground::before {
		content: "";
		position: fixed;
		inset: 0;
		background-color: color-mix(in srgb, var(--color-bg) 55%, transparent);
		opacity: 0;
	}
	/* 濃さを少しずつ変えるのは、前へ出すときだけ。戻すときは一度に切り替える:
	   戻した地面は中身の後ろに入り、ぼかして透かしている面（一覧、カード、ナビ）の下地になる。
	   そこで濃さを少しずつ変えると、その面を 1 こまごとにぼかし直すことになり、戻りだけが重くなる */
	.ground.holding::before {
		opacity: 1;
		transition: opacity 0.08s ease-out;
	}
	/* 地面の目（ざらつき）は描くたびに計算せず、SVG のノイズで全体を薄く抜く */
	.ground canvas {
		position: absolute;
		left: 0;
		width: 100%;
		mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='m'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' seed='11' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2 0 0 0 -0.1'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23m)'/%3E%3C/svg%3E");
		mask-size: 240px;
		/* 読む間は、絵を地面に馴染んだ跡まで薄くする（原色のままだと、上に載る本文の字が読めない）。
		   チョークを持っている間だけ、描いている色のまま見せる */
		opacity: 0.4;
	}
	.ground.holding canvas {
		opacity: 1;
		transition: opacity 0.08s ease-out;
	}
	.catch {
		position: fixed;
		inset: 0;
		z-index: 45;
		cursor: crosshair;
		touch-action: none;
	}
	/* チョークは画面の右下に置いてある */
	.hand {
		position: fixed;
		z-index: 60;
		right: max(1rem, env(safe-area-inset-right));
		bottom: max(1rem, env(safe-area-inset-bottom));
		display: flex;
		align-items: flex-end;
		gap: 0.6rem;
		pointer-events: none;
	}
	/* 道具箱は別のコンポーネント（GraffitiTools）なので、:global で当てる（当たらないと、押しても下の地面に抜ける） */
	.hand > :global(*) {
		pointer-events: auto;
	}
	/* 道具箱のつまみ。引き出しの取っ手のような短い棒 */
	.hand .grip {
		display: grid;
		place-items: center;
		padding: 0.45rem;
		cursor: grab;
		touch-action: none;
	}
	.hand .grip:active {
		cursor: grabbing;
	}
	.grip span {
		width: 2.25rem;
		height: 4px;
		border-radius: 9999px;
		background: var(--color-dim);
		transition: background-color 0.15s;
	}
	.grip:hover span,
	.grip:active span {
		background: var(--color-text);
	}
	/* 筆先の輪。いまの太さと色 */
	.tip {
		position: fixed;
		z-index: 46;
		border: 1.5px solid;
		border-radius: 9999px;
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}
	.status {
		font-size: var(--text-2xs);
		line-height: 1.5;
	}
	/* 指で触る画面でだけ出す案内 */
	.touch {
		display: none;
	}
	@media (pointer: coarse) {
		.touch {
			display: inline;
		}
	}
	/* 暗い面に 1px の線の丸いボタンに、白墨と引いた線。色は足さない（テープの色の丸は、どのページでも画面でいちばん大きい茶色の面になっていた）。
	   持っている間だけ、縁をテープの色にする */
	.chalk {
		display: grid;
		place-items: center;
		/* 親指で押す主なボタン（投稿ボタンの大きさ）。地から浮かせて、どのページでも目に入るようにする */
		width: 3.5rem;
		height: 3.5rem;
		border: 1px solid var(--color-line-strong);
		border-radius: 9999px;
		background-color: var(--color-surface);
		box-shadow:
			var(--edge-light),
			0 2px 4px rgb(0 0 0 / 0.45),
			0 10px 22px -6px rgb(0 0 0 / 0.7);
		transition:
			background-color 0.15s,
			border-color 0.15s,
			scale 0.1s;
	}
	.chalk:active {
		scale: 0.94;
	}
	/* マウスで使う広い画面では、本文の邪魔にならないよう一回り小さく */
	@media (min-width: 48rem) and (pointer: fine) {
		.chalk {
			width: 3rem;
			height: 3rem;
		}
	}
	.chalk:hover {
		background-color: var(--color-surface-2);
	}
	.chalk.holding {
		border-color: var(--color-accent);
		background-color: var(--color-surface-2);
	}
	.chalk svg {
		width: 62%;
		height: 62%;
	}
	/* 短い白墨。持つと立つ */
	.chalk .stick {
		transform-box: fill-box;
		transform-origin: 0% 100%;
		transform: rotate(-38deg) translate(-1px, 9px);
		transition: transform 0.15s;
	}
	.chalk.holding .stick {
		transform: rotate(-62deg) translate(-1px, 9px);
	}
</style>

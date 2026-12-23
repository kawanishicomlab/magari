<script lang="ts">
import {
	type Box,
	type Cell,
	cellsOutline,
	innerBox,
	labelBox,
	labelSize,
	type Pt,
	planBox,
	planOutline,
	planSeats,
	type Room,
	roomCells,
	SEAT_R,
	type Solid,
} from "#lib/floor-plan.ts";

let {
	rooms,
	highlight = null,
	onpick,
	maxHeight = 28,
}: {
	rooms: Room[];
	// ガムテープを貼って見せる区画（会が開かれる所）
	highlight?: string | null;
	// 渡すと、区画を押して選べる（もう一度押すと外す）
	onpick?: (name: string | null) => void;
	// 図の高さの上限（rem）。幅いっぱいに広げると、縦に長い店（間口が狭く奥に深い）は画面何枚ぶんにもなる
	maxHeight?: number;
} = $props();

const box = $derived(planBox(rooms));
// 実寸の図は、外枠と仕切りを図ぜんたいで 1 つ持つ
const site = $derived(rooms[0].site);
const outline = $derived(site?.frame ?? planOutline(rooms));
const seats = $derived(planSeats(rooms));
// 外枠の線の半分だけ外へ出す（図の左端を、上下の文字の左端に揃える）
const PAD = 0.04;
const pick = (name: string) => onpick?.(name === highlight ? null : name);

// 升のかたまりを塗る path
const fill = (cells: Cell[]) =>
	cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");

const polygon = (pts: Pt[]) =>
	`${pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("")}z`;

// 長椅子の席の丸。長い辺に沿って等間隔に置く
function sofaSeats(s: Solid): Pt[] {
	const [[x1, y1], , [x2, y2]] = s.pts;
	const n = s.seats ?? 0;
	const wide = x2 - x1 >= y2 - y1;
	return Array.from({ length: n }, (_, i): Pt => {
		const t = (i + 0.5) / n;
		return wide
			? [x1 + (x2 - x1) * t, (y1 + y2) / 2]
			: [(x1 + x2) / 2, y1 + (y2 - y1) * t];
	});
}

// 区画ごとの描くもの: 床と壁、つながった家具（長椅子・カウンター）、名前を置く四角
const shapes = $derived(
	rooms.map((r) => {
		const label = labelBox(r);
		// 実寸の区画は、床を角の点で描き、境目は細い点線にする（壁のある所は、上から仕切りの線が重なる）
		if (r.poly)
			return {
				room: r,
				floor: polygon(r.poly),
				wall: "",
				fixtures: [],
				label,
				size: labelSize(r.name, label),
			};
		const cells = roomCells(r);
		return {
			room: r,
			floor: fill(cells),
			wall: cellsOutline(cells),
			fixtures: (["sofa", "counter"] as const).flatMap((kind) => {
				const at = (r.items ?? [])
					// 席のある長椅子（bench）も、長椅子とひと続きに描く
					.filter((i) => (i.kind === "bench" ? "sofa" : i.kind) === kind)
					.map((i): Cell => [i.x, i.y]);
				return at.length
					? [{ kind, fill: fill(at), line: cellsOutline(at) }]
					: [];
			}),
			label,
			size: labelSize(r.name, label),
		};
	}),
);

// 区画に貼るガムテープ。ロゴと同じく、両端を手でちぎったぎざぎざにして、少し傾ける
function tape(r: Box) {
	const w = r.w * 0.84;
	const h = Math.min(r.h * 0.7, Math.max(0.7, r.w * 0.5));
	const x0 = r.x + (r.w - w) / 2;
	const y0 = r.y + (r.h - h) / 2;
	const teeth = Math.max(2, Math.round(h / 0.22));
	const jag = Math.min(0.09, w * 0.05);
	const right: string[] = [];
	const left: string[] = [];
	for (let i = 0; i <= teeth; i++) {
		const y = y0 + (h * i) / teeth;
		const d = i % 2 ? jag : 0;
		right.push(`${x0 + w - d},${y}`);
		left.unshift(`${x0 + d},${y}`);
	}
	return {
		points: [...right, ...left].join(" "),
		// 上の縁の光の反射
		shine: `${x0 + jag},${y0} ${x0 + w - jag},${y0} ${x0 + w - jag},${y0 + h * 0.16} ${x0 + jag},${y0 + h * 0.16}`,
		// 区画ごとに決まった向きへ、少しだけ傾ける
		rotate: `rotate(${(r.x + r.y) % 2 ? 2.5 : -3} ${r.x + r.w / 2} ${r.y + r.h / 2})`,
	};
}
</script>

{#snippet shape(sh: (typeof shapes)[number], on: boolean)}
	{@const r = sh.room}
	<path d={sh.floor} class="floor" class:edge={r.poly} />
	<path d={sh.wall} class="wall" />
	{#each r.solids ?? [] as s, n (n)}
		{#if s.kind === 'seat'}
			<circle cx={s.pts[0][0]} cy={s.pts[0][1]} r={SEAT_R} class="item" />
		{:else}
			<path d={polygon(s.pts)} class="solid {s.kind}" />
			{#each s.kind === 'sofa' ? sofaSeats(s) : [] as [cx, cy], m (m)}
				<circle {cx} {cy} r={SEAT_R * 0.8} class="item" />
			{/each}
		{/if}
	{/each}
	{#each sh.fixtures as f (f.kind)}
		<path d={f.fill} class="fixture {f.kind}" />
		<path d={f.line} class="fixture-line" />
	{/each}
	{#each r.items ?? [] as i (`${i.x},${i.y}`)}
		{#if i.kind === 'seat' || i.kind === 'bench'}
			<circle cx={i.x + 0.5} cy={i.y + 0.5} r="0.2" class="item" />
		{:else if i.kind === 'table'}
			<rect x={i.x + 0.14} y={i.y + 0.14} width="0.72" height="0.72" rx="0.06" class="item table" />
		{/if}
	{/each}
	{#if on}
		{@const t = tape(innerBox(r))}
		<g transform={t.rotate} filter="url(#plan-shadow)">
			<polygon points={t.points} fill="url(#plan-tape)" />
			<polygon points={t.points} fill="url(#plan-weave)" />
			<polygon points={t.shine} fill="#fff" fill-opacity="0.12" />
		</g>
	{/if}
	{@const at = on ? innerBox(r) : sh.label}
	<text x={at.x + at.w / 2} y={at.y + at.h / 2} font-size={on ? labelSize(r.name, at) : sh.size} class:on>{r.name}</text>
{/snippet}

<!-- ロゴ（◱）と同じ描き方の見取り図: クリーム色の外枠と、それより細い仕切り。借りる一角にガムテープを貼る -->
<svg
	viewBox="{box.x - PAD} {box.y - PAD} {box.w + PAD * 2} {box.h + PAD * 2}"
	class="plan"
	style="max-width: {Math.min((box.w + PAD * 2) * 3.2, ((box.w + PAD * 2) / (box.h + PAD * 2)) * maxHeight)}rem"
	role={onpick ? 'group' : 'img'}
	aria-label="間取り: {rooms.map((r) => r.name).join('、')}{seats ? `。${seats} 席` : ''}"
>
	<defs>
		<linearGradient id="plan-tape" x1="0" y1="0" x2="1" y2="0">
			<stop offset="0" stop-color="#d49a5a" />
			<stop offset="0.5" stop-color="#c4874a" />
			<stop offset="1" stop-color="#b87a3f" />
		</linearGradient>
		<pattern id="plan-weave" width="0.12" height="0.12" patternUnits="userSpaceOnUse">
			<path d="M0 0.06h0.12" stroke="#000" stroke-opacity="0.1" stroke-width="0.02" />
			<path d="M0.06 0v0.12" stroke="#fff" stroke-opacity="0.12" stroke-width="0.02" />
		</pattern>
		<filter id="plan-shadow" x="-20%" y="-20%" width="140%" height="150%">
			<feDropShadow dx="0" dy="0.06" stdDeviation="0.06" flood-color="#000" flood-opacity="0.5" />
		</filter>
	</defs>
	{#each shapes as sh (sh.room.name)}
		{@const r = sh.room}
		{@const on = r.name === highlight}
		{#if onpick}
			<g
				role="button"
				tabindex="0"
				aria-pressed={on}
				aria-label={r.name}
				class="pick"
				onclick={() => pick(r.name)}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						pick(r.name);
					}
				}}
			>
				{@render shape(sh, on)}
			</g>
		{:else}
			{@render shape(sh, on)}
		{/if}
	{/each}
	{#if site}<path d={site.walls} class="wall" />{/if}
	<path d={outline} class="frame" />
</svg>

<style>
	.plan {
		display: block;
		width: 100%;
		/* 傾けたテープと影が、端で切れないように */
		overflow: visible;
	}
	/* 仕切り。ロゴの外枠と仕切りの太さの比（40:28）に合わせる */
	.floor {
		fill: transparent;
	}
	.wall {
		fill: none;
		stroke: var(--color-text);
		stroke-width: 0.05;
		stroke-linecap: round;
		pointer-events: none;
	}
	/* 長椅子とカウンター。隣り合う升をつなげて 1 つの形に塗り、まわりだけ線を引く */
	.fixture {
		pointer-events: none;
	}
	.fixture.sofa {
		fill: rgb(241 239 233 / 0.2);
		/* 升ごとの座面の継ぎ目 */
		stroke: rgb(241 239 233 / 0.25);
		stroke-width: 0.025;
	}
	.fixture.counter {
		fill: rgb(241 239 233 / 0.5);
	}
	/* 実寸の区画の境目。壁の無い所（ホールとバーのあいだなど）だけ、この点線が見える */
	.floor.edge {
		stroke: var(--color-text);
		stroke-opacity: 0.35;
		stroke-width: 0.03;
		stroke-dasharray: 0.12 0.12;
	}
	/* 実寸の家具。塗りは升目の長椅子・カウンター・机と同じ。棚（浮いた台）は点線だけ */
	.solid {
		stroke: var(--color-text);
		stroke-opacity: 0.7;
		stroke-width: 0.045;
		stroke-linejoin: round;
		pointer-events: none;
	}
	.solid.counter {
		fill: rgb(241 239 233 / 0.5);
	}
	.solid.sofa {
		fill: rgb(241 239 233 / 0.2);
	}
	.solid.table {
		fill: rgb(241 239 233 / 0.14);
	}
	.solid.shelf {
		fill: none;
		stroke-opacity: 0.45;
		stroke-dasharray: 0.12 0.12;
	}
	.fixture-line {
		fill: none;
		stroke: var(--color-text);
		stroke-opacity: 0.7;
		stroke-width: 0.045;
		stroke-linecap: round;
		pointer-events: none;
	}
	.frame {
		fill: none;
		stroke: var(--color-text);
		stroke-width: 0.08;
		stroke-linecap: round;
		pointer-events: none;
	}
	/* 椅子は丸、机は四角。区画の名前より控えめに */
	.item {
		fill: none;
		stroke: var(--color-text);
		stroke-opacity: 0.6;
		stroke-width: 0.045;
		pointer-events: none;
	}
	.item.table {
		fill: rgb(241 239 233 / 0.14);
	}
	text {
		fill: #f1efe9;
		/* 椅子や机に重なっても読めるよう、地の色で縁を取る */
		stroke: var(--color-bg);
		stroke-width: 0.09;
		stroke-linejoin: round;
		paint-order: stroke;
		font-weight: 700;
		text-anchor: middle;
		dominant-baseline: central;
		pointer-events: none;
	}
	/* テープの上の字は、サイトのテープ（.tape）と同じ濃い茶 */
	text.on {
		fill: #1b1510;
		stroke: none;
	}
	.pick {
		cursor: pointer;
		outline: none;
	}
	.pick:hover .floor,
	.pick:focus-visible .floor {
		fill: rgb(241 239 233 / 0.12);
	}
</style>

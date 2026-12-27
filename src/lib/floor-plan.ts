// 間取り（見取り図）。ハコの中を升目に分け、同じ名前の並んだ升を 1 つの区画として書く（CSS の grid-template-areas と同じ書き方）:
//
//   カウンター カウンター 厨房
//   カウンター カウンター 個室
//   入口       入口       個室
//
// 長い名前は記号で書いて、下に「A = カウンター」の行で名前を付けてもよい。「.」は何も無い升。
// 区画は四角でなくてもよい（L 字など）。同じ名前の升が、縦か横でつながっていること。
// 升の名前の後ろに 1 字付けると、その升に家具を描く（「A○ A□ A○」）。区画の形は変わらない:
//   ○ 椅子（席） / □ 机 / ● 長椅子（ソファ） / ◎ 長椅子のうち 1 人ぶんの席 / ■ カウンター（台）。
//   長椅子（● と ◎）とカウンターは、隣り合う升がつながって 1 つの形になる。席数に数えるのは ○ と ◎。
// 保存するのはこの記法のまま（actors.floor_plan）。画面の描画（FloorPlan.svelte）、編集のプレビュー、保存時の検証で共有する（純粋関数）。
//
// 寸法の分かるハコは、升目のかわりに実寸（cm）でも書ける。1 行目が「実寸 横 縦」ならこちらで読む（1 行に 1 つ。点は「x,y」で、左上が 0,0）:
//
//   実寸 580 366
//   区画 ホール 0,0 580,0 580,291 420,233 0,233     2 点なら対角の四角、3 点からは多角形。名前は最初の点までの全部
//   壁 104,0 104,106 294,106                         仕切りの折れ線。「高さ0」は床の線だけ（壁を引かない）
//   扉 205,106 275,106                               壁か外枠の上の開口
//   台 171,233 420,233 580,291 580,355 409,293 171,293   カウンター・作業台。2 点なら四角。「高さ155-235」のように浮いていれば棚
//   机 302,46 397,86 / 長椅子 302,3 397,38 席2 / 椅子 194,203 236,203（1 点が 1 脚）
//   外形 0,0 600,0 600,300 300,300 300,600 0,600     四角でないハコの外枠（無ければ 0,0〜横,縦 の四角）
//
// 高さ（「高さ70」）は、平面図では浮いた台を棚にする所にだけ使い、立体（FloorModel.svelte）で家具の背丈になる。「#」の行は読み飛ばす。

// 升に置いた家具。位置は升
export type PlanItem = {
	kind: "seat" | "table" | "sofa" | "bench" | "counter";
	x: number;
	y: number;
};

export type Cell = [x: number, y: number];
export type Box = { x: number; y: number; w: number; h: number };

// 実寸の図の点。図の単位（PLAN.unit cm）に直した値。升目の 1 升と同じ大きさに描く
export type Pt = [x: number, y: number];

// 実寸の図の家具。pts は外まわり（椅子は真ん中の 1 点）。seats は長椅子の席の数。shelf は浮いた台（吊り戸棚）。
// z は床からの高さの範囲（cm）で、書いたときだけ持つ（立体に描くときに使う）
export type Solid = {
	kind: "seat" | "table" | "sofa" | "counter" | "shelf";
	pts: Pt[];
	seats?: number;
	z?: [bottom: number, top: number];
};

// 実寸の図ぜんたいの大きさと、外枠・仕切りの線（SVG の path。扉の所は切ってある）
export type Site = { w: number; h: number; frame: string; walls: string };

// 区画。x・y・w・h は囲む範囲（升の数）。四角でない区画だけ、升の並び（cells）を持つ。items は中の家具（無ければ持たない）。
// 実寸の図の区画は、角の点の並び（poly）と家具（solids）を持つ。site は図ぜんたいのもので、最初の区画だけが持つ
// （区画の並びだけを運ぶ受け渡しを、升目と同じに保つため）
export type Room = Box & {
	name: string;
	cells?: Cell[];
	items?: PlanItem[];
	poly?: Pt[];
	solids?: Solid[];
	site?: Site;
};

const MARKS: Record<string, PlanItem["kind"]> = {
	"○": "seat",
	"□": "table",
	"●": "sofa",
	"◎": "bench",
	"■": "counter",
};

const keyOf = (x: number, y: number) => `${x},${y}`;

// 升目の大きさ、区画の数、名前の長さ、記法ぜんたいの長さの上限
// 実寸の図は、1 単位が unit cm、外枠が sizeMin〜sizeMax cm、1 つの形の点が pointsMax 個、家具と壁と扉が合わせて partsMax 個まで
export const PLAN = {
	cols: 24,
	rows: 16,
	max: 20,
	nameMax: 30,
	textMax: 4000,
	unit: 30,
	sizeMin: 50,
	sizeMax: 6000,
	pointsMax: 12,
	partsMax: 200,
};

type Parsed = { ok: true; rooms: Room[] } | { ok: false; error: string };

const REAL = /^実寸[\s　]+(\d+)[\s　]+(\d+)$/;
const SOLIDS: Record<string, Solid["kind"]> = {
	台: "counter",
	机: "table",
	長椅子: "sofa",
	椅子: "seat",
};
// 椅子の丸の半径（図の単位）
export const SEAT_R = 0.6;

export const inPoly = ([x, y]: Pt, poly: Pt[]) => {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const [xi, yi] = poly[i];
		const [xj, yj] = poly[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
			inside = !inside;
	}
	return inside;
};

const num = (v: number) => +v.toFixed(3);
const linePath = (lines: Pt[][]) =>
	lines
		.flatMap((l) => l.map(([x, y], i) => `${i ? "L" : "M"}${num(x)} ${num(y)}`))
		.join("");

// 折れ線のうち、p〜q の区間（扉）を切り取る。どの線の上にも無ければ false
function cutDoor(lines: Pt[][], p: Pt, q: Pt): boolean {
	const EPS = 1e-6;
	for (let n = 0; n < lines.length; n++) {
		const l = lines[n];
		for (let i = 0; i + 1 < l.length; i++) {
			const [ax, ay] = l[i];
			const dx = l[i + 1][0] - ax;
			const dy = l[i + 1][1] - ay;
			const len2 = dx * dx + dy * dy;
			// 線分の上の位置（0〜1）。線から外れていれば NaN
			const at = ([x, y]: Pt) =>
				Math.abs(dx * (y - ay) - dy * (x - ax)) > EPS
					? Number.NaN
					: ((x - ax) * dx + (y - ay) * dy) / len2;
			const [t1, t2] = [at(p), at(q)].sort((a, b) => a - b);
			if (!(t1 >= -EPS && t2 <= 1 + EPS)) continue;
			const [near, far] = at(p) <= at(q) ? [p, q] : [q, p];
			const head = t1 > EPS ? [...l.slice(0, i + 1), near] : l.slice(0, i + 1);
			const tail = t2 < 1 - EPS ? [far, ...l.slice(i + 1)] : l.slice(i + 1);
			lines.splice(n, 1, ...[head, tail].filter((part) => part.length > 1));
			return true;
		}
	}
	return false;
}

function parseReal(lines: string[], w: number, h: number): Parsed {
	const fail = (error: string) => ({ ok: false as const, error });
	const U = PLAN.unit;
	if ([w, h].some((v) => v < PLAN.sizeMin || v > PLAN.sizeMax))
		return fail(`実寸は ${PLAN.sizeMin}〜${PLAN.sizeMax} cm で書いてください`);
	const rooms: Room[] = [];
	let frame: Pt[] | null = null;
	const walls: Pt[][] = [];
	const doors: { p: Pt; q: Pt; line: number }[] = [];
	const solids: { solid: Solid; line: number; head: string }[] = [];
	const rect = ([[x1, y1], [x2, y2]]: Pt[]): Pt[] => [
		[Math.min(x1, x2), Math.min(y1, y2)],
		[Math.max(x1, x2), Math.min(y1, y2)],
		[Math.max(x1, x2), Math.max(y1, y2)],
		[Math.min(x1, x2), Math.max(y1, y2)],
	];
	let first = true;
	for (const [i, raw] of lines.entries()) {
		const text = raw.trim();
		if (!text || text.startsWith("#")) continue;
		if (first) {
			first = false;
			continue;
		}
		const n = i + 1;
		const [head, ...rest] = text.split(/[\s　]+/);
		const name: string[] = [];
		const pts: Pt[] = [];
		let seats: number | undefined;
		let z: [number, number] | undefined;
		let flat = false;
		for (const tok of rest) {
			const pt = /^(\d+),(\d+)$/.exec(tok);
			const height = /^高さ(\d+)(?:-(\d+))?$/.exec(tok);
			const seat = /^席(\d+)$/.exec(tok);
			if (pt) {
				const [x, y] = [+pt[1], +pt[2]];
				if (x > w || y > h) return fail(`${n} 行目の点 ${tok} が実寸の外です`);
				pts.push([x / U, y / U]);
			} else if (head === "区画" && !pts.length) name.push(tok);
			else if (height && head !== "区画" && head !== "外形" && head !== "扉") {
				z = height[2] ? [+height[1], +height[2]] : [0, +height[1]];
				flat = !height[2] && +height[1] === 0;
			} else if (seat && head === "長椅子") seats = +seat[1];
			else return fail(`${n} 行目が読めません（「${tok}」）`);
		}
		const need = (ok: boolean, what: string) =>
			ok ? null : fail(`${n} 行目: ${head}は${what}で書いてください`);
		const kind = SOLIDS[head];
		if (head !== "椅子" && pts.length > PLAN.pointsMax)
			return fail(`${n} 行目の点が多すぎます（${PLAN.pointsMax} 個まで）`);
		let bad: Parsed | null = null;
		if (head === "区画") {
			bad = need(pts.length >= 2 && name.length > 0, "名前と、2 つ以上の点");
			if (bad) return bad;
			const poly = pts.length === 2 ? rect(pts) : pts;
			const xs = poly.map((p) => p[0]);
			const ys = poly.map((p) => p[1]);
			const x = Math.min(...xs);
			const y = Math.min(...ys);
			rooms.push({
				name: name.join(" "),
				x,
				y,
				w: Math.max(...xs) - x,
				h: Math.max(...ys) - y,
				poly,
			});
		} else if (head === "外形") {
			bad = need(pts.length >= 3, "3 つ以上の点");
			frame = pts;
		} else if (head === "壁") {
			bad = need(pts.length >= 2, "2 つ以上の点");
			// 高さ 0 は床の線だけ。区画の境目の線が出るので、壁は引かない
			if (!flat) walls.push(pts);
		} else if (head === "扉") {
			bad = need(pts.length === 2, "2 つの点");
			doors.push({ p: pts[0], q: pts[1], line: n });
		} else if (kind === "seat") {
			bad = need(pts.length >= 1, "1 つ以上の点");
			for (const p of pts)
				solids.push({
					solid: { kind, pts: [p], ...(z ? { z } : {}) },
					line: n,
					head,
				});
		} else if (kind) {
			bad = need(
				kind === "counter" ? pts.length >= 2 : pts.length === 2,
				kind === "counter" ? "2 つ以上の点" : "2 つの点",
			);
			solids.push({
				solid: {
					kind: z && z[0] > 0 ? "shelf" : kind,
					pts: pts.length === 2 ? rect(pts) : pts,
					...(seats ? { seats } : {}),
					...(z ? { z } : {}),
				},
				line: n,
				head,
			});
		} else return fail(`${n} 行目が読めません（「${head}」）`);
		if (bad) return bad;
	}
	if (!rooms.length) return fail("区画を 1 つ以上書いてください");
	if (rooms.length > PLAN.max)
		return fail(`間取りの区画は ${PLAN.max} 個までです`);
	if (solids.length + walls.length + doors.length > PLAN.partsMax)
		return fail(`家具と壁と扉は、合わせて ${PLAN.partsMax} 個までです`);
	const seen = new Set<string>();
	for (const r of rooms) {
		if (r.name.length > PLAN.nameMax)
			return fail(`区画の名前が長すぎます（${PLAN.nameMax} 文字まで）`);
		if (seen.has(r.name)) return fail(`「${r.name}」が 2 つあります`);
		seen.add(r.name);
	}
	// 家具は、真ん中のある区画が持つ
	for (const { solid, line, head } of solids) {
		const c: Pt = [
			solid.pts.reduce((a, p) => a + p[0], 0) / solid.pts.length,
			solid.pts.reduce((a, p) => a + p[1], 0) / solid.pts.length,
		];
		const room = rooms.find((r) => inPoly(c, r.poly as Pt[]));
		if (!room) return fail(`${line} 行目の${head}が区画の外にあります`);
		room.solids ??= [];
		room.solids.push(solid);
	}
	const outer: Pt[] = frame ?? [
		[0, 0],
		[0, h / U],
		[w / U, h / U],
		[w / U, 0],
	];
	const frames: Pt[][] = [[...outer, outer[0]]];
	for (const d of doors)
		if (!cutDoor(frames, d.p, d.q) && !cutDoor(walls, d.p, d.q))
			return fail(`${d.line} 行目の扉が壁の上にありません`);
	rooms[0].site = {
		w: w / U,
		h: h / U,
		frame: linePath(frames),
		walls: linePath(walls),
	};
	return { ok: true, rooms };
}

export function parsePlan(text: string): Parsed {
	const fail = (error: string) => ({ ok: false as const, error });
	if (text.length > PLAN.textMax)
		return fail(`間取りが長すぎます（${PLAN.textMax} 文字まで）`);
	const real = REAL.exec(
		text
			.split("\n")
			.find((l) => l.trim() && !l.trim().startsWith("#"))
			?.trim() ?? "",
	);
	if (real) return parseReal(text.split("\n"), +real[1], +real[2]);
	const names = new Map<string, string>();
	const grid: { cells: string[]; line: number }[] = [];
	text.split("\n").forEach((raw, i) => {
		const line = raw.trim();
		if (!line) return;
		const legend = /^(\S+)\s*=\s*(.+)$/.exec(line);
		if (legend) names.set(legend[1], legend[2].trim());
		else grid.push({ cells: line.split(/[\s　]+/), line: i + 1 });
	});
	if (!grid.length) return { ok: true, rooms: [] };
	const cols = grid[0].cells.length;
	if (cols > PLAN.cols || grid.length > PLAN.rows)
		return fail(`間取りは横 ${PLAN.cols} 升、縦 ${PLAN.rows} 升までです`);
	const uneven = grid.find((r) => r.cells.length !== cols);
	if (uneven)
		return fail(
			`${uneven.line} 行目の升の数が違います（${cols} 個のはずが ${uneven.cells.length} 個）`,
		);

	// 区画ごとに、升を囲む範囲と升の数を集める
	const found = new Map<string, Room & { all: Cell[] }>();
	grid.forEach((row, y) => {
		row.cells.forEach((cell, x) => {
			if (cell === ".") return;
			// 後ろの ○・□ は椅子・机。その 1 字だけの升は、区画の名前として読む
			const mark = cell.length > 1 ? MARKS[cell.slice(-1)] : undefined;
			const key = mark ? cell.slice(0, -1) : cell;
			const name = names.get(key) ?? key;
			let r = found.get(name);
			if (!r) {
				r = { name, x, y, w: 1, h: 1, all: [] };
				found.set(name, r);
			}
			if (mark) {
				r.items ??= [];
				r.items.push({ kind: mark, x, y });
			}
			r.all.push([x, y]);
			const right = Math.max(r.x + r.w, x + 1);
			const bottom = Math.max(r.y + r.h, y + 1);
			r.x = Math.min(r.x, x);
			r.y = Math.min(r.y, y);
			r.w = right - r.x;
			r.h = bottom - r.y;
		});
	});
	if (found.size > PLAN.max)
		return fail(`間取りの区画は ${PLAN.max} 個までです`);
	const rooms: Room[] = [];
	for (const { all, ...r } of found.values()) {
		if (r.name.length > PLAN.nameMax)
			return fail(`区画の名前が長すぎます（${PLAN.nameMax} 文字まで）`);
		// 最初の升から縦横にたどって、ぜんぶの升に届かなければ、離れた所に同じ名前がある
		const left = new Set(all.map(([x, y]) => keyOf(x, y)));
		const queue: Cell[] = [all[0]];
		left.delete(keyOf(...all[0]));
		for (const [x, y] of queue)
			for (const [nx, ny] of [
				[x + 1, y],
				[x - 1, y],
				[x, y + 1],
				[x, y - 1],
			] as Cell[])
				if (left.delete(keyOf(nx, ny))) queue.push([nx, ny]);
		if (left.size)
			return fail(
				`「${r.name}」が離れた所にもあります。同じ名前の升は、縦か横につなげてください`,
			);
		// 囲む範囲が升で埋まっていれば四角。そうでなければ升の並びを持つ
		rooms.push(all.length === r.w * r.h ? r : { ...r, cells: all });
	}
	return { ok: true, rooms };
}

// 保存してある記法から区画を出す。無い・読めない（上限を変えた後の古い値など）なら空
export function planRooms(text: string | null): Room[] {
	const r = parsePlan(text ?? "");
	return r.ok ? r.rooms : [];
}

// 席の数（図に置いた椅子と、長椅子の席の数）
export const planSeats = (rooms: Room[]): number =>
	rooms.reduce(
		(n, r) =>
			n +
			(r.items?.filter((i) => i.kind === "seat" || i.kind === "bench").length ??
				0) +
			(r.solids?.reduce(
				(m, s) => m + (s.kind === "seat" ? 1 : (s.seats ?? 0)),
				0,
			) ?? 0),
		0,
	);

// 区画ぜんぶを囲む範囲。図はここだけを描く
export function planBox(rooms: Room[]): {
	x: number;
	y: number;
	w: number;
	h: number;
} {
	const site = rooms[0].site;
	if (site) return { x: 0, y: 0, w: site.w, h: site.h };
	const x = Math.min(...rooms.map((r) => r.x));
	const y = Math.min(...rooms.map((r) => r.y));
	return {
		x,
		y,
		w: Math.max(...rooms.map((r) => r.x + r.w)) - x,
		h: Math.max(...rooms.map((r) => r.y + r.h)) - y,
	};
}

// 区画の升。四角の区画は、囲む範囲をそのまま升にする
export function roomCells(r: Room): Cell[] {
	if (r.cells) return r.cells;
	const out: Cell[] = [];
	for (let y = r.y; y < r.y + r.h; y++)
		for (let x = r.x; x < r.x + r.w; x++) out.push([x, y]);
	return out;
}

// 升のかたまりの外まわり（SVG の path）。升のある所と無い所の境目を、升の辺ごとに引く
export function cellsOutline(cells: Cell[]): string {
	const filled = new Set(cells.map(([x, y]) => keyOf(x, y)));
	const out: string[] = [];
	for (const [x, y] of cells) {
		if (!filled.has(keyOf(x, y - 1))) out.push(`M${x} ${y}H${x + 1}`);
		if (!filled.has(keyOf(x, y + 1))) out.push(`M${x} ${y + 1}H${x + 1}`);
		if (!filled.has(keyOf(x - 1, y))) out.push(`M${x} ${y}V${y + 1}`);
		if (!filled.has(keyOf(x + 1, y))) out.push(`M${x + 1} ${y}V${y + 1}`);
	}
	return out.join("");
}

// ハコの外まわりの壁。ロゴの ◱ と同じく、外枠は仕切りより太く描くために分けて持つ
export const planOutline = (rooms: Room[]): string =>
	cellsOutline(rooms.flatMap(roomCells));

// 名前が四角に収まる字の大きさ（升の数）
export function labelSize(name: string, box: { w: number; h: number }): number {
	return Math.max(
		0.2,
		Math.min(0.5, box.h * 0.45, (box.w * 0.8) / Math.max(1, [...name].length)),
	);
}

// 升のかたまりの中に収まる四角のうち、score がいちばん高いもの（同点なら広いもの）
function bestBox(cells: Cell[], score: (b: Box) => number): Box {
	// 升ごとに、そこから右へ続く升の数を先に数えておく（右の升から順に）
	const key = (x: number, y: number) => x * 4096 + y;
	const run = new Map<number, number>();
	for (const [x, y] of cells) run.set(key(x, y), 0);
	for (const [x, y] of [...cells].sort((p, q) => q[0] - p[0]))
		run.set(key(x, y), 1 + (run.get(key(x + 1, y)) ?? 0));
	let best: Box = { x: cells[0][0], y: cells[0][1], w: 1, h: 1 };
	let bestScore = Number.NEGATIVE_INFINITY;
	for (const [x, y] of cells) {
		let w = Number.POSITIVE_INFINITY;
		for (let h = 1; run.has(key(x, y + h - 1)); h++) {
			w = Math.min(w, run.get(key(x, y + h - 1)) ?? 0);
			const box = { x, y, w, h };
			const s = score(box);
			if (s > bestScore || (s === bestScore && w * h > best.w * best.h)) {
				best = box;
				bestScore = s;
			}
		}
	}
	return best;
}

// 実寸の区画を粗い升（長い辺が 32 升まで）に分け、区画の中に収まる升と、そのうち家具の掛からない升を返す。
// 斜めの辺や台でも字がはみ出さないよう、升の四隅と真ん中、それに升の中へ入り込む角を見る
function polyCells(r: Room & { poly: Pt[] }) {
	const g = Math.max(1, Math.ceil(Math.max(r.w, r.h) / 32));
	const inside: Cell[] = [];
	const free: Cell[] = [];
	const boxes = (r.solids ?? []).map((s) => {
		const pad = s.kind === "seat" ? SEAT_R : 0;
		const xs = s.pts.map((p) => p[0]);
		const ys = s.pts.map((p) => p[1]);
		return {
			s,
			x1: Math.min(...xs) - pad,
			x2: Math.max(...xs) + pad,
			y1: Math.min(...ys) - pad,
			y2: Math.max(...ys) + pad,
		};
	});
	for (let j = 0; j * g < r.h; j++)
		for (let i = 0; i * g < r.w; i++) {
			const x1 = r.x + i * g;
			const y1 = r.y + j * g;
			const x2 = x1 + g;
			const y2 = y1 + g;
			const e = g * 0.02;
			const probes: Pt[] = [
				[x1 + e, y1 + e],
				[x2 - e, y1 + e],
				[x1 + e, y2 - e],
				[x2 - e, y2 - e],
				[x1 + g / 2, y1 + g / 2],
			];
			const within = ([x, y]: Pt) => x > x1 && x < x2 && y > y1 && y < y2;
			if (!probes.every((p) => inPoly(p, r.poly)) || r.poly.some(within))
				continue;
			inside.push([i, j]);
			const hit = boxes.some(
				(b) =>
					b.x1 < x2 &&
					b.x2 > x1 &&
					b.y1 < y2 &&
					b.y2 > y1 &&
					(b.s.kind === "seat" ||
						b.s.pts.some(within) ||
						probes.some((p) => inPoly(p, b.s.pts))),
			);
			if (!hit) free.push([i, j]);
		}
	const scale = (b: Box): Box => ({
		x: r.x + b.x * g,
		y: r.y + b.y * g,
		w: b.w * g,
		h: b.h * g,
	});
	return { inside, free, scale };
}

const hasPoly = (r: Room): r is Room & { poly: Pt[] } => !!r.poly;

// 区画の名前を置く四角。家具の無い升のうち、いちばん大きく書ける所。空いた升が無ければ区画の中のどこか
export function labelBox(r: Room): Box {
	if (hasPoly(r)) {
		const { inside, free, scale } = polyCells(r);
		const cells = free.length ? free : inside;
		return cells.length
			? scale(bestBox(cells, (b) => labelSize(r.name, scale(b))))
			: r;
	}
	const cells = roomCells(r);
	const taken = new Set(r.items?.map((i) => keyOf(i.x, i.y)));
	const free = cells.filter(([x, y]) => !taken.has(keyOf(x, y)));
	return bestBox(free.length ? free : cells, (b) => labelSize(r.name, b));
}

// 区画の中に収まる、いちばん広い四角（ガムテープを貼る所）
export function innerBox(r: Room): Box {
	if (hasPoly(r)) {
		const { inside, scale } = polyCells(r);
		return inside.length ? scale(bestBox(inside, (b) => b.w * b.h)) : r;
	}
	return r.cells ? bestBox(r.cells, (b) => b.w * b.h) : r;
}

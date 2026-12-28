// 力学の配置（相関図）。misspace（cytoscape の cose）と同じ 3 つの力で、物を平面に落ち着かせる:
//   斥力  どの 2 つも押し合う（大きい物ほど強く）。団どうしが離れる
//   ばね  つないだ 2 つを、決めた長さへ引き寄せる。団の中がまとまる
//   重力  どれも真ん中へ引く。つながりの無い物が飛んで行かない
// 乱数は使わない（サーバーとブラウザで同じ配置にする）。掴んでいる物（held）は動かさず、ほかがそれに付いてくる

export type Body = {
	id: string;
	// 半径（重ならない距離と、押す強さ）
	r: number;
	x: number;
	y: number;
	vx: number;
	vy: number;
	held?: boolean;
	// 壁から離しておく距離（下にぶら下げる名前の幅の半分）。無ければ r
	half?: number;
	// 縄張りの半径。つながっていない物を、この内側に入れない（団どうしが混ざらない）。
	// 縄張りどうしも重ねないが、同じ物を分け合う団は重なってよい
	turf?: number;
};
// loose は、ゆるいつながり（引き寄せるだけ）。縄張りの中には入れず、同じ物を分け合う仲にも数えない
export type Spring = { a: string; b: string; length: number; loose?: boolean };

const REPULSION = 3000;
const SPRING = 0.12;
const GRAVITY = 0.03;
const DRAG = 0.55;

// はじめの置き方: ひまわりの種の並び（黄金角の渦）。乱数なしで、偏りなく散らす。
// near を書いた物は、その相手（先に並べた物）のそばに置く（縄張りがあると、離れた所から始めた物は相手の所まで辿り着けない）。
// column は、near の無い物を縦 1 列に、縄張りが重ならない間隔で積む（狭い画面用。壁のあいだで渦から始めると、団が絡んだまま固まる）
export function seed(
	items: (Pick<Body, "id" | "r" | "half" | "turf"> & {
		near?: string;
		// near からの距離（ばねの長さ。落ち着く輪の上から始めれば、弾き出されない）
		far?: number;
	})[],
	column = false,
): Body[] {
	const spots = new Map<string, { x: number; y: number }>();
	const room = (item: (typeof items)[number]) => item.turf ?? item.r;
	const tall = items.reduce((sum, it) => sum + (it.near ? 0 : room(it) * 2), 0);
	let top = -tall / 2;
	return items.map(({ near, far: ring, ...item }, i) => {
		const turn = i * 2.399963;
		const home = near ? spots.get(near) : undefined;
		const far = home ? (ring ?? 70) : 60 * Math.sqrt(i + 0.5);
		const spot = {
			x: (home?.x ?? 0) + far * Math.cos(turn),
			y: (home?.y ?? 0) + far * Math.sin(turn),
		};
		if (column && !near) {
			spot.x = 0;
			spot.y = top + room(item);
			top += room(item) * 2;
		}
		spots.set(item.id, spot);
		return { ...item, ...spot, vx: 0, vy: 0 };
	});
}

// 1 こま進める。heat（1 → 0）は力の効き。冷めるにつれて動きが小さくなり、止まる。
// squeeze は横向きの重力の倍率。1 より大きいと横に絞られ、縦に長く並ぶ（狭い画面用）。
// wall は左右の壁（真ん中からの距離）。立てると、どれも壁の内側に収める（狭い画面で、図を画面の幅に入れる）
export function step(
	bodies: Body[],
	springs: Spring[],
	heat: number,
	squeeze = 1,
	wall?: number,
): void {
	const at = new Map(bodies.map((b) => [b.id, b]));
	const kin = new Map<string, Set<string>>();
	for (const s of springs) {
		if (s.loose) continue;
		kin.set(s.a, (kin.get(s.a) ?? new Set()).add(s.b));
		kin.set(s.b, (kin.get(s.b) ?? new Set()).add(s.a));
	}
	// 2 つが空けておく距離。ふだんは半径の和。縄張りを持つ物は、つながっていない相手を縄張りの外へ出す
	const apart = (a: Body, b: Body) => {
		const mine = kin.get(a.id);
		if (!(a.turf || b.turf) || mine?.has(b.id)) return a.r + b.r;
		if (a.turf && b.turf) {
			const theirs = kin.get(b.id);
			const shared = mine && theirs && [...mine].some((id) => theirs.has(id));
			return shared ? a.r + b.r : a.turf + b.turf;
		}
		return (a.turf ?? a.r) + (b.turf ?? b.r);
	};
	const fence = () => {
		if (wall === undefined) return;
		for (const b of bodies) {
			if (b.held) continue;
			const lim = Math.max(wall - (b.half ?? b.r), 0);
			b.x = Math.min(Math.max(b.x, -lim), lim);
		}
	};
	for (const [i, a] of bodies.entries()) {
		a.vx -= a.x * GRAVITY * squeeze * heat;
		a.vy -= a.y * GRAVITY * heat;
		for (const b of bodies.slice(i + 1)) {
			const dx = b.x - a.x || 0.01;
			const dy = b.y - a.y || 0.01;
			const d2 = Math.max(dx * dx + dy * dy, 100);
			const push = (REPULSION * (a.r + b.r) * heat) / d2 / Math.sqrt(d2);
			a.vx -= dx * push;
			a.vy -= dy * push;
			b.vx += dx * push;
			b.vy += dy * push;
		}
	}
	for (const s of springs) {
		const a = at.get(s.a);
		const b = at.get(s.b);
		if (!a || !b) continue;
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const d = Math.hypot(dx, dy) || 0.01;
		const pull = ((d - s.length) / d) * SPRING * heat;
		a.vx += dx * pull;
		a.vy += dy * pull;
		b.vx -= dx * pull;
		b.vy -= dy * pull;
	}
	for (const b of bodies) {
		if (b.held) {
			b.vx = 0;
			b.vy = 0;
			continue;
		}
		b.vx *= DRAG;
		b.vy *= DRAG;
		b.x += b.vx;
		b.y += b.vy;
	}
	fence();
	// 重なりは、力ではなく位置で解く（冷めても重ならない）
	for (let pass = 0; pass < 3; pass++) {
		for (const [i, a] of bodies.entries())
			for (const b of bodies.slice(i + 1)) {
				const dx = b.x - a.x || 0.01;
				const dy = b.y - a.y || 0.01;
				const d = Math.hypot(dx, dy);
				const over = apart(a, b) - d;
				if (over <= 0) continue;
				// 掴んでいる物は動かさず、相手だけを押し出す
				const share = a.held ? 0 : b.held ? 1 : 0.5;
				if (!a.held) {
					a.x -= (dx / d) * over * share;
					a.y -= (dy / d) * over * share;
				}
				if (!b.held) {
					b.x += (dx / d) * over * (1 - share);
					b.y += (dy / d) * over * (1 - share);
				}
			}
		// 壁に戻したぶんの重なりは、次の回で縦に逃がす
		fence();
	}
}

// 落ち着くまで進める（はじめの配置。サーバーでも同じ結果になる）
export function settle(
	bodies: Body[],
	springs: Spring[],
	squeeze = 1,
	wall?: number,
): void {
	const steps = 400;
	for (let i = 0; i < steps; i++)
		step(bodies, springs, 1 - i / steps, squeeze, wall);
	// 冷めきったあと、重なりだけをもう一度解く
	for (let i = 0; i < 20; i++) step(bodies, springs, 0, squeeze, wall);
}

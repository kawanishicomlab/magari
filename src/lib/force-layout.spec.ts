import { describe, expect, it } from "vitest";
import { type Body, type Spring, seed, settle } from "./force-layout";

const dist = (a: Body, b: Body) => Math.hypot(a.x - b.x, a.y - b.y);
// 2 つの団（hub と、それにつながる 3 つずつ）と、どこにもつながらない 1 つ
const world = () => {
	const bodies = seed([
		{ id: "a", r: 40 },
		{ id: "a1", r: 25 },
		{ id: "a2", r: 25 },
		{ id: "a3", r: 25 },
		{ id: "b", r: 40 },
		{ id: "b1", r: 25 },
		{ id: "b2", r: 25 },
		{ id: "b3", r: 25 },
		{ id: "lone", r: 40 },
	]);
	const springs: Spring[] = ["a1", "a2", "a3"]
		.map((id) => ({ a: "a", b: id, length: 90 }))
		.concat(["b1", "b2", "b3"].map((id) => ({ a: "b", b: id, length: 90 })));
	return { bodies, springs };
};
const by = (bodies: Body[], id: string) =>
	bodies.find((b) => b.id === id) as Body;

describe("seed", () => {
	it("near を書いた物は、相手から far だけ離れた所に置く", () => {
		const bodies = seed([
			{ id: "a", r: 40 },
			{ id: "b", r: 40 },
			{ id: "b1", r: 25, near: "b", far: 90 },
		]);
		expect(dist(by(bodies, "b"), by(bodies, "b1"))).toBeCloseTo(90);
	});
	it("column は、near の無い物を縦 1 列に、縄張りが重ならない間隔で積む", () => {
		const bodies = seed(
			[
				{ id: "a", r: 40, turf: 120 },
				{ id: "b", r: 40, turf: 100 },
				{ id: "lone", r: 40 },
			],
			true,
		);
		expect(bodies.map((b) => b.x)).toEqual([0, 0, 0]);
		const [a, b, lone] = bodies;
		expect(b.y - a.y).toBe(220);
		expect(lone.y - b.y).toBe(140);
	});
});

describe("settle", () => {
	it("縄張りの内側には、つながっていない物を入れない（団どうしが混ざらない）", () => {
		const { bodies, springs } = world();
		const a = by(bodies, "a");
		const b = by(bodies, "b");
		a.turf = 200;
		b.turf = 200;
		settle(bodies, springs);
		expect(dist(a, b)).toBeGreaterThanOrEqual(400 - 0.5);
		for (const [hub, others] of [
			[a, ["b1", "b2", "b3", "lone"]],
			[b, ["a1", "a2", "a3", "lone"]],
		] as const)
			for (const id of others)
				expect(dist(hub, by(bodies, id))).toBeGreaterThanOrEqual(
					200 + by(bodies, id).r - 0.5,
				);
		// つながっている相手は、縄張りの中にいてよい
		for (const id of ["a1", "a2", "a3"])
			expect(dist(a, by(bodies, id))).toBeLessThan(160);
	});
	it("同じ物を分け合う団は、縄張りが重なってよい", () => {
		const { bodies, springs } = world();
		by(bodies, "a").turf = 200;
		by(bodies, "b").turf = 200;
		springs.push({ a: "b", b: "a1", length: 90 });
		settle(bodies, springs);
		expect(dist(by(bodies, "a"), by(bodies, "b"))).toBeLessThan(400);
	});
	it("ゆるいばね（loose）は、相手を縄張りの縁まで引き寄せるが、中には入れない", () => {
		const far = () => {
			const { bodies, springs } = world();
			by(bodies, "a").turf = 200;
			by(bodies, "b").turf = 200;
			return { bodies, springs };
		};
		const free = far();
		settle(free.bodies, free.springs);
		const tied = far();
		tied.springs.push({ a: "a", b: "lone", length: 240, loose: true });
		settle(tied.bodies, tied.springs);
		const gap = (w: { bodies: Body[] }) =>
			dist(by(w.bodies, "a"), by(w.bodies, "lone"));
		expect(gap(tied)).toBeGreaterThanOrEqual(240 - 0.5);
		expect(gap(tied)).toBeLessThan(gap(free));
		expect(gap(tied)).toBeLessThan(300);
	});
	it("ゆるいばねで同じ相手につながる団は、縄張りを重ねない", () => {
		const { bodies, springs } = world();
		by(bodies, "a").turf = 200;
		by(bodies, "b").turf = 200;
		springs.push(
			{ a: "a", b: "lone", length: 240, loose: true },
			{ a: "b", b: "lone", length: 240, loose: true },
		);
		settle(bodies, springs);
		expect(dist(by(bodies, "a"), by(bodies, "b"))).toBeGreaterThanOrEqual(
			400 - 0.5,
		);
	});
	it("落ち着いたあと、どの 2 つも重ならない", () => {
		const { bodies, springs } = world();
		settle(bodies, springs);
		for (const [i, a] of bodies.entries())
			for (const b of bodies.slice(i + 1))
				expect(dist(a, b)).toBeGreaterThanOrEqual(a.r + b.r - 0.5);
	});
	it("ばねでつないだ相手は、よその団の相手より近くに集まる", () => {
		const { bodies, springs } = world();
		settle(bodies, springs);
		const a = by(bodies, "a");
		for (const id of ["a1", "a2", "a3"]) {
			expect(dist(a, by(bodies, id))).toBeLessThan(160);
			for (const other of ["b1", "b2", "b3"])
				expect(dist(a, by(bodies, id))).toBeLessThan(
					dist(a, by(bodies, other)),
				);
		}
	});
	it("重力で、つながりの無いものも真ん中から離れすぎない", () => {
		const { bodies, springs } = world();
		settle(bodies, springs);
		for (const b of bodies) expect(Math.hypot(b.x, b.y)).toBeLessThan(500);
		const cx = bodies.reduce((s, b) => s + b.x, 0) / bodies.length;
		const cy = bodies.reduce((s, b) => s + b.y, 0) / bodies.length;
		expect(Math.hypot(cx, cy)).toBeLessThan(60);
	});
	it("同じ入力なら、いつも同じ配置になる（サーバーとブラウザで揃う）", () => {
		const one = world();
		const two = world();
		settle(one.bodies, one.springs);
		settle(two.bodies, two.springs);
		expect(one.bodies.map((b) => [b.x, b.y])).toEqual(
			two.bodies.map((b) => [b.x, b.y]),
		);
	});
	it("掴んでいるものは動かさない", () => {
		const { bodies, springs } = world();
		const a = by(bodies, "a");
		Object.assign(a, { x: 123, y: -45, held: true });
		settle(bodies, springs);
		expect([a.x, a.y]).toEqual([123, -45]);
	});
	it("横を絞ると、縦に長く並ぶ（狭い画面用）", () => {
		const span = (bodies: Body[], k: "x" | "y") =>
			Math.max(...bodies.map((b) => b[k])) -
			Math.min(...bodies.map((b) => b[k]));
		const wide = world();
		settle(wide.bodies, wide.springs);
		const tall = world();
		settle(tall.bodies, tall.springs, 8);
		expect(span(tall.bodies, "x")).toBeLessThan(span(wide.bodies, "x"));
		expect(span(tall.bodies, "y")).toBeGreaterThan(span(tall.bodies, "x"));
	});
	it("壁を立てると、どれも壁の内側に収まり、重ならない（狭い画面で横にはみ出さない）", () => {
		const { bodies, springs } = world();
		by(bodies, "a").half = 60;
		settle(bodies, springs, 8, 80);
		for (const b of bodies)
			expect(Math.abs(b.x)).toBeLessThanOrEqual(80 - (b.half ?? b.r) + 0.01);
		for (const [i, a] of bodies.entries())
			for (const b of bodies.slice(i + 1))
				expect(dist(a, b)).toBeGreaterThanOrEqual(a.r + b.r - 0.5);
	});
});

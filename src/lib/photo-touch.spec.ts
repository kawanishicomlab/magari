import { describe, expect, it } from "vitest";
import { clampPan, pinch, pulledShut } from "./photo-touch.ts";

const rest = { scale: 1, x: 0, y: 0 };
const center = { x: 200, y: 400 };

describe("pinch", () => {
	it("指を 2 倍に開くと 2 倍になり、指のあいだの点は動かない", () => {
		const mid = { x: 300, y: 500 };
		const to = pinch(rest, center, { mid, dist: 100 }, { mid, dist: 200 });
		expect(to.scale).toBe(2);
		// 画像の中の同じ点（中心から +100, +100）が、指のあいだに残る
		expect(center.x + to.x + to.scale * 100).toBe(mid.x);
		expect(center.y + to.y + to.scale * 100).toBe(mid.y);
	});
	it("開いたまま指を動かすと、画像もついてくる", () => {
		const to = pinch(
			rest,
			center,
			{ mid: center, dist: 100 },
			{ mid: { x: 230, y: 380 }, dist: 100 },
		);
		expect(to).toEqual({ scale: 1, x: 30, y: -20 });
	});
	it("4 倍より大きくも、元より小さくもならない", () => {
		const from = { mid: center, dist: 100 };
		expect(pinch(rest, center, from, { mid: center, dist: 900 }).scale).toBe(4);
		expect(pinch(rest, center, from, { mid: center, dist: 20 }).scale).toBe(1);
	});
});

describe("clampPan", () => {
	const size = { w: 300, h: 400 };
	const view = { w: 390, h: 800 };
	it("拡大してはみ出したぶんだけ動かせる", () => {
		// 幅 300 を 2 倍で 600。画面 390 からのはみ出しは片側 105
		expect(clampPan({ scale: 2, x: 500, y: 0 }, size, view).x).toBe(105);
		expect(clampPan({ scale: 2, x: -500, y: 0 }, size, view).x).toBe(-105);
	});
	it("画面に収まっている向きには動かさない", () => {
		expect(clampPan({ scale: 2, x: 0, y: 300 }, size, view).y).toBe(0);
	});
});

describe("pulledShut", () => {
	it("下へ大きく引いたら閉じる", () => {
		expect(pulledShut(140, 500)).toBe(true);
	});
	it("少し引いただけなら閉じない", () => {
		expect(pulledShut(40, 500)).toBe(false);
	});
	it("短くても、下へはじけば閉じる", () => {
		expect(pulledShut(50, 60)).toBe(true);
	});
	it("上へは閉じない", () => {
		expect(pulledShut(-200, 100)).toBe(false);
	});
});

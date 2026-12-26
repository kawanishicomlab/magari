import { describe, expect, it } from "vitest";
import { glideMs, swipeStep, track, velocity } from "./swipe-tabs.ts";

const both = { prev: true, next: true };

describe("swipeStep", () => {
	it("幅の 3 割を超えて左へ送れば次のタブ、右へ送れば前のタブ", () => {
		expect(swipeStep(-130, 600, 390, both)).toBe(1);
		expect(swipeStep(130, 600, 390, both)).toBe(-1);
	});
	it("少し動かしただけなら替えない", () => {
		expect(swipeStep(-60, 600, 390, both)).toBe(0);
	});
	it("短くても、はじけば替える", () => {
		expect(swipeStep(-60, 90, 390, both)).toBe(1);
		expect(swipeStep(-20, 20, 390, both)).toBe(0);
	});
	it("その先にタブが無ければ替えない", () => {
		expect(swipeStep(-200, 300, 390, { prev: true, next: false })).toBe(0);
		expect(swipeStep(200, 300, 390, { prev: false, next: true })).toBe(0);
	});
});

describe("glideMs", () => {
	it("速くはじくほど、残りを短い時間で滑りきる", () => {
		expect(glideMs(270, 2)).toBeLessThan(glideMs(270, 1));
	});
	it("ゆっくり離しても待たせず、近くても一瞬では終わらせない", () => {
		expect(glideMs(270, 0.05)).toBe(280);
		expect(glideMs(10, 3)).toBe(120);
	});
});

describe("velocity", () => {
	it("離す直前の速さを出す（前半の動きは数えない）", () => {
		const trail: { x: number; y: number; t: number }[] = [];
		// ゆっくり 300ms、そのあと 60ms で 120px はじく
		track(trail, { x: 0, y: 0, t: 0 });
		track(trail, { x: 10, y: 0, t: 300 });
		track(trail, { x: 70, y: 0, t: 330 });
		track(trail, { x: 130, y: 0, t: 360 });
		expect(velocity(trail).x).toBe(2);
	});
	it("動かしていなければ 0", () => {
		expect(velocity([])).toEqual({ x: 0, y: 0 });
		expect(velocity([{ x: 5, y: 5, t: 10 }])).toEqual({ x: 0, y: 0 });
	});
});

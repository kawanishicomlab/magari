import { describe, expect, it } from "vitest";
import { swipeStep } from "./swipe-tabs.ts";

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

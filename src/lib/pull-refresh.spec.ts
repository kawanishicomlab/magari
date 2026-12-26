import { describe, expect, it } from "vitest";
import { awayLong, PULL_READY, pullBy } from "./pull-refresh.ts";

describe("pullBy", () => {
	it("引き始めは、指の半分ほどの速さで印が降りる", () => {
		expect(pullBy(20)).toBeGreaterThan(8);
		expect(pullBy(20)).toBeLessThan(12);
	});
	it("上に戻したら降りない", () => {
		expect(pullBy(-20)).toBe(0);
	});
	it("引くほど重くなり、急には止まらない（どこまで引いても、少しずつは降りる）", () => {
		const step = (from: number) => pullBy(from + 40) - pullBy(from);
		expect(step(0)).toBeGreaterThan(step(100));
		expect(step(100)).toBeGreaterThan(step(300));
		expect(step(300)).toBeGreaterThan(0);
	});
	it("親指で届く長さを引けば、読み直す深さに届く", () => {
		expect(pullBy(100)).toBeLessThan(PULL_READY);
		expect(pullBy(160)).toBeGreaterThan(PULL_READY);
	});
});

describe("awayLong", () => {
	const left = Date.parse("2026-12-26T12:00:00Z");
	it("5 分より長く離れていたら、戻ったときに読み直す", () => {
		expect(awayLong(left, left + 6 * 60_000)).toBe(true);
	});
	it("すぐ戻ったら読み直さない", () => {
		expect(awayLong(left, left + 60_000)).toBe(false);
	});
	it("離れた覚えが無ければ読み直さない", () => {
		expect(awayLong(null, left)).toBe(false);
	});
});

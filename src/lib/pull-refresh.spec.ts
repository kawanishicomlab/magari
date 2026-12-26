import { describe, expect, it } from "vitest";
import { awayLong, PULL_READY, pullBy } from "./pull-refresh.ts";

describe("pullBy", () => {
	it("下に引いたぶんの半分だけ、印が降りる", () => {
		expect(pullBy(60)).toBe(30);
	});
	it("上に戻したら降りない", () => {
		expect(pullBy(-20)).toBe(0);
	});
	it("どれだけ引いても、決めた深さで止まる", () => {
		expect(pullBy(2000)).toBe(pullBy(4000));
		expect(pullBy(2000)).toBeGreaterThan(PULL_READY);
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

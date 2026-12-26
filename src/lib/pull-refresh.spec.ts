import { describe, expect, it } from "vitest";
import { PULL_READY, pullBy } from "./pull-refresh.ts";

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

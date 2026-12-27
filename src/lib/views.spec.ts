import { describe, expect, it } from "vitest";
import { sumViews, viewTarget } from "./views";

describe("viewTarget", () => {
	it("数えるのは、ページと会のページそのものだけ", () => {
		expect(viewTarget("/@curry_shop")).toEqual({
			kind: "actor",
			key: "curry_shop",
		});
		expect(viewTarget("/e/abc123")).toEqual({ kind: "event", key: "abc123" });
		// ページのタブ（フライヤー・カレンダー・間取り）は、同じページ
		for (const tab of ["wall", "calendar", "plan"])
			expect(viewTarget(`/@curry_shop/${tab}`)).toEqual({
				kind: "actor",
				key: "curry_shop",
			});
		expect(viewTarget("/@curry_shop/edit")).toBeNull();
		expect(viewTarget("/@curry_shop/embed")).toBeNull();
		expect(viewTarget("/e/abc123/edit")).toBeNull();
		expect(viewTarget("/events")).toBeNull();
	});
});

describe("sumViews", () => {
	it("この 7 日と 30 日（今日を含む、JST の日付）で足す", () => {
		// 2026-12-13 21:00 JST
		const now = new Date("2026-12-13T12:00:00.000Z");
		expect(
			sumViews(
				[
					{ day: "2026-12-13", count: 3 },
					{ day: "2026-12-07", count: 5 },
					{ day: "2026-12-06", count: 7 },
					{ day: "2026-11-14", count: 11 },
					{ day: "2026-11-13", count: 100 },
				],
				now,
			),
		).toEqual({ week: 8, month: 26 });
	});
});

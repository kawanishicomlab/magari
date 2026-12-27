import { describe, expect, it } from "vitest";
import { tagHref } from "./tags";

describe("tagHref", () => {
	it("タグを選ぶと、その一覧を ?group= で絞る", () => {
		expect(tagHref("/events", "misskey_bar")).toBe("/events?group=misskey_bar");
		expect(tagHref("/events/calendar/2026-12", "eden")).toBe(
			"/events/calendar/2026-12?group=eden",
		);
	});

	it("タグが無ければ、絞らない一覧", () => {
		expect(tagHref("/spaces", null)).toBe("/spaces");
	});

	it("選んでいるタグをもう一度押すと外れる", () => {
		expect(tagHref("/events", "eden", "eden")).toBe("/events");
		expect(tagHref("/events", "abeer", "eden")).toBe("/events?group=abeer");
	});
});

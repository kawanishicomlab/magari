import { describe, expect, it } from "vitest";
import { imageOk, overspent, postUrl, retractPlan } from "./digest-send";

describe("overspent", () => {
	it("減り方が、投稿の本数ぶん + 余裕の中なら false", () => {
		// 6 本で $0.09
		expect(overspent(40, 39.91, 6)).toBe(false);
		expect(overspent(40, 39.45, 6)).toBe(false);
	});

	it("見込みより大きく減っていたら true（画像が高くついている）", () => {
		// 6 本が $0.20 ずつなら $1.2
		expect(overspent(40, 38.8, 6)).toBe(true);
	});

	it("告知を探して読んだポストのぶんは、見込みに入れる", () => {
		// 6 本で $0.09、読んだ 200 件で $1
		expect(overspent(40, 38.8, 6, 200)).toBe(false);
		expect(overspent(40, 37.5, 6, 200)).toBe(true);
	});

	it("前の控えが無いとき、残高が増えたときは判定しない", () => {
		expect(overspent(null, 10, 6)).toBe(false);
		expect(overspent(10, 35, 6)).toBe(false);
	});
});

describe("imageOk", () => {
	it("2MB までの jpeg / png / webp だけ", () => {
		expect(imageOk({ size: 500_000, type: "image/jpeg" })).toBe(true);
		expect(imageOk({ size: 2_000_001, type: "image/jpeg" })).toBe(false);
		expect(imageOk({ size: 100, type: "image/gif" })).toBe(false);
		expect(imageOk({ size: 100, type: undefined })).toBe(false);
	});
});

describe("retractPlan", () => {
	const post = (seq: number, state: string, eventIds: string[], day = "d1") =>
		({
			day,
			seq,
			state,
			eventIds,
			postId: state === "sent" ? `p${seq}` : null,
		}) as Parameters<typeof retractPlan>[0][number];

	it("消えた会を載せた投稿だけを選び、状態ごとに分ける", () => {
		const plan = retractPlan(
			[
				post(0, "sent", ["a", "b"]),
				post(1, "sent", ["c"]),
				post(2, "planned", ["a"]),
				post(3, "sending", ["b"]),
				post(4, "deleted", ["a"]),
				post(5, "failed", ["a"]),
			],
			["a", "b"],
		);
		expect(plan.cancel.map((p) => p.seq)).toEqual([2]);
		expect(plan.remove.map((p) => p.seq)).toEqual([0]);
		expect(plan.unsure.map((p) => p.seq)).toEqual([3]);
	});

	it("消すのは、新しい日から 5 本まで。残りは運営に知らせる", () => {
		const posts = Array.from({ length: 7 }, (_, i) =>
			post(0, "sent", ["a"], `2026-12-1${i}`),
		);
		const plan = retractPlan(posts, ["a"]);
		expect(plan.remove.map((p) => p.day)).toEqual([
			"2026-12-16",
			"2026-12-15",
			"2026-12-14",
			"2026-12-13",
			"2026-12-12",
		]);
		expect(plan.unsure.map((p) => p.day)).toEqual(["2026-12-11", "2026-12-10"]);
	});
});

describe("postUrl", () => {
	it("出した投稿を開ける URL（運営への知らせに付ける）", () => {
		expect(postUrl("x", null, "123")).toBe(
			"https://x.com/magari_cc/status/123",
		);
		expect(postUrl("misskey", "yami.ski", "abc")).toBe(
			"https://yami.ski/notes/abc",
		);
	});
});

import { describe, expect, it } from "vitest";
import { cronPaths } from "./cron";

describe("cronPaths", () => {
	it("毎時の回は、繰り返しの間と取り込み", () => {
		expect(cronPaths("15 * * * *", true)).toEqual([
			"/api/admin/series",
			"/api/admin/import",
		]);
		expect(cronPaths("15 * * * *", false)).toEqual(["/api/admin/series"]);
	});

	it("毎日 11:50（JST）の回は、きょうの会の投稿だけ。X と Misskey を同じ回で出す", () => {
		expect(cronPaths(DIGEST_CRON, true)).toEqual([
			"/api/admin/digest",
			"/api/admin/digest?channel=misskey",
		]);
	});
});

describe("cronPaths（告知を探す回）", () => {
	it("毎時 35 分の回は、告知のポストを探すだけ（取り込みと、外への要求の数を分ける）", () => {
		expect(cronPaths("35 * * * *", true)).toEqual(["/api/admin/announce"]);
	});
});

const DIGEST_CRON = "50 2 * * *";

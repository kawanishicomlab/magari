import { describe, expect, it } from "vitest";
import type { DigestRow } from "./digest";
import { MISSKEY_LIMIT, mfmSafe, misskeyDraft } from "./digest-misskey";

const DAY = "2026-12-17";
const ORIGIN = "https://magari.cc";

const row = (over: Partial<DigestRow> = {}): DigestRow => ({
	eventId: "e1",
	area: "東京",
	venue: "イベントバーエデン神田",
	time: "17:00",
	title: "ごみごはん",
	coverKey: null,
	...over,
});

describe("mfmSafe", () => {
	it("メンション・タグ・装飾・リンクになる文字を無くす", () => {
		expect(mfmSafe("by @someone #tag")).toBe("by ＠someone ＃tag");
		expect(mfmSafe("**太字** $[x2 でか] <center>")).toBe(
			"＊＊太字＊＊ ＄［x2 でか］ ＜center＞",
		);
		expect(mfmSafe("[ここ](https://a.b/c) :blobcat: `code` ~~消~~")).toBe(
			"［ここ］（） ：blobcat： 'code' 〜〜消〜〜",
		);
		expect(mfmSafe("詳細 https://example.com/a にて")).toBe("詳細 にて");
	});
});

describe("misskeyDraft", () => {
	const list = (...areas: string[]) =>
		`https://magari.cc/events?area=${encodeURIComponent(areas.join(","))}`;
	it("1 日 1 本。地域ごとに並べ、題は会のページへ、地域の見出しはその地域で絞った一覧へのリンクにする", () => {
		const draft = misskeyDraft(
			DAY,
			[
				row(),
				row({
					eventId: "e2",
					area: "兵庫",
					venue: "イベントバーエデン神戸",
					time: "18:00",
					title: "婚活お悩み相談バー｜ガルシア",
				}),
				row({ eventId: "e3", area: "福岡", venue: null }),
			],
			ORIGIN,
		);
		expect(draft).toEqual({
			// 見出しと一覧へのリンクだけを見せて、会の並びは畳む（タイムラインを長く占めない）
			cw: "12/17(木) きょうの会 https://magari.cc/#events",
			text: [
				`【[東京](${list("東京")})】`,
				"17:00 エデン神田",
				"[ごみごはん](https://magari.cc/e/e1)",
				"",
				`【[関西](${list("兵庫")})】`,
				"18:00 エデン神戸",
				"[婚活お悩み相談バー｜ガルシア](https://magari.cc/e/e2)",
				"",
				`【[福岡](${list("福岡")})】`,
				"17:00",
				"[ごみごはん](https://magari.cc/e/e3)",
				"",
				"#まがり #イベントバー",
			].join("\n"),
			eventIds: ["e1", "e2", "e3"],
		});
	});

	it("関西の見出しは、その日に会のある府県をまとめて絞る。地域の分からない会の見出しはリンクにしない", () => {
		const text = misskeyDraft(
			DAY,
			[
				row({ eventId: "e1", area: "大阪" }),
				row({ eventId: "e2", area: "京都" }),
				row({ eventId: "e3", area: "大阪" }),
				row({ eventId: "e4", area: null }),
			],
			ORIGIN,
		)?.text;
		expect(text).toContain(`【[関西](${list("大阪", "京都")})】`);
		expect(text).toContain("【そのほか】");
	});

	it("会が無ければ、何も出さない", () => {
		expect(misskeyDraft(DAY, [], ORIGIN)).toBeNull();
	});

	it("題が空になった会は省く", () => {
		expect(
			misskeyDraft(DAY, [row({ title: "https://a.b/c" })], ORIGIN),
		).toBeNull();
	});

	it("長さの上限を超えるぶんは「ほか N 件」にする", () => {
		const rows = Array.from({ length: 80 }, (_, i) =>
			row({ eventId: `event${i}`, title: "あ".repeat(30) }),
		);
		const draft = misskeyDraft(DAY, rows, ORIGIN);
		const kept = draft?.eventIds.length ?? 0;
		expect(draft?.text.length).toBeLessThanOrEqual(MISSKEY_LIMIT);
		expect(kept).toBeGreaterThan(0);
		expect(kept).toBeLessThan(80);
		expect(draft?.text).toContain(`ほか ${80 - kept} 件`);
		expect(draft?.text.endsWith("#まがり #イベントバー")).toBe(true);
	});
});

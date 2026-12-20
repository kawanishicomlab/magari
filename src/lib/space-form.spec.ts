import { describe, expect, it } from "vitest";
import {
	EMPTY_SPACE_FORM,
	parseLinks,
	parseNewActorForm,
	parseSpaceForm,
	readSpaceForm,
} from "./space-form";

describe("parseLinks", () => {
	it("1 行 1 リンク。最後の語が URL、残りがラベル", () => {
		expect(
			parseLinks(
				"板橋シアター咲 https://theater-saki.com/\nhttps://example.com",
			),
		).toEqual([
			{ label: "板橋シアター咲", url: "https://theater-saki.com/" },
			{ label: "example.com", url: "https://example.com" },
		]);
	});
	it("URL でない行はエラー", () => {
		expect(parseLinks("ただの文字")).toBeNull();
	});
});

describe("parseSpaceForm", () => {
	const base = { ...EMPTY_SPACE_FORM, name: "カレー屋" };
	it("設備はカンマ・読点で分け、@ と URL は整える", () => {
		const r = parseSpaceForm({
			...base,
			facilities: "厨房, Wi-Fi、電源",
			xHandle: "@curry_shop",
			misskey: "@Curry@Misskey.io",
			url: "https://curry.example",
		});
		expect(r.ok && r.values.facilities).toEqual(["厨房", "Wi-Fi", "電源"]);
		expect(r.ok && r.values.xHandle).toBe("curry_shop");
		expect(r.ok && r.values.misskey).toBe("Curry@misskey.io");
	});
	it("Instagram は @ でも URL でもよく、使えない文字はエラー", () => {
		const r = parseSpaceForm({ ...base, instagram: "@curry.shop" });
		expect(r.ok && r.values.instagram).toBe("curry.shop");
		const url = parseSpaceForm({
			...base,
			instagram: "https://www.instagram.com/curry_shop/?hl=ja",
		});
		expect(url.ok && url.values.instagram).toBe("curry_shop");
		expect(parseSpaceForm(base)).toMatchObject({
			ok: true,
			values: { instagram: null },
		});
		expect(parseSpaceForm({ ...base, instagram: "カレー" }).ok).toBe(false);
	});
	it("間取りは書いた記法のまま持ち、区画が離れている見取り図は断る", () => {
		const r = parseSpaceForm({ ...base, floorPlan: "A A B\nC C B" });
		expect(r.ok && r.values.floorPlan).toBe("A A B\nC C B");
		const none = parseSpaceForm(base);
		expect(none.ok && none.values.floorPlan).toBeNull();
		const bad = parseSpaceForm({ ...base, floorPlan: "A B A" });
		expect(bad.ok).toBe(false);
	});
	it("Misskey は @name@host でも URL でもよく、サーバーが無ければエラー", () => {
		const r = parseSpaceForm({ ...base, misskey: "https://yami.ski/@taka" });
		expect(r.ok && r.values.misskey).toBe("taka@yami.ski");
		expect(parseSpaceForm({ ...base, misskey: "" })).toMatchObject({
			ok: true,
			values: { misskey: null },
		});
		expect(parseSpaceForm({ ...base, misskey: "@taka" }).ok).toBe(false);
	});
	it("空欄は null、名前が無ければエラー", () => {
		const r = parseSpaceForm(base);
		expect(r.ok && r.values.catch).toBeNull();
		expect(r.ok && r.values.links).toEqual([]);
		expect(parseSpaceForm({ ...base, name: "" }).ok).toBe(false);
		expect(parseSpaceForm({ ...base, url: "curry.example" }).ok).toBe(false);
	});
	it("readSpaceForm は無い項目を空文字にする", () => {
		expect(readSpaceForm(() => null)).toEqual(EMPTY_SPACE_FORM);
	});
});

describe("parseNewActorForm", () => {
	it("handle と名前と種類", () => {
		const r = parseNewActorForm("Curry_Shop", "カレー屋", "space");
		expect(r.ok && r.handle).toBe("curry_shop");
		expect(r.ok && r.kind).toBe("space");
		expect(parseNewActorForm("me", "x", "space").ok).toBe(false);
		expect(parseNewActorForm("abc", "x", "person").ok).toBe(false);
	});
	it("都道府県は無くてもよい。入れるなら 10 文字まで", () => {
		const r = parseNewActorForm("curry_shop", "カレー屋", "space", " 大阪府 ");
		expect(r.ok && r.region).toBe("大阪府");
		const none = parseNewActorForm("curry_shop", "カレー屋", "space");
		expect(none.ok && none.region).toBeNull();
		expect(
			parseNewActorForm("curry_shop", "カレー屋", "space", "あ".repeat(11)).ok,
		).toBe(false);
	});
});

describe("ここで開けるには", () => {
	it("開け方の案内と、空きを出す曜日を受ける", () => {
		const r = parseSpaceForm({
			...EMPTY_SPACE_FORM,
			name: "カレー屋",
			hostGuide: "1 日 5,000 円。DM で日を相談してください",
			openDays: "6,0",
		});
		expect(r.ok && r.values.hostGuide).toBe(
			"1 日 5,000 円。DM で日を相談してください",
		);
		expect(r.ok && r.values.openDays).toBe("06");
	});
	it("案内は 1000 文字まで。曜日を選ばなければ空きを出さない", () => {
		expect(
			parseSpaceForm({
				...EMPTY_SPACE_FORM,
				name: "カレー屋",
				hostGuide: "あ".repeat(1001),
			}).ok,
		).toBe(false);
		const r = parseSpaceForm({ ...EMPTY_SPACE_FORM, name: "カレー屋" });
		expect(r.ok && r.values.openDays).toBeNull();
	});
	it("紹介は 1 つの欄（summary）に長く書ける。別の紹介文の欄は持たない", () => {
		const r = parseSpaceForm({
			...EMPTY_SPACE_FORM,
			name: "カレー屋",
			summary: "あ".repeat(10000),
		});
		expect(r.ok).toBe(true);
		expect("body" in EMPTY_SPACE_FORM).toBe(false);
		expect(
			parseSpaceForm({
				...EMPTY_SPACE_FORM,
				name: "カレー屋",
				summary: "あ".repeat(10001),
			}).ok,
		).toBe(false);
	});
});

describe("ハコの公開範囲", () => {
	const read = (data: Record<string, string>) =>
		readSpaceForm((k) => data[k] ?? null);
	it("会と同じ 3 つから選ぶ。選ばなければ公開", () => {
		expect(read({ visibility: "home" }).visibility).toBe("home");
		expect(read({ visibility: "unlisted" }).visibility).toBe("unlisted");
		expect(read({}).visibility).toBe("public");
		expect(read({ visibility: "secret" }).visibility).toBe("public");
	});
	it("保存する値に入る", () => {
		const r = parseSpaceForm({
			...read({ visibility: "home" }),
			name: "煙の家",
		});
		expect(r.ok && r.values.visibility).toBe("home");
	});
});

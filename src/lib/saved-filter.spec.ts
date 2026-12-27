import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	AREA_KEY,
	coversAreas,
	filterSearch,
	keptView,
	parseAreas,
	parseSort,
	parseWall,
	parseWish,
	QUERY_KEY,
	readUrlFilter,
	SORT_KEY,
	VIEW_KEY,
	WALL_DEFAULT,
	WALL_KEY,
	WISH_KEEP_MS,
	WISH_KEY,
	writeUrlFilter,
} from "./saved-filter";

const params = (s: string) => new URLSearchParams(s);
describe("URL に載せた絞り込みを読む", () => {
	it("エリア・語句・並べ替えのどれも無ければ、URL では決めない（覚えているものを使う）", () => {
		expect(readUrlFilter(params(""), false)).toBeNull();
		expect(readUrlFilter(params("group=eden&tab=list"), true)).toBeNull();
	});
	it("エリアは「,」で区切る。語句は q", () => {
		expect(readUrlFilter(params("area=東京,大阪&q=カレー"), false)).toEqual({
			areas: ["東京", "大阪"],
			query: "カレー",
			sort: null,
		});
	});
	it("どれか 1 つでもあれば、書いていないものは選んでいない形にする（踏んだ人の覚えているものを混ぜない）", () => {
		expect(readUrlFilter(params("q=カレー"), false)).toEqual({
			areas: [],
			query: "カレー",
			sort: null,
		});
		expect(readUrlFilter(params("area=東京"), true)).toEqual({
			areas: ["東京"],
			query: "",
			sort: "many",
		});
	});
	it("並べ替えは、ハコの一覧でだけ読む。知らない値は既定に戻す", () => {
		expect(readUrlFilter(params("sort=soon"), true)?.sort).toBe("soon");
		expect(readUrlFilter(params("sort=x"), true)?.sort).toBe("many");
		expect(
			readUrlFilter(params("area=東京&sort=soon"), false)?.sort,
		).toBeNull();
	});
	it("空のエリアと重なりは捨て、数と長さを限る", () => {
		expect(
			readUrlFilter(params("area=東京,,東京, 大阪 "), false)?.areas,
		).toEqual(["東京", "大阪"]);
		const many = Array.from({ length: 30 }, (_, i) => `a${i}`).join(",");
		expect(readUrlFilter(params(`area=${many}`), false)?.areas).toHaveLength(
			20,
		);
		expect(
			readUrlFilter(params(`area=${"あ".repeat(40)}`), false)?.areas,
		).toEqual([]);
		expect(
			readUrlFilter(params(`q=${"あ".repeat(300)}`), false)?.query,
		).toHaveLength(200);
	});
});

describe("絞り込みを URL に載せる", () => {
	it("選んでいるものだけを書き、ほかのクエリ（タグ、見せ方）は残す", () => {
		expect(
			writeUrlFilter(params("group=eden"), {
				areas: ["東京", "大阪"],
				query: " カレー ",
				sort: null,
			}).toString(),
		).toBe(params("group=eden&area=東京,大阪&q=カレー").toString());
	});
	it("選んでいないものは消す。並べ替えは既定なら書かない", () => {
		expect(
			writeUrlFilter(params("area=東京&q=x&sort=soon&tab=list"), {
				areas: [],
				query: "",
				sort: "many",
			}).toString(),
		).toBe("tab=list");
		expect(
			writeUrlFilter(params(""), {
				areas: [],
				query: "",
				sort: "new",
			}).toString(),
		).toBe("sort=new");
	});
	it("並べ替えの無いページ（sort: null）では、並べ替えを書かない", () => {
		expect(
			writeUrlFilter(params("sort=soon"), {
				areas: ["東京"],
				query: "",
				sort: null,
			}).toString(),
		).toBe(params("area=東京").toString());
	});
	it("書いたものは、そのまま読める", () => {
		const f = {
			areas: ["東京", "京都"],
			query: "ボドゲ",
			sort: "soon" as const,
		};
		expect(readUrlFilter(writeUrlFilter(params(""), f), true)).toEqual(f);
	});
	it("区切りの , は %2C にせず、そのまま書く（読みやすさのため）", () => {
		const search = filterSearch(params("area=大阪,兵庫&q=a,b"));
		expect(search).not.toContain("%2C");
		expect(search).toContain(`${encodeURIComponent("大阪")},`);
		expect(readUrlFilter(params(search), false)).toEqual({
			areas: ["大阪", "兵庫"],
			query: "a,b",
			sort: null,
		});
	});
});

describe("覚えている絞り込みを読む", () => {
	it("エリアは JSON の配列。文字列でないものは捨てる", () => {
		expect(parseAreas('["高円寺","新宿",1]')).toEqual(["高円寺", "新宿"]);
		expect(parseAreas(null)).toEqual([]);
		expect(parseAreas("{}")).toEqual([]);
	});
	it("エリアは、以前の形（文字列 1 つ）も読める", () => {
		expect(parseAreas("高円寺")).toEqual(["高円寺"]);
	});
	it("壁の見せ方は、欠けたり壊れたりした所を既定に戻す", () => {
		expect(parseWall('{"once":true,"uploaded":false,"cols":5}')).toEqual({
			once: true,
			uploaded: false,
			cols: 5,
		});
		expect(parseWall('{"once":"yes","cols":9}')).toEqual(WALL_DEFAULT);
		expect(parseWall("こわれた")).toEqual(WALL_DEFAULT);
		expect(parseWall("null")).toEqual(WALL_DEFAULT);
		expect(parseWall(null)).toEqual(WALL_DEFAULT);
	});
	it("ハコの並べ替えは、知っているものだけ", () => {
		expect(parseSort("soon")).toBe("soon");
		expect(parseSort("なにか")).toBe("many");
		expect(parseSort(null)).toBe("many");
	});
});

describe("言葉で絞った結果", () => {
	const saved = { wish: "静かな所", ids: ["a"], days: 14, areas: [], at: 1000 };
	it("覚えてから 30 分までは戻す", () => {
		const raw = JSON.stringify(saved);
		expect(parseWish(raw, 1000 + WISH_KEEP_MS - 1)).toEqual(saved);
		expect(parseWish(raw, 1000 + WISH_KEEP_MS)).toBeNull();
	});
	it("壊れていれば戻さない", () => {
		expect(parseWish(null, 0)).toBeNull();
		expect(parseWish("{", 0)).toBeNull();
		expect(parseWish('{"wish":1}', 0)).toBeNull();
	});
	it("すべてのエリアを読んだ結果は、どのエリアを選んでも使える", () => {
		expect(coversAreas([], [])).toBe(true);
		expect(coversAreas([], ["東京"])).toBe(true);
	});
	it("エリアを絞って読んだ結果は、その中を選んでいる間だけ使える", () => {
		expect(coversAreas(["東京", "京都"], ["東京"])).toBe(true);
		expect(coversAreas(["東京"], ["東京", "京都"])).toBe(false);
		expect(coversAreas(["東京"], [])).toBe(false);
	});
});

// app.html の script は、絞り込みを戻し終わるまで一覧を隠す印を付ける。インラインなので CSP にハッシュを書いてある
describe("app.html の script", () => {
	const script = readFileSync("src/app.html", "utf8").match(
		/<script>([\s\S]*?)<\/script>/,
	)?.[1];
	it("保存に使う鍵をすべて見ている", () => {
		for (const key of [AREA_KEY, QUERY_KEY, WALL_KEY, SORT_KEY, WISH_KEY])
			expect(script).toContain(`"${key}"`);
	});
	it("ホーム画面から開いたときに戻す見せ方の鍵も見ている", () => {
		expect(script).toContain(`"${VIEW_KEY}"`);
	});
	it("URL に載せた絞り込みも見ている", () => {
		expect(script).toContain("(area|q|sort)=");
	});
	it("CSP（vite.config.ts）のハッシュと合っている", () => {
		const hash = createHash("sha256")
			.update(script ?? "")
			.digest("base64");
		expect(readFileSync("vite.config.ts", "utf8")).toContain(
			`"sha256-${hash}"`,
		);
	});
});

describe("keptView", () => {
	it("フライヤーとカレンダーは覚える（カレンダーは、どの週や月でも）", () => {
		expect(keptView("/events/wall")).toBe("/events/wall");
		expect(keptView("/events/calendar")).toBe("/events/calendar");
		expect(keptView("/events/calendar/2027-01")).toBe("/events/calendar");
	});
	it("タイムラインは既定なので、覚えたものを消す", () => {
		expect(keptView("/events")).toBeNull();
	});
	it("見せ方でないページでは、覚えたものを変えない", () => {
		expect(keptView("/spaces")).toBeUndefined();
		expect(keptView("/e/abc")).toBeUndefined();
		expect(keptView("/events/wallpaper")).toBeUndefined();
	});
});

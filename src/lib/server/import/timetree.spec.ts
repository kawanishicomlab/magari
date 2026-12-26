import { describe, expect, it, vi } from "vitest";
import { IMPORTER_UA } from "./freecalend";
import { fetchTimetree, parseTimetreeEvents, timetreeAlias } from "./timetree";

// 応答の 1 件（使う項目だけ）。時刻のある予定
const TIMED = {
	id: "3002220527257490937",
	title: "【募集】りんごの会",
	note: "",
	overview: "",
	link_url: "",
	location_name: "",
	all_day: false,
	// 2027-01-21 13:00〜15:00（JST）
	start_at: Date.parse("2027-01-21T04:00:00Z"),
	end_at: Date.parse("2027-01-21T06:00:00Z"),
	recurrences: null,
	url: "https://timetr.ee/p/machinoma_kawanishi/3002220527257490937",
};
// 終日の予定は、その日の UTC の 0 時で始まり、最後の日の UTC の 0 時で終わる
const ALL_DAY = {
	...TIMED,
	id: "3124168632734423771",
	title: "キャンドルナイト",
	location_name: "道の駅 かづの あんとらあ",
	all_day: true,
	start_at: Date.parse("2027-02-06T00:00:00Z"),
	end_at: Date.parse("2027-02-07T00:00:00Z"),
	url: "https://timetr.ee/p/kazunolab/3124168632734423771",
};
const page = (events: unknown[], next: string | null = null) =>
	JSON.stringify({
		paging: { next_cursor: next ?? "last", next: next !== null },
		public_events: events,
	});

describe("timetreeAlias", () => {
	it("公開カレンダーの URL から、カレンダーの名前を取り出す", () => {
		expect(
			timetreeAlias(
				"https://timetreeapp.com/public_calendars/machinoma_kawanishi",
			),
		).toBe("machinoma_kawanishi");
		expect(
			timetreeAlias(
				"https://timetreeapp.com/public_calendars/kazunolab/events/123?x=1",
			),
		).toBe("kazunolab");
		expect(timetreeAlias("https://timetr.ee/p/kazunolab")).toBe("kazunolab");
	});

	it("ほかの URL は TimeTree と見なさない", () => {
		expect(timetreeAlias("https://timetreeapp.com/calendars/abc")).toBeNull();
		expect(timetreeAlias("https://freecalend.com/open/mem12345")).toBeNull();
	});
});

describe("parseTimetreeEvents", () => {
	it("時刻のある予定は、その時刻のまま写す", () => {
		const [ev] = parseTimetreeEvents(page([TIMED]));
		expect(ev.uid).toBe("timetree-3002220527257490937");
		expect(ev.summary).toBe("【募集】りんごの会");
		expect(ev.allDay).toBe(false);
		expect(ev.start).toEqual(new Date("2027-01-21T04:00:00Z"));
		expect(ev.end).toEqual(new Date("2027-01-21T06:00:00Z"));
		expect(ev.location).toBeNull();
	});

	it("終日の予定は、JST の日付の 0 時から、最後の日の次の 0 時までにする", () => {
		const [ev] = parseTimetreeEvents(page([ALL_DAY]));
		expect(ev.allDay).toBe(true);
		expect(ev.start).toEqual(new Date("2027-02-05T15:00:00Z"));
		expect(ev.end).toEqual(new Date("2027-02-07T15:00:00Z"));
		expect(ev.location).toBe("道の駅 かづの あんとらあ");
	});

	it("終わりが始まりと同じ予定は、終わりを持たない", () => {
		const [ev] = parseTimetreeEvents(
			page([{ ...TIMED, end_at: TIMED.start_at }]),
		);
		expect(ev.end).toBeNull();
	});

	it("説明には、メモ、貼られたリンク、TimeTree の予定のページの順に入れる", () => {
		const [plain, linked] = parseTimetreeEvents(
			page([
				TIMED,
				{
					...TIMED,
					note: "参加費500円",
					link_url: "https://example.com/ringo",
				},
			]),
		);
		expect(plain.description).toBe(TIMED.url);
		expect(linked.description).toBe(
			`参加費500円\nhttps://example.com/ringo\n${TIMED.url}`,
		);
	});

	it("繰り返しの予定は、RRULE を渡す", () => {
		const [ev] = parseTimetreeEvents(
			page([{ ...TIMED, recurrences: ["RRULE:FREQ=WEEKLY;BYDAY=TH"] }]),
		);
		expect(ev.rrule).toBe("FREQ=WEEKLY;BYDAY=TH");
		expect(parseTimetreeEvents(page([TIMED]))[0].rrule).toBeNull();
	});

	it("予定の並びが無い応答は、読めなかったことにする", () => {
		expect(() => parseTimetreeEvents('{"errors":"not found"}')).toThrow();
	});
});

describe("fetchTimetree", () => {
	it("期間を渡して読み、続きがあるあいだ次のページを読む", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response(page([TIMED], "CUR+1==")))
			.mockResolvedValueOnce(new Response(page([ALL_DAY])));
		vi.stubGlobal("fetch", fetchMock);
		let cal: Awaited<ReturnType<typeof fetchTimetree>>;
		try {
			cal = await fetchTimetree(
				"https://timetr.ee/p/kazunolab",
				new Date("2027-01-01T00:00:00Z"),
				new Date("2027-03-01T00:00:00Z"),
			);
		} finally {
			vi.unstubAllGlobals();
		}
		const base =
			"https://timetreeapp.com/api/v2/public_calendars/kazunolab/public_events?from=1798761600000&to=1803859200000";
		expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
			base,
			`${base}&cursor=CUR%2B1%3D%3D`,
		]);
		const headers = new Headers(fetchMock.mock.calls[0][1].headers);
		expect(headers.get("user-agent")).toBe(IMPORTER_UA);
		expect(headers.get("x-timetreea")).toBe("web/2.1.0/ja");
		expect(cal.events.map((e) => e.summary)).toEqual([
			"【募集】りんごの会",
			"キャンドルナイト",
		]);
	});

	it("読めなかったら、エラーにする", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(new Response("", { status: 404 })),
		);
		try {
			await expect(
				fetchTimetree(
					"https://timetr.ee/p/kazunolab",
					new Date("2027-01-01T00:00:00Z"),
					new Date("2027-03-01T00:00:00Z"),
				),
			).rejects.toThrow("HTTP 404");
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

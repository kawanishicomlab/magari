import { describe, expect, it, vi } from "vitest";
import {
	fetchBloomingCamp,
	isBloomingCamp,
	parseBloomingCampEvents,
} from "./bloomingcamp";
import { IMPORTER_UA } from "./freecalend";

// 一覧の 1 件（使う項目だけ）。eventDate は、その日の JST 0 時
const BAR = {
	id: "nin158qsp",
	title: "コミュマネBAR",
	eventDate: "2027-01-20T15:00:00.000Z",
	time: "17:00-19:00",
	place: "コネクトエリア",
	price: "ワンドリンク制（現場にてキャッシュオン）",
};
const page = (contents: unknown) =>
	`<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
		{ props: { pageProps: { eventListData: { contents } } } },
	)}</script></body></html>`;

describe("isBloomingCamp", () => {
	it("公式のイベント一覧の URL だけを、Blooming Camp の予定として読む", () => {
		expect(isBloomingCamp("https://bloomingcamp.sakura.ad.jp/events/")).toBe(
			true,
		);
		expect(isBloomingCamp("https://example.com/events/")).toBe(false);
	});
});

describe("parseBloomingCampEvents", () => {
	it("日付と「17:00-19:00」から、始まりと終わりを決める", () => {
		const [ev] = parseBloomingCampEvents(page([BAR]));
		expect(ev).toMatchObject({
			uid: "bloomingcamp-nin158qsp",
			summary: "コミュマネBAR",
			location: "コネクトエリア",
			start: new Date("2027-01-21T08:00:00Z"),
			end: new Date("2027-01-21T10:00:00Z"),
			allDay: false,
			cancelled: false,
		});
	});

	it("説明には、参加費と会のページの URL を入れる", () => {
		const [ev] = parseBloomingCampEvents(page([BAR]));
		expect(ev.description).toBe(
			"参加費: ワンドリンク制（現場にてキャッシュオン）\nhttps://bloomingcamp.sakura.ad.jp/events/nin158qsp/",
		);
	});

	it("全角の時刻と波線でも読む", () => {
		const [ev] = parseBloomingCampEvents(
			page([{ ...BAR, time: "１３：３０〜１８：００" }]),
		);
		expect(ev.start).toEqual(new Date("2027-01-21T04:30:00Z"));
		expect(ev.end).toEqual(new Date("2027-01-21T09:00:00Z"));
	});

	it("始まりの時刻だけなら、終わりは決めない", () => {
		const [ev] = parseBloomingCampEvents(page([{ ...BAR, time: "19:00〜" }]));
		expect(ev.start).toEqual(new Date("2027-01-21T10:00:00Z"));
		expect(ev.end).toBeNull();
		expect(ev.allDay).toBe(false);
	});

	it("時刻が読めない会は、その日の終日にする", () => {
		const [ev] = parseBloomingCampEvents(
			page([{ ...BAR, time: "各イベントによる" }]),
		);
		expect(ev).toMatchObject({
			start: new Date("2027-01-20T15:00:00Z"),
			end: new Date("2027-01-21T15:00:00Z"),
			allDay: true,
		});
	});

	it("一覧の無いページは、空の予定表にせず、読めなかったことにする", () => {
		expect(() => parseBloomingCampEvents("<html></html>")).toThrow();
		expect(() => parseBloomingCampEvents(page(null))).toThrow();
	});
});

describe("fetchBloomingCamp", () => {
	it("公式のイベント一覧を、取り込みの名前を名乗って読む", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response(page([BAR])));
		vi.stubGlobal("fetch", fetchMock);
		let cal: Awaited<ReturnType<typeof fetchBloomingCamp>>;
		try {
			cal = await fetchBloomingCamp();
		} finally {
			vi.unstubAllGlobals();
		}
		expect(cal.events).toHaveLength(1);
		expect(fetchMock.mock.calls[0][0]).toBe(
			"https://bloomingcamp.sakura.ad.jp/events/",
		);
		expect(
			new Headers(fetchMock.mock.calls[0][1].headers).get("user-agent"),
		).toBe(IMPORTER_UA);
	});
});

import { describe, expect, it, vi } from "vitest";
import { IMPORTER_UA } from "./freecalend";
import {
	fetchNantokabar,
	isNantokabar,
	parseNantokabarMonth,
} from "./nantokabar";

const cell = (day: string, noon: string, night: string) =>
	`<td><div class="calendarcell"><span class="daynum">${day}</span><br><p class="daytime">昼: ${noon}</p><p class="nighttime">夜: ${night}</p></div></td>`;
const comment = (text: string, title: string) =>
	`<span class="comment" onmouseover="return overlib('${text}',CAPTION,'${title}');" onmouseout="return nd();">${title}</span>`;
const PAGE = `<h2>2027年1月の予定</h2><table class="calendar"><tr>
<td>&nbsp;</td>
${cell("1/1(金)", comment("昼から乾杯<br>", "のでぃまる子bar"), comment("新年開けました！<br>一緒に乾杯", "のでぃまる子bar"))}
${cell('1/2(<span class="blue">土</span>)', "", "McCoy&#039;s bal")}
${cell('1/3(<span class="red">日</span>)', "", "")}
${cell("1/4(月)", "", "Sophia &amp; Sacco Bar")}
</tr></table>`;

describe("isNantokabar", () => {
	it("なんとかBAR の予定のページだけを見分ける", () => {
		expect(isNantokabar("https://www.shirouto.org/nantokabar/")).toBe(true);
		expect(isNantokabar("https://www.shirouto.org/nantokabar/schedule/")).toBe(
			true,
		);
		expect(isNantokabar("https://www.shirouto.org/")).toBe(false);
		expect(isNantokabar("https://freecalend.com/open/mem12345")).toBe(false);
	});
});

describe("parseNantokabarMonth", () => {
	const events = parseNantokabarMonth(PAGE, 2027, 1);

	it("店主の入っている枠だけを会にする", () => {
		expect(events.map((e) => [e.uid, e.summary])).toEqual([
			["nantokabar-2027-01-01-noon", "のでぃまる子bar"],
			["nantokabar-2027-01-01-night", "のでぃまる子bar"],
			["nantokabar-2027-01-02-night", "McCoy's bal"],
			["nantokabar-2027-01-04-night", "Sophia & Sacco Bar"],
		]);
	});

	it("夜は 19 時に置き、昼は時刻が分からないので終日にする", () => {
		const [noon, night] = events;
		expect(noon.allDay).toBe(true);
		expect(noon.start).toEqual(new Date("2026-12-31T15:00:00Z"));
		expect(noon.end).toEqual(new Date("2027-01-01T15:00:00Z"));
		expect(night.allDay).toBe(false);
		expect(night.start).toEqual(new Date("2027-01-01T10:00:00Z"));
		expect(night.end).toBeNull();
	});

	it("店主の一言を説明に入れる", () => {
		expect(events[1].description).toBe("新年開けました！<br>一緒に乾杯");
		expect(events[2].description).toBeNull();
	});

	it("表が見つからないページは、読めなかったことにする", () => {
		expect(() =>
			parseNantokabarMonth("<html>工事中</html>", 2027, 1),
		).toThrow();
	});
});

describe("fetchNantokabar", () => {
	it("先月から to の月までを、月ごとのページから読む", async () => {
		const fetchMock = vi.fn(
			async (_url: string, _init: RequestInit) => new Response(PAGE),
		);
		vi.stubGlobal("fetch", fetchMock);
		vi.useFakeTimers({ now: new Date("2026-12-25T03:00:00Z") });
		try {
			await fetchNantokabar(
				new Date("2015-01-01T00:00:00Z"),
				new Date("2027-02-10T00:00:00Z"),
			);
		} finally {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
		expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
			"https://www.shirouto.org/nantokabar/schedule/202611",
			"https://www.shirouto.org/nantokabar/schedule/202612",
			"https://www.shirouto.org/nantokabar/schedule/202701",
			"https://www.shirouto.org/nantokabar/schedule/202702",
		]);
		expect(
			new Headers(fetchMock.mock.calls[0][1].headers).get("user-agent"),
		).toBe(IMPORTER_UA);
	});
});

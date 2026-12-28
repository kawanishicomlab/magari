import { describe, expect, it } from "vitest";
import {
	announceState,
	isHostX,
	judgeAnnounce,
	optedOut,
	pickAnnounce,
	xSearchLinks,
	xSearchQuery,
} from "./announce";

const event = {
	title: "漢検忘年会（昼）",
	description: "主催：澪 @mio_myullkkr",
	url: "https://x.com/mio_myullkkr",
	// JST 2026-12-26
	startsAt: new Date("2026-12-26T04:00:00Z"),
	spaceX: "EBE_Nippori",
	spaceMisskey: null,
};
const post = (over: object = {}) => ({
	author: "mio_myullkkr",
	text: "12/26(土) 13-17時\nエデン日暮里",
	quoted: null,
	images: [],
	sensitive: false,
	...over,
});

describe("judgeAnnounce", () => {
	it("主催のポストで、日付か題が合っていれば、そのまま載せる", () => {
		expect(judgeAnnounce(event, post())).toBe("accept");
		expect(
			judgeAnnounce(
				event,
				post({ author: "MIO_myullkkr", text: "12月26日やります" }),
			),
		).toBe("accept");
		expect(
			judgeAnnounce(
				{
					...event,
					title: "アークナイツを語ろうバー(えい@pink_no_shell)",
					description: null,
					url: null,
				},
				post({
					author: "pink_no_shell",
					text: "「アークナイツを語ろうバー」やります！",
				}),
			),
		).toBe("accept");
	});
	it("ハコのアカウントのポストも、合っていれば載せる", () => {
		expect(
			judgeAnnounce(
				event,
				post({ author: "ebe_nippori", text: "26日は漢検忘年会！" }),
			),
		).toBe("accept");
	});
	it("引用した先に日付や題があれば、合っているとみなす", () => {
		expect(
			judgeAnnounce(
				event,
				post({
					text: "来週はこれ！",
					quoted: {
						author: "EBE_Nippori",
						text: "12/26(土) 漢検忘年会／@mio_myullkkr",
					},
				}),
			),
		).toBe("accept");
	});
	it("主催でもハコでもない人のポストは、確かめられなかったものとする", () => {
		expect(judgeAnnounce(event, post({ author: "stranger" }))).toBe(
			"unverified",
		);
		expect(judgeAnnounce(event, post({ author: null }))).toBe("unverified");
	});
	it("主催のポストでも、この会のことと分からなければ、確かめられなかったものとする", () => {
		expect(
			judgeAnnounce(event, post({ text: "今日のごはん。12/2 に食べた" })),
		).toBe("unverified");
		// 126 日や 1/26 を、26 日と読まない
		expect(judgeAnnounce(event, post({ text: "1/26 に別の会をします" }))).toBe(
			"unverified",
		);
	});
	it("閲覧注意のポストは受け取らない", () => {
		expect(judgeAnnounce(event, post({ sensitive: true }))).toBe("reject");
	});
	it("ログイン中の主催本人が知らせたポストは、日付や題が無くても載せる。閲覧注意は載せない", () => {
		const other = post({ author: "stranger", text: "来てね" });
		expect(judgeAnnounce(event, other, true)).toBe("accept");
		expect(judgeAnnounce(event, post({ sensitive: true }), true)).toBe(
			"reject",
		);
	});
});

describe("isHostX", () => {
	it("予定表の告知の X のアカウントか、題・説明に書かれた X の ID なら主催", () => {
		expect(isHostX(event, "MIO_myullkkr")).toBe(true);
		expect(
			isHostX(
				{
					...event,
					url: null,
					description: null,
					title: "会(澪@mio_myullkkr)",
				},
				"mio_myullkkr",
			),
		).toBe(true);
	});
	it("ハコのアカウントやほかの人、X をつないでいない人は主催ではない", () => {
		expect(isHostX(event, "EBE_Nippori")).toBe(false);
		expect(isHostX(event, "stranger")).toBe(false);
		expect(isHostX(event, null)).toBe(false);
	});
});

describe("announceState", () => {
	const ev = {
		url: "https://x.com/mio_myullkkr",
		urlOverride: null,
		urlUnverified: false,
		urlRemovals: 0,
	};
	const postUrl = "https://x.com/mio_myullkkr/status/1";
	it("告知がまだポストでなければ、誰でも載せられる", () => {
		expect(announceState(ev, false)).toBe("open");
		expect(announceState({ ...ev, url: null }, false)).toBe("open");
	});
	it("もうポストが載っている会と、差し替えてある会は、受け付けない", () => {
		expect(announceState({ ...ev, url: postUrl }, false)).toBe("closed");
		expect(announceState({ ...ev, urlOverride: postUrl }, false)).toBe(
			"closed",
		);
	});
	it("確かめられていないポストが載っている会は、外すか、確かめられたポストで置き換えられる", () => {
		expect(
			announceState(
				{ ...ev, urlOverride: postUrl, urlUnverified: true },
				false,
			),
		).toBe("unverified");
	});
	it("3 回外された会は、もう受け付けない", () => {
		expect(announceState({ ...ev, urlRemovals: 3 }, false)).toBe("closed");
		expect(
			announceState(
				{ ...ev, urlOverride: postUrl, urlUnverified: true, urlRemovals: 3 },
				false,
			),
		).toBe("closed");
	});
	it("主催本人は、どの会でも替えられる", () => {
		expect(
			announceState({ ...ev, urlOverride: postUrl, urlRemovals: 3 }, true),
		).toBe("open");
	});
});

describe("optedOut", () => {
	it("載せないと決めた X の ID が、題・説明・告知のアカウントにある会", () => {
		const out = new Set(["mio_myullkkr"]);
		expect(optedOut(event, out)).toBe(true);
		expect(
			optedOut(
				{ title: "会(澪@MIO_myullkkr)", description: null, url: null },
				out,
			),
		).toBe(true);
		expect(
			optedOut(
				{ title: "会", url: "https://x.com/mio_myullkkr/status/1" },
				out,
			),
		).toBe(true);
	});
	it("ほかの人の会と、名前が似ているだけの会は、そのまま", () => {
		const out = new Set(["mio"]);
		expect(optedOut(event, out)).toBe(false);
		expect(optedOut(event, new Set())).toBe(false);
	});
});

describe("xSearchLinks", () => {
	const q = (url: string | null) => url && new URL(url).searchParams.get("q");
	// 開催（JST 12/26）の 90 日前から、当日まで
	const span = "since:2026-09-27 until:2026-12-27";
	const date = '("12/26" OR "12月26日" OR "26日")';

	it("日付から: 主催とハコのポストと、ハコに宛てたポストを、会の日付で絞る", () => {
		const { byDate } = xSearchLinks(event);
		expect(q(byDate)).toBe(
			`(from:mio_myullkkr OR from:EBE_Nippori OR @EBE_Nippori) ${date} ${span}`,
		);
		const url = new URL(byDate ?? "");
		expect(url.origin + url.pathname).toBe("https://x.com/search");
		expect(url.searchParams.get("f")).toBe("live");
	});

	it("画像から: 主催とハコの、画像や動画の付いたポストを、日付の書き方によらず並べる", () => {
		expect(q(xSearchLinks(event).byMedia)).toBe(
			`(from:mio_myullkkr OR from:EBE_Nippori) filter:media ${span}`,
		);
	});

	it("同じアカウントは 1 つにまとめる（題と URL の両方に書かれた主催、主催と同じハコ）", () => {
		const { byDate, byMedia } = xSearchLinks({
			...event,
			spaceX: "Mio_Myullkkr",
		});
		expect(q(byDate)).toBe(
			`(from:mio_myullkkr OR @Mio_Myullkkr) ${date} ${span}`,
		);
		expect(q(byMedia)).toBe(`(from:mio_myullkkr) filter:media ${span}`);
	});

	it("ハコの X が無ければ、主催のポストだけから探す", () => {
		expect(q(xSearchLinks({ ...event, spaceX: null }).byDate)).toBe(
			`(from:mio_myullkkr) ${date} ${span}`,
		);
	});

	it("アカウントが 1 つも分からなければ、アカウントからは探せない", () => {
		const links = xSearchLinks({
			...event,
			description: null,
			url: "https://example.com/",
			spaceX: null,
		});
		expect(links.byDate).toBeNull();
		expect(links.byMedia).toBeNull();
	});

	it("題から: 括弧の中を除いた語で、誰のポストでも探す", () => {
		expect(q(xSearchLinks(event).byTitle)).toBe(`漢検忘年会 ${span}`);
	});

	it("題に空白があれば、頭の語だけで探す（語が増えると、どれか 1 つ欠けたポストが落ちる）", () => {
		expect(
			q(
				xSearchLinks({
					...event,
					title: "死にたいバー　presented byひるねちゃん",
				}).byTitle,
			),
		).toBe(`死にたいバー ${span}`);
	});

	it("頭の語が短すぎる題と、括弧の中しか無い題は、そのまま探す", () => {
		expect(q(xSearchLinks({ ...event, title: "昼 存在" }).byTitle)).toBe(
			`昼 存在 ${span}`,
		);
		expect(q(xSearchLinks({ ...event, title: "[ルカさん]" }).byTitle)).toBe(
			`[ルカさん] ${span}`,
		);
	});
});

describe("xSearchQuery", () => {
	it("主催とハコのポストのうち、会の日付か題を書いたもの（リポストは除く）", () => {
		expect(xSearchQuery(event)).toBe(
			'(from:mio_myullkkr OR from:EBE_Nippori) -is:retweet ("12/26" OR "12月26日" OR "26日" OR "漢検忘年会")',
		);
	});

	it("題が短ければ、日付だけで絞る", () => {
		expect(xSearchQuery({ ...event, title: "昼存在" })).toBe(
			'(from:mio_myullkkr OR from:EBE_Nippori) -is:retweet ("12/26" OR "12月26日" OR "26日")',
		);
	});

	it("題の引用符は落とす（式が壊れる）", () => {
		expect(xSearchQuery({ ...event, title: '"うそ"のおせちバー' })).toContain(
			'OR "うそのおせちバー")',
		);
	});

	it("主催もハコも分からなければ、探さない", () => {
		expect(
			xSearchQuery({
				...event,
				description: null,
				url: null,
				spaceX: null,
			}),
		).toBeNull();
	});
});

describe("pickAnnounce", () => {
	const found = (id: string, over: object = {}) => ({ id, ...post(over) });

	it("確かめられたポストだけを選ぶ。URL は投稿した人と ID から作る", () => {
		expect(
			pickAnnounce(event, [
				found("1", { text: "きょうは寒い" }),
				found("2", { author: "someone" }),
				found("3"),
			]),
		).toMatchObject({ id: "3", url: "https://x.com/mio_myullkkr/status/3" });
	});

	it("主催のポストを、ハコのポストより先に選ぶ", () => {
		expect(
			pickAnnounce(event, [
				found("1", { author: "EBE_Nippori", images: ["a"] }),
				found("2"),
			])?.id,
		).toBe("2");
	});

	it("同じ人のポストなら、画像の付いたものを先に。あとは返ってきた順（新しい順）", () => {
		expect(
			pickAnnounce(event, [found("1"), found("2", { images: ["a"] })])?.id,
		).toBe("2");
		expect(pickAnnounce(event, [found("1"), found("2")])?.id).toBe("1");
	});

	it("閲覧注意のポストと、確かめられないポストしか無ければ null", () => {
		expect(
			pickAnnounce(event, [
				found("1", { sensitive: true }),
				found("2", { text: "きょうは寒い" }),
			]),
		).toBeNull();
	});
});

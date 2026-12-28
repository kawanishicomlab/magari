import { describe, expect, it } from "vitest";
import {
	announceCandidates,
	announceHints,
	announceState,
	flyerRequest,
	flyerScores,
	isHostX,
	judgeAnnounce,
	judgeRequest,
	matchAnnounce,
	optedOut,
	packSearches,
	pickAnnounce,
	xSearchLinks,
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

describe("packSearches", () => {
	// 開催（JST 12/26）の 3 日前
	const now = new Date("2026-12-23T00:00:00Z");
	const since = new Date("2026-12-19T00:00:00Z");
	const target = (over: object = {}) => ({ ...event, since, ...over });
	const pack = (targets: ReturnType<typeof target>[], at = now) =>
		packSearches(targets, at);
	const from = "(from:mio_myullkkr OR from:EBE_Nippori) -is:retweet -is:reply";
	const dates = '"12/26" OR "12月26日" OR "12.26"';

	it("主催とハコのポストのうち、会の日付か題を書いたもの（リポストと返信は除く）", () => {
		expect(pack([target()])).toEqual([
			{
				query: `${from} (${dates} OR "漢検忘年会" OR "26日")`,
				// 全期間を探す式には、「26日」を入れない（どの月の 26 日にも当たる）
				archiveQuery: `${from} (${dates} OR "漢検忘年会")`,
				since,
				targets: [target()],
			},
		]);
	});

	it("今日と明日の会は、「本日」「明日」と書いたポストも探す", () => {
		const [today] = pack([target()], new Date("2026-12-26T01:00:00Z"));
		expect(today.query).toBe(
			`${from} (${dates} OR "漢検忘年会" OR "26日" OR "本日" OR "今日" OR "今夜")`,
		);
		const [eve] = pack([target()], new Date("2026-12-25T01:00:00Z"));
		expect(eve.query).toBe(
			`${from} (${dates} OR "漢検忘年会" OR "26日" OR "明日")`,
		);
		expect(eve.archiveQuery).toBe(`${from} (${dates} OR "漢検忘年会")`);
	});

	it("開催が 10 日より先の会は、「26日」を入れない（どの月の 26 日にも当たる）", () => {
		const [far] = pack([target()], new Date("2026-12-10T00:00:00Z"));
		expect(far.query).toBe(`${from} (${dates} OR "漢検忘年会")`);
	});

	it("同じ日の会は、1 つの式にまとめる（同じポストに、会の数だけ払わない）", () => {
		const other = target({
			title: "おせちバー 2 日目",
			description: null,
			url: "https://x.com/kutsushita",
		});
		const [batch, ...rest] = pack([target(), other]);
		expect(rest).toEqual([]);
		expect(batch.query).toBe(
			`(from:mio_myullkkr OR from:EBE_Nippori OR from:kutsushita) -is:retweet -is:reply (${dates} OR "漢検忘年会" OR "おせちバー" OR "26日")`,
		);
		expect(batch.targets).toHaveLength(2);
	});

	it("日が違う会、前に探した時刻が違う会は、分ける。開催の近い日から", () => {
		const later = target({ startsAt: new Date("2026-12-27T04:00:00Z") });
		const fresh = target({ since: new Date("2026-12-25T00:00:00Z") });
		const batches = pack([later, target(), fresh]);
		expect(batches.map((b) => b.targets)).toEqual([
			[target()],
			[fresh],
			[later],
		]);
		expect(batches[2].query).toContain('"12/27"');
	});

	it("式が長くなりすぎたら、分ける", () => {
		const many = Array.from({ length: 40 }, (_, i) =>
			target({
				title: `とても長い名前の会その${i}`,
				description: null,
				url: `https://x.com/host_account_${i}`,
			}),
		);
		const batches = pack(many);
		expect(batches.length).toBeGreaterThan(1);
		for (const b of batches) expect(b.query.length).toBeLessThanOrEqual(512);
		expect(batches.flatMap((b) => b.targets)).toHaveLength(40);
	});

	it("題が短ければ日付だけで絞る。題の引用符は落とす（式が壊れる）", () => {
		const [short] = pack([target({ title: "昼存在" })]);
		expect(short.query).toBe(`${from} (${dates} OR "26日")`);
		const [quoted] = pack([target({ title: '"うそ"のおせちバー' })]);
		expect(quoted.query).toContain('OR "うそのおせちバー" OR');
	});

	it("主催もハコも分からない会は、探さない", () => {
		expect(
			pack([target({ description: null, url: null, spaceX: null })]),
		).toEqual([]);
	});
});

const found = (id: string, over: object = {}) => ({
	id,
	postedAt: new Date("2026-12-22T03:00:00Z"),
	...post(over),
});

describe("announceCandidates", () => {
	it("主催かハコのポストだけを残す。閲覧注意のポストは落とす", () => {
		expect(
			announceCandidates(event, [
				found("1", { author: "someone" }),
				found("2", { sensitive: true }),
				found("3", { author: "ebe_nippori", text: "寒い" }),
				found("4"),
			]).map((p) => p.id),
		).toEqual(["3", "4"]);
	});

	it("前に外されたポストは、二度と候補にしない", () => {
		expect(
			announceCandidates(
				event,
				[found("1"), found("2")],
				["https://x.com/Mio_Myullkkr/status/1"],
			).map((p) => p.id),
		).toEqual(["2"]);
	});

	it("読ませるのは 8 件まで（返ってきた順 = 新しい順）", () => {
		const many = Array.from({ length: 12 }, (_, i) => found(String(i)));
		expect(announceCandidates(event, many)).toHaveLength(8);
	});
});

describe("judgeRequest", () => {
	const now = new Date("2026-12-23T00:00:00Z");

	it("会と、候補のポスト（誰が・いつ・本文）を並べ、1 件ずつ告知かを問う", () => {
		const req = judgeRequest(
			{ ...event, spaceName: "イベントバーエデン日暮里" },
			[
				found("1"),
				found("2", { author: "EBE_Nippori", text: "a".repeat(900) }),
			],
			now,
		);
		expect(req.state).toEqual({
			today: "12月23日(水)",
			event: {
				title: "漢検忘年会（昼）",
				when: "12月26日(土) 13:00",
				where: "イベントバーエデン日暮里",
				by: "@mio_myullkkr",
			},
			posts: [
				{
					key: "p0",
					by: "@mio_myullkkr（主催）",
					posted: "12月22日(火)",
					text: "12/26(土) 13-17時 エデン日暮里",
				},
				{
					key: "p1",
					by: "@EBE_Nippori（会場）",
					posted: "12月22日(火)",
					text: "a".repeat(400),
				},
			],
		});
		expect(Object.keys(req.questions)).toEqual(["p0", "p1"]);
		expect(req.questions.p0.instructions).toContain("posts の p0 は");
	});
});

describe("pickAnnounce", () => {
	it("確率が 0.5 以上のポストだけを選ぶ。URL は投稿した人と ID から作る", () => {
		expect(
			pickAnnounce(event, [found("1"), found("2")], [0.3, 0.7]),
		).toMatchObject({
			id: "2",
			url: "https://x.com/mio_myullkkr/status/2",
			score: 0.7,
		});
		expect(pickAnnounce(event, [found("1")], [0.49])).toBeNull();
	});

	it("主催のポストを、ハコのポストより先に選ぶ", () => {
		expect(
			pickAnnounce(
				event,
				[found("1", { author: "EBE_Nippori", images: ["a"] }), found("2")],
				[0.9, 0.6],
			)?.id,
		).toBe("2");
	});

	it("同じ人のポストなら、画像の付いたものを先に。あとは確率の高い順", () => {
		expect(
			pickAnnounce(
				event,
				[found("1"), found("2", { images: ["a"] })],
				[0.9, 0.6],
			)?.id,
		).toBe("2");
		expect(pickAnnounce(event, [found("1"), found("2")], [0.6, 0.9])?.id).toBe(
			"2",
		);
	});
});

describe("flyerRequest", () => {
	const now = new Date("2026-12-23T00:00:00Z");
	const req = flyerRequest(
		{ ...event, spaceName: "イベントバーエデン日暮里" },
		["data:image/jpeg;base64,AAAA", "data:image/png;base64,BBBB"],
		now,
	);

	it("会と画像を渡し、1 枚ずつ、その会の告知の画像かを問う", () => {
		expect(req.images).toEqual([
			"data:image/jpeg;base64,AAAA",
			"data:image/png;base64,BBBB",
		]);
		expect(req.state).toEqual({
			today: "12月23日(水)",
			event: {
				title: "漢検忘年会（昼）",
				when: "12月26日(土) 13:00",
				where: "イベントバーエデン日暮里",
				by: "@mio_myullkkr",
			},
		});
		expect(Object.keys(req.questions)).toEqual(["i0", "i1"]);
		expect(req.questions.i1.instructions).toContain("2 枚目の画像は");
	});

	it("答えの無い画像は 0（写さない）", () => {
		expect(
			flyerScores({ answers: { i0: { type: "noul", noul: 0.9 } } }, 2),
		).toEqual([0.9, 0]);
	});
});

describe("announceHints", () => {
	it("告知とは言い切れないポスト（0.2 以上 0.5 未満）を、確率の高い順に 3 件まで", () => {
		expect(
			announceHints(
				[found("1"), found("2"), found("3"), found("4"), found("5")],
				[0.1, 0.3, 0.9, 0.45, 0.2],
			),
		).toEqual([
			{ url: "https://x.com/mio_myullkkr/status/4", score: 0.45 },
			{ url: "https://x.com/mio_myullkkr/status/2", score: 0.3 },
			{ url: "https://x.com/mio_myullkkr/status/5", score: 0.2 },
		]);
	});
});

describe("matchAnnounce", () => {
	const other = {
		...event,
		title: "おせちバー",
		startsAt: new Date("2026-12-30T04:00:00Z"),
	};
	const elsewhere = {
		...event,
		description: null,
		url: null,
		spaceX: "EBE_Fukuoka",
	};

	it("ポストを出した主催かお店の会のうち、その日付か題が書かれた会を当てる", () => {
		expect(matchAnnounce([other, event, elsewhere], post())).toEqual({
			sure: [event],
			same: [other],
		});
	});

	it("主催でもお店でもない人のポストは、どの会にも当てない", () => {
		expect(matchAnnounce([event], post({ author: "someone" }))).toEqual({
			sure: [],
			same: [],
		});
	});
});

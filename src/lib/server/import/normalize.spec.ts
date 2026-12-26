import { describe, expect, it } from "vitest";
import type { IcsEvent } from "./ics";
import {
	allDays,
	describedFee,
	describedTime,
	describedTitle,
	expandOccurrences,
	hostHandleUrl,
	inferStoreHours,
	inheritInSeries,
	parseEdenTitle,
	plainDescription,
	postFacts,
	storeHoursFor,
	titleBlocked,
	titleClosed,
	unwrapUrl,
} from "./normalize";

const base: IcsEvent = {
	uid: "u",
	summary: "s",
	description: null,
	location: null,
	start: new Date("2026-03-25T10:00:00Z"), // JST 水 19:00
	end: new Date("2026-03-25T12:00:00Z"),
	allDay: false,
	rrule: null,
	exdates: [],
	recurrenceId: null,
	cancelled: false,
};

describe("parseEdenTitle", () => {
	it("先頭の「13-17」を時刻にして題から外す", () => {
		const r = parseEdenTitle(
			"13-17 司法試験勉強カフェ(ともしび@x)",
			new Date("2026-11-20T15:00:00Z"),
		);
		expect(r.title).toBe("司法試験勉強カフェ(ともしび@x)");
		expect(r.start?.toISOString()).toBe("2026-11-21T04:00:00.000Z");
		expect(r.end?.toISOString()).toBe("2026-11-21T08:00:00.000Z");
	});
	it("「19:30〜24」や「20時-2時」も読み、終了が開始より前なら翌日", () => {
		const r = parseEdenTitle(
			"20時-2時 深夜バー",
			new Date("2026-11-20T15:00:00Z"),
		);
		expect(r.start?.toISOString()).toBe("2026-11-21T11:00:00.000Z");
		expect(r.end?.toISOString()).toBe("2026-11-21T17:00:00.000Z");
		expect(
			parseEdenTitle(
				"19:30〜24 夜バー",
				new Date("2026-11-20T15:00:00Z"),
			).end?.toISOString(),
		).toBe("2026-11-21T15:00:00.000Z");
	});
	it("「17:30~」は開始だけ、「11-16時」が末尾にあっても読む", () => {
		const day = new Date("2026-11-20T15:00:00Z");
		const open = parseEdenTitle("17:30~ 下世話バー(トミー)", day);
		expect(open.title).toBe("下世話バー(トミー)");
		expect(open.start?.toISOString()).toBe("2026-11-21T08:30:00.000Z");
		expect(open.end).toBeNull();
		const suffix = parseEdenTitle(
			"昼　claude code触るカフェ　ささみ　11-16時",
			day,
		);
		expect(suffix.title).toBe("昼　claude code触るカフェ　ささみ");
		expect(suffix.start?.toISOString()).toBe("2026-11-21T02:00:00.000Z");
		expect(suffix.end?.toISOString()).toBe("2026-11-21T07:00:00.000Z");
		expect(parseEdenTitle("第88回 オフ会", day).start).toBeNull();
	});
	it("「21時半」は 21:30 として読み、「半」を題に残さない", () => {
		const day = new Date("2026-11-16T15:00:00Z");
		const r = parseEdenTitle(
			"19-21時半 人生のレールから外れちゃったよバー｜よっこい",
			day,
		);
		expect(r.title).toBe("人生のレールから外れちゃったよバー｜よっこい");
		expect(r.start?.toISOString()).toBe("2026-11-17T10:00:00.000Z");
		expect(r.end?.toISOString()).toBe("2026-11-17T12:30:00.000Z");
		const open = parseEdenTitle("18時半〜 友達マッチングBAR", day);
		expect(open.title).toBe("友達マッチングBAR");
		expect(open.start?.toISOString()).toBe("2026-11-17T09:30:00.000Z");
	});
	it("頭の「昼」に続く時刻も読む", () => {
		const day = new Date("2026-11-20T15:00:00Z");
		const r = parseEdenTitle("昼14-18時　横浜ワークスペース（ゆうこ）", day);
		expect(r.title).toBe("横浜ワークスペース（ゆうこ）");
		expect(r.start?.toISOString()).toBe("2026-11-21T05:00:00.000Z");
		expect(r.end?.toISOString()).toBe("2026-11-21T09:00:00.000Z");
		expect(
			parseEdenTitle("昼14時~19時　討論バー", day).end?.toISOString(),
		).toBe("2026-11-21T10:00:00.000Z");
	});

	it("時刻が無ければそのまま", () => {
		const r = parseEdenTitle("⚠️夜空いてます", new Date("2026-11-20T15:00:00Z"));
		expect(r.title).toBe("⚠️夜空いてます");
		expect(r.start).toBeNull();
	});
});

describe("storeHoursFor", () => {
	const day = new Date("2026-11-20T15:00:00Z"); // JST 11/21 0:00
	const namba = {
		hours: ["17:30", "23:00"],
		dayHours: ["13:00", "17:00"],
	} as const;

	it("時刻の無い会を店の営業時間に置く", () => {
		const r = storeHoursFor("初見歓迎バー｜ほうた店長", day, namba);
		expect(r?.start.toISOString()).toBe("2026-11-21T08:30:00.000Z");
		expect(r?.end.toISOString()).toBe("2026-11-21T14:00:00.000Z");
	});
	it("「昼」の会は昼の営業時間に置き、昼の営業時間が無い店では置かない", () => {
		const r = storeHoursFor("昼:唐揚げバー　byあずき", day, namba);
		expect(r?.start.toISOString()).toBe("2026-11-21T04:00:00.000Z");
		expect(r?.end.toISOString()).toBe("2026-11-21T08:00:00.000Z");
		expect(
			storeHoursFor("(昼)羊毛フェルト触りたいバー", day, {
				hours: ["17:00", "23:00"],
			}),
		).toBeNull();
	});
	it("閉店が開店以前なら翌日", () => {
		const r = storeHoursFor("深夜バー", day, { hours: ["20:00", "02:00"] });
		expect(r?.end.toISOString()).toBe("2026-11-21T17:00:00.000Z");
	});
});

describe("unwrapUrl", () => {
	it("<a href> と Google のリダイレクトを剥がす", () => {
		expect(
			unwrapUrl(
				'<a href="https://www.kokuchpro.com/event/abc/">イベント概要</a>',
			),
		).toBe("https://www.kokuchpro.com/event/abc/");
		expect(
			unwrapUrl(
				'<a href="https://www.google.com/url?q=https://www.tekutekukai.org/&amp;sa=D&amp;source=calendar">x</a>',
			),
		).toBe("https://www.tekutekukai.org/");
		expect(unwrapUrl("ただの文")).toBeNull();
	});

	it("URL がいくつかあれば、告知のポストを先に取る", () => {
		const post = "https://x.com/chifly333_novel/status/2120000000000000000";
		expect(
			unwrapUrl(
				`主催：チーズフライささ美 @chifly333_novel X：https://x.com/chifly333_novel 正式名：メギド72を語るバー 告知：${post}`,
			),
		).toBe(post);
		// Google カレンダーが付けたリンクでも同じ
		expect(
			unwrapUrl(
				`X：<a href="https://x.com/someone">https://x.com/someone</a><br>告知：<a href="https://www.google.com/url?q=${post}&amp;sa=D">${post}</a>`,
			),
		).toBe(post);
		expect(
			unwrapUrl("https://example.com/shop https://misskey.io/notes/9abcdefgh1"),
		).toBe("https://misskey.io/notes/9abcdefgh1");
	});

	it("ポストが無ければ、「告知」と書かれた URL を先に取る", () => {
		expect(
			unwrapUrl("X：https://x.com/someone 告知：https://peatix.com/event/123"),
		).toBe("https://peatix.com/event/123");
		expect(
			unwrapUrl("https://x.com/someone https://peatix.com/event/123"),
		).toBe("https://x.com/someone");
	});

	it("文末の句読点や括弧は URL に入れない", () => {
		expect(unwrapUrl("告知（https://peatix.com/event/123）。")).toBe(
			"https://peatix.com/event/123",
		);
	});
});

describe("plainDescription", () => {
	it("タグを落とし、改行は残す", () => {
		expect(plainDescription("<b>初心者</b>歓迎\n\n\n\n持ち込み  可")).toBe(
			"初心者歓迎\n\n持ち込み 可",
		);
		expect(
			plainDescription("18時から<br>チャージ 500 円<br />スタッフ 2 人"),
		).toBe("18時から\nチャージ 500 円\nスタッフ 2 人");
	});
	it("長い説明も省略しない（上限は 5000 字）", () => {
		expect(plainDescription("あ".repeat(300))).toBe("あ".repeat(300));
		expect(plainDescription("あ".repeat(6000))).toBe(`${"あ".repeat(5000)}…`);
	});
	it("リンクにされた URL は、URL のまま残す", () => {
		expect(
			plainDescription(
				'告知：<a href="https://www.google.com/url?q=https://x.com/a/status/1">https://x.com/a/status/1</a>',
			),
		).toBe("告知：https://x.com/a/status/1");
	});
	it("リンクだけ・空の説明は載せない", () => {
		expect(
			plainDescription('<a href="https://example.com/">概要</a>'),
		).toBeNull();
		expect(plainDescription("  ")).toBeNull();
		expect(plainDescription(null)).toBeNull();
	});
});

describe("plainDescription（店の内輪の覚え書きを載せない）", () => {
	it("名前や連絡の経路だけの切れ端は載せない", () => {
		expect(plainDescription("たんぺ\nむい")).toBeNull();
		expect(plainDescription("圭先生\n塩川DM")).toBeNull();
		expect(plainDescription("エデン\n@root10_0522")).toBeNull();
		expect(plainDescription("鍵1430")).toBeNull();
		expect(plainDescription("LINE")).toBeNull();
	});
	it("ラベルのある短い説明は載せる", () => {
		expect(plainDescription("主催: うなぎくん")).toBe("主催: うなぎくん");
	});
	it("覚え書きの行と、未確認の但し書きだけを落とす", () => {
		expect(
			plainDescription(
				"主催：ニキ（X ID未確認）\nスタッフ:マジカル\n鍵 1430\n塩川DM\nみんなで鍋を囲む会です。",
			),
		).toBe("主催：ニキ\nみんなで鍋を囲む会です。");
	});
	it("電話番号・メールアドレス・Google Meet の行は落とす", () => {
		expect(
			plainDescription(
				"ボードゲームを持ち寄る会です。\n連絡先 090-1234-5678\nyoyaku@example.com まで\nGoogle Meet に参加: https://meet.google.com/abc-defg-hij",
			),
		).toBe("ボードゲームを持ち寄る会です。");
	});
	it("ポストの URL の番号は電話番号とみなさない", () => {
		expect(
			plainDescription("告知：https://x.com/a/status/2130652598604869884"),
		).toBe("告知：https://x.com/a/status/2130652598604869884");
	});
});

describe("unwrapUrl（会議の URL）", () => {
	it("Google Meet の URL は告知にしない", () => {
		expect(
			unwrapUrl("Google Meet に参加: https://meet.google.com/abc-defg-hij"),
		).toBeNull();
	});
});

describe("hostHandleUrl", () => {
	it("題に書かれた主催の X の ID を、プロフィールの URL にする", () => {
		expect(hostHandleUrl("発達カフェ(れん@hanatogohanto)")).toBe(
			"https://x.com/hanatogohanto",
		);
		expect(hostHandleUrl("〇〇はいいぞバー(かいと＠IMADAKEnoOMOIDE）")).toBe(
			"https://x.com/IMADAKEnoOMOIDE",
		);
	});
	it("場所の @ 、メールアドレス、Misskey の宛先は読まない", () => {
		expect(hostHandleUrl("タロットと流しの歌唄い@ミルズ大阪店")).toBeNull();
		expect(hostHandleUrl("予約は yoyaku@example.com")).toBeNull();
		expect(hostHandleUrl("@name@misskey.io")).toBeNull();
		expect(hostHandleUrl("クリスマス会")).toBeNull();
	});
});

describe("describedTime", () => {
	const day = new Date("2026-12-19T15:00:00Z"); // JST 12/20 0:00
	it("「時間：」の行と、時刻だけの行を読む", () => {
		const a = describedTime("主催：澪\n時間：13:00〜17:00\n正式名：漢検", day);
		expect(a?.start.toISOString()).toBe("2026-12-20T04:00:00.000Z");
		expect(a?.end?.toISOString()).toBe("2026-12-20T08:00:00.000Z");
		const b = describedTime("さとし https://x.com/s\n17:00-23:00", day);
		expect(b?.start.toISOString()).toBe("2026-12-20T08:00:00.000Z");
		expect(b?.end?.toISOString()).toBe("2026-12-20T14:00:00.000Z");
	});
	it("「 / 」で 1 行に並べた説明からも読む", () => {
		const a = describedTime("主催：ユウ / 時間：18:00〜23:00 / 正式名：N", day);
		expect(a?.start.toISOString()).toBe("2026-12-20T09:00:00.000Z");
	});
	it("終わりの無い時刻、翌日にまたぐ時刻", () => {
		const a = describedTime("時間：15:00〜", day);
		expect(a?.start.toISOString()).toBe("2026-12-20T06:00:00.000Z");
		expect(a?.end).toBeNull();
		const b = describedTime("※21時~翌5時", day);
		expect(b?.start.toISOString()).toBe("2026-12-20T12:00:00.000Z");
		expect(b?.end?.toISOString()).toBe("2026-12-20T20:00:00.000Z");
	});
	it("文の中の時刻や、日付らしい数字は読まない", () => {
		expect(
			describedTime("13時〜17時の飲み食べ放題の部は参加費5,000円。", day),
		).toBeNull();
		expect(describedTime("12-13", day)).toBeNull();
		expect(describedTime("30:00-99:00", day)).toBeNull();
		expect(describedTime(null, day)).toBeNull();
	});
});

describe("describedFee", () => {
	it("料金の行を拾う", () => {
		expect(
			describedFee(
				"レゴの会です。\n\nチャージ500円、ドリンク500円〜\n告知：https://x.com/a",
			),
		).toBe("チャージ500円、ドリンク500円〜");
		expect(
			describedFee("チャージ：500円\nアルコール：700円\nソフトドリンク：500円"),
		).toBe("チャージ：500円 / アルコール：700円 / ソフトドリンク：500円");
		expect(describedFee("・参加費 無料")).toBe("参加費 無料");
	});
	it("料金の語の無い金額や、長い文は拾わない", () => {
		expect(
			describedFee("プレゼント交換会は参加自由（予算2,000円）です。"),
		).toBeNull();
		expect(
			describedFee(
				"13時〜17時の飲み食べ放題の部は参加費5,000円。参加希望の方は主催者の告知をご確認ください。",
			),
		).toBeNull();
		expect(describedFee(null)).toBeNull();
	});
});

describe("describedTitle", () => {
	it("「正式名：」があれば、会の名前にする", () => {
		expect(
			describedTitle(
				"主催：澪\n正式名：漢検界隈忘年会バー\n告知：https://x.com/a",
			),
		).toBe("漢検界隈忘年会バー");
		expect(
			describedTitle(
				"主催：りり / X：https://x.com/w / 正式名：歳末 おひとり様互助会バー / 告知：https://x.com/w/status/1",
			),
		).toBe("歳末 おひとり様互助会バー");
		expect(describedTitle("主催：澪")).toBeNull();
	});
});

describe("expandOccurrences", () => {
	const from = new Date("2026-04-01T00:00:00Z");
	const to = new Date("2026-07-01T00:00:00Z");

	it("単発は範囲内なら 1 件、外なら 0 件", () => {
		expect(
			expandOccurrences(
				{ ...base, start: new Date("2026-05-01T10:00:00Z") },
				from,
				to,
			),
		).toHaveLength(1);
		expect(expandOccurrences(base, from, to)).toHaveLength(0);
	});

	it("毎月第4水曜を JST の曜日で展開し、EXDATE を除き、所要時間を保つ", () => {
		const occ = expandOccurrences(
			{
				...base,
				rrule: "FREQ=MONTHLY;WKST=SU;INTERVAL=1;BYDAY=4WE",
				exdates: [new Date("2026-04-22T10:00:00Z")],
			},
			from,
			to,
		);
		expect(occ.map((o) => o.start.toISOString())).toEqual([
			"2026-05-27T10:00:00.000Z",
			"2026-06-24T10:00:00.000Z",
		]);
		expect(occ[0].end?.toISOString()).toBe("2026-05-27T12:00:00.000Z");
		expect(occ[0].occurrenceKey).toBe("2026-05-27T10:00:00.000Z");
	});

	it("UNTIL（UTC）を越えない", () => {
		const occ = expandOccurrences(
			{ ...base, rrule: "FREQ=WEEKLY;WKST=SU;UNTIL=20260415T145959Z;BYDAY=WE" },
			from,
			to,
		);
		expect(occ.map((o) => o.start.toISOString())).toEqual([
			"2026-04-01T10:00:00.000Z",
			"2026-04-08T10:00:00.000Z",
			"2026-04-15T10:00:00.000Z",
		]);
	});
});

describe("titleBlocked", () => {
	it("題に断られた名前が入っていれば写さない", () => {
		expect(titleBlocked("やまだバー 19-23時", ["やまだ"])).toBe(true);
	});
	it("全角半角・大文字小文字・空白の違いは同じとみなす", () => {
		expect(titleBlocked("ＹＡＭＡＤＡ　ＢＡＲ", ["yamada bar"])).toBe(true);
		expect(titleBlocked("yamadabar", ["Yamada Bar"])).toBe(true);
	});
	it("入っていなければ写す", () => {
		expect(titleBlocked("たなかバー", ["やまだ"])).toBe(false);
	});
	it("空の語は何にも当てない", () => {
		expect(titleBlocked("たなかバー", ["", "  "])).toBe(false);
	});
});

describe("allDays", () => {
	it("JST の日付の初日から最終日までを、1 日ずつの終日の会にする", () => {
		const r = allDays("2026-11-22", "2026-11-24");
		expect(r.map((d) => d.date)).toEqual([
			"2026-11-22",
			"2026-11-23",
			"2026-11-24",
		]);
		expect(r[0].start.toISOString()).toBe("2026-11-21T15:00:00.000Z");
		expect(r[0].end.toISOString()).toBe("2026-11-22T15:00:00.000Z");
		expect(r[2].end.toISOString()).toBe("2026-11-24T15:00:00.000Z");
	});
});

describe("titleClosed", () => {
	it("休み・貸切・仮押さえの予定は、会ではない", () => {
		for (const t of [
			"休み",
			"お休み",
			"休みかも",
			"店休日",
			"臨時休業",
			"貸切",
			"貸切(クラス)",
			"貸切（あまっこ）",
			"昼:貸切",
			"友だちの結婚式に行くので休み",
			"仮4",
		])
			expect(titleClosed(t), t).toBe(true);
	});
	it("絵文字や記号で飾った休み、「休」「おやすみ」「休業日」「休館日」、予定ありの印も、会ではない", () => {
		for (const t of [
			"休",
			"休業日",
			"⚠️休業日",
			"一時休業",
			"休館",
			"休館日",
			"おやすみ",
			"やすみ",
			"おやすみ！",
			"おやすみ☺",
			"🛏休み🛏",
			"☺️定休☺️",
			"☺️定休☺️(交渉可)",
			"仮押さえ",
			"Busy",
		])
			expect(titleClosed(t), t).toBe(true);
	});
	it("題に「休み」が入るだけの会や、仮の会は載せる", () => {
		for (const t of [
			"夏休みバー",
			"ずる休み",
			"休み時間バー",
			"貸切列車を語るバー",
			"（仮）たきせさん",
			"独り身の天使さん(仮)",
			"[仮昼スイシさん]",
			"休符さん",
			"休学・休職バー",
			"お休みな雰囲気",
			"ゆる営業",
			"Busyな人のバー",
			"仕込みバー",
			"味噌の仕込み会",
		])
			expect(titleClosed(t), t).toBe(false);
	});
	it("店の仕込みの予定は、会ではない", () => {
		for (const t of ["仕込み", "仕込", "仕込み(年越しそば)", "昼:仕込み"])
			expect(titleClosed(t), t).toBe(true);
	});
});

describe("postFacts（告知のポストの本文から）", () => {
	it("日付に続く時刻を、その日の始まりからの分で返す", () => {
		expect(
			postFacts(
				"【本年最終開催】\n★12/17(木) 18時-23時\n★エデン日暮里 @EBE_Nippori",
			),
		).toEqual({ start: 1080, end: 1380 });
		expect(postFacts("12/26(土) 13-17時\nエデン日暮里")).toEqual({
			start: 780,
			end: 1020,
		});
		expect(postFacts("今月は20日の13時〜17時です！")).toEqual({
			start: 780,
			end: 1020,
		});
		// 飾り文字の数字
		expect(postFacts("𝟏𝟐.𝟐𝟓 (𝐅𝐫𝐢.) 𝟏𝟕:𝟎𝟎 - 𝟐𝟑:𝟎𝟎")).toEqual({
			start: 1020,
			end: 1380,
		});
		expect(postFacts("20時〜翌2時")).toEqual({ start: 1200, end: 1560 });
	});
	it("時刻がいくつもあるポスト（予定の一覧）や、時刻の無いポストからは読まない", () => {
		expect(postFacts("昼 13時-17時 / 夜 19時-23時")).toEqual({});
		expect(postFacts("12月16日にレゴバーをやります！")).toEqual({});
		expect(postFacts("12-13 に開催")).toEqual({});
		expect(postFacts(null)).toEqual({});
	});
	it("料金の行も読む", () => {
		expect(
			postFacts(
				// 末尾の短縮 URL（付けた画像）があっても読む
				"12/17(木) 18時-23時\nなお、Charge料は1000円となっております。 https://t.co/qXhZ5nxhRQ",
			),
		).toEqual({
			start: 1080,
			end: 1380,
			fee: "なお、Charge料は1000円となっております。",
		});
	});
});

describe("inheritInSeries", () => {
	const row = (over: object) => ({
		title: "初見さん歓迎バー",
		url: "https://shop.example/",
		feeText: null as string | null,
		fallbackUrl: true,
		...over,
	});
	it("同じ題の会のうち、主催の X や料金が書かれた回から、書かれていない回へ引き継ぐ", () => {
		const rows = [
			row({}),
			row({
				url: "https://x.com/matsuge/status/123",
				feeText: "チャージ500円",
				fallbackUrl: false,
			}),
			row({ title: "別の会" }),
		];
		inheritInSeries(rows);
		// ポストはその回の告知なので、プロフィールを引き継ぐ
		expect(rows[0].url).toBe("https://x.com/matsuge");
		expect(rows[0].feeText).toBe("チャージ500円");
		expect(rows[1].url).toBe("https://x.com/matsuge/status/123");
		expect(rows[2].url).toBe("https://shop.example/");
		expect(rows[2].feeText).toBeNull();
	});
	it("回によって主催や料金が違う会は、引き継がない", () => {
		const rows = [
			row({}),
			row({
				url: "https://x.com/aaaa",
				feeText: "チャージ500円",
				fallbackUrl: false,
			}),
			row({
				url: "https://x.com/bbbb",
				feeText: "参加費 無料",
				fallbackUrl: false,
			}),
		];
		inheritInSeries(rows);
		expect(rows[0].url).toBe("https://shop.example/");
		expect(rows[0].feeText).toBeNull();
	});
});

describe("inferStoreHours", () => {
	// JST の時刻で、時刻の分かっている会を作る
	const timed = (title: string, from: string, to: string | null, n: number) =>
		Array.from({ length: n }, (_, i) => {
			const day = `2026-12-${String(10 + i).padStart(2, "0")}`;
			return {
				title,
				start: new Date(`${day}T${from}:00+09:00`),
				end: to ? new Date(`${day}T${to}:00+09:00`) : null,
			};
		});
	it("時刻の分かっている会でいちばん多い時間を、店の営業時間とみなす", () => {
		expect(
			inferStoreHours([
				...timed("バー", "17:00", "22:00", 5),
				...timed("バー", "18:00", "23:00", 4),
				...timed("昼カフェ", "13:00", "17:00", 3),
			]),
		).toEqual({ hours: ["17:00", "22:00"], dayHours: ["13:00", "17:00"] });
	});
	it("日をまたぐ営業は、終わりを翌日の時刻で返す", () => {
		const late = timed("バー", "20:00", "23:00", 3).map((e) => ({
			...e,
			end: new Date(e.start.getTime() + 6 * 3_600_000),
		}));
		expect(inferStoreHours(late)).toEqual({ hours: ["20:00", "02:00"] });
	});
	it("会が少ない、時間がばらばら、終わりが無いときは決めない", () => {
		expect(inferStoreHours(timed("バー", "18:00", "23:00", 2))).toBeNull();
		expect(
			inferStoreHours([
				...timed("バー", "17:00", "22:00", 3),
				...timed("バー", "18:00", "23:00", 3),
				...timed("バー", "19:00", "24:00", 3),
			]),
		).toBeNull();
		expect(inferStoreHours(timed("バー", "18:00", null, 5))).toBeNull();
		expect(inferStoreHours([])).toBeNull();
	});
});

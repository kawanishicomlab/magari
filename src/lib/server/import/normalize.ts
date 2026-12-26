import { RRule, RRuleSet } from "rrule";
import { parsePost } from "../../post-embed";
import type { IcsEvent } from "./ics";

const JST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

export type Occurrence = {
	start: Date;
	end: Date | null;
	occurrenceKey: string;
};

// rrule は UTC で計算するので、JST の壁時計を UTC に見立てた「浮動」時刻で展開し、最後に戻す。
const toFloating = (d: Date) => new Date(d.getTime() + JST_OFFSET_MS);
const fromFloating = (d: Date) => new Date(d.getTime() - JST_OFFSET_MS);

export function expandOccurrences(
	ev: IcsEvent,
	from: Date,
	to: Date,
): Occurrence[] {
	const duration = ev.end ? ev.end.getTime() - ev.start.getTime() : null;
	if (!ev.rrule) {
		if (ev.start < from || ev.start >= to) return [];
		return [
			{
				start: ev.start,
				end: ev.end,
				occurrenceKey: ev.recurrenceId?.toISOString() ?? "",
			},
		];
	}
	const options = RRule.parseString(ev.rrule);
	options.dtstart = toFloating(ev.start);
	if (options.until) options.until = toFloating(options.until);
	const set = new RRuleSet();
	set.rrule(new RRule(options));
	for (const x of ev.exdates) set.exdate(toFloating(x));
	return set.between(toFloating(from), toFloating(to), true).map((f) => {
		const start = fromFloating(f);
		return {
			start,
			end: duration === null ? null : new Date(start.getTime() + duration),
			occurrenceKey: start.toISOString(),
		};
	});
}

// エデンの予定表は終日予定で、題に「13-17」「19:30〜24」「20時-2時」「17:30~」「11-16時」「19-21時半」のように時刻が書かれている。
// 時刻 1 つは 3 グループ（時、分、「時半」の半）。
const T = "(\\d{1,2})(?:[:：](\\d{2})|時(半))?";
const T_HOUR = "(\\d{1,2})(?:[:：](\\d{2}))?時(半)?";
const SEP = "\\s*[-〜~ー–−]\\s*";
// 頭の「昼」（横浜の「昼14-18時」など）は時刻の前置きとして読み捨てる
const LEAD = "^[\\s(（]*(?:昼[\\s:：)）]*)?";
const PREFIX_RANGE = new RegExp(`${LEAD}${T}時?${SEP}${T}時?\\s*[)）]?\\s*`);
const PREFIX_OPEN = new RegExp(`${LEAD}${T}時?${SEP}[)）]?\\s*`);
const SUFFIX_RANGE = new RegExp(
	`\\s*[(（]?${T}時?${SEP}${T_HOUR}\\s*[)）]?\\s*$`,
);

export function parseEdenTitle(
	summary: string,
	dayStartJst: Date,
): { title: string; start: Date | null; end: Date | null } {
	const at = (h: string, mi: string | undefined, half: string | undefined) =>
		new Date(
			dayStartJst.getTime() + (+h * 60 + (mi ? +mi : half ? 30 : 0)) * 60_000,
		);
	const range = (m: RegExpExecArray, title: string) => {
		const start = at(m[1], m[2], m[3]);
		let end = at(m[4], m[5], m[6]);
		if (end <= start) end = new Date(end.getTime() + DAY_MS);
		return { title: title.trim() || summary, start, end };
	};
	let m = PREFIX_RANGE.exec(summary);
	if (m) return range(m, summary.slice(m[0].length));
	m = SUFFIX_RANGE.exec(summary);
	if (m) return range(m, summary.slice(0, m.index));
	m = PREFIX_OPEN.exec(summary);
	if (m)
		return {
			title: summary.slice(m[0].length).trim() || summary,
			start: at(m[1], m[2], m[3]),
			end: null,
		};
	return { title: summary, start: null, end: null };
}

export type StoreHours = {
	hours: readonly [string, string];
	// 昼営業の時間（公式に書かれている店だけ）
	dayHours?: readonly [string, string];
};

// 時刻の無い 1 日の会を店の営業時間に置く。題に「昼」があれば昼の営業時間に置き、無い店では null（終日のまま）。
export function storeHoursFor(
	title: string,
	dayStartJst: Date,
	store: StoreHours,
): { start: Date; end: Date } | null {
	const slot = /昼/.test(title) ? store.dayHours : store.hours;
	if (!slot) return null;
	const at = (hm: string) => {
		const [h, m] = hm.split(":").map(Number);
		return new Date(dayStartJst.getTime() + (h * 60 + m) * 60_000);
	};
	const start = at(slot[0]);
	let end = at(slot[1]);
	if (end <= start) end = new Date(end.getTime() + DAY_MS);
	return { start, end };
}

// 営業時間の控え（sources.ts の storeHours）の無い店は、時刻の分かっている会でいちばん多い時間を営業時間とみなす。
// 会が 3 つに満たない、いちばん多い時間が 4 割に届かない（ばらばら）ときは決めない（時刻の無い会は終日のまま）
const INFER_MIN = 3;
const INFER_SHARE = 0.4;
export function inferStoreHours(
	timed: { title: string; start: Date; end: Date | null }[],
): StoreHours | null {
	const hm = (min: number) =>
		`${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
	const common = (list: typeof timed): [string, string] | null => {
		const counts = new Map<string, number>();
		for (const e of list) {
			if (!e.end) continue;
			const start =
				Math.floor((e.start.getTime() + JST_OFFSET_MS) / 60_000) % 1440;
			const span = (e.end.getTime() - e.start.getTime()) / 60_000;
			if (span <= 0 || span >= 1440) continue;
			const key = `${hm(start)}-${hm(start + span)}`;
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		const [top] = [...counts].sort((a, b) => b[1] - a[1]);
		if (!top || top[1] < INFER_MIN || top[1] < list.length * INFER_SHARE)
			return null;
		const [from, to] = top[0].split("-");
		return [from, to];
	};
	const hours = common(timed.filter((e) => !/昼/.test(e.title)));
	if (!hours) return null;
	const dayHours = common(timed.filter((e) => /昼/.test(e.title)));
	return dayHours ? { hours, dayHours } : { hours };
}

// 説明文のタグを落として、素の文にする。改行は残す。リンクだけの説明は使わない
export function descriptionText(description: string | null): string | null {
	if (!description || /^<a href/.test(description)) return null;
	return (
		description
			.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
			.replace(/<[^>]+>/g, "")
			.replace(/&nbsp;/g, " ")
			.replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">")
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'")
			.replace(/&amp;/g, "&")
			.replace(/[^\S\n]+/g, " ")
			.replace(/ ?\n ?/g, "\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim() || null
	);
}

// 予定表の説明には、店の内輪の覚え書き（予約の経路、鍵、当番、連絡先）が混じる。来る人に向けた文ではないので写さない。
// 電話番号・メールアドレス・会議の URL のある行も、公開の予定表に書かれていても写さない（連絡は告知のリンクから）
const PHONE =
	/(?<![\d/])0\d{1,4}[-(（ ]\d{1,4}[-)） ]\d{3,4}(?!\d)|(?<![\d/])0[5-9]0\d{8}(?!\d)/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const MEET = /meet\.google\.com|Google Meet|tel\.meet|support\.google\.com/;
const MEMO =
	/DM$|^LINE$|^鍵|^スタッフ\s*[:：]|^(入金|振込|支払い?|請求|連絡待ち|確認中)/;
export const HANDLE =
	/(?<![A-Za-z0-9_.])[@＠]([A-Za-z0-9_]{4,15})(?![A-Za-z0-9_.@])/;
// 来る人に向けた説明か: URL、ラベル（主催：）、金額、文の終わりがあるか、ある程度の長さがある。
// 名前が 1 つ 2 つ並ぶだけの説明（「たんぺ / むい」）は、誰に向けたものか分からないので載せない
const forReaders = (text: string) =>
	/https?:|[:：]|円|[。！!]/.test(text) ||
	text.replace(new RegExp(HANDLE, "g"), "").replace(/\s/g, "").length >= 10;

// 説明文は、タグを落とした全文を載せる（2026-12-13 に決めた。前は頭の 120 字だけだった。
// 告知や主催の名前が途中で切れると、かえって元の告知にたどり着けない）。
// 内輪の覚え書きの行は落とし、名前だけの切れ端しか無い説明は載せない
const DESCRIPTION_MAX = 5000;
export function plainDescription(description: string | null): string | null {
	const text = descriptionText(description)
		?.split("\n")
		.map((l) => l.replace(/\s*[（(][^（()）]*未確認[^（()）]*[)）]/g, ""))
		.filter(
			(l) => !MEMO.test(l) && !MEET.test(l) && !PHONE.test(l) && !EMAIL.test(l),
		)
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	if (!text || !forReaders(text)) return null;
	return text.length > DESCRIPTION_MAX
		? `${text.slice(0, DESCRIPTION_MAX)}…`
		: text;
}

// 題や説明に書かれた主催の X の ID（「れん@hanatogohanto」）を、プロフィールの URL にする。告知の URL が無い会のリンク先
// 題や説明に書かれた X の ID をぜんぶ（小文字で）
export const hostHandles = (text: string): string[] =>
	[...text.matchAll(new RegExp(HANDLE, "g"))].map((m) => m[1].toLowerCase());

export function hostHandleUrl(text: string): string | null {
	const handle = HANDLE.exec(text)?.[1];
	return handle ? `https://x.com/${handle}` : null;
}

// 説明に書かれた時刻。「時間：13:00〜17:00」か、時刻だけの行（「17:00-23:00」「※21時~翌5時」）を読む。
// 文の中の時刻は、会の時間とは限らないので読まない。「12-13」は日付かもしれないので、分か「時」のあるものだけ
const TIME_LABEL = /^[※・\s]*(?:(?:時間|日時|営業時間|OPEN)\s*[:：]\s*)?/i;
const LINE_RANGE = new RegExp(`^${T}時?${SEP}翌?${T}時?$`);
const LINE_OPEN = new RegExp(`^${T}時?${SEP}$`);
export function describedTime(
	text: string | null,
	dayStartJst: Date,
): { start: Date; end: Date | null } | null {
	const at = (h: string, mi?: string, half?: string) =>
		+h < 30 && +(mi ?? 0) < 60
			? new Date(
					dayStartJst.getTime() +
						(+h * 60 + (mi ? +mi : half ? 30 : 0)) * 60_000,
				)
			: null;
	for (const raw of text?.split(/\n| \/ /) ?? []) {
		const line = raw.replace(TIME_LABEL, "").trim();
		if (!/[:：時]/.test(line)) continue;
		const m = LINE_RANGE.exec(line) ?? LINE_OPEN.exec(line);
		if (!m) continue;
		const start = at(m[1], m[2], m[3]);
		if (!start) continue;
		if (m[4] === undefined) return { start, end: null };
		let end = at(m[4], m[5], m[6]);
		if (!end) continue;
		if (end <= start) end = new Date(end.getTime() + DAY_MS);
		return { start, end };
	}
	return null;
}

// 説明に書かれた料金の行（「チャージ500円、ドリンク500円〜」）。料金の語と金額がそろった短い行だけを拾う
const FEE =
	/(チャージ|charge|料金|参加費|会費|入場料|ドリンク|アルコール|フード).*?(\d[\d,，]*\s*円|無料)/i;
export function describedFee(text: string | null): string | null {
	const lines = (text?.split("\n") ?? [])
		.map((l) => l.replace(/^[・※\s]+/, "").trim())
		.filter((l) => l.length <= 40 && !/https?:/.test(l) && FEE.test(l));
	return lines.length ? lines.join(" / ").slice(0, 200) : null;
}

// 告知のポストの本文から読んだこと（events.post_facts）。本文そのものは持たず、読んだ項目だけを控える。
// start / end は、その日の始まり（JST 0 時）からの分
export type PostFacts = { start?: number; end?: number; fee?: string };

// ポストは文の中に時刻を書く（「12/17(木) 18時-23時」）ので、行を問わずに探す。
// 時刻がいくつもあるポストは予定の一覧かもしれないので、1 つだけのときに読む。飾り文字の数字は NFKC で素の数字にする
const POST_RANGE = new RegExp(
	`(?<![\\d/.:])${T}時?${SEP}翌?${T}時?(?![\\d/:])`,
	"g",
);
export function postFacts(text: string | null): PostFacts {
	if (!text) return {};
	// 末尾に付く短縮 URL（付けた画像の URL）は、行から外す
	const plain = text.normalize("NFKC").replace(/\s*https:\/\/t\.co\/\S+/g, "");
	const facts: PostFacts = {};
	const ranges = new Map<string, { start: number; end: number }>();
	for (const m of plain.matchAll(POST_RANGE)) {
		if (!/[:時]/.test(m[0])) continue;
		const at = (h: string, mi?: string, half?: string) =>
			+h * 60 + (mi ? +mi : half ? 30 : 0);
		if (+m[1] >= 30 || +m[4] >= 30 || +(m[2] ?? 0) >= 60 || +(m[5] ?? 0) >= 60)
			continue;
		const start = at(m[1], m[2], m[3]);
		let end = at(m[4], m[5], m[6]);
		if (end <= start) end += 24 * 60;
		ranges.set(`${start}-${end}`, { start, end });
	}
	if (ranges.size === 1) Object.assign(facts, [...ranges.values()][0]);
	const fee = describedFee(plain);
	if (fee) facts.fee = fee;
	return facts;
}

// 同じ題で何度も開かれる会は、主催の X や料金がある回にだけ書かれていることがある。書かれていない回へ引き継ぐ。
// 引き継ぐのはプロフィール（ポストはその回の告知）。回によって違うものは、どれが正しいか分からないので引き継がない
export const xProfile = (url: string | null) => {
	const user = url?.match(
		/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/status\/\d+)?\/?(?:\?.*)?$/,
	)?.[1];
	return user ? `https://x.com/${user}` : null;
};
export function inheritInSeries(
	rows: {
		title: string;
		url?: string | null;
		feeText?: string | null;
		fallbackUrl: boolean;
	}[],
): void {
	const series = new Map<string, typeof rows>();
	for (const r of rows) {
		const key = fold(r.title);
		series.set(key, [...(series.get(key) ?? []), r]);
	}
	const only = <T>(values: (T | null | undefined)[]) => {
		const set = new Set(values.filter((v) => v != null));
		return set.size === 1 ? [...set][0] : null;
	};
	for (const group of series.values()) {
		if (group.length < 2) continue;
		const profile = only(
			group.filter((r) => !r.fallbackUrl).map((r) => xProfile(r.url ?? null)),
		);
		const fee = only(group.map((r) => r.feeText));
		for (const r of group) {
			if (profile && r.fallbackUrl) r.url = profile;
			if (fee && !r.feeText) r.feeText = fee;
		}
	}
}

// 説明に「正式名：」があれば、会の名前（予定表の題は、店が縮めて書いていることがある）
export function describedTitle(text: string | null): string | null {
	for (const part of text?.split(/\n| \/ /) ?? []) {
		const name = /^正式名\s*[:：]\s*(.+)$/.exec(part.trim())?.[1].trim();
		if (name) return name;
	}
	return null;
}

// 説明文から告知ページの URL を取り出す。Google のリダイレクトは剥がす。
// URL がいくつかあれば、告知のポスト（X のポスト、Misskey のノート）、「告知」と書かれた URL、最初の URL の順に取る。
// ポストなら会のページに埋め込めて、付いている画像をフライヤーにできるので
export function unwrapUrl(description: string | null): string | null {
	if (!description) return null;
	// Google カレンダーがリンクにした説明は href を、素の文は URL の並びを読む
	const hrefs = [...description.matchAll(/href="([^"]+)"/g)];
	const found = hrefs.length
		? hrefs
		: [...description.matchAll(/(https?:\/\/[^\s<>"'）)」。、]+)/g)];
	const urls = found.flatMap((m) => {
		const url = cleanUrl(m[1]);
		return url
			? [
					{
						url,
						// 「告知：」のすぐあとの URL
						labeled: /告知[^\n<]{0,6}(<a\s[^>]*)?$/.test(
							description.slice(0, m.index),
						),
					},
				]
			: [];
	});
	const posts = urls.filter((u) => parsePost(u.url));
	return (
		(
			posts.find((u) => u.labeled) ??
			posts[0] ??
			urls.find((u) => u.labeled) ??
			urls[0]
		)?.url ?? null
	);
}

function cleanUrl(href: string): string | null {
	const raw = href.replace(/&amp;/g, "&");
	try {
		const u = new URL(raw);
		if (u.hostname === "www.google.com" && u.pathname === "/url")
			return u.searchParams.get("q") ?? raw;
		// 会議の URL（Google カレンダーが足す Meet）は告知ではない
		if (MEET.test(u.hostname)) return null;
		return u.toString();
	} catch {
		return null;
	}
}

// 載せないでと言われた主催の名前（運営が控えた語）が題に入っている会は写さない。
// 全角半角・大文字小文字・空白の違いは同じとみなす
export const fold = (s: string) =>
	s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function titleBlocked(title: string, phrases: string[]): boolean {
	const t = fold(title);
	return phrases.some((p) => {
		const f = fold(p);
		return f !== "" && t.includes(f);
	});
}

// 店が休みの日、貸切、仮押さえ（「仮4」）、仕込みの予定。会ではないので載せないが、その日は埋まっている（run.ts が日だけを控える）。
// 題に「休み」が入るだけの会（夏休みバー）は会なので、題の形で見分ける
const CLOSED = [
	/^(昼[\s:：]*)?(臨時|一時)?(お休み|おやすみ|休み|やすみ|店休日?|定休日?|休業日?|休館日?|休|仮押さ?え|貸し?切り?|仕込み?)(かも|です|予定)?([\s(（[【\p{Extended_Pictographic}].*)?$/u,
	/(ので|のため|につき|により)お?休み(です|ます)?[。!！]*$/,
	/^仮\s*\d+$/,
	// 中身を出さない設定の予定表が、題の代わりに出す印
	/^busy$/i,
];
// 題の前後の飾り（絵文字、記号）は外して見る（「☺️定休☺️」「おやすみ！」）
export const titleClosed = (title: string): boolean => {
	const t = title
		.normalize("NFKC")
		.replace(/^[^\p{L}\p{N}(（[【]+|[^\p{L}\p{N})）\]】]+$/gu, "");
	return CLOSED.some((r) => r.test(t));
};

// 題に語が入っている最初の団体（sources.ts の titles）。照らし方は titleBlocked と同じ
export const titleGroup = <T extends { titles: string[] }>(
	title: string,
	groups: T[],
): T | null => groups.find((g) => titleBlocked(title, g.titles)) ?? null;

// 手で書いた会（sources.ts の events）。JST の日付の from から to（その日を含む）まで、1 日ずつの終日の会にする
export function allDays(
	from: string,
	to: string,
): { date: string; start: Date; end: Date }[] {
	const days = [];
	for (
		let t = Date.parse(`${from}T00:00:00Z`);
		t <= Date.parse(`${to}T00:00:00Z`);
		t += DAY_MS
	) {
		const start = new Date(t - JST_OFFSET_MS);
		days.push({
			date: new Date(t).toISOString().slice(0, 10),
			start,
			end: new Date(start.getTime() + DAY_MS),
		});
	}
	return days;
}

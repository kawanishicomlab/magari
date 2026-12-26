// 会の作成・編集フォームの検証と変換。サーバー側の form action から使う（純粋関数）。
import { HANDLE_PATTERN, isValidHandle } from "./id";
import { VISIBILITIES, type Visibility } from "./visibility";

export type EventFormValues = {
	title: string;
	date: string; // YYYY-MM-DD（JST）
	endDate: string; // 何日も続く会の終わりの日（YYYY-MM-DD）。その日だけなら ''
	allDay: boolean;
	startTime: string; // HH:MM
	endTime: string; // HH:MM or ''
	space: string; // ハコの handle（@ は省略可）
	room: string; // ハコの中の区画
	locationName: string;
	locationAddress: string;
	onlineUrl: string;
	description: string;
	feeText: string;
	url: string;
	// どこまで流れるか（src/lib/visibility.ts）
	visibility: Visibility;
	// ハコの管理者が、主催本人でなく、ほかの人の会として載せる
	postedBySpace: boolean;
	// くわしい中身（住所・説明・料金）は告知のポストに置き、ここには入口だけ載せる
	detailsInPost: boolean;
	status: "published" | "draft";
};

// ほかのアプリの「共有」から受け取った URL（manifest.webmanifest の share_target。/new が告知の欄に入れる）。
// X などは、URL を url でなく text に、文と一緒に入れて渡す
export function sharedUrl(params: URLSearchParams): string {
	for (const raw of [params.get("url"), params.get("text")]) {
		const found = raw?.match(/https?:\/\/\S+/)?.[0];
		if (found && URL.canParse(found)) return found;
	}
	return "";
}

export const EMPTY_EVENT_FORM: EventFormValues = {
	title: "",
	date: "",
	endDate: "",
	allDay: false,
	startTime: "19:00",
	endTime: "",
	space: "",
	room: "",
	locationName: "",
	locationAddress: "",
	onlineUrl: "",
	description: "",
	feeText: "",
	url: "",
	visibility: "public",
	postedBySpace: false,
	detailsInPost: false,
	status: "published",
};

export type ParsedEvent = {
	title: string;
	startsAt: Date;
	endsAt: Date | null;
	allDay: boolean;
	// ハコの handle。保存時に actors.id に解決する
	spaceHandle: string | null;
	// ハコの中の区画。保存時にハコの間取りと照らす（pickRoom）
	room: string | null;
	locationName: string | null;
	locationAddress: string | null;
	onlineUrl: string | null;
	description: string | null;
	feeText: string | null;
	url: string | null;
	visibility: EventFormValues["visibility"];
	postedBySpace: boolean;
	detailsInPost: boolean;
	status: EventFormValues["status"];
};

const DAY_MS = 86_400_000;
const jst = (date: string, time: string) =>
	new Date(`${date}T${time}:00+09:00`);
const nullable = (s: string) => (s.trim() ? s.trim() : null);

export function readEventForm(
	get: (name: string) => string | null,
): EventFormValues {
	const s = (name: string) => (get(name) ?? "").trim();
	const pick = <T extends string>(
		name: string,
		allowed: readonly T[],
		fallback: T,
	): T =>
		(allowed as readonly string[]).includes(s(name))
			? (s(name) as T)
			: fallback;
	return {
		title: s("title"),
		date: s("date"),
		endDate: s("endDate"),
		allDay: get("allDay") !== null,
		startTime: s("startTime"),
		endTime: s("endTime"),
		space: s("space"),
		room: s("room"),
		locationName: s("locationName"),
		locationAddress: s("locationAddress"),
		onlineUrl: s("onlineUrl"),
		description: s("description"),
		feeText: s("feeText"),
		url: s("url"),
		visibility: pick("visibility", VISIBILITIES, "public"),
		postedBySpace: get("postedBySpace") !== null,
		detailsInPost: get("detailsInPost") !== null,
		status: pick("status", ["published", "draft"], "published"),
	};
}

export function parseEventForm(
	v: EventFormValues,
	// ほかの人の会に、元の告知の URL が要るか。運営者が店の許しを得て代わりに載せるときだけ要らない
	urlRequired = true,
): { ok: true; event: ParsedEvent } | { ok: false; error: string } {
	if (!v.title) return { ok: false, error: "題を入れてください" };
	if (v.title.length > 200)
		return { ok: false, error: "題が長すぎます（200 文字まで）" };
	if (
		!/^\d{4}-\d{2}-\d{2}$/.test(v.date) ||
		Number.isNaN(jst(v.date, "00:00").getTime())
	)
		return { ok: false, error: "日付が正しくありません" };
	if (
		v.endDate &&
		(!/^\d{4}-\d{2}-\d{2}$/.test(v.endDate) ||
			Number.isNaN(jst(v.endDate, "00:00").getTime()))
	)
		return { ok: false, error: "終わりの日が正しくありません" };
	if (v.endDate && v.endDate < v.date)
		return { ok: false, error: "終わりの日が、始まりの日より前です" };
	// 何日も続く会の終わりの日。始まりと同じ日なら、その日だけの会
	const until = v.endDate > v.date ? v.endDate : null;

	let startsAt: Date;
	let endsAt: Date | null;
	if (v.allDay) {
		startsAt = jst(v.date, "00:00");
		endsAt = new Date(jst(until ?? v.date, "00:00").getTime() + DAY_MS);
	} else {
		if (!/^\d{2}:\d{2}$/.test(v.startTime))
			return { ok: false, error: "開始時刻が正しくありません" };
		startsAt = jst(v.date, v.startTime);
		if (v.endTime) {
			if (!/^\d{2}:\d{2}$/.test(v.endTime))
				return { ok: false, error: "終了時刻が正しくありません" };
			endsAt = jst(until ?? v.date, v.endTime);
			// 深夜営業: 終了が開始以前なら翌日
			if (endsAt <= startsAt) endsAt = new Date(endsAt.getTime() + DAY_MS);
		} else if (until) {
			return {
				ok: false,
				error:
					"終わりの日を入れたら、終了の時刻も入れてください（時刻を決めないなら終日に）",
			};
		} else {
			endsAt = null;
		}
	}
	for (const [label, value] of [
		["オンライン URL", v.onlineUrl],
		["告知 URL", v.url],
	] as const) {
		if (value && !/^https?:\/\/\S+$/.test(value))
			return { ok: false, error: `${label} は http(s):// から始めてください` };
	}
	const spaceHandle = v.space.replace(/^@/, "").toLowerCase() || null;
	if (spaceHandle && !HANDLE_PATTERN.test(spaceHandle))
		return { ok: false, error: "ハコの ID は @ に続く小文字の英数字と _" };
	if (v.room && !spaceHandle)
		return { ok: false, error: "区画は、ハコを書いたときだけ選べます" };
	if (v.description.length > 10000)
		return { ok: false, error: "説明が長すぎます" };
	// ほかの人の会は、もう公開されている告知があるものだけ。載せるのは題・日時・場所（ハコと区画）・元の告知へのリンクだけ
	const others = v.postedBySpace;
	if (others && !spaceHandle)
		return {
			ok: false,
			error: "ほかの人の会は、自分が管理しているハコを書いて載せてください",
		};
	if (others && urlRequired && !v.url)
		return {
			ok: false,
			error: "ほかの人の会は、元の告知の URL を入れてください",
		};
	// くわしい中身を告知のポストに置く会は、住所・オンラインの URL・説明・料金を預からない。
	// 誰が読めるかは、そのポストの公開範囲（X の鍵、Misskey のフォロワー限定）が決める
	const inPost = !others && v.detailsInPost;
	if (inPost && !v.url)
		return {
			ok: false,
			error:
				"くわしくは告知のポストで、にするなら、告知の URL を入れてください",
		};
	const bare = others || inPost;

	return {
		ok: true,
		event: {
			title: v.title,
			startsAt,
			endsAt,
			allDay: v.allDay,
			spaceHandle,
			room: nullable(v.room),
			locationName: others ? null : nullable(v.locationName),
			locationAddress: bare ? null : nullable(v.locationAddress),
			onlineUrl: bare ? null : nullable(v.onlineUrl),
			description: bare ? null : nullable(v.description),
			feeText: bare ? null : nullable(v.feeText),
			url: nullable(v.url),
			visibility: v.visibility,
			postedBySpace: others,
			detailsInPost: inPost,
			status: v.status,
		},
	};
}

// 会の区画を、ハコの間取りと照らす。間取りに無い区画は、選べる区画を添えて断る
export function pickRoom(
	space: { handle: string; rooms: string[] },
	room: string | null,
	// この間が、同じハコで前から持っている区画。ハコが間取りを直しても、開けてある間は前の名前のまま保存できる
	kept: string | null = null,
): { room: string | null } | { error: string } {
	if (!room || room === kept || space.rooms.includes(room)) return { room };
	if (!space.rooms.length)
		return {
			error: `@${space.handle} は間取りを分けていません。区画は空欄にしてください`,
		};
	return {
		error: `@${space.handle} の区画は${space.rooms.map((r) => `「${r}」`).join("")}です`,
	};
}

// 同じ ID の間がもう在るとき、それが今の送信の二度押しかどうか。
// 題・開始・状態が同じときだけ同じとみなす（戻って書き換えた送信を、成功に見せて捨てないため）
export function isSameSubmission(
	saved: { title: string; startsAt: Date; status: string },
	submitted: Pick<ParsedEvent, "title" | "startsAt" | "status">,
): boolean {
	return (
		saved.title === submitted.title &&
		saved.startsAt.getTime() === submitted.startsAt.getTime() &&
		saved.status === submitted.status
	);
}

// 編集して保存したあとの状態。中止した間は内容を直しても中止のまま（戻すのは「中止を取り消す」だけ）
export function statusAfterEdit(
	current: "draft" | "published" | "cancelled",
	submitted: EventFormValues["status"],
): "draft" | "published" | "cancelled" {
	return current === "cancelled" ? "cancelled" : submitted;
}

// handle と表示名（はじめての登録）
export function parseWelcomeForm(
	handle: string,
	name: string,
	// 空欄を埋めるもの（ログインしたアカウントから決めた ID と名前）。ログインの前に書いた人は、空のまま送れる
	account?: { handle: string; name: string },
): { ok: true; handle: string; name: string } | { ok: false; error: string } {
	const h = handle.trim().toLowerCase() || (account?.handle ?? "");
	const n = name.trim() || (account?.name ?? "");
	if (!h) return { ok: false, error: "自分のページの ID を入れてください" };
	if (!isValidHandle(h))
		return {
			ok: false,
			error: "ID は小文字の英数字と _ で 3〜20 文字。予約語は使えません",
		};
	if (!n || n.length > 50) return { ok: false, error: "表示名は 1〜50 文字" };
	return { ok: true, handle: h, name: n };
}

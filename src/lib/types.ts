// API（/api/*）が返す DTO。サーバーとクライアントで共有する。

import type { Room } from "./floor-plan";
import type { FlyerLook } from "./flyer";
import type { Visibility } from "./visibility";

export type ActorRef = {
	handle: string;
	name: string;
	kind: "person" | "space" | "group";
	// 一覧で名前の横に出す顔
	avatarUrl?: string | null;
};

export type EventSummary = {
	id: string;
	title: string;
	startsAt: string;
	endsAt: string | null;
	allDay: boolean;
	area: string | null;
	locationName: string | null;
	onlineUrl: string | null;
	space: ActorRef | null;
	// ハコの中の区画（カウンター、2階など）
	room: string | null;
	hosts: ActorRef[];
	// 主催が上げたフライヤー。無ければ自動のビラを描く
	flyerUrl: string | null;
	// 自動のビラの型と差し色（開けた人が選んだもの）。無ければ ID から決まる
	flyerLook: FlyerLook | null;
};

// 題などに書かれた @name のうち、イベントカレンダー◱にいる人。Misskey で共有するときの宛先に使う
export type ShareMention = {
	handle: string;
	// X の ID（@ なし）
	x: string | null;
	// @name@host
	fediverse: string | null;
};

export type EventDetail = EventSummary & {
	// 告知のポストに画像が何枚か付いていたときの、2 枚目からのフライヤー。会のページ（/api/events/{id}）だけが入れる
	moreFlyerUrls?: string[];
	description: string | null;
	url: string | null;
	source: string | null;
	// 写した会の告知が、誰かが知らせた、主催やお店のものと確かめられていないポスト（誰でも外せる）
	urlUnverified: boolean;
	// 告知が外され過ぎて、知らせを受け付けていない
	announceClosed: boolean;
	// 写した会の、告知のポストを X で探すリンク（絞り込みの強い順。src/lib/server/announce.ts の xSearchLinks）
	announceSearch?: {
		byDate: string | null;
		byTitle: string;
		byMedia: string | null;
	};
	locationAddress: string | null;
	// ハコで開く会の、ハコの住所（都道府県から）
	spaceAddress: string | null;
	feeText: string | null;
	status: "draft" | "published" | "cancelled";
	visibility: Visibility;
	// ハコの管理者が、主催本人でなく載せたほかの人の会（主催を持たない）
	postedBySpace: boolean;
	// くわしい中身は告知のポスト（url）にある。ここには入口だけ
	detailsInPost: boolean;
	// そのうち、管理者のいないハコに、運営が店の許しを得て代わりに載せた会
	byOperator: boolean;
	// 運営が非表示にしている（主催にだけ見える）
	hidden: boolean;
	// 主催がこの会の落書きの壁を開けていれば、その鍵（無ければ共有の地面）
	wall: string | null;
	mentions: ShareMention[];
	// 区画を指している会なら、ハコの見取り図（図の上でその区画を塗って見せる）
	plan: Room[];
	// 繰り返しの中の回なら、その決まりと前後の回
	series: EventSeriesInfo | null;
	// 会が入っている界隈（団体のページ）
	group: ActorRef | null;
};

export type SeriesOccurrence = {
	id: string;
	startsAt: string;
	cancelled: boolean;
};

export type EventSeriesInfo = {
	// 「毎週火曜」
	label: string;
	// 最後の回の日（決めていなければ null）
	until: string | null;
	prev: SeriesOccurrence | null;
	// この先の回（近い順に 4 つまで）
	next: SeriesOccurrence[];
};

export type ActorProfile = ActorRef & {
	id: string;
	// 管理者（人なら本人、ハコ・団体なら actor_members）がいるか。いなければ非公式のページとして名前だけを出す
	hasManager: boolean;
	avatarUrl: string | null;
	headerUrl: string | null;
	// ハコのポスター（管理者が上げた画像。貼る順）
	posterUrls: string[];
	summary: string | null;
	url: string | null;
	xHandle: string | null;
	// "name@host"。人はログインでつないだもの全部、ハコ・団体は欄の 1 つ
	misskey: string[];
	instagram: string | null;
	address: string | null;
	region: string | null;
	// 場のホームページ相当
	catch: string | null;
	facilities: string[];
	// 間取り（見取り図）。ハコの中の区画
	rooms: Room[];
	hours: string | null;
	closedDays: string | null;
	// ここで開けるには（ハコの管理者が書く案内）
	hostGuide: string | null;
	// 空いている日を出す曜日（"0123456" の一部）。null なら出さない
	openDays: string | null;
	// ハコのページがどこまで流れるか（人と団体は public）
	visibility: Visibility;
	// 店が休み・貸切の日（JST の日付）。予定表から控えたもので、会としては載せない
	busyDays: string[];
	access: string | null;
	operator: string | null;
	links: { label: string; url: string }[];
	// 管理者がこのページの落書きの壁を開けていれば、その鍵（無ければ共有の地面）
	wall: string | null;
	// ハコが入っている界隈（団体のページ。いくつでも）
	groups: ActorRef[];
	// 団体が束ねているハコ
	spaces: GroupSpace[];
};

export type GroupSpace = ActorRef & {
	region: string | null;
	// 管理者のいないハコ
	unofficial: boolean;
};

export type ActorPage = {
	actor: ActorProfile;
	events: EventSummary[];
	// これまでの間の新しいほうから数件（ページの下に出す）と、まだ先があるか
	past: EventSummary[];
	morePast: boolean;
};

// /@handle/past の 1 ページぶん。next は続きを取るときの before
export type ActorPast = {
	actor: ActorRef;
	// 管理者のいないハコ・団体のページか（検索に載せない）
	unofficial: boolean;
	events: EventSummary[];
	next: string | null;
};

// 「これから」と「これまで」の境目。始まってから 1 日は「これから」に残す
export const pastBefore = () => new Date(Date.now() - 86_400_000);

// ハコ一覧（/spaces）の 1 行
export type SpaceSummary = {
	handle: string;
	name: string;
	catch: string | null;
	summary: string | null;
	area: string | null;
	headerUrl: string | null;
	avatarUrl: string | null;
	// 管理者がいるか。いなければ一覧で「非公式」と出す
	hasManager: boolean;
	// 今から先の公開の間の数
	upcoming: number;
	// 今から先でいちばん近い公開の間の開始（ISO）。無ければ null
	nextAt: string | null;
	// ハコを載せた日時（ISO）
	createdAt: string;
	// 入っている界隈（団体のページ。いくつでも）。一覧の上の帯と、グループの相関図に使う
	groups: { handle: string; name: string; avatarUrl: string | null }[];
	// 間取り（floor-plan.ts の記法のまま。一覧の「間取り」で描く）。無ければ null
	floorPlan: string | null;
	// 一覧に出さないハコの公開範囲。運営者に見せる一覧（/api/spaces/all）にだけ入る
	visibility?: "home" | "unlisted";
};

// R2 に置いた画像の公開 URL
export const mediaUrl = (key: string | null | undefined): string | null =>
	key ? `/i/${key}` : null;

export const KIND_LABEL: Record<ActorRef["kind"], string> = {
	person: "人",
	space: "ハコ",
	group: "グループ",
};

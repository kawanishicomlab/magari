import { sql } from "drizzle-orm";
import {
	type AnySQLiteColumn,
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { shortId } from "#lib/id.ts";
import { VISIBILITIES } from "#lib/visibility.ts";
import type { PostFacts } from "../import/normalize.ts";
import { user } from "./auth-schema";

export * from "./auth-schema";

const timestamp = (name: string) => integer(name, { mode: "timestamp" });
const now = () => new Date();

// 人・場・団体。全員が同じ handle 名前空間を共有し /@handle で表示する。
// 将来 ActivityPub の Person / Organization / Group に対応させる。
export const actors = sqliteTable(
	"actors",
	{
		id: text("id").primaryKey().$defaultFn(shortId),
		handle: text("handle").notNull(),
		kind: text("kind", { enum: ["person", "space", "group"] }).notNull(),
		// person かつユーザー本人を表す Actor の場合に設定。登録時に自動作成する。
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		name: text("name").notNull(),
		// 紹介（Bio）。短いひとことでも、長い案内でも、この 1 つに書く。簡易記法（## 見出し、- 箇条書き、空行で段落）
		summary: text("summary"),
		// 外部（X / Misskey）のアイコン URL。ログイン時に写す
		avatarUrl: text("avatar_url"),
		headerKey: text("header_key"),
		// ハコのポスター（R2）。貼る順に並ぶ。会のフライヤーと同じく、縦横比は自由で切り抜かない
		posterKeys: text("poster_keys", { mode: "json" })
			.$type<string[]>()
			.notNull()
			.default([]),
		// 会を写してくる予定表（公開 iCal かフリカレ、TimeTree の公開カレンダーの URL）。引き取った管理者が編集画面で入れる。管理者のいないページには sources.ts の控えが入る
		calendarUrl: text("calendar_url"),
		// 予定表が続けて読めなかった回数（読めたら 0 に戻す）。続いたら運営に知らせる（import/alert.ts）
		calendarFails: integer("calendar_fails").notNull().default(0),
		url: text("url"),
		xHandle: text("x_handle"),
		// ハコ・団体の Misskey（"name@host"）。人はログインでつないだアカウントを出すので使わない
		misskey: text("misskey"),
		// space 向け。person/group は会ごとに場所を持つ。
		address: text("address"),
		region: text("region"),
		// 場のホームページ相当（saki-stand.com の上位互換）
		catch: text("catch"),
		facilities: text("facilities", { mode: "json" })
			.$type<string[]>()
			.notNull()
			.default([]),
		// 間取り（見取り図）。升目に区画の名前を並べた記法のまま持つ（src/lib/floor-plan.ts）。会はこの中の区画を名前で指せる（events.room）
		floorPlan: text("floor_plan"),
		hours: text("hours"),
		closedDays: text("closed_days"),
		// ここで開けるには（料金・持ち物・声のかけ方など）。ハコだけ
		hostGuide: text("host_guide"),
		// 空いている日を出す曜日（"0123456" の一部。0=日）。null なら出さない（src/lib/vacancy.ts）
		openDays: text("open_days"),
		// 予定表にある、店が休み・貸切・仮押さえの日（JST の日付の並び）。会としては載せず、空きにも出さない。
		// 持つのは日付だけ（貸切の相手の名前などは写さない）。取り込みのたびに入れ替える
		busyDays: text("busy_days", { mode: "json" }).$type<string[]>(),
		access: text("access"),
		operator: text("operator"),
		instagram: text("instagram"),
		// 古い列（ハコが入っている界隈を 1 つだけ持っていた）。2026-12-27 に actor_groups へ移した。もう読み書きしない
		groupId: text("group_id").references((): AnySQLiteColumn => actors.id, {
			onDelete: "set null",
		}),
		// ハコのページがどこまで流れるか（src/lib/visibility.ts）。ハコだけが選ぶ（人と団体は public のまま）。
		// 決めるのはハコ自身の載る所だけで、ここで開かれる会は、会の公開範囲どおりに出る
		visibility: text("visibility", { enum: VISIBILITIES })
			.notNull()
			.default("public"),
		// 運営が非表示にした時刻。入っている間は、ページも、そこで開かれる会も公開しない
		hiddenAt: timestamp("hidden_at"),
		// hidden_at を入れたのが、店・団体の本人（/takedown/{handle}、src/lib/server/takedown.ts）。
		// private: 非公開にした。withdrawn: 取り下げた（写した会を消し、予定表も読まない）。本人が戻せる。
		// 運営が非表示にしたものは null で、本人には戻せない
		closedBySelf: text("closed_by_self", { enum: ["private", "withdrawn"] }),
		// 使わなくなった列（壁は wallClosed で見る）
		wallOpen: integer("wall_open", { mode: "boolean" })
			.notNull()
			.default(false),
		// このページだけの落書きの壁を閉じているか。壁ははじめから開いていて、管理者か運営が閉じる（閉じていれば描けない）
		wallClosed: integer("wall_closed", { mode: "boolean" })
			.notNull()
			.default(false),
		links: text("links", { mode: "json" })
			.$type<{ label: string; url: string }[]>()
			.notNull()
			.default([]),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
		updatedAt: timestamp("updated_at").notNull().$defaultFn(now),
	},
	(t) => [
		uniqueIndex("actors_handle_idx").on(t.handle),
		uniqueIndex("actors_user_idx").on(t.userId),
		index("actors_group_idx").on(t.groupId),
	],
);

// ハコが入っている界隈（団体）。ハコはいくつでも入れる。その団体のページに、このハコとここの会が並ぶ。人は入らない
export const actorGroups = sqliteTable(
	"actor_groups",
	{
		actorId: text("actor_id")
			.notNull()
			.references(() => actors.id, { onDelete: "cascade" }),
		groupId: text("group_id")
			.notNull()
			.references(() => actors.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [
		primaryKey({ columns: [t.actorId, t.groupId] }),
		index("actor_groups_group_idx").on(t.groupId),
	],
);

// 場・団体を管理するユーザー。person Actor は userId で本人を表すのでここには入らない。
export const actorMembers = sqliteTable(
	"actor_members",
	{
		actorId: text("actor_id")
			.notNull()
			.references(() => actors.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["owner", "editor"] })
			.notNull()
			.default("editor"),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [
		primaryKey({ columns: [t.actorId, t.userId] }),
		index("actor_members_user_idx").on(t.userId),
	],
);

// 定期開催（自助会など）。RRULE から events を先々まで展開する。
export const eventSeries = sqliteTable("event_series", {
	id: text("id").primaryKey().$defaultFn(shortId),
	rrule: text("rrule").notNull(),
	timezone: text("timezone").notNull().default("Asia/Tokyo"),
	until: timestamp("until"),
	// ここまでは展開済み。Cron が延ばす。
	expandedUntil: timestamp("expanded_until"),
	createdAt: timestamp("created_at").notNull().$defaultFn(now),
});

// 会。場（spaceActorId）は任意。場なし・オンライン・オフ会もここ。
export const events = sqliteTable(
	"events",
	{
		id: text("id").primaryKey().$defaultFn(shortId),
		title: text("title").notNull(),
		description: text("description"),
		startsAt: timestamp("starts_at").notNull(),
		endsAt: timestamp("ends_at"),
		allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
		status: text("status", { enum: ["draft", "published", "cancelled"] })
			.notNull()
			.default("draft"),
		// public: 一覧に出る / unlisted: URL を知る人だけ
		// どこまで流れるか（src/lib/visibility.ts）
		visibility: text("visibility", { enum: VISIBILITIES })
			.notNull()
			.default("public"),
		spaceActorId: text("space_actor_id").references(() => actors.id, {
			onDelete: "set null",
		}),
		// ハコの中の区画（actors.floor_plan に書かれた区画の名前）。名前で持つので、ハコが間取りを直しても開けてある会はそのまま
		room: text("room"),
		locationName: text("location_name"),
		locationAddress: text("location_address"),
		// 絞り込み用のエリア。都道府県名（接尾辞なし）か「オンライン」
		area: text("area"),
		onlineUrl: text("online_url"),
		// 外部の告知ページ（こくちーず、X のポストなど）
		url: text("url"),
		// 写した会の告知の URL を、ハコの管理者か運営者が差し替えたもの。入っていれば url の代わりに出す。
		// 取り込みは触らない（url は予定表の説明から拾うので、毎時書き戻される）
		urlOverride: text("url_override"),
		// url_override が、誰かが知らせた、機械では確かめられなかったポスト（src/lib/server/announce.ts）。
		// 誰でも外せて、確かめられたポストで置き換えられる
		urlUnverified: integer("url_unverified", { mode: "boolean" })
			.notNull()
			.default(false),
		// 確かめられなかった告知が外された回数。3 回で、知らせを受け付けなくなる（貼り替え合いを止める）
		urlRemovals: integer("url_removals").notNull().default(0),
		feeText: text("fee_text"),
		coverKey: text("cover_key"),
		// 写した会で、フライヤーを写した（写そうとした）告知の URL。url がここと違えば、取り込みが写し直す。
		// 画像の無いポストを毎時たずね直さないための控え
		flyerUrl: text("flyer_url"),
		// 写した会で、告知のポスト（flyer_url）の本文から読んだ時刻と料金。本文そのものは持たない。
		// 取り込みが、予定表に時刻や料金の無い会に使う
		postFacts: text("post_facts", { mode: "json" }).$type<PostFacts>(),
		// 写した会で、告知のポストを X の API で最後に探した時刻（src/lib/server/announce-search.ts）。
		// 次に探すのは、ここから先のポストだけ（同じポストに 2 度払わない）
		announceSearchedAt: timestamp("announce_searched_at"),
		// url_override が、その検索で機械が載せたものなら、Clef が告知だと読んだ確率（0.5〜1）。
		// 人が決めたら（差し替えた、合っていると確かめた）消す。運営の画面で、機械が載せたものを見直すのに使う
		announceScore: real("announce_score"),
		// 機械が載せて、人に外されたポストの URL。同じポストを、二度と載せない
		announceRejected: text("announce_rejected", { mode: "json" }).$type<
			string[]
		>(),
		// 検索で見つけたが、告知とは言い切れなかったポスト（確率 0.2〜0.5）。「告知を知らせる」ページに出して、人に選んでもらう
		announceHints: text("announce_hints", { mode: "json" }).$type<
			{ url: string; score: number }[]
		>(),
		// 自動のビラの型と差し色（開けた人が選んだもの）。無ければ ID から決まる
		flyerVariant: text("flyer_variant"),
		flyerColor: text("flyer_color"),
		seriesId: text("series_id").references(() => eventSeries.id, {
			onDelete: "set null",
		}),
		createdByUserId: text("created_by_user_id").references(() => user.id, {
			onDelete: "set null",
		}),
		// ハコの管理者が、主催本人でなく載せたほかの人の会。主催（event_hosts）を持たず、そのハコの管理者が直す
		postedBySpace: integer("posted_by_space", { mode: "boolean" })
			.notNull()
			.default(false),
		// くわしい中身（住所・説明・料金）は告知のポスト（url）に置き、ここには入口だけ載せる。
		// 誰が読めるかは、そのポストの公開範囲が決める（フォローの関係も鍵も、こちらでは持たない）
		detailsInPost: integer("details_in_post", { mode: "boolean" })
			.notNull()
			.default(false),
		// 会が入っている界隈（団体）。1 つまで。その団体のページに、ハコをまたいで並ぶ。
		// 写した会は題の語で入り（sources.ts の titles）、本人の会は /e/{id}/group で入る
		groupId: text("group_id").references(() => actors.id, {
			onDelete: "set null",
		}),
		// 外部カレンダーから取り込んだ会。source は取り込み元の識別子、sourceUid は元の UID
		source: text("source"),
		sourceUid: text("source_uid"),
		// 運営が非表示にした時刻。入っている間は公開しない（主催には見える）
		hiddenAt: timestamp("hidden_at"),
		// 使わなくなった列（壁は wallClosed で見る）
		wallOpen: integer("wall_open", { mode: "boolean" })
			.notNull()
			.default(false),
		// この会だけの落書きの壁を閉じているか。壁ははじめから開いていて、編集できる人か運営が閉じる（閉じていれば描けない）
		wallClosed: integer("wall_closed", { mode: "boolean" })
			.notNull()
			.default(false),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
		updatedAt: timestamp("updated_at").notNull().$defaultFn(now),
	},
	(t) => [
		index("events_source_idx").on(t.source, t.startsAt),
		index("events_area_idx").on(t.area, t.startsAt),
		index("events_starts_idx").on(t.status, t.visibility, t.startsAt),
		index("events_space_idx").on(t.spaceActorId, t.startsAt),
		index("events_series_idx").on(t.seriesId, t.startsAt),
		index("events_group_idx").on(t.groupId, t.startsAt),
	],
);

// 主催 Actor。複数可（共同主催のオフ会）。
export const eventHosts = sqliteTable(
	"event_hosts",
	{
		eventId: text("event_id")
			.notNull()
			.references(() => events.id, { onDelete: "cascade" }),
		actorId: text("actor_id")
			.notNull()
			.references(() => actors.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["host", "cohost"] })
			.notNull()
			.default("host"),
	},
	(t) => [
		primaryKey({ columns: [t.eventId, t.actorId] }),
		index("event_hosts_actor_idx").on(t.actorId),
	],
);

// 主催どうしの関係のメモ（共演 NG・師弟・権威）。書いたページの管理者だけが見る（src/lib/server/host-moderations.ts）。
// 種別と相手は sealed に封じて持つ（src/lib/server/seal.ts）。客・参加者・スタッフのことは持たない
export const hostModerations = sqliteTable(
	"host_moderations",
	{
		id: text("id").primaryKey().$defaultFn(shortId),
		ownerActorId: text("owner_actor_id")
			.notNull()
			.references(() => actors.id, { onDelete: "cascade" }),
		sealed: text("sealed").notNull(),
		authorUserId: text("author_user_id").references(() => user.id, {
			onDelete: "set null",
		}),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [index("host_moderations_owner_idx").on(t.ownerActorId, t.createdAt)],
);

// 運営への連絡（掲載の取り下げ、ページの引き取りなど）。ログイン不要で送れる。
export const reports = sqliteTable(
	"reports",
	{
		id: text("id").primaryKey().$defaultFn(shortId),
		kind: text("kind", { enum: ["takedown", "claim", "other"] }).notNull(),
		// 対象のページや会（@handle や URL）。自由記述
		about: text("about"),
		name: text("name").notNull(),
		// 返信先。X や Misskey の ID（メールアドレスでもよい）
		contact: text("contact").notNull().default(""),
		body: text("body").notNull(),
		// 対応の記録: いつ対応したかと、何をしたかのメモ
		handledAt: timestamp("handled_at"),
		note: text("note"),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [index("reports_created_idx").on(t.createdAt)],
);

// 掲載を断られた handle。誰もこの handle のページを作れず、取り込みも飛ばす。
export const blockedHandles = sqliteTable("blocked_handles", {
	handle: text("handle").primaryKey(),
	note: text("note"),
	createdAt: timestamp("created_at").notNull().$defaultFn(now),
});

// 載せないでと言われた主催の名前。題にこの語が入った会は、取り込みで写さない。
export const blockedTitles = sqliteTable("blocked_titles", {
	phrase: text("phrase").primaryKey(),
	note: text("note"),
	createdAt: timestamp("created_at").notNull().$defaultFn(now),
});

// 自分の会を載せないと、本人が決めた主催の X の ID（小文字、@ なし。/takedown、src/lib/server/opt-out.ts）。
// X でログインした本人だけが入れ、外せる。題・説明・告知にこの ID が書かれた会は、取り込みで写さない
export const hostOptOuts = sqliteTable("host_opt_outs", {
	x: text("x").primaryKey(),
	createdAt: timestamp("created_at").notNull().$defaultFn(now),
});

// 落書き。1 行 = 1 回ぶんの線（src/lib/graffiti.ts の形）か、上塗りの印。誰が描いたかは持たない。
export const graffiti = sqliteTable(
	"graffiti",
	{
		id: text("id").primaryKey().$defaultFn(shortId),
		// どの壁か（wallKey）。空は共有の地面
		wall: text("wall").notNull().default(""),
		d: text("d").notNull(),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [
		index("graffiti_wall_idx").on(t.wall, t.createdAt),
		// 壁ごとの最後の上塗りを、線を読まずに引く
		index("graffiti_paint_idx").on(t.wall).where(sql`d = 'x'`),
	],
);

// 通知（Web Push）の届け先。1 行 = ログイン中の人が通知を入れた 1 台のブラウザ。
// 中身はブラウザが決めた宛先と鍵だけ（src/lib/server/push.ts）。配り先に断られたら消す
export const pushSubscriptions = sqliteTable(
	"push_subscriptions",
	{
		endpoint: text("endpoint").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		p256dh: text("p256dh").notNull(),
		auth: text("auth").notNull(),
		createdAt: timestamp("created_at").notNull().$defaultFn(now),
	},
	(t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

// ページと会が見られた回数（src/lib/views.ts）。1 行 = その日（JST）の合計。誰が見たかは持たない。
// 見せるのは管理者にだけ（編集画面）。公開のページには出さない
export const views = sqliteTable(
	"views",
	{
		kind: text("kind", { enum: ["actor", "event"] }).notNull(),
		// actors.id か events.id
		targetId: text("target_id").notNull(),
		// 2026-12-13
		day: text("day").notNull(),
		count: integer("count").notNull().default(0),
	},
	(t) => [primaryKey({ columns: [t.kind, t.targetId, t.day] })],
);

// 運営のアカウント（X。のちに Misskey）が毎日知らせる「きょうの会」の投稿（src/lib/server/digest-send.ts）。
// 1 行 = 1 本。送る前に全部を planned で入れ、1 本ずつ sending にしてから送る。
// sending のまま残った行は、送れたか分からない投稿（二重に出さないよう、やり直さない）
export const botPosts = sqliteTable(
	"bot_posts",
	{
		// 送り先。"x"
		channel: text("channel").notNull(),
		// JST の日付（2026-12-17）
		day: text("day").notNull(),
		seq: integer("seq").notNull(),
		text: text("text").notNull(),
		// 載せた会。掲載をやめた人の会を載せた投稿を消すのに使う
		eventIds: text("event_ids", { mode: "json" }).notNull().$type<string[]>(),
		state: text("state", {
			enum: ["planned", "sending", "sent", "failed", "deleted"],
		}).notNull(),
		// 送り先での投稿の ID
		postId: text("post_id"),
	},
	(t) => [primaryKey({ columns: [t.channel, t.day, t.seq] })],
);

// 告知を探して X の API で読んだポストの数（1 件ごとに料金がかかる）。1 行 = JST の 1 日。
// 1 日の上限と、残高の減り方の見込み（digest-send.ts の overspent）に使う
export const xReads = sqliteTable("x_reads", {
	day: text("day").primaryKey(),
	posts: integer("posts").notNull().default(0),
	// X に断られたので、その日はもう探さない（毎時たずね直して、毎時知らせない）
	stopped: integer("stopped", { mode: "boolean" }).notNull().default(false),
});

// 送り先ごとの、つないだアカウントと設定。1 行 = 1 つの送り先
export const botChannels = sqliteTable("bot_channels", {
	channel: text("channel").primaryKey(),
	// Misskey のサーバー（misskey.io など）と、つないだアカウントの ID。X では使わない
	host: text("host"),
	account: text("account"),
	// つないだアカウントのトークン（切ると null）。ログインの account 表と同じく、そのまま持つ
	accessToken: text("access_token"),
	refreshToken: text("refresh_token"),
	expiresAt: timestamp("expires_at"),
	// トークンを更新している実行がいる間の印（2 つが同時に更新すると、片方の更新用トークンが無効になる）
	refreshingUntil: timestamp("refreshing_until"),
	// 止めている間は投稿しない。トークンは残すので、掲載をやめた人の会の投稿は消せる
	paused: integer("paused", { mode: "boolean" }).notNull().default(false),
	// フライヤーを付けない。料金が見込みより減っていたら自動で立ち、運営者が /admin/bot で戻す
	imagesOff: integer("images_off", { mode: "boolean" }).notNull().default(true),
	// 残高の控え（ドル）と、控えた日。次に走るとき、減り方が見込みどおりかを見る
	balance: real("balance"),
	balanceDay: text("balance_day"),
});

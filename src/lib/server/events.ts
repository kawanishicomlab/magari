import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	ne,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { type LinkedSns, nameOnlyIfUnmanaged, shownSns } from "#lib/actor.ts";
import { compareArea, detectArea, fullAddress } from "#lib/area.ts";
import { planRooms, type Room } from "#lib/floor-plan.ts";
import { parseFlyerLook } from "#lib/flyer.ts";
import { wallKey } from "#lib/graffiti.ts";
import { ruleLabel } from "#lib/repeat.ts";
import { mentionHandles } from "#lib/share.ts";
import { actorSns } from "#lib/sns.ts";
import type { GroupSummary, Tag } from "#lib/tags.ts";
import {
	type ActorProfile,
	type ActorRef,
	type EventDetail,
	type EventSeriesInfo,
	type EventSummary,
	mediaUrl,
	type ShareMention,
} from "#lib/types.ts";
import { visibilitiesWhere } from "#lib/visibility.ts";
import { MAX_REMOVALS, xSearchLinks } from "./announce.ts";
import type { Db } from "./db/index.ts";
import {
	account,
	actorGroups,
	actorMembers,
	actors,
	eventHosts,
	eventSeries,
	events,
	user,
} from "./db/schema.ts";
import { SOURCES } from "./import/sources.ts";
import { canEditEvent } from "./me.ts";
import { allDayOpenAt } from "./open-now.ts";
import { getGroupRef, listGroupSpaces, listGroupsOf } from "./spaces.ts";

function selectEvents(db: Db) {
	return db
		.select({
			id: events.id,
			title: events.title,
			description: events.description,
			startsAt: events.startsAt,
			endsAt: events.endsAt,
			allDay: events.allDay,
			area: events.area,
			// 写した会の告知の URL は、差し替えがあればそちら
			url: sql<string | null>`coalesce(${events.urlOverride}, ${events.url})`,
			source: events.source,
			urlUnverified: events.urlUnverified,
			urlRemovals: events.urlRemovals,
			status: events.status,
			visibility: events.visibility,
			postedBySpace: events.postedBySpace,
			detailsInPost: events.detailsInPost,
			spaceActorId: events.spaceActorId,
			room: events.room,
			locationName: events.locationName,
			locationAddress: events.locationAddress,
			createdByUserId: events.createdByUserId,
			onlineUrl: events.onlineUrl,
			feeText: events.feeText,
			coverKey: events.coverKey,
			flyerVariant: events.flyerVariant,
			flyerColor: events.flyerColor,
			hiddenAt: events.hiddenAt,
			wallClosed: events.wallClosed,
			seriesId: events.seriesId,
			groupId: events.groupId,
			spaceHandle: actors.handle,
			spaceX: actors.xHandle,
			spaceName: actors.name,
			spaceKind: actors.kind,
			spaceAvatarUrl: actors.avatarUrl,
			spaceHeaderKey: actors.headerKey,
			spaceRegion: actors.region,
			spaceAddress: actors.address,
			spaceManaged: sql<number>`exists (select 1 from ${actorMembers} where ${actorMembers.actorId} = ${actors.id})`,
		})
		.from(events)
		.leftJoin(actors, eq(events.spaceActorId, actors.id))
		.$dynamic();
}
type Row = Awaited<ReturnType<typeof selectEvents>>[number];

// 運営が非表示にしていない会。会そのもの、ハコ（selectEvents が join している actors）、主催のどれかが
// 非表示なら公開しない
export const notHidden = (db: Db) =>
	and(
		isNull(events.hiddenAt),
		isNull(actors.hiddenAt),
		notInArray(
			events.id,
			db
				.select({ id: eventHosts.eventId })
				.from(eventHosts)
				.innerJoin(actors, eq(eventHosts.actorId, actors.id))
				.where(isNotNull(actors.hiddenAt)),
		),
	);

// 出してよい会。actorId があればそのページ（ofActor と合わせて、主催かハコのページ）、無ければ一覧
const listed = (actorId?: string) =>
	inArray(events.visibility, visibilitiesWhere(actorId ? "pages" : "lists"));

// 一覧の顔。ハコにアイコンが無ければ、ハコのページと同じく店の写真を丸く切り抜いて出す（小さい縮小版）
const faceUrl = (
	kind: ActorRef["kind"],
	avatarUrl: string | null,
	headerKey: string | null,
): string | null =>
	avatarUrl ??
	(kind === "space" && headerKey ? `${mediaUrl(headerKey)}?w=480` : null);

async function hostsByEvent(
	db: Db,
	eventIds: string[],
): Promise<Map<string, ActorRef[]>> {
	const map = new Map<string, ActorRef[]>();
	// D1 は 1 文の bind 変数が 100 までなので分割して引く
	const CHUNK = 90;
	for (let i = 0; i < eventIds.length; i += CHUNK) {
		const rows = await db
			.select({
				eventId: eventHosts.eventId,
				handle: actors.handle,
				name: actors.name,
				kind: actors.kind,
				avatarUrl: actors.avatarUrl,
				headerKey: actors.headerKey,
			})
			.from(eventHosts)
			.innerJoin(actors, eq(eventHosts.actorId, actors.id))
			.where(inArray(eventHosts.eventId, eventIds.slice(i, i + CHUNK)));
		for (const { eventId, headerKey, ...host } of rows) {
			map.set(eventId, [
				...(map.get(eventId) ?? []),
				{
					...host,
					avatarUrl: faceUrl(host.kind, host.avatarUrl, headerKey),
				},
			]);
		}
	}
	return map;
}

// 繰り返しの中の回なら、その決まりと前後の回。下書きと、運営が非表示にした回は並べない
async function seriesOf(db: Db, row: Row): Promise<EventSeriesInfo | null> {
	if (!row.seriesId) return null;
	const [series] = await db
		.select({ rrule: eventSeries.rrule, until: eventSeries.until })
		.from(eventSeries)
		.where(eq(eventSeries.id, row.seriesId))
		.limit(1);
	if (!series) return null;
	const shown = and(
		eq(events.seriesId, row.seriesId),
		ne(events.status, "draft"),
		isNull(events.hiddenAt),
	);
	const fields = {
		id: events.id,
		startsAt: events.startsAt,
		status: events.status,
	};
	const [prev, next] = await Promise.all([
		db
			.select(fields)
			.from(events)
			.where(and(shown, lt(events.startsAt, row.startsAt)))
			.orderBy(desc(events.startsAt))
			.limit(1),
		db
			.select(fields)
			.from(events)
			.where(and(shown, gt(events.startsAt, row.startsAt)))
			.orderBy(asc(events.startsAt))
			.limit(4),
	]);
	const occurrence = (o: (typeof prev)[number]) => ({
		id: o.id,
		startsAt: o.startsAt.toISOString(),
		cancelled: o.status === "cancelled",
	});
	return {
		label: ruleLabel(series.rrule, row.startsAt),
		// until は「この時刻より前の回まで」。画面には最後の回の日として出す
		until: series.until
			? new Date(series.until.getTime() - 1).toISOString()
			: null,
		prev: prev[0] ? occurrence(prev[0]) : null,
		next: next.map(occurrence),
	};
}

// 写した会の、告知のポストを X で探すリンク（会のページが、知らせる入口の隣に出す）
const announceSearchOf = (row: Row) =>
	row.source && !row.source.endsWith("/manual")
		? xSearchLinks({ ...row, spaceMisskey: null })
		: undefined;

function toDetail(
	row: Row,
	hosts: ActorRef[],
	mentions: ShareMention[] = [],
	series: EventSeriesInfo | null = null,
	plan: Room[] = [],
	group: ActorRef | null = null,
): EventDetail {
	return {
		series,
		group,
		id: row.id,
		title: row.title,
		description: row.description,
		startsAt: row.startsAt.toISOString(),
		endsAt: row.endsAt?.toISOString() ?? null,
		allDay: row.allDay,
		area: row.area,
		url: row.url,
		source: row.source,
		urlUnverified: row.urlUnverified,
		announceClosed: row.urlRemovals >= MAX_REMOVALS,
		status: row.status,
		visibility: row.visibility,
		postedBySpace: row.postedBySpace,
		detailsInPost: row.detailsInPost,
		byOperator: row.postedBySpace && !row.spaceManaged,
		hidden: row.hiddenAt !== null,
		wall: row.wallClosed ? null : wallKey("event", row.id),
		room: row.room,
		locationName: row.locationName,
		locationAddress: row.locationAddress,
		// ハコの住所（地図へのリンクに使う）
		spaceAddress: fullAddress(row.spaceRegion, row.spaceAddress),
		onlineUrl: row.onlineUrl,
		feeText: row.feeText,
		flyerUrl: mediaUrl(row.coverKey),
		flyerLook: parseFlyerLook(row.flyerVariant, row.flyerColor),
		space:
			row.spaceHandle && row.spaceName && row.spaceKind
				? {
						handle: row.spaceHandle,
						name: row.spaceName,
						kind: row.spaceKind,
						avatarUrl: faceUrl("space", row.spaceAvatarUrl, row.spaceHeaderKey),
					}
				: null,
		hosts,
		mentions,
		plan,
	};
}

// ログインでつないだ X と Misskey。人のページのバッジと、共有文のメンションに使う
export async function linkedSns(
	db: Db,
	userIds: string[],
): Promise<Map<string, LinkedSns>> {
	const out = new Map<string, LinkedSns>();
	if (!userIds.length) return out;
	const rows = await db
		.select({
			userId: account.userId,
			providerId: account.providerId,
			accountId: account.accountId,
			xUsername: user.xUsername,
		})
		.from(account)
		.innerJoin(user, eq(account.userId, user.id))
		.where(
			and(
				inArray(account.userId, userIds),
				inArray(account.providerId, ["twitter", "miauth"]),
			),
		);
	for (const r of rows) {
		const l = out.get(r.userId) ?? {
			hasX: false,
			x: r.xUsername,
			misskey: [],
		};
		if (r.providerId === "twitter") l.hasX = true;
		else l.misskey.push(r.accountId);
		out.set(r.userId, l);
	}
	return out;
}

// 区画を指している会なら、そのハコの見取り図（会のページで、区画を塗って見せる）
async function planOf(db: Db, row: Row): Promise<Room[]> {
	if (!row.room || !row.spaceHandle) return [];
	const [space] = await db
		.select({ floorPlan: actors.floorPlan })
		.from(actors)
		.where(eq(actors.handle, row.spaceHandle))
		.limit(1);
	return planRooms(space?.floorPlan ?? null);
}

// 共有文（題・場所）に書かれた @name と主催・管理者のいるハコのうち、イベントカレンダー◱にいる人の、ページに出している X と Fediverse
async function mentionsOf(
	db: Db,
	row: Row,
	hosts: ActorRef[],
): Promise<ShareMention[]> {
	const handles = [
		...new Set([
			...mentionHandles(
				[row.title, row.spaceName, row.locationName].filter(Boolean).join("\n"),
			),
			...hosts.map((h) => h.handle),
			// ハコは、管理者のいるページだけ（引き取っていない店に、共有のたびに通知を飛ばさない）
			...(row.spaceHandle && row.spaceManaged ? [row.spaceHandle] : []),
		]),
	];
	if (!handles.length) return [];
	const rows = await db
		.select({
			handle: actors.handle,
			kind: actors.kind,
			userId: actors.userId,
			xHandle: actors.xHandle,
			misskey: actors.misskey,
			links: actors.links,
		})
		.from(actors)
		.where(and(inArray(actors.handle, handles), isNull(actors.hiddenAt)));
	const linked = await linkedSns(
		db,
		rows.flatMap((a) => (a.kind === "person" && a.userId ? [a.userId] : [])),
	);
	return rows.map((a) => {
		const shown = shownSns(a, a.userId ? linked.get(a.userId) : undefined);
		return {
			handle: a.handle,
			x: shown.xHandle,
			fediverse:
				actorSns({ ...shown, instagram: null, links: a.links }).sns.find(
					(s) => s.kind === "misskey" || s.kind === "fediverse",
				)?.label ?? null,
		};
	});
}

function toSummary(detail: EventDetail): EventSummary {
	const {
		id,
		title,
		startsAt,
		endsAt,
		allDay,
		area,
		locationName,
		onlineUrl,
		space,
		room,
		hosts,
		flyerUrl,
		flyerLook,
	} = detail;
	return {
		id,
		title,
		startsAt,
		endsAt,
		allDay,
		area,
		locationName,
		onlineUrl,
		space,
		room,
		hosts,
		flyerUrl,
		flyerLook,
	};
}

// その Actor が場または主催の会。団体なら、束ねているハコで開かれる会と、団体に入っている会も。
// 束ねているハコの会は公開のものだけ（「ページだけ」の会は主催とハコのページまで。主催の選んでいない団体のページへは広げない）
function ofActor(db: Db, actorId: string) {
	return or(
		eq(events.spaceActorId, actorId),
		eq(events.groupId, actorId),
		and(
			eq(events.visibility, "public"),
			inArray(
				events.spaceActorId,
				db
					.select({ id: actorGroups.actorId })
					.from(actorGroups)
					.where(eq(actorGroups.groupId, actorId)),
			),
		),
		inArray(
			events.id,
			db
				.select({ id: eventHosts.eventId })
				.from(eventHosts)
				.where(eq(eventHosts.actorId, actorId)),
		),
	);
}

// Actor のこれまでの間。before より前に始まったものを、新しい順に
export async function listPastEvents(
	db: Db,
	opts: { actorId: string; before: Date; limit: number },
): Promise<EventSummary[]> {
	const rows = await selectEvents(db)
		.where(
			and(
				eq(events.status, "published"),
				listed(opts.actorId),
				lt(events.startsAt, opts.before),
				notHidden(db),
				ofActor(db, opts.actorId),
			),
		)
		.orderBy(desc(events.startsAt))
		.limit(opts.limit);
	const hosts = await hostsByEvent(
		db,
		rows.map((r) => r.id),
	);
	return rows.map((r) => toSummary(toDetail(r, hosts.get(r.id) ?? [])));
}

export async function listUpcomingEvents(
	db: Db,
	opts: {
		actorId?: string;
		// タグ（団体）で絞る。actorId と違って、出すのは一覧に出してよい会だけ
		groupId?: string;
		limit?: number;
		from?: Date;
		to?: Date;
		// from より前に始まって、まだ続いている複数日の会（丸 1 日より長い会）も入れる
		ongoing?: boolean;
	} = {},
): Promise<EventSummary[]> {
	const from = opts.from ?? new Date();
	const upcoming = and(
		eq(events.status, "published"),
		listed(opts.actorId),
		opts.ongoing
			? or(
					gte(events.startsAt, from),
					and(
						gt(events.endsAt, from),
						sql`${events.endsAt} - ${events.startsAt} > 86400`,
					),
				)
			: gte(events.startsAt, from),
		opts.to ? lt(events.startsAt, opts.to) : undefined,
		notHidden(db),
	);
	// actorId 指定時は、その Actor が場または主催の会に絞る
	const of = opts.actorId ?? opts.groupId;
	const where = of ? and(upcoming, ofActor(db, of)) : upcoming;

	// 始まりが同じ会は、ハコの名前の順（取り直すたびに入れ替わらないよう、最後は ID で決める）
	const rows = await selectEvents(db)
		.where(where)
		.orderBy(asc(events.startsAt), asc(actors.name), asc(events.id))
		.limit(opts.limit ?? 100);
	const hosts = await hostsByEvent(
		db,
		rows.map((r) => r.id),
	);
	return rows.map((r) => toSummary(toDetail(r, hosts.get(r.id) ?? [])));
}

// 言葉で絞る判定（match.ts）に読ませる会。一覧に出る、いま開いている会と to までに始まる会に、紹介文と料金を付けたもの。
export async function listEventsToRead(
	db: Db,
	to: Date,
	now = new Date(),
	// エリアで絞る（空なら絞らない）
	areas: string[] = [],
): Promise<EventDetail[]> {
	const rows = await selectEvents(db)
		.where(
			and(
				eq(events.status, "published"),
				listed(),
				or(gte(events.startsAt, now), gt(events.endsAt, now)),
				lt(events.startsAt, to),
				areas.length ? inArray(events.area, areas) : undefined,
				notHidden(db),
			),
		)
		.orderBy(asc(events.startsAt), asc(events.id))
		.limit(400);
	const hosts = await hostsByEvent(
		db,
		rows.map((r) => r.id),
	);
	return rows.map((r) => toDetail(r, hosts.get(r.id) ?? []));
}

// いま開いている会。始まっていて、まだ終わっていないもの（終わりの時刻が無い会は、開いているか分からないので入れない）。
// 終日の会は、店の営業時間のあいだだけ入れる（allDayOpenAt）。
// もうすぐ終わる順に並べる（いまから行って間に合うかで読める。何日も続く会は終わりが遠いので下へ行く）。
// 終わりが同じなら開いたばかりの会を先に、それも同じならハコの名前の順
export async function listOpenEvents(
	db: Db,
	now = new Date(),
	// タグ（団体）で絞る
	groupId?: string,
): Promise<EventSummary[]> {
	const rows = await selectEvents(db)
		.where(
			and(
				eq(events.status, "published"),
				listed(),
				lt(events.startsAt, now),
				gt(events.endsAt, now),
				notHidden(db),
				groupId ? ofActor(db, groupId) : undefined,
			),
		)
		.orderBy(
			asc(events.endsAt),
			desc(events.startsAt),
			asc(actors.name),
			asc(events.id),
		)
		.limit(100);
	const hosts = await hostsByEvent(
		db,
		rows.map((r) => r.id),
	);
	return rows
		.map((r) => toSummary(toDetail(r, hosts.get(r.id) ?? [])))
		.filter(
			(e) =>
				!e.allDay ||
				allDayOpenAt(
					e.title,
					SOURCES.find(
						(src) =>
							src.role === "space" && src.actor.handle === e.space?.handle,
					)?.storeHours,
					now,
				),
		)
		.slice(0, 20);
}

// タグ（?group=handle）の団体の ID。団体でないページや、運営が非表示にした団体は無いものとする
export async function tagId(db: Db, handle: string): Promise<string | null> {
	const [row] = await db
		.select({ id: actors.id })
		.from(actors)
		.where(
			and(
				eq(actors.handle, handle),
				eq(actors.kind, "group"),
				isNull(actors.hiddenAt),
			),
		)
		.limit(1);
	return row?.id ?? null;
}

// イベントの一覧に出すタグ: 今から先の会が入っている団体。会の多い順。
// ハコを束ねているだけの団体（系列）は出さない（そちらはハコの一覧のタグ）
export async function listTags(db: Db, now = new Date()): Promise<Tag[]> {
	const groups = alias(actors, "tag_group");
	const rows = await db
		.select({
			handle: groups.handle,
			name: groups.name,
			avatarUrl: groups.avatarUrl,
			upcoming: count(),
		})
		.from(events)
		.innerJoin(
			groups,
			and(eq(groups.id, events.groupId), isNull(groups.hiddenAt)),
		)
		.leftJoin(actors, eq(events.spaceActorId, actors.id))
		.where(
			and(
				eq(events.status, "published"),
				listed(),
				gte(events.startsAt, now),
				notHidden(db),
			),
		)
		.groupBy(groups.id);
	return rows.sort(
		(a, b) => b.upcoming - a.upcoming || a.name.localeCompare(b.name, "ja"),
	);
}

// つながりに数える会は、この日数だけ前から。1 度きりの会では結ばない
const TIE_DAYS = 180;
const TIE_MIN = 2;

// グループの一覧（/groups）。団体を、束ねているハコの数と、今から先の会の数を添えて並べる。
// 一覧に出さない団体（visibility）は出さず、ハコの数にも一覧に出さないハコは数えない
export async function listGroups(
	db: Db,
	now = new Date(),
): Promise<GroupSummary[]> {
	const lists = visibilitiesWhere("lists");
	const [groups, spaces, tags, held, hosted] = await Promise.all([
		db
			.select({
				id: actors.id,
				handle: actors.handle,
				name: actors.name,
				avatarUrl: actors.avatarUrl,
				headerKey: actors.headerKey,
				managed: sql<number>`exists (select 1 from ${actorMembers} where ${actorMembers.actorId} = ${actors.id})`,
			})
			.from(actors)
			.where(
				and(
					eq(actors.kind, "group"),
					isNull(actors.hiddenAt),
					inArray(actors.visibility, lists),
				),
			),
		db
			.select({ groupId: actorGroups.groupId, region: actors.region })
			.from(actorGroups)
			.innerJoin(actors, eq(actors.id, actorGroups.actorId))
			.where(
				and(
					eq(actors.kind, "space"),
					isNull(actors.hiddenAt),
					inArray(actors.visibility, lists),
				),
			),
		listTags(db, now),
		// 会でつながる団体（ハコを束ねない会のシリーズ）は、今から先の会のエリア
		db
			.select({ groupId: events.groupId, area: events.area })
			.from(events)
			.where(
				and(
					eq(events.status, "published"),
					inArray(events.visibility, lists),
					gte(events.startsAt, now),
					isNotNull(events.groupId),
					isNotNull(events.area),
				),
			)
			.groupBy(events.groupId, events.area),
		// つながり: 団体の会が、どの団体のハコで開かれてきたか（この半年と、今から先）
		db
			.select({
				groupId: events.groupId,
				hostId: actorGroups.groupId,
				held: count(),
			})
			.from(events)
			.innerJoin(actorGroups, eq(actorGroups.actorId, events.spaceActorId))
			.innerJoin(actors, eq(actors.id, events.spaceActorId))
			.where(
				and(
					eq(events.status, "published"),
					inArray(events.visibility, lists),
					isNull(events.hiddenAt),
					gte(events.startsAt, new Date(now.getTime() - TIE_DAYS * 86400_000)),
					ne(events.groupId, actorGroups.groupId),
					isNull(actors.hiddenAt),
					inArray(actors.visibility, lists),
				),
			)
			.groupBy(events.groupId, actorGroups.groupId),
	]);
	const handles = new Map(groups.map((g) => [g.id, g.handle]));
	const housed = new Map<string | null, number>();
	const areas = new Map<string | null, Set<string>>();
	const addArea = (groupId: string | null, area: string | null) => {
		if (!area) return;
		if (!areas.has(groupId)) areas.set(groupId, new Set());
		areas.get(groupId)?.add(area);
	};
	for (const s of spaces) {
		housed.set(s.groupId, (housed.get(s.groupId) ?? 0) + 1);
		addArea(s.groupId, detectArea(s.region));
	}
	for (const e of held) addArea(e.groupId, e.area);
	const upcoming = new Map(tags.map((t) => [t.handle, t.upcoming]));
	return groups
		.map(({ id, managed, headerKey, ...g }) => ({
			...g,
			headerUrl: headerKey ? mediaUrl(headerKey) : null,
			spaces: housed.get(id) ?? 0,
			areas: [...(areas.get(id) ?? [])].sort(compareArea),
			upcoming: upcoming.get(g.handle) ?? 0,
			unofficial: !managed,
			ties: hosted
				.filter((t) => t.groupId === id && t.held >= TIE_MIN)
				.flatMap((t) => {
					const handle = handles.get(t.hostId);
					return handle ? [{ handle, held: t.held }] : [];
				})
				.sort((a, b) => b.held - a.held || a.handle.localeCompare(b.handle)),
		}))
		.sort(
			(a, b) =>
				b.spaces - a.spaces ||
				b.upcoming - a.upcoming ||
				a.name.localeCompare(b.name, "ja"),
		);
}

export async function getEvent(
	db: Db,
	id: string,
): Promise<EventDetail | null> {
	const [row] = await selectEvents(db)
		.where(and(eq(events.id, id), notHidden(db)))
		.limit(1);
	if (!row || row.status === "draft") return null;
	const hosts = await hostsByEvent(db, [row.id]);
	const ownHosts = hosts.get(row.id) ?? [];
	return {
		...toDetail(
			row,
			ownHosts,
			await mentionsOf(db, row, ownHosts),
			await seriesOf(db, row),
			await planOf(db, row),
			row.groupId ? await getGroupRef(db, row.groupId) : null,
		),
		announceSearch: announceSearchOf(row),
	};
}

// 下書き・非公開も含めて、作成者か主催者（管理している Actor を含む）なら返す
export async function getEventForUser(
	db: Db,
	id: string,
	userId: string,
	actorIds: string[],
): Promise<EventDetail | null> {
	const [row] = await selectEvents(db).where(eq(events.id, id)).limit(1);
	if (!row) return null;
	const hostRows = await db
		.select({ actorId: eventHosts.actorId })
		.from(eventHosts)
		.where(eq(eventHosts.eventId, id));
	const hostIds = hostRows.map((h) => h.actorId);
	if (!canEditEvent(row, hostIds, userId, actorIds)) return null;
	const hosts = await hostsByEvent(db, [row.id]);
	const ownHosts = hosts.get(row.id) ?? [];
	return {
		...toDetail(
			row,
			ownHosts,
			await mentionsOf(db, row, ownHosts),
			await seriesOf(db, row),
			await planOf(db, row),
			row.groupId ? await getGroupRef(db, row.groupId) : null,
		),
		announceSearch: announceSearchOf(row),
	};
}

export async function getActorByHandle(
	db: Db,
	handle: string,
	// 開発環境で、取り込んだ見本のハコを紹介文つきで出す（nameOnlyIfUnmanaged）
	showSamples = false,
): Promise<ActorProfile | null> {
	const [row] = await db
		.select({
			id: actors.id,
			handle: actors.handle,
			kind: actors.kind,
			userId: actors.userId,
			name: actors.name,
			avatarUrl: actors.avatarUrl,
			headerKey: actors.headerKey,
			posterKeys: actors.posterKeys,
			summary: actors.summary,
			url: actors.url,
			xHandle: actors.xHandle,
			misskey: actors.misskey,
			instagram: actors.instagram,
			address: actors.address,
			region: actors.region,
			catch: actors.catch,
			facilities: actors.facilities,
			floorPlan: actors.floorPlan,
			hours: actors.hours,
			closedDays: actors.closedDays,
			hostGuide: actors.hostGuide,
			openDays: actors.openDays,
			visibility: actors.visibility,
			busyDays: actors.busyDays,
			access: actors.access,
			operator: actors.operator,
			links: actors.links,
			wallClosed: actors.wallClosed,
		})
		.from(actors)
		// 運営が非表示にしたページは、無いものとして扱う
		.where(and(eq(actors.handle, handle), isNull(actors.hiddenAt)))
		.limit(1);
	if (!row) return null;
	const [member] = await db
		.select({ userId: actorMembers.userId })
		.from(actorMembers)
		.where(eq(actorMembers.actorId, row.id))
		.limit(1);
	const { headerKey, posterKeys, userId, floorPlan, wallClosed, ...rest } = row;
	const [groups, spaces] = await Promise.all([
		row.kind === "space" ? listGroupsOf(db, row.id) : [],
		row.kind === "group" ? listGroupSpaces(db, row.id) : [],
	]);
	const linked =
		row.kind === "person" && userId
			? (await linkedSns(db, [userId])).get(userId)
			: undefined;
	return nameOnlyIfUnmanaged(
		{
			...rest,
			busyDays: rest.busyDays ?? [],
			rooms: planRooms(floorPlan),
			...shownSns(row, linked),
			hasManager: userId !== null || member !== undefined,
			headerUrl: mediaUrl(headerKey),
			posterUrls: posterKeys.map((k) => `/i/${k}`),
			wall: wallClosed ? null : wallKey("actor", row.id),
			groups,
			spaces,
		},
		showSamples,
	);
}

// 検索に出してよいページ（sitemap.xml 用）。ページ側で noindex にしているものは載せない:
// 写した会（source あり）、ハコが載せたほかの人の会、URL を知っている人だけの会と、管理者のいないページ
export async function listIndexable(db: Db): Promise<{
	events: { id: string; updatedAt: Date }[];
	actors: { handle: string; updatedAt: Date }[];
}> {
	const [eventRows, actorRows] = await Promise.all([
		db
			.select({ id: events.id, updatedAt: events.updatedAt })
			.from(events)
			.leftJoin(actors, eq(events.spaceActorId, actors.id))
			.where(
				and(
					eq(events.status, "published"),
					inArray(events.visibility, visibilitiesWhere("index")),
					isNull(events.source),
					eq(events.postedBySpace, false),
					notHidden(db),
				),
			)
			.orderBy(desc(events.startsAt))
			.limit(5000),
		db
			.select({ handle: actors.handle, updatedAt: actors.updatedAt })
			.from(actors)
			.where(
				and(
					isNull(actors.hiddenAt),
					inArray(actors.visibility, visibilitiesWhere("index")),
					or(
						isNotNull(actors.userId),
						inArray(
							actors.id,
							db.select({ id: actorMembers.actorId }).from(actorMembers),
						),
					),
				),
			)
			.limit(5000),
	]);
	return { events: eventRows, actors: actorRows };
}

import { redirect } from "@sveltejs/kit";
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNull,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
import { eventArea } from "#lib/area.ts";
import {
	type ParsedEvent,
	parseWelcomeForm,
	pickRoom,
} from "#lib/event-form.ts";
import { suggestHandle } from "#lib/id.ts";
import { withNext } from "#lib/next.ts";
import type { Db } from "./db/index.ts";
import { actorMembers, actors, eventHosts, events } from "./db/schema.ts";
import { isBlockedHandle } from "./moderation.ts";
import { resolveSpace } from "./spaces.ts";

export type MyActor = {
	id: string;
	handle: string;
	name: string;
	avatarUrl: string | null;
};

// ユーザー本人の Person アクター
export async function getActorForUser(
	db: Db,
	userId: string,
): Promise<MyActor | null> {
	const [row] = await db
		.select({
			id: actors.id,
			handle: actors.handle,
			name: actors.name,
			avatarUrl: actors.avatarUrl,
		})
		.from(actors)
		.where(eq(actors.userId, userId))
		.limit(1);
	return row ?? null;
}

// 小さなアイコン URL を大きいものに。X は _normal（48px）→ _400x400、Misskey のプロキシ縮小は元画像に。
export function largeAvatarUrl(url: string | null | undefined): string | null {
	if (!url) return null;
	if (/pbs\.twimg\.com/.test(url))
		return url.replace(/_normal(\.[a-z]+)$/i, "_400x400$1");
	try {
		const u = new URL(url);
		const original = u.searchParams.get("url");
		if (u.pathname.startsWith("/proxy/") && original) return original;
	} catch {
		return url;
	}
	return url;
}

// ログイン元のアイコンを写す（未設定か、小さい URL のままなら更新）
export async function syncAvatar(
	db: Db,
	actor: MyActor,
	image: string | null | undefined,
): Promise<MyActor> {
	const large = largeAvatarUrl(image);
	if (!large) return actor;
	if (actor.avatarUrl && largeAvatarUrl(actor.avatarUrl) === actor.avatarUrl)
		return actor;
	if (actor.avatarUrl === large) return actor;
	await db
		.update(actors)
		.set({ avatarUrl: large, updatedAt: new Date() })
		.where(eq(actors.id, actor.id));
	return { ...actor, avatarUrl: large };
}

// 主催が actorId だけの間。ほかに主催がいる間は含めない
export function soleHostedEventIds(
	rows: { eventId: string; actorId: string }[],
	actorId: string,
): string[] {
	const shared = new Set(
		rows.filter((r) => r.actorId !== actorId).map((r) => r.eventId),
	);
	return [
		...new Set(
			rows
				.filter((r) => r.actorId === actorId && !shared.has(r.eventId))
				.map((r) => r.eventId),
		),
	];
}

// アカウント削除: 本人が作った間、主催が本人だけの間、本人のアクターを消す。ユーザー本体は better-auth が消す。
// ほかに主催のいる間は消さず、本人が主催から外れるだけ（event_hosts はアクターの削除で消える）。
// 消した間（ID とフライヤーの画像）と、本人のページの画像（写真・ポスター）を返す。呼ぶ側が R2 から消す
export async function deleteMyData(
	db: Db,
	userId: string,
	actor: MyActor | null,
): Promise<{
	events: { id: string; coverKey: string | null }[];
	pageKeys: string[];
}> {
	const gone: { id: string; coverKey: string | null }[] = [];
	const pageKeys: string[] = [];
	const deleted = { id: events.id, coverKey: events.coverKey };
	if (actor) {
		const hosted = await db
			.select({ id: eventHosts.eventId })
			.from(eventHosts)
			.where(eq(eventHosts.actorId, actor.id));
		for (let i = 0; i < hosted.length; i += 90) {
			const ids = hosted.slice(i, i + 90).map((h) => h.id);
			const rows = await db
				.select({ eventId: eventHosts.eventId, actorId: eventHosts.actorId })
				.from(eventHosts)
				.where(inArray(eventHosts.eventId, ids));
			const sole = soleHostedEventIds(rows, actor.id);
			if (sole.length)
				gone.push(
					...(await db
						.delete(events)
						.where(and(isNull(events.source), inArray(events.id, sole)))
						.returning(deleted)),
				);
		}
		const [page] = await db
			.delete(actors)
			.where(eq(actors.id, actor.id))
			.returning({
				headerKey: actors.headerKey,
				posterKeys: actors.posterKeys,
			});
		for (const key of [page?.headerKey, ...(page?.posterKeys ?? [])])
			if (key) pageKeys.push(key);
	}
	gone.push(
		...(await db
			.delete(events)
			.where(and(isNull(events.source), eq(events.createdByUserId, userId)))
			.returning(deleted)),
	);
	return { events: gone, pageKeys };
}

export async function createPersonActor(
	db: Db,
	input: {
		userId: string;
		handle: string;
		name: string;
		avatarUrl: string | null;
		xHandle: string | null;
	},
): Promise<MyActor | { error: string }> {
	const [taken] = await db
		.select({ id: actors.id })
		.from(actors)
		.where(eq(actors.handle, input.handle))
		.limit(1);
	if (taken) return { error: "その ID は使われています" };
	if (await isBlockedHandle(db, input.handle))
		return { error: "その ID は使えません" };
	const [row] = await db
		.insert(actors)
		.values({
			handle: input.handle,
			kind: "person",
			name: input.name,
			userId: input.userId,
			avatarUrl: largeAvatarUrl(input.avatarUrl),
			xHandle: input.xHandle,
		})
		.returning({
			id: actors.id,
			handle: actors.handle,
			name: actors.name,
			avatarUrl: actors.avatarUrl,
		});
	return row;
}

export type FirstPage = { handle: string; name: string };

// はじめての人が、間を開ける（引き取る）画面でそのまま決める、自分のページの ID と名前。
// 最初に入れておく値は、X の ID（空いていれば）と、ログインしたアカウントの名前
export async function firstPageDefaults(
	db: Db,
	session: NonNullable<App.Locals["session"]>,
): Promise<FirstPage> {
	let handle = suggestHandle(session.user.xUsername);
	if (handle) {
		const [taken] = await db
			.select({ id: actors.id })
			.from(actors)
			.where(eq(actors.handle, handle))
			.limit(1);
		if (taken || (await isBlockedHandle(db, handle))) handle = "";
	}
	return { handle, name: session.user.name.slice(0, 50) };
}

// フォームから読む、自分のページの ID と名前（FirstPage.svelte の欄）
export const readFirstPage = (form: FormData): FirstPage => ({
	handle: String(form.get("pageHandle") ?? ""),
	name: String(form.get("pageName") ?? ""),
});

// 自分のページ（人）がまだ無ければ、フォームの ID と名前で作る。/welcome と同じことを、その場でする
export async function ensureActor(
	locals: App.Locals,
	form: FormData,
): Promise<MyActor | { error: string }> {
	if (locals.actor) return locals.actor;
	const session = requireLogin(locals);
	const page = readFirstPage(form);
	// 空欄は、X の ID（空いていれば）とアカウントの名前で埋める
	const parsed = parseWelcomeForm(
		page.handle,
		page.name,
		await firstPageDefaults(locals.db, session),
	);
	if (!parsed.ok) return { error: parsed.error };
	const made = await createPersonActor(locals.db, {
		userId: session.user.id,
		handle: parsed.handle,
		name: parsed.name,
		avatarUrl: session.user.image ?? null,
		xHandle: session.user.xUsername ?? null,
	});
	// 表示専用の Cookie（hooks）が、この応答から新しいページを指すように
	if (!("error" in made)) locals.actor = made;
	return made;
}

// 管理者のいないハコ（非公式のページ）
export async function listUnmanagedSpaces(
	db: Db,
): Promise<{ id: string; handle: string }[]> {
	return db
		.select({ id: actors.id, handle: actors.handle })
		.from(actors)
		.where(
			and(
				eq(actors.kind, "space"),
				isNull(actors.userId),
				notInArray(
					actors.id,
					db.select({ id: actorMembers.actorId }).from(actorMembers),
				),
			),
		);
}

// ユーザーが代表できる Actor（本人 + 管理している場・団体）。
// 運営者（adminHandle の本人）は、管理者のいないハコにも、店の許しを得てほかの人の会を代わりに載せられる。
// 引き取られたハコは外れ、載せた会はそのハコの管理者に渡る
export async function listManagedActorIds(
	db: Db,
	userId: string,
	self: MyActor | null,
	adminHandle?: string,
): Promise<string[]> {
	const rows = await db
		.select({ actorId: actorMembers.actorId })
		.from(actorMembers)
		.where(eq(actorMembers.userId, userId));
	const unmanaged =
		adminHandle && self?.handle === adminHandle
			? await listUnmanagedSpaces(db)
			: [];
	return [
		...(self ? [self.id] : []),
		...rows.map((r) => r.actorId),
		...unmanaged.map((s) => s.id),
	];
}

// next: ログイン（と初回登録）のあとに戻る先。ページの load が自分の URL を渡す
export function requireLogin(
	locals: App.Locals,
	next?: string,
): NonNullable<App.Locals["session"]> {
	if (!locals.session) redirect(303, withNext("/login", next));
	return locals.session;
}

export function requireActor(
	locals: App.Locals,
	next?: string,
): {
	session: NonNullable<App.Locals["session"]>;
	actor: MyActor;
} {
	const session = requireLogin(locals, next);
	if (!locals.actor) redirect(303, withNext("/welcome", next));
	return { session, actor: locals.actor };
}

export type MyEvent = typeof events.$inferSelect & {
	hostIds: string[];
	spaceHandle: string | null;
	spaceName: string | null;
};

export async function listMyEvents(
	db: Db,
	userId: string,
	actorIds: string[],
): Promise<MyEvent[]> {
	const hosted = actorIds.length
		? db
				.select({ id: eventHosts.eventId })
				.from(eventHosts)
				.where(inArray(eventHosts.actorId, actorIds))
		: null;
	const rows = await db
		.select()
		.from(events)
		.where(
			and(
				isNull(events.source),
				// 直せる会だけ（canEditEvent と同じ）
				or(
					and(
						eq(events.createdByUserId, userId),
						eq(events.postedBySpace, false),
					),
					hosted ? inArray(events.id, hosted) : undefined,
					// 管理しているハコが載せた、ほかの人の会
					actorIds.length
						? and(
								eq(events.postedBySpace, true),
								inArray(events.spaceActorId, actorIds),
							)
						: undefined,
				),
			),
		)
		.orderBy(desc(events.startsAt))
		.limit(300);
	return rows.map((r) => ({
		...r,
		hostIds: [],
		spaceHandle: null,
		spaceName: null,
	}));
}

// そのページ（Actor）が主催に入っている会の ID。/me で、自分のページに並んでいる会を見分けるのに使う
export async function listHostedEventIds(
	db: Db,
	actorId: string,
): Promise<Set<string>> {
	const rows = await db
		.select({ id: eventHosts.eventId })
		.from(eventHosts)
		.where(eq(eventHosts.actorId, actorId));
	return new Set(rows.map((r) => r.id));
}

// 自分が編集できる会（作成者か主催者。取り込んだ会は不可）
export async function getEditableEvent(
	db: Db,
	id: string,
	userId: string,
	actorIds: string[],
): Promise<MyEvent | null> {
	const [row] = await db
		.select()
		.from(events)
		.where(and(eq(events.id, id), isNull(events.source)))
		.limit(1);
	if (!row) return null;
	const hosts = await db
		.select({ actorId: eventHosts.actorId })
		.from(eventHosts)
		.where(eq(eventHosts.eventId, id));
	const hostIds = hosts.map((h) => h.actorId);
	if (!canEditEvent(row, hostIds, userId, actorIds)) return null;
	const [space] = row.spaceActorId
		? await db
				.select({ handle: actors.handle, name: actors.name })
				.from(actors)
				.where(eq(actors.id, row.spaceActorId))
				.limit(1)
		: [];
	return {
		...row,
		hostIds,
		spaceHandle: space?.handle ?? null,
		spaceName: space?.name ?? null,
	};
}

// 会を直せるか。本人の会は作った人と主催（管理しているハコ・団体を含む）。
// ハコが載せたほかの人の会は主催を持たないので、そのハコの管理者
export function canEditEvent(
	row: {
		createdByUserId: string | null;
		postedBySpace: boolean;
		spaceActorId: string | null;
	},
	hostIds: string[],
	userId: string,
	actorIds: string[],
): boolean {
	if (row.postedBySpace)
		return !!row.spaceActorId && actorIds.includes(row.spaceActorId);
	return (
		row.createdByUserId === userId || hostIds.some((h) => actorIds.includes(h))
	);
}

// ParsedEvent の spaceHandle を actors.id に解決する。見つからなければ error
export async function toEventValues(
	db: Db,
	input: ParsedEvent,
	// 直す前の間（編集のとき）。ハコを変えていなければ、前からの区画はそのまま通す
	current?: { spaceActorId: string | null; room: string | null },
): Promise<EventValues | { error: string }> {
	const { spaceHandle, ...rest } = input;
	const space = await resolveSpace(db, spaceHandle);
	if ("error" in space) return space;
	const picked = pickRoom(
		{ handle: spaceHandle ?? "", rooms: space.rooms.map((r) => r.name) },
		input.room,
		current?.spaceActorId === space.id ? current.room : null,
	);
	if ("error" in picked) return picked;
	return {
		...rest,
		spaceActorId: space.id,
		// 一覧とカレンダーのエリア絞り込みに要る
		area: eventArea({ ...rest, spaceRegion: space.region }),
	};
}
export type EventValues = Omit<ParsedEvent, "spaceHandle"> & {
	spaceActorId: string | null;
	area: string | null;
};

export async function createEvent(
	db: Db,
	input: EventValues & { flyerVariant?: string; flyerColor?: string },
	// ハコが載せたほかの人の会では使わない（載せる人は、自分のページを持たなくてよい）
	hostActorId: string | null,
	userId: string,
	// 作成画面が先に決めた ID（画面で見たビラと同じ見た目にするため）。もう使われていたら null を返す
	id?: string,
): Promise<string | null> {
	const [row] = await db
		.insert(events)
		.values({ ...input, createdByUserId: userId, ...(id ? { id } : {}) })
		.onConflictDoNothing()
		.returning({ id: events.id });
	if (!row) return null;
	// ハコが載せたほかの人の会は、主催を持たない
	if (!input.postedBySpace && hostActorId)
		await db
			.insert(eventHosts)
			.values({ eventId: row.id, actorId: hostActorId, role: "host" });
	return row.id;
}

export async function updateEvent(
	db: Db,
	id: string,
	input: Omit<EventValues, "status"> & {
		status: "draft" | "published" | "cancelled";
		// null で繰り返しから外す
		seriesId?: null;
	},
): Promise<void> {
	await db
		.update(events)
		.set({ ...input, updatedAt: new Date() })
		.where(eq(events.id, id));
}

export async function setEventStatus(
	db: Db,
	id: string,
	status: "published" | "draft" | "cancelled",
): Promise<void> {
	await db
		.update(events)
		.set({ status, updatedAt: new Date() })
		.where(eq(events.id, id));
}

// 本人の会を、ハコが載せたほかの人の会に変える（戻せない）。主催を外し、ほかの人の会が持たない中身
// （場所・説明・料金・フライヤーの画像）を落とす。繰り返しの中の回なら、その繰り返しの回すべて
// （回は同じ中身という決まり）。変えた回の、落とす前のフライヤーを返す
export async function makePostedBySpace(
	db: Db,
	ev: { id: string; seriesId: string | null },
): Promise<{ id: string; coverKey: string | null }[]> {
	const target = ev.seriesId
		? eq(events.seriesId, ev.seriesId)
		: eq(events.id, ev.id);
	const rows = await db
		.select({ id: events.id, coverKey: events.coverKey })
		.from(events)
		.where(target);
	await db
		.delete(eventHosts)
		.where(
			inArray(
				eventHosts.eventId,
				db.select({ id: events.id }).from(events).where(target),
			),
		);
	await db
		.update(events)
		.set({
			postedBySpace: true,
			locationName: null,
			locationAddress: null,
			onlineUrl: null,
			description: null,
			feeText: null,
			coverKey: null,
			updatedAt: new Date(),
		})
		.where(target);
	return rows;
}

export async function deleteEvent(db: Db, id: string): Promise<void> {
	await db.delete(events).where(eq(events.id, id));
}

export type EventHost = {
	actorId: string;
	handle: string;
	name: string;
	role: "host" | "cohost";
};

export async function listEventHosts(
	db: Db,
	eventId: string,
): Promise<EventHost[]> {
	return db
		.select({
			actorId: actors.id,
			handle: actors.handle,
			name: actors.name,
			role: eventHosts.role,
		})
		.from(eventHosts)
		.innerJoin(actors, eq(eventHosts.actorId, actors.id))
		.where(eq(eventHosts.eventId, eventId))
		.orderBy(asc(eventHosts.role));
}

// 主催を加える。相手の同意は取らない（加えられた側は、自分で主催から外れられる）。
// だから、外れる人がいない相手（管理者のいない非公式のページ）は加えられない
export async function addEventHost(
	db: Db,
	eventId: string,
	handle: string,
): Promise<{ name: string } | { error: string }> {
	const [actor] = await db
		.select({
			id: actors.id,
			name: actors.name,
			kind: actors.kind,
			userId: actors.userId,
		})
		.from(actors)
		.where(and(eq(actors.handle, handle), isNull(actors.hiddenAt)))
		.limit(1);
	if (!actor) return { error: `@${handle} というページはありません` };
	const [member] = actor.userId
		? [true]
		: await db
				.select({ userId: actorMembers.userId })
				.from(actorMembers)
				.where(eq(actorMembers.actorId, actor.id))
				.limit(1);
	if (!member)
		return {
			error: `${actor.name} は管理者のいない非公式のページなので、主催にできません`,
		};
	await db
		.insert(eventHosts)
		.values({ eventId, actorId: actor.id, role: "cohost" })
		.onConflictDoNothing();
	return { name: actor.name };
}

// 写した会を、主催が引き取る。本人を主催にして source を外すと、本人が載せた会と同じになる
// （直せる、検索に載る、取り込みは書き換えない）。引き取れる会かは呼ぶ側が確かめる（eventClaimX）
export async function claimEvent(
	db: Db,
	eventId: string,
	actorId: string,
): Promise<void> {
	await db.batch([
		db
			.insert(eventHosts)
			.values({ eventId, actorId, role: "host" })
			.onConflictDoNothing(),
		db
			.update(events)
			// 差し替えてあった告知の URL は、本人の会の告知の URL として引き継ぐ
			.set({
				source: null,
				url: sql`coalesce(${events.urlOverride}, ${events.url})`,
				urlOverride: null,
				updatedAt: new Date(),
			})
			.where(eq(events.id, eventId)),
	]);
}

// 主催を外す。最後の 1 人は外せない（外せたら true）
export async function removeEventHost(
	db: Db,
	eventId: string,
	actorId: string,
): Promise<boolean> {
	const hosts = await db
		.select({ actorId: eventHosts.actorId })
		.from(eventHosts)
		.where(eq(eventHosts.eventId, eventId));
	if (hosts.length <= 1 || !hosts.some((h) => h.actorId === actorId))
		return false;
	await db
		.delete(eventHosts)
		.where(
			and(eq(eventHosts.eventId, eventId), eq(eventHosts.actorId, actorId)),
		);
	return true;
}

// 会のフライヤー（R2 のキー）。null で自動のビラに戻す
export async function setEventFlyer(
	db: Db,
	id: string,
	coverKey: string | null,
): Promise<void> {
	await db
		.update(events)
		.set({ coverKey, updatedAt: new Date() })
		.where(eq(events.id, id));
}

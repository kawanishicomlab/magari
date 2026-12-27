// 場（ハコ）・団体のページ: 作成、管理者判定、プロフィールの読み書き。
import {
	and,
	asc,
	count,
	eq,
	gte,
	inArray,
	isNull,
	min,
	ne,
	sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { nameOnlyIfUnmanaged } from "#lib/actor.ts";
import { compareArea, detectArea } from "#lib/area.ts";
import { planRooms, type Room } from "#lib/floor-plan.ts";
import type { ParsedSpace } from "#lib/space-form.ts";
import {
	type ActorRef,
	type GroupSpace,
	mediaUrl,
	type SpaceSummary,
} from "#lib/types.ts";
import { visibilitiesWhere } from "#lib/visibility.ts";
import { user } from "./db/auth-schema.ts";
import type { Db } from "./db/index.ts";
import { actorGroups, actorMembers, actors, events } from "./db/schema.ts";
import { isBlockedHandle } from "./moderation.ts";

export type ManagedActor = typeof actors.$inferSelect;
export type ManagedRef = {
	id: string;
	handle: string;
	name: string;
	kind: ManagedActor["kind"];
};

// ハコ一覧。エリア順（region の都道府県）、同じエリアでは今から先の間が多い順。
// showSamples: 開発環境で、取り込んだ見本のハコを紹介文つきで出す（nameOnlyIfUnmanaged）
// all: 運営者に見せる一覧。一覧に出さないハコ（ページだけ・URL を知っている人だけ）も並べ、その公開範囲を添える
export async function listSpaces(
	db: Db,
	showSamples = false,
	all = false,
): Promise<SpaceSummary[]> {
	const upcoming = db
		.select({
			actorId: events.spaceActorId,
			n: count().as("n"),
			nextAt: min(events.startsAt).as("next_at"),
		})
		.from(events)
		.where(
			and(
				eq(events.status, "published"),
				// ハコのページに出る会の数（一覧に出さない「ページだけ」の会も入れる）
				inArray(events.visibility, visibilitiesWhere("pages")),
				gte(events.startsAt, new Date()),
			),
		)
		.groupBy(events.spaceActorId)
		.as("upcoming");
	const managers = db
		.select({ actorId: actorMembers.actorId })
		.from(actorMembers)
		.groupBy(actorMembers.actorId)
		.as("managers");
	const groups = alias(actors, "space_group");
	// 入っている界隈（運営が非表示にした団体は出さない）
	const joined = await db
		.select({
			actorId: actorGroups.actorId,
			handle: groups.handle,
			name: groups.name,
			avatarUrl: groups.avatarUrl,
		})
		.from(actorGroups)
		.innerJoin(
			groups,
			and(eq(groups.id, actorGroups.groupId), isNull(groups.hiddenAt)),
		)
		.orderBy(groups.name);
	const rows = await db
		.select({
			id: actors.id,
			handle: actors.handle,
			name: actors.name,
			catch: actors.catch,
			summary: actors.summary,
			region: actors.region,
			headerKey: actors.headerKey,
			avatarUrl: actors.avatarUrl,
			managerId: managers.actorId,
			upcoming: upcoming.n,
			nextAt: upcoming.nextAt,
			createdAt: actors.createdAt,
			floorPlan: actors.floorPlan,
			visibility: actors.visibility,
		})
		.from(actors)
		.leftJoin(upcoming, eq(upcoming.actorId, actors.id))
		.leftJoin(managers, eq(managers.actorId, actors.id))
		.where(
			and(
				eq(actors.kind, "space"),
				isNull(actors.hiddenAt),
				// 一覧に出さないハコ（ページだけ・URL を知っている人だけ）は並べない
				all
					? undefined
					: inArray(actors.visibility, visibilitiesWhere("lists")),
			),
		);
	return rows
		.map(
			({
				id,
				region,
				headerKey,
				managerId,
				upcoming,
				nextAt,
				createdAt,
				visibility,
				...r
			}) =>
				nameOnlyIfUnmanaged(
					{
						...r,
						groups: joined
							.filter((j) => j.actorId === id)
							.map(({ actorId, ...g }) => g),
						...(visibility === "public" ? {} : { visibility }),
						area: detectArea(region),
						headerUrl: mediaUrl(headerKey),
						hasManager: managerId !== null,
						upcoming: upcoming ?? 0,
						nextAt: nextAt?.toISOString() ?? null,
						createdAt: createdAt.toISOString(),
						floorPlan: r.floorPlan || null,
					},
					showSamples,
				),
		)
		.sort(
			(a, b) =>
				compareArea(a.area, b.area) ||
				b.upcoming - a.upcoming ||
				a.name.localeCompare(b.name, "ja"),
		);
}

// ユーザーが管理している場・団体（本人の person は含まない）
export async function listManagedActors(
	db: Db,
	userId: string,
): Promise<ManagedRef[]> {
	return db
		.select({
			id: actors.id,
			handle: actors.handle,
			name: actors.name,
			kind: actors.kind,
		})
		.from(actorMembers)
		.innerJoin(actors, eq(actorMembers.actorId, actors.id))
		.where(eq(actorMembers.userId, userId))
		.orderBy(asc(actors.name));
}

// handle のアクターを、そのユーザーが編集できるなら返す（本人の person か、メンバーの場・団体）
export async function getManagedActor(
	db: Db,
	handle: string,
	userId: string,
): Promise<ManagedActor | null> {
	const [actor] = await db
		.select()
		.from(actors)
		.where(eq(actors.handle, handle))
		.limit(1);
	if (!actor) return null;
	if (actor.userId === userId) return actor;
	const [member] = await db
		.select({ role: actorMembers.role })
		.from(actorMembers)
		.where(
			and(eq(actorMembers.actorId, actor.id), eq(actorMembers.userId, userId)),
		)
		.limit(1);
	return member ? actor : null;
}

// 運営者が中身を直せるページ: 引き取られた（管理者がいる）ハコ・団体。
// 管理者のいないページは取り込みが毎時書き戻すので、sources.ts で直す
export async function getClaimedActor(
	db: Db,
	handle: string,
): Promise<ManagedActor | null> {
	const [row] = await db
		.select({ actor: actors })
		.from(actors)
		.innerJoin(actorMembers, eq(actorMembers.actorId, actors.id))
		.where(and(eq(actors.handle, handle), ne(actors.kind, "person")))
		.limit(1);
	return row?.actor ?? null;
}

// 運営者がポスターだけ替えられるページ: 管理者のいない（非公式の）ハコ。
// ポスターは取り込みが触らない。会のフライヤーを運営者が差し替えられるのと同じ扱い
export async function getUnmanagedSpace(
	db: Db,
	handle: string,
): Promise<ManagedActor | null> {
	const [row] = await db
		.select({ actor: actors, member: actorMembers.userId })
		.from(actors)
		.leftJoin(actorMembers, eq(actorMembers.actorId, actors.id))
		.where(and(eq(actors.handle, handle), eq(actors.kind, "space")))
		.limit(1);
	return row && row.member === null ? row.actor : null;
}

export async function createManagedActor(
	db: Db,
	input: {
		userId: string;
		handle: string;
		name: string;
		kind: "space" | "group";
		region?: string | null;
	},
): Promise<{ id: string; handle: string } | { error: string }> {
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
			kind: input.kind,
			name: input.name,
			region: input.region ?? null,
		})
		.returning({ id: actors.id, handle: actors.handle });
	await db
		.insert(actorMembers)
		.values({ actorId: row.id, userId: input.userId, role: "owner" });
	return row;
}

// ページの引き取り（運営者の操作）。ハコ・団体のページの管理者に、その人を加える。
// 管理者がまだいないページなら、その人が「作った人」と同じ扱いになる
export async function addMember(
	db: Db,
	pageHandle: string,
	personHandle: string,
): Promise<{ page: string; person: string } | { error: string }> {
	const rows = await db
		.select({
			id: actors.id,
			handle: actors.handle,
			kind: actors.kind,
			name: actors.name,
			userId: actors.userId,
		})
		.from(actors)
		.where(inArray(actors.handle, [pageHandle, personHandle]));
	const page = rows.find((a) => a.handle === pageHandle);
	const person = rows.find((a) => a.handle === personHandle);
	if (!page || page.kind === "person")
		return { error: `@${pageHandle} というハコ・団体のページはありません` };
	if (!person?.userId || person.kind !== "person")
		return {
			error: `@${personHandle} という人はいません。先にログインして、自分のページを作ってもらってください`,
		};
	const [first] = await db
		.select({ userId: actorMembers.userId })
		.from(actorMembers)
		.where(eq(actorMembers.actorId, page.id))
		.limit(1);
	await db
		.insert(actorMembers)
		.values({
			actorId: page.id,
			userId: person.userId,
			role: first ? "editor" : "owner",
		})
		.onConflictDoNothing();
	return { page: page.name, person: person.name };
}

// 店の X での引き取り。管理者のいないハコ・団体のページを、その人のものにする。
// 相手は、イベントカレンダー◱に自分のページ（人）を持っていなくてよい。店のアカウントを人として載せないため
export async function claimPage(
	db: Db,
	pageHandle: string,
	userId: string,
): Promise<void> {
	const [page] = await db
		.select({ id: actors.id })
		.from(actors)
		.where(and(eq(actors.handle, pageHandle), ne(actors.kind, "person")))
		.limit(1);
	if (!page) return;
	await db
		.insert(actorMembers)
		.values({ actorId: page.id, userId, role: "owner" })
		.onConflictDoNothing();
}

export async function updateActorPage(
	db: Db,
	actorId: string,
	values: ParsedSpace,
): Promise<void> {
	await db
		.update(actors)
		.set({ ...values, updatedAt: new Date() })
		.where(eq(actors.id, actorId));
}

export async function setHeaderKey(
	db: Db,
	actorId: string,
	headerKey: string | null,
) {
	await db
		.update(actors)
		.set({ headerKey, updatedAt: new Date() })
		.where(eq(actors.id, actorId));
}

export async function setAvatarUrl(
	db: Db,
	actorId: string,
	avatarUrl: string | null,
) {
	await db
		.update(actors)
		.set({ avatarUrl, updatedAt: new Date() })
		.where(eq(actors.id, actorId));
}

export async function setPosterKeys(
	db: Db,
	actorId: string,
	posterKeys: string[],
) {
	await db
		.update(actors)
		.set({ posterKeys, updatedAt: new Date() })
		.where(eq(actors.id, actorId));
}

// 会をハコに紐づけるときの解決。handle が空なら null、場でなければ error
export async function resolveSpace(
	db: Db,
	handle: string | null,
): Promise<
	| { id: string | null; region: string | null; rooms: Room[] }
	| { error: string }
> {
	if (!handle) return { id: null, region: null, rooms: [] };
	const [row] = await db
		.select({
			id: actors.id,
			kind: actors.kind,
			region: actors.region,
			floorPlan: actors.floorPlan,
		})
		.from(actors)
		.where(eq(actors.handle, handle))
		.limit(1);
	if (row?.kind !== "space")
		return { error: `@${handle} というハコは見つかりません` };
	return { id: row.id, region: row.region, rooms: planRooms(row.floorPlan) };
}

// ハコ・団体の管理者。全員が同じ権限（ページの編集）を持つ
// 店の X で引き取っただけの人は、自分のページ（人）を持たない。handle は無く、名前はログインしたアカウントのもの
export type Member = {
	userId: string;
	handle: string | null;
	name: string;
	role: "owner" | "editor";
};

export async function listMembers(db: Db, actorId: string): Promise<Member[]> {
	return db
		.select({
			userId: actorMembers.userId,
			handle: actors.handle,
			name: sql<string>`coalesce(${actors.name}, ${user.name})`,
			role: actorMembers.role,
		})
		.from(actorMembers)
		.innerJoin(user, eq(user.id, actorMembers.userId))
		.leftJoin(
			actors,
			and(eq(actors.userId, actorMembers.userId), eq(actors.kind, "person")),
		)
		.where(eq(actorMembers.actorId, actorId))
		.orderBy(asc(actorMembers.createdAt));
}

// 管理者を外す。最後の 1 人は外せない（外せたら true）
export async function removeMember(
	db: Db,
	actorId: string,
	userId: string,
): Promise<boolean> {
	const members = await db
		.select({ userId: actorMembers.userId })
		.from(actorMembers)
		.where(eq(actorMembers.actorId, actorId));
	if (members.length <= 1 || !members.some((m) => m.userId === userId))
		return false;
	await db
		.delete(actorMembers)
		.where(
			and(eq(actorMembers.actorId, actorId), eq(actorMembers.userId, userId)),
		);
	return true;
}

// ハコが入っている界隈（団体のページ）。運営が非表示にした団体は出さない
export async function getGroupRef(
	db: Db,
	groupId: string,
): Promise<ActorRef | null> {
	const [row] = await db
		.select({
			handle: actors.handle,
			name: actors.name,
			kind: actors.kind,
			avatarUrl: actors.avatarUrl,
		})
		.from(actors)
		.where(
			and(
				eq(actors.id, groupId),
				eq(actors.kind, "group"),
				isNull(actors.hiddenAt),
			),
		)
		.limit(1);
	return row ?? null;
}

// ハコが入っている界隈（団体のページ）すべて。名前の順。運営が非表示にした団体は出さない
export async function listGroupsOf(
	db: Db,
	spaceId: string,
): Promise<ActorRef[]> {
	return db
		.select({
			handle: actors.handle,
			name: actors.name,
			kind: actors.kind,
			avatarUrl: actors.avatarUrl,
		})
		.from(actorGroups)
		.innerJoin(actors, eq(actors.id, actorGroups.groupId))
		.where(
			and(
				eq(actorGroups.actorId, spaceId),
				eq(actors.kind, "group"),
				isNull(actors.hiddenAt),
			),
		)
		.orderBy(actors.name);
}

// 団体が束ねているハコ。エリア順、同じエリアでは名前の順
export async function listGroupSpaces(
	db: Db,
	groupId: string,
): Promise<GroupSpace[]> {
	const managers = db
		.select({ actorId: actorMembers.actorId })
		.from(actorMembers)
		.groupBy(actorMembers.actorId)
		.as("managers");
	const rows = await db
		.select({
			handle: actors.handle,
			name: actors.name,
			kind: actors.kind,
			avatarUrl: actors.avatarUrl,
			headerKey: actors.headerKey,
			region: actors.region,
			managerId: managers.actorId,
		})
		.from(actorGroups)
		.innerJoin(actors, eq(actors.id, actorGroups.actorId))
		.leftJoin(managers, eq(managers.actorId, actors.id))
		.where(
			and(
				eq(actorGroups.groupId, groupId),
				eq(actors.kind, "space"),
				isNull(actors.hiddenAt),
				inArray(actors.visibility, visibilitiesWhere("lists")),
			),
		);
	return rows
		.map(({ headerKey, avatarUrl, managerId, ...r }) => ({
			...r,
			unofficial: managerId === null,
			// アイコンが無ければ、ハコのページと同じく店の写真を丸く切り抜く
			avatarUrl:
				avatarUrl ?? (headerKey ? `${mediaUrl(headerKey)}?w=480` : null),
		}))
		.sort(
			(a, b) =>
				compareArea(detectArea(a.region), detectArea(b.region)) ||
				a.name.localeCompare(b.name, "ja"),
		);
}

// ハコの入る界隈（団体）を、渡した並びに揃える（無いものには入り、外したものからは抜ける。空なら全部抜ける）。
// 管理者のいない団体には入れない（勝手に入ったハコを外せる人がいないため。そういう団体のハコは sources.ts で書く）
export const GROUPS_MAX = 8;
export async function setGroups(
	db: Db,
	space: { id: string },
	groupHandles: string[],
): Promise<{ ok: true } | { error: string }> {
	const handles = [...new Set(groupHandles)];
	if (handles.length > GROUPS_MAX)
		return { error: `入れる団体は ${GROUPS_MAX} 個までです` };
	const current = (
		await db
			.select({ groupId: actorGroups.groupId })
			.from(actorGroups)
			.where(eq(actorGroups.actorId, space.id))
	).map((r) => r.groupId);
	const ids: string[] = [];
	for (const handle of handles) {
		const group = await joinableGroup(db, handle, current);
		if ("error" in group) return group;
		if (group.id) ids.push(group.id);
	}
	const leaving = current.filter((id) => !ids.includes(id));
	if (leaving.length)
		await db
			.delete(actorGroups)
			.where(
				and(
					eq(actorGroups.actorId, space.id),
					inArray(actorGroups.groupId, leaving),
				),
			);
	const joining = ids.filter((id) => !current.includes(id));
	if (joining.length)
		await db
			.insert(actorGroups)
			.values(joining.map((groupId) => ({ actorId: space.id, groupId })));
	return { ok: true };
}

// 画面から入れる団体: 管理者のいる、非表示でない団体。handle が null なら「抜ける」。
// いま入っている団体は、管理者がいなくてもそのまま通す（取り込みで入ったハコや会を引き取った人が、欄をそのまま保存できるように）
async function joinableGroup(
	db: Db,
	groupHandle: string | null,
	current: string[],
): Promise<{ id: string | null } | { error: string }> {
	if (!groupHandle) return { id: null };
	const [group] = await db
		.select({ id: actors.id, managerId: actorMembers.userId })
		.from(actors)
		.leftJoin(actorMembers, eq(actorMembers.actorId, actors.id))
		.where(
			and(
				eq(actors.handle, groupHandle),
				eq(actors.kind, "group"),
				isNull(actors.hiddenAt),
			),
		)
		.limit(1);
	if (!group || (!group.managerId && !current.includes(group.id)))
		return {
			error: `@${groupHandle} という団体のページは無いか、まだ管理者がいません`,
		};
	return { id: group.id };
}

// 会を界隈（団体）に入れる。handle が null なら抜ける。繰り返しの会は、どの回もまとめて
export async function setEventGroup(
	db: Db,
	event: { id: string; seriesId: string | null; groupId: string | null },
	groupHandle: string | null,
): Promise<{ ok: true } | { error: string }> {
	const group = await joinableGroup(
		db,
		groupHandle,
		event.groupId ? [event.groupId] : [],
	);
	if ("error" in group) return group;
	await db
		.update(events)
		.set({ groupId: group.id, updatedAt: new Date() })
		.where(
			event.seriesId
				? eq(events.seriesId, event.seriesId)
				: eq(events.id, event.id),
		);
	return { ok: true };
}

// 団体の側から、入ってきたハコを外す
export async function dropFromGroup(
	db: Db,
	groupId: string,
	spaceHandle: string,
): Promise<void> {
	const [space] = await db
		.select({ id: actors.id })
		.from(actors)
		.where(eq(actors.handle, spaceHandle))
		.limit(1);
	if (!space) return;
	await db
		.delete(actorGroups)
		.where(
			and(eq(actorGroups.actorId, space.id), eq(actorGroups.groupId, groupId)),
		);
}

import { env } from "cloudflare:workers";
import { fail } from "@sveltejs/kit";
import {
	and,
	asc,
	desc,
	eq,
	gte,
	isNotNull,
	isNull,
	lte,
	notLike,
} from "drizzle-orm";
import { parsePost } from "#lib/post-embed.ts";
import { requireAdmin } from "#lib/server/admin.ts";
import {
	announceState,
	matchAnnounce,
	optedOut,
	xSearchLinks,
} from "#lib/server/announce.ts";
import { DAILY_READS } from "#lib/server/announce-search.ts";
import { warmCard } from "#lib/server/card.ts";
import type { Db } from "#lib/server/db/index.ts";
import { actors, events, xReads } from "#lib/server/db/schema.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { listOptOuts } from "#lib/server/opt-out.ts";
import { putPostFlyer, readPost } from "#lib/server/post-flyer.ts";
import { mediaUrl } from "#lib/types.ts";
import type { Actions, PageServerLoad } from "./$types";

const DAY_MS = 86_400_000;
// 並べるのは、この日数のあいだの会。ポストから当てるのは、もう少し先まで
const LIST_DAYS = 14;
const MATCH_DAYS = 90;

// 告知を受け付けている会（予定表から写した、これからの会で、告知がまだポストでないもの）。開催の近い順
async function wanted(db: Db, days: number) {
	const now = new Date();
	const rows = await db
		.select({
			id: events.id,
			title: events.title,
			description: events.description,
			url: events.url,
			urlOverride: events.urlOverride,
			urlUnverified: events.urlUnverified,
			urlRemovals: events.urlRemovals,
			startsAt: events.startsAt,
			hints: events.announceHints,
			spaceName: actors.name,
			spaceX: actors.xHandle,
			spaceMisskey: actors.misskey,
		})
		.from(events)
		.leftJoin(actors, eq(actors.id, events.spaceActorId))
		.where(
			and(
				isNotNull(events.source),
				notLike(events.source, "%/manual"),
				eq(events.status, "published"),
				isNull(events.hiddenAt),
				gte(events.startsAt, now),
				lte(events.startsAt, new Date(now.getTime() + days * DAY_MS)),
			),
		)
		.orderBy(asc(events.startsAt));
	const optOuts = await listOptOuts(db);
	return rows.filter(
		(r) => announceState(r, false) === "open" && !optedOut(r, optOuts),
	);
}

const brief = (r: Awaited<ReturnType<typeof wanted>>[number]) => {
	const search = xSearchLinks(r);
	return {
		id: r.id,
		title: r.title,
		startsAt: r.startsAt,
		space: r.spaceName,
		// X で探す検索（絞り込みの強い順に、日付から・会の名前から・画像から）
		search,
		// 検索で見つけたが、告知とは言い切れなかったポスト
		hints: (r.hints ?? []).map((h) => h.url),
	};
};

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	// 告知の検索（src/lib/server/announce-search.ts）が機械で載せた告知。確率の低い順に見直す
	const found = await locals.db
		.select({
			id: events.id,
			title: events.title,
			startsAt: events.startsAt,
			url: events.urlOverride,
			score: events.announceScore,
			coverKey: events.coverKey,
			space: actors.name,
		})
		.from(events)
		.leftJoin(actors, eq(actors.id, events.spaceActorId))
		.where(
			and(isNotNull(events.announceScore), gte(events.startsAt, new Date())),
		)
		.orderBy(asc(events.announceScore), asc(events.startsAt));
	return {
		found: found.map(({ coverKey, ...r }) => ({
			...r,
			flyer: mediaUrl(coverKey),
		})),
		// 告知がまだ無い会。運営が手で埋める
		wanted: (await wanted(locals.db, LIST_DAYS)).map(brief),
		// 日ごとに読んだポストの数（1 件 $0.005）
		reads: await locals.db
			.select({ day: xReads.day, posts: xReads.posts, stopped: xReads.stopped })
			.from(xReads)
			.orderBy(desc(xReads.day))
			.limit(7),
		dailyReads: DAILY_READS,
	};
};

// 見直す告知（機械が載せたもの）
const picked = async (db: Db, id: string) => {
	const [ev] = await db
		.select({
			id: events.id,
			title: events.title,
			urlOverride: events.urlOverride,
			coverKey: events.coverKey,
			announceRejected: events.announceRejected,
		})
		.from(events)
		.where(and(eq(events.id, id), isNotNull(events.announceScore)))
		.limit(1);
	return ev;
};

export const actions: Actions = {
	// 合っている。見直しの一覧から外すだけ
	keep: async ({ request, locals }) => {
		requireAdmin(locals);
		const id = String((await request.formData()).get("id") ?? "");
		const ev = await picked(locals.db, id);
		if (!ev) return fail(400, { error: "その告知は見つかりません" });
		await locals.db
			.update(events)
			.set({ announceScore: null })
			.where(eq(events.id, ev.id));
		return { done: `「${ev.title}」の告知を、合っているとしました` };
	},
	// いま並んでいる告知を、ぜんぶ合っているとする（違うものを外したあとに押す）
	keepAll: async ({ locals }) => {
		requireAdmin(locals);
		await locals.db
			.update(events)
			.set({ announceScore: null })
			.where(isNotNull(events.announceScore));
		return { done: "並んでいた告知を、ぜんぶ合っているとしました" };
	},
	// 違う。告知とフライヤーを外し、そのポストは二度と載せない。次の検索は、ほかのポストを探す
	remove: async ({ request, locals, url: here }) => {
		requireAdmin(locals);
		const id = String((await request.formData()).get("id") ?? "");
		const ev = await picked(locals.db, id);
		if (!ev) return fail(400, { error: "その告知は見つかりません" });
		await locals.db
			.update(events)
			.set({
				urlOverride: null,
				flyerUrl: null,
				postFacts: null,
				coverKey: null,
				announceScore: null,
				announceRejected: ev.urlOverride
					? [...(ev.announceRejected ?? []), ev.urlOverride]
					: ev.announceRejected,
			})
			.where(eq(events.id, ev.id));
		if (ev.coverKey) await deleteMedia(env.MEDIA, ev.coverKey);
		warmCard(locals.db, ev.id, here.origin);
		return { done: `「${ev.title}」の告知を外しました` };
	},
	// 運営が見て決めたポストを、会の告知にする。会の「告知の差し替え」（/e/{id}/url）と同じ載せ方
	attach: async ({ request, locals, url: here }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const id = String(form.get("id") ?? "");
		const url = String(form.get("url") ?? "").trim();
		if (!parsePost(url))
			return fail(400, {
				error: "X のポストか、Misskey のノートの URL を入れてください",
			});
		const [ev] = await locals.db
			.select({ title: events.title, coverKey: events.coverKey })
			.from(events)
			.where(eq(events.id, id))
			.limit(1);
		if (!ev) return fail(400, { error: "その会は見つかりません" });
		const coverKey = await putPostFlyer(env.MEDIA, env.IMAGES, id, url);
		await locals.db
			.update(events)
			.set({
				urlOverride: url,
				coverKey,
				flyerUrl: null,
				urlUnverified: false,
				urlRemovals: 0,
				announceScore: null,
				announceHints: null,
			})
			.where(eq(events.id, id));
		if (ev.coverKey && ev.coverKey !== coverKey)
			await deleteMedia(env.MEDIA, ev.coverKey);
		warmCard(locals.db, id, here.origin);
		return {
			done: `「${ev.title}」に告知を載せました${coverKey ? "" : "（画像は写せませんでした）"}`,
		};
	},
	// ポストの URL から、どの会の告知かを当てる（ここでは何も書かない）
	find: async ({ request, locals }) => {
		requireAdmin(locals);
		const url = String((await request.formData()).get("url") ?? "").trim();
		if (!parsePost(url))
			return fail(400, {
				error: "X のポストか、Misskey のノートの URL を入れてください",
			});
		const post = await readPost(url);
		if (!post) return fail(400, { error: "そのポストを読めませんでした" });
		const { sure, same } = matchAnnounce(
			await wanted(locals.db, MATCH_DAYS),
			post,
		);
		return {
			url,
			guessed: !sure.length,
			matches: (sure.length ? sure : same.slice(0, 20)).map(brief),
		};
	},
};

import { env } from "cloudflare:workers";
import { fail } from "@sveltejs/kit";
import { and, asc, desc, eq, gte, isNotNull } from "drizzle-orm";
import { requireAdmin } from "#lib/server/admin.ts";
import { warmCard } from "#lib/server/card.ts";
import { events, xReads } from "#lib/server/db/schema.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { mediaUrl } from "#lib/types.ts";
import type { Actions, PageServerLoad } from "./$types";

// 告知の検索（src/lib/server/announce-search.ts）が機械で載せた告知を、見直す。確率の低い順
export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const rows = await locals.db
		.select({
			id: events.id,
			title: events.title,
			startsAt: events.startsAt,
			url: events.urlOverride,
			score: events.announceScore,
			coverKey: events.coverKey,
		})
		.from(events)
		.where(
			and(isNotNull(events.announceScore), gte(events.startsAt, new Date())),
		)
		.orderBy(asc(events.announceScore), asc(events.startsAt));
	// 人に選んでもらうのを待っている、告知かもしれないポストのある会
	const hinted = await locals.db
		.select({ id: events.id, title: events.title, startsAt: events.startsAt })
		.from(events)
		.where(
			and(isNotNull(events.announceHints), gte(events.startsAt, new Date())),
		)
		.orderBy(asc(events.startsAt));
	return {
		hinted,
		// 日ごとに読んだポストの数（1 件 $0.005）
		reads: await locals.db
			.select({ day: xReads.day, posts: xReads.posts, stopped: xReads.stopped })
			.from(xReads)
			.orderBy(desc(xReads.day))
			.limit(7),
		found: rows.map(({ coverKey, ...r }) => ({
			...r,
			flyer: mediaUrl(coverKey),
		})),
	};
};

const picked = async (locals: App.Locals, request: Request) => {
	requireAdmin(locals);
	const id = String((await request.formData()).get("id") ?? "");
	const [ev] = await locals.db
		.select({
			id: events.id,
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
		const ev = await picked(locals, request);
		if (!ev) return fail(400, { error: "その告知は見つかりません" });
		await locals.db
			.update(events)
			.set({ announceScore: null })
			.where(eq(events.id, ev.id));
	},
	// 違う。告知とフライヤーを外し、そのポストは二度と載せない。次の検索は、ほかのポストを探す
	remove: async ({ request, locals, url: here }) => {
		const ev = await picked(locals, request);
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
	},
};

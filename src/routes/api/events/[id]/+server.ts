import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { CACHE_PUBLIC } from "#lib/server/cache.ts";
import { getEvent, getEventForUser } from "#lib/server/events.ts";
import { listManagedActorIds } from "#lib/server/me.ts";
import { moreFlyers } from "#lib/server/media.ts";
import { type EventDetail, mediaUrl } from "#lib/types.ts";
import type { RequestHandler } from "./$types";

// 2 枚目からのフライヤーを添える（1 枚目の R2 の控えから読む。上げた画像のある会だけ）
async function withMoreFlyers(event: EventDetail): Promise<EventDetail> {
	const key = event.flyerUrl?.replace(/^\/i\//, "");
	if (!key) return event;
	const more = await moreFlyers(env.MEDIA, key);
	return { ...event, moreFlyerUrls: more.flatMap((k) => mediaUrl(k) ?? []) };
}

export const GET: RequestHandler = async ({ locals, params }) => {
	const event = await getEvent(locals.db, params.id);
	if (event)
		return json(await withMoreFlyers(event), {
			headers: { "cache-control": CACHE_PUBLIC },
		});
	// 下書き・非公開は作成者と主催者にだけ見せる（キャッシュしない）
	if (locals.session) {
		const actorIds = await listManagedActorIds(
			locals.db,
			locals.session.user.id,
			locals.actor,
			env.ADMIN_HANDLE,
		);
		const mine = await getEventForUser(
			locals.db,
			params.id,
			locals.session.user.id,
			actorIds,
		);
		if (mine)
			return json(await withMoreFlyers(mine), {
				headers: { "cache-control": "private, no-store" },
			});
	}
	error(404, "間が見つかりません");
};

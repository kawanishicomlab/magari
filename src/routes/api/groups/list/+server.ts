import { json } from "@sveltejs/kit";
import { CACHE_PUBLIC } from "#lib/server/cache.ts";
import { listGroups } from "#lib/server/events.ts";
import type { RequestHandler } from "./$types";

// グループの一覧（/groups）
export const GET: RequestHandler = async ({ locals }) =>
	json(await listGroups(locals.db), {
		headers: { "cache-control": CACHE_PUBLIC },
	});

import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { searchAnnounces } from "#lib/server/announce-search.ts";
import { getDb } from "#lib/server/db/index.ts";
import type { RequestHandler } from "./$types";

// 写した会の告知のポストを、X の API で探す（Cron から毎時 35 分）。Authorization: Bearer <IMPORT_TOKEN>
export const POST: RequestHandler = async ({ request }) => {
	const token = request.headers
		.get("authorization")
		?.replace(/^Bearer\s+/i, "");
	if (!env.IMPORT_TOKEN || token !== env.IMPORT_TOKEN)
		error(401, "unauthorized");
	return json(await searchAnnounces(getDb(env.DB), env.PUBLIC_ORIGIN));
};

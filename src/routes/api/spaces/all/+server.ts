import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { requireAdmin } from "#lib/server/admin.ts";
import { listSpaces } from "#lib/server/spaces.ts";
import type { RequestHandler } from "./$types";

// 運営者だけ。一覧に出さないハコ（ページだけ・URL を知っている人だけ）も入れて返す。
// 見る人で中身が変わるので、キャッシュには載せない（cache-control を付けなければ private になる。cacheHeaders）
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);
	return json(await listSpaces(locals.db, env.IMPORT_SAMPLES === "1", true));
};

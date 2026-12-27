import { error } from "@sveltejs/kit";
import { cacheLike } from "#lib/cache.ts";
import type { Tag } from "#lib/tags.ts";
import type { EventSummary } from "#lib/types.ts";
import type { PageLoad } from "./$types";

// universal load: クライアント遷移時は CDN キャッシュ済みの JSON を直接取る
export const load: PageLoad = async ({ fetch, setHeaders, url }) => {
	// タグ（団体）で絞るときは、サーバーで絞ったものを取る
	const group = url.searchParams.get("group");
	const [res, tags] = await Promise.all([
		fetch(`/api/wall?${new URLSearchParams(group ? { group } : undefined)}`),
		fetch("/api/groups"),
	]);
	if (res.status === 404) error(404, "そのタグはありません");
	if (!res.ok || !tags.ok) error(500, "フライヤーを取得できませんでした");
	cacheLike(res, setHeaders);
	return {
		events: (await res.json()) as EventSummary[],
		tags: (await tags.json()) as Tag[],
		group,
	};
};

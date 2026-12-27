import { error } from "@sveltejs/kit";
import { cacheLike } from "#lib/cache.ts";
import type { GroupSummary } from "#lib/tags.ts";
import type { SpaceSummary } from "#lib/types.ts";
import type { PageLoad } from "./$types";

// universal load: クライアント遷移時は CDN キャッシュ済みの JSON を直接取る
export const load: PageLoad = async ({ fetch, setHeaders, params }) => {
	// 「相関図」だけは、束ねているハコの名前と顔も要る。ハコの一覧（一覧に出るハコだけ）をそのまま使う
	const [res, spaces] = await Promise.all([
		fetch("/api/groups/list"),
		params.tab === "map" ? fetch("/api/spaces") : null,
	]);
	const failed = [res, spaces].find((r) => r && !r.ok);
	if (failed) error(failed.status, "グループの一覧を取得できませんでした");
	cacheLike(res, setHeaders);
	return {
		groups: (await res.json()) as GroupSummary[],
		spaces: spaces ? ((await spaces.json()) as SpaceSummary[]) : [],
	};
};

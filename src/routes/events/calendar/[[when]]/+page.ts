import { error } from "@sveltejs/kit";
import { cacheLike } from "#lib/cache.ts";
import {
	currentMonth,
	gridRange,
	monthGrid,
	parseDay,
	parseMonth,
	weekOf,
	weekRange,
} from "#lib/calendar.ts";
import { dayKey } from "#lib/date.ts";
import type { Tag } from "#lib/tags.ts";
import type { EventSummary } from "#lib/types.ts";
import { browser } from "$app/env";
import type { PageLoad } from "./$types";

// ブラウザでは、読んだ応答を 5 分のあいだ覚える（API のキャッシュと同じ長さ）。
// 前後の週（月）は先に読んでおくので（+page.svelte）、送ったときに待たない
const KEEP_MS = 300_000;
const kept = new Map<string, { at: number; res: Promise<Response> }>();
function keep(fetch: typeof globalThis.fetch, url: string): Promise<Response> {
	if (!browser) return fetch(url);
	let hit = kept.get(url);
	if (!hit || Date.now() - hit.at >= KEEP_MS) {
		hit = { at: Date.now(), res: fetch(url) };
		kept.set(url, hit);
		// 読めなかった応答は覚えない
		hit.res.then(
			(r) => r.ok || kept.delete(url),
			() => kept.delete(url),
		);
	}
	return hit.res.then((r) => r.clone());
}

// 開いている所。/events/calendar は今週。/events/calendar/2026-12-07 はその日を含む週、/events/calendar/2026-12 はその月、/events/calendar/month は今月
function spanOf(when: string) {
	const ym = when === "month" ? currentMonth() : parseMonth(when);
	const day = when === "" ? dayKey(new Date()) : parseDay(when);
	if (!ym && !day) return null;
	const week = day ? weekOf(day) : null;
	const { from, to } = week
		? weekRange(week)
		: gridRange(ym?.year ?? 0, ym?.month ?? 0);
	// タグ（団体）で絞るときは、サーバーで絞ったものを取る
	const api = (group: string | null) =>
		`/api/events?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), ongoing: "1", ...(group ? { group } : undefined) })}`;
	return { ym, day, week, api };
}

// 前後の週（月）を先に読んでおく（+page.svelte）
export function _warm(when: string, group: string | null) {
	const span = spanOf(when);
	if (browser && span) keep(fetch, span.api(group)).catch(() => {});
}

export const load: PageLoad = async ({ fetch, params, setHeaders, url }) => {
	const span = spanOf(params.when ?? "");
	if (!span) error(404, "その月や週はありません");
	const { ym, day, week } = span;
	const group = url.searchParams.get("group");
	const [res, tags] = await Promise.all([
		keep(fetch, span.api(group)),
		keep(fetch, "/api/groups"),
	]);
	if (res.status === 404) error(404, "そのタグはありません");
	if (!res.ok || !tags.ok) error(500, "間の一覧を取得できませんでした");
	cacheLike(res, setHeaders);
	// 週のときの year / month は、開いた日の月（月の表示へ切り替えるときの行き先）
	const month = ym ?? parseMonth((day as string).slice(0, 7));
	return {
		...(month as { year: number; month: number }),
		week,
		grid: week ? [week] : monthGrid(ym?.year ?? 0, ym?.month ?? 0),
		events: (await res.json()) as EventSummary[],
		tags: (await tags.json()) as Tag[],
		group,
	};
};

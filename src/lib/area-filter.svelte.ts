import {
	AREA_KEY,
	coversAreas,
	filterSearch,
	parseAreas,
	parseSort,
	parseWall,
	parseWish,
	QUERY_KEY,
	readUrlFilter,
	SORT_KEY,
	WALL_DEFAULT,
	WALL_KEY,
	WISH_KEY,
	type WishResult,
	writeUrlFilter,
} from "./saved-filter.ts";
import { matchesQuery } from "./search.ts";
import { DEFAULT_SORT, type SpaceSort } from "./space-sort.ts";
import { isSpaceList } from "./tab-url.ts";

// 選んでいるエリアと検索語。絞り込みはナビのすぐ下（+layout.svelte）に 1 つだけ置き、イベントの各ページとハコで同じ選択を使う。
// 書き換えるのはブラウザだけ（サーバーでは空のまま）
export const areaFilter = $state({ value: [] as string[], query: "" });
// フライヤーの壁の見せ方と、ハコの並べ替え。ページを移っても残るよう、ここに置く
export const wallView = $state({ ...WALL_DEFAULT });
export const spaceSort = $state({ value: DEFAULT_SORT as SpaceSort });

// 言葉で絞る（自由な一言に合う会を Clef が読む。src/lib/server/match.ts）。欄は検索と同じ 1 つ（areaFilter.query）で、
// 打っている間は語句で絞り、送ったときだけ言葉として読む（読むたびに Workers AI の枠を使うので、打つたびには読まない）。
// result は送って返ってきた結果。欄の言葉が送ったときのままの間だけ効き、書き直せば語句の絞り込みに戻る
export const wishFilter = $state({
	state: "idle" as "idle" | "reading" | "error",
	// 読めなかったわけ（サーバーの返事）
	error: "",
	result: null as (Omit<WishResult, "ids"> & { ids: Set<string> }) | null,
});
export async function readWish() {
	const wish = areaFilter.query.trim();
	if (!wish || wishFilter.state === "reading") return;
	wishFilter.state = "reading";
	// 読むのは、選んでいるエリアの会だけ（読む量がそのまま費用になる）
	const res = await fetch("/api/events/match", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ wish, areas: areaFilter.value }),
	}).catch(() => null);
	const body = (await res?.json().catch(() => null)) as {
		ids?: string[];
		days?: number;
		areas?: string[];
		message?: string;
	} | null;
	if (!res?.ok || !body?.ids) {
		wishFilter.error =
			body?.message ??
			"いまは読めませんでした。少し置いて、もう一度試してください";
		wishFilter.state = "error";
		return;
	}
	wishFilter.result = {
		wish,
		ids: new Set(body.ids),
		days: body.days ?? 0,
		areas: body.areas ?? [],
		at: Date.now(),
	};
	wishFilter.state = "idle";
}
// 送った言葉が欄に残っている間の結果（読んだエリアが、いまの選択を含むとは限らない）
const sentResult = () =>
	wishFilter.result?.wish === areaFilter.query.trim()
		? wishFilter.result
		: null;
// いま効いている、言葉で絞った結果
export const wishResult = () => {
	const result = sentResult();
	return result && coversAreas(result.areas, areaFilter.value) ? result : null;
};
// 言葉で絞ったあとで、読んでいないエリアを選んだ（読み直しが要る。+layout.svelte）
export const wishStale = () =>
	wishFilter.state === "idle" && sentResult() !== null && !wishResult();
// 言葉で絞っていれば、合うと読まれた会だけ
export const inWish = <T extends { id: string }>(items: T[]): T[] => {
	const result = wishResult();
	return result ? items.filter((i) => result.ids.has(i.id)) : items;
};

// ブラウザに覚えたものを戻す。開いた直後に 1 度だけ（+layout.svelte）
export function restoreFilters() {
	try {
		areaFilter.value = parseAreas(localStorage.getItem(AREA_KEY));
		areaFilter.query = localStorage.getItem(QUERY_KEY) ?? "";
		Object.assign(wallView, parseWall(localStorage.getItem(WALL_KEY)));
		spaceSort.value = parseSort(localStorage.getItem(SORT_KEY));
		// 言葉で絞っていたら、その言葉と結果を戻す（読み直さない）
		const wish = parseWish(sessionStorage.getItem(WISH_KEY), Date.now());
		if (wish) {
			areaFilter.query = wish.wish;
			wishFilter.result = { ...wish, ids: new Set(wish.ids) };
		}
	} catch {
		// 読めないブラウザでは、何も選んでいない形のまま
	}
	// URL に絞り込みが載っていれば、覚えているものより先にする（渡された URL を踏んだら、渡した人と同じ絞り込みで出す）
	applyUrlFilter(new URL(location.href));
}

// URL に載っている絞り込み（?area= ?q= ?sort=）を選ぶ。載っていなければ何もしない。
// 選んだものは、ふだんの絞り込みと同じく端末に覚える（saveFilters）
export function applyUrlFilter(url: URL) {
	const filter = readUrlFilter(url.searchParams, isSpaceList(url.pathname));
	if (!filter) return;
	areaFilter.value = filter.areas;
	areaFilter.query = filter.query;
	if (filter.sort) spaceSort.value = filter.sort;
}
// いまの絞り込みを載せた URL（パスとクエリ）。url のほかのクエリ（タグ、見せ方）は残す。
// 言葉で絞っている間の文は載せない（saveFilters と同じ。言葉は URL に残さない）
export function filterHref(url: { pathname: string; search: string }): string {
	const search = filterSearch(
		writeUrlFilter(new URLSearchParams(url.search), {
			areas: areaFilter.value,
			query:
				wishResult() || wishFilter.state === "reading" ? "" : areaFilter.query,
			sort: isSpaceList(url.pathname) ? spaceSort.value : null,
		}),
	);
	return search ? `${url.pathname}?${search}` : url.pathname;
}

// 変わるたびに覚える。既定のままのものは消す（app.html の script が、鍵があるかどうかで一覧を隠すかを決める）
export function saveFilters() {
	const entries: [string, string | false][] = [
		[AREA_KEY, areaFilter.value.length > 0 && JSON.stringify(areaFilter.value)],
		// 言葉で絞っている間の文は覚えない（開き直すと結果が無く、語句として何にも当たらない）
		[QUERY_KEY, !wishResult() && areaFilter.query.trim() && areaFilter.query],
		[
			WALL_KEY,
			JSON.stringify(wallView) !== JSON.stringify(WALL_DEFAULT) &&
				JSON.stringify(wallView),
		],
		[SORT_KEY, spaceSort.value !== DEFAULT_SORT && spaceSort.value],
	];
	const wish = wishResult();
	try {
		if (wish)
			sessionStorage.setItem(
				WISH_KEY,
				JSON.stringify({ ...wish, ids: [...wish.ids] }),
			);
		else sessionStorage.removeItem(WISH_KEY);
		for (const [key, value] of entries)
			if (value) localStorage.setItem(key, value);
			else localStorage.removeItem(key);
	} catch {
		// 保存できなくても、開いているあいだは選んだまま
	}
}

export const inArea = <T extends { area: string | null }>(items: T[]): T[] =>
	areaFilter.value.length
		? items.filter((i) => i.area !== null && areaFilter.value.includes(i.area))
		: items;

// text は検索にかける項目（search.ts の eventText / spaceText）
export const inQuery = <T>(
	items: T[],
	text: (item: T) => (string | null | undefined)[],
): T[] =>
	// 言葉で絞っている間と、読んでいる間は、語句では絞らない（文は語句として何にも当たらず、読む間だけ一覧が空になる）
	areaFilter.query.trim() && !wishResult() && wishFilter.state !== "reading"
		? items.filter((i) => matchesQuery(areaFilter.query, text(i)))
		: items;

// 絞った結果が空のときの題。言葉で絞っていれば（効くのは会の一覧だけ。events）それを、検索語があればそれを、無ければ fallback
export const emptyTitle = (fallback: string, events = false): string => {
	const query = areaFilter.query.trim();
	if (wishResult())
		return events
			? `「${query}」に合いそうな間は見つかりませんでした。`
			: fallback;
	return query ? `「${query}」は見つかりませんでした。` : fallback;
};

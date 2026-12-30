import { DEFAULT_SORT, SPACE_SORTS, type SpaceSort } from "./space-sort.ts";

// 絞り込みをブラウザに覚える鍵。app.html の script も同じ鍵を見ている（足したらそちらにも足す）
export const AREA_KEY = "magari-area";
export const QUERY_KEY = "magari-query";
export const WALL_KEY = "magari-wall";
export const SORT_KEY = "magari-space-sort";
// 最後に見ていたイベントの見せ方（フライヤーかカレンダー）。ホーム画面から開いたときに、そこから始める（app.html の script）
export const VIEW_KEY = "magari-view";
// いまのページから、覚える見せ方を決める。タイムラインは既定なので消す（null）。見せ方でないページでは変えない（undefined）
export function keptView(pathname: string): string | null | undefined {
	if (pathname === "/events") return null;
	return ["/events/wall", "/events/calendar"].find(
		(p) => pathname === p || pathname.startsWith(`${p}/`),
	);
}
// 言葉で絞った結果。開き直しても続きから見られるよう、タブを閉じるまで（sessionStorage）覚える
export const WISH_KEY = "magari-wish";
// 覚えた結果を使う間。サーバーが同じ言葉の結果を使い回す間（/api/events/match）に揃える
export const WISH_KEEP_MS = 30 * 60 * 1000;

export type WishResult = {
	wish: string;
	ids: string[];
	days: number;
	// 読んだエリア（空ならすべて）
	areas: string[];
	at: number;
};
export function parseWish(raw: string | null, now: number): WishResult | null {
	try {
		const v = JSON.parse(raw ?? "null");
		return v &&
			typeof v.wish === "string" &&
			Array.isArray(v.ids) &&
			Array.isArray(v.areas) &&
			typeof v.days === "number" &&
			now - v.at < WISH_KEEP_MS
			? v
			: null;
	} catch {
		return null;
	}
}
// 読んだエリアが、いま選んでいるエリアを含むか（すべてを読んでいれば、どう選んでも含む）
export const coversAreas = (read: string[], selected: string[]): boolean =>
	read.length === 0 ||
	(selected.length > 0 && selected.every((a) => read.includes(a)));

// 壁の見せ方。once: 繰り返し開かれる会は、いちばん先の 1 枚だけ。
// uploaded: 主催が上げた画像のフライヤーだけ（自動のビラを貼らない）。cols: デスクトップでの列の数
export const WALL_COLS = [3, 4, 5];
export const WALL_DEFAULT = { once: false, uploaded: false, cols: 4 };

// 保存形式は JSON の配列。以前は文字列 1 つだったので、それも読める
export function parseAreas(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed)
			? parsed.filter((s) => typeof s === "string")
			: [];
	} catch {
		return [raw];
	}
}

export function parseWall(raw: string | null): typeof WALL_DEFAULT {
	try {
		const saved = JSON.parse(raw ?? "{}") ?? {};
		return {
			once: saved.once === true,
			uploaded: saved.uploaded === true,
			cols: WALL_COLS.includes(saved.cols) ? saved.cols : WALL_DEFAULT.cols,
		};
	} catch {
		return { ...WALL_DEFAULT };
	}
}

export const parseSort = (raw: string | null): SpaceSort =>
	SPACE_SORTS.find((o) => o.key === raw)?.key ?? DEFAULT_SORT;

// URL に載せる絞り込み（?area=東京,大阪&q=カレー&sort=soon）。開いている一覧の URL を渡せば、踏んだ人にも同じ絞り込みで出る。
// タグ（?group=）は前から URL にある（見せ方はパスに持つ。tab-url.ts）。言葉で絞った文は載せない（保存しない決まり。DESIGN.md）
export type UrlFilter = {
	areas: string[];
	query: string;
	// ハコの一覧でだけ使う。ほかのページでは null
	sort: SpaceSort | null;
};
const URL_KEYS = ["area", "q", "sort"];
// どれも書いていなければ null（覚えているものを使う）。1 つでもあれば、書いていないものは選んでいない形にする。
// 画面にそのまま出るので、エリアは数と長さを限る
export function readUrlFilter(
	params: URLSearchParams,
	spaces: boolean,
): UrlFilter | null {
	if (!URL_KEYS.some((k) => params.has(k))) return null;
	const areas = (params.get("area") ?? "")
		.split(",")
		.map((a) => a.trim())
		.filter((a) => a && a.length <= 20);
	return {
		areas: [...new Set(areas)].slice(0, 20),
		query: (params.get("q") ?? "").slice(0, 200),
		sort: spaces ? parseSort(params.get("sort")) : null,
	};
}
// params のほかのクエリは残して、絞り込みだけを書き直したもの
export function writeUrlFilter(
	params: URLSearchParams,
	filter: UrlFilter,
): URLSearchParams {
	const next = new URLSearchParams(params);
	for (const k of URL_KEYS) next.delete(k);
	if (filter.areas.length) next.set("area", filter.areas.join(","));
	if (filter.query.trim()) next.set("q", filter.query.trim());
	if (filter.sort && filter.sort !== DEFAULT_SORT)
		next.set("sort", filter.sort);
	return next;
}
// URL に書く形。エリアを区切る , は %2C にしない（クエリにそのまま書けて、読むときはどちらも同じに読める）
export const filterSearch = (params: URLSearchParams): string =>
	params.toString().replaceAll("%2C", ",");

// タブ（見せ方）の URL。1 段目がナビ（/events、/spaces、/@handle）、2 段目がタブで、既定のタブは 2 段目を持たない。
// クエリに持つのは絞り込み（?area= ?q= ?sort= ?group=）だけ。ルートの側は src/params.ts の spacetab・pagetab が受ける

// イベントの一覧の見せ方。既定はタイムライン（/events）。カレンダーは、その下に週や月を持つ（/events/calendar/2027-01）
export const EVENT_TABS = ["wall", "calendar"];
// ハコの一覧の見せ方。既定は看板（/spaces）
export const SPACE_TABS = ["list", "plan"];
export const GROUP_TABS = ["list", "map"];
// ページ（/@handle）の見せ方。既定はタイムライン（/@handle）
export const PAGE_TABS = ["wall", "calendar", "plan"];

export const isEventList = (pathname: string): boolean =>
	pathname === "/events" || pathname.startsWith("/events/");

export const isSpaceList = (pathname: string): boolean =>
	pathname === "/spaces" || SPACE_TABS.some((t) => pathname === `/spaces/${t}`);

export const isGroupList = (pathname: string): boolean =>
	pathname === "/groups" || GROUP_TABS.some((t) => pathname === `/groups/${t}`);

export const actorTabHref = (handle: string, tab: string): string =>
	tab === "timeline" ? `/@${handle}` : `/@${handle}/${tab}`;

// 前の URL（ブックマーク、入れてある PWA のショートカット、貼られたリンク、検索エンジン）の送り先。送らなくてよければ null。
// イベントの見せ方が 1 段目にあった頃（/wall、/calendar/…）は、/events の下へ。
// タブを ?tab= に持っていた頃は、既定のタブと無いタブをタブなしの URL へ。ほかのクエリ（絞り込み）は残す
export function legacyTabRedirect(url: URL): string | null {
	if (EVENT_TABS.some((t) => new RegExp(`^/${t}(/|$)`).test(url.pathname)))
		return `/events${url.pathname}${url.search}`;
	const tab = url.searchParams.get("tab");
	if (tab === null) return null;
	const tabs =
		url.pathname === "/spaces"
			? SPACE_TABS
			: /^\/@[a-z0-9_]+$/.test(url.pathname)
				? PAGE_TABS
				: null;
	if (!tabs) return null;
	const rest = url.search
		.slice(1)
		.split("&")
		.filter((p) => p && !p.startsWith("tab="))
		.join("&");
	return `${url.pathname}${tabs.includes(tab) ? `/${tab}` : ""}${rest ? `?${rest}` : ""}`;
}

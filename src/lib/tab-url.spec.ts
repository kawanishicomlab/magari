import { describe, expect, it } from "vitest";
import {
	actorTabHref,
	isEventList,
	isGroupList,
	isSpaceList,
	legacyTabRedirect,
} from "./tab-url";

const redirect = (href: string) =>
	legacyTabRedirect(new URL(href, "https://magari.cc"));

describe("isGroupList", () => {
	it("グループの一覧と、その見せ方のページだけを一覧と見る", () => {
		expect(isGroupList("/groups")).toBe(true);
		expect(isGroupList("/groups/list")).toBe(true);
		expect(isGroupList("/groups/map")).toBe(true);
		expect(isGroupList("/groups/new")).toBe(false);
		expect(isGroupList("/spaces")).toBe(false);
	});
});

describe("isSpaceList", () => {
	it("ハコの一覧は、どの見せ方でもハコの一覧", () => {
		expect(isSpaceList("/spaces")).toBe(true);
		expect(isSpaceList("/spaces/list")).toBe(true);
		expect(isSpaceList("/spaces/plan")).toBe(true);
	});
	it("ハコを載せるフォームは、一覧ではない", () => {
		expect(isSpaceList("/spaces/new")).toBe(false);
		expect(isSpaceList("/events")).toBe(false);
	});
});

describe("actorTabHref", () => {
	it("既定のタブ（タイムライン）は、ページそのものの URL", () => {
		expect(actorTabHref("eden", "timeline")).toBe("/@eden");
	});
	it("ほかのタブは、2 段目に持つ", () => {
		expect(actorTabHref("eden", "wall")).toBe("/@eden/wall");
		expect(actorTabHref("eden", "plan")).toBe("/@eden/plan");
	});
});

describe("legacyTabRedirect", () => {
	it("?tab= の付いた前の URL は、タブをパスに持つ URL へ送る", () => {
		expect(redirect("/@eden?tab=wall")).toBe("/@eden/wall");
		expect(redirect("/@eden?tab=calendar")).toBe("/@eden/calendar");
		expect(redirect("/@eden?tab=plan")).toBe("/@eden/plan");
		expect(redirect("/spaces?tab=list")).toBe("/spaces/list");
		expect(redirect("/spaces?tab=plan")).toBe("/spaces/plan");
	});
	it("既定のタブと、無いタブは、タブなしの URL へ送る", () => {
		expect(redirect("/@eden?tab=timeline")).toBe("/@eden");
		expect(redirect("/spaces?tab=board")).toBe("/spaces");
		expect(redirect("/@eden?tab=nope")).toBe("/@eden");
	});
	it("絞り込みのクエリは残す", () => {
		expect(
			decodeURI(redirect("/spaces?area=東京,大阪&tab=list&group=eden") ?? ""),
		).toBe("/spaces/list?area=東京,大阪&group=eden");
	});
	it("イベントの見せ方が 1 段目にあった頃の URL は、/events の下へ送る", () => {
		expect(redirect("/wall")).toBe("/events/wall");
		expect(redirect("/wall?group=eden")).toBe("/events/wall?group=eden");
		expect(redirect("/calendar")).toBe("/events/calendar");
		expect(redirect("/calendar/month")).toBe("/events/calendar/month");
		expect(redirect("/calendar/2027-01?group=eden")).toBe(
			"/events/calendar/2027-01?group=eden",
		);
	});
	it("イベントの一覧かどうかは、/events とその下", () => {
		expect(isEventList("/events")).toBe(true);
		expect(isEventList("/events/wall")).toBe(true);
		expect(isEventList("/events/calendar/2027-01")).toBe(true);
		expect(isEventList("/eventers")).toBe(false);
		expect(isEventList("/e/abc")).toBe(false);
	});
	it("?tab= の無い URL と、タブを持たないページは送らない", () => {
		expect(redirect("/events/wall")).toBeNull();
		expect(redirect("/wallpaper")).toBeNull();
		expect(redirect("/@eden")).toBeNull();
		expect(redirect("/spaces?area=東京")).toBeNull();
		expect(redirect("/@eden/past?tab=wall")).toBeNull();
		expect(redirect("/new?tab=list")).toBeNull();
	});
});

import { describe, expect, it } from "vitest";
import { actorJsonLd, eventJsonLd, jsonLdScript } from "./jsonld";
import type { ActorProfile, EventDetail } from "./types";

const event = (over: Partial<EventDetail>) =>
	({
		id: "abc",
		title: "カレーの会",
		startsAt: "2026-12-20T10:00:00.000Z",
		endsAt: "2026-12-20T13:00:00.000Z",
		allDay: false,
		locationName: null,
		locationAddress: null,
		onlineUrl: null,
		space: null,
		hosts: [],
		flyerUrl: null,
		description: null,
		status: "published",
		...over,
	}) as EventDetail;
const actor = (over: Partial<ActorProfile>) =>
	({
		handle: "curry_shop",
		name: "カレー屋",
		kind: "space",
		avatarUrl: null,
		headerUrl: null,
		summary: null,
		catch: null,
		url: null,
		xHandle: null,
		instagram: null,
		address: null,
		...over,
	}) as ActorProfile;
const origin = "https://magari.cc";

describe("eventJsonLd", () => {
	it("題・日時・ハコ・主催・フライヤーを Event として書く", () => {
		expect(
			eventJsonLd(
				event({
					description: "持ち寄りです",
					space: { handle: "curry_shop", name: "カレー屋", kind: "space" },
					hosts: [{ handle: "taro", name: "太郎", kind: "person" }],
					flyerUrl: "/i/flyers/a.jpg",
				}),
				origin,
			),
		).toEqual({
			"@context": "https://schema.org",
			"@type": "Event",
			name: "カレーの会",
			url: "https://magari.cc/e/abc",
			startDate: "2026-12-20T10:00:00.000Z",
			endDate: "2026-12-20T13:00:00.000Z",
			eventStatus: "https://schema.org/EventScheduled",
			eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
			location: {
				"@type": "Place",
				name: "カレー屋",
				url: "https://magari.cc/@curry_shop",
			},
			description: "持ち寄りです",
			image: ["https://magari.cc/i/flyers/a.jpg"],
			organizer: [
				{ "@type": "Person", name: "太郎", url: "https://magari.cc/@taro" },
			],
		});
	});
	it("終日は JST の日付で書き、中止は eventStatus に出す", () => {
		const ld = eventJsonLd(
			event({
				allDay: true,
				startsAt: "2026-12-19T15:00:00.000Z",
				endsAt: null,
				status: "cancelled",
			}),
			origin,
		);
		expect(ld.startDate).toBe("2026-12-20");
		expect(ld).not.toHaveProperty("endDate");
		expect(ld.eventStatus).toBe("https://schema.org/EventCancelled");
	});
	it("住所は公開のときだけ。オンラインの会は VirtualLocation", () => {
		expect(
			eventJsonLd(
				event({ locationName: "公園", locationAddress: "大阪市1-1" }),
				origin,
			).location,
		).toEqual({ "@type": "Place", name: "公園", address: "大阪市1-1" });
		const online = eventJsonLd(
			event({ onlineUrl: "https://example.com/room" }),
			origin,
		);
		expect(online.location).toEqual({
			"@type": "VirtualLocation",
			url: "https://example.com/room",
		});
		expect(online.eventAttendanceMode).toBe(
			"https://schema.org/OnlineEventAttendanceMode",
		);
	});
});

describe("actorJsonLd", () => {
	it("住所のあるハコは LocalBusiness。外のアカウントを sameAs に並べる", () => {
		expect(
			actorJsonLd(
				actor({
					address: "大阪市1-1",
					catch: "毎日カレー",
					headerUrl: "/i/headers/a.jpg",
					url: "https://curry.example",
					xHandle: "curry_shop_x",
					instagram: "curry_insta",
				}),
				origin,
			),
		).toEqual({
			"@context": "https://schema.org",
			"@type": "LocalBusiness",
			name: "カレー屋",
			url: "https://magari.cc/@curry_shop",
			description: "毎日カレー",
			image: "https://magari.cc/i/headers/a.jpg",
			address: "大阪市1-1",
			sameAs: [
				"https://curry.example",
				"https://x.com/curry_shop_x",
				"https://www.instagram.com/curry_insta",
			],
		});
	});
	it("住所の無いハコは Place、団体は Organization。人には書かない", () => {
		expect(actorJsonLd(actor({}), origin)?.["@type"]).toBe("Place");
		expect(actorJsonLd(actor({ kind: "group" }), origin)?.["@type"]).toBe(
			"Organization",
		);
		expect(actorJsonLd(actor({ kind: "person" }), origin)).toBeNull();
	});
});

describe("jsonLdScript", () => {
	it("中身でタグを閉じられないよう、< を逃がす", () => {
		const html = jsonLdScript({ name: "</script><script>alert(1)" });
		expect(html).toBe(
			'<script type="application/ld+json">{"name":"\\u003c/script>\\u003cscript>alert(1)"}</script>',
		);
	});
});

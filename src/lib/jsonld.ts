// 検索エンジンに渡す構造化データ（schema.org の JSON-LD）。検索に載せるページにだけ書く。
// 店の名前で検索した人に、検索結果の中で予定を見せてもらうため
import { dayKey } from "./date";
import { lead } from "./text";
import type { ActorProfile, EventDetail } from "./types";

type JsonLd = Record<string, unknown>;

// undefined・null・空の配列の項目は書かない
const compact = (o: JsonLd): JsonLd =>
	Object.fromEntries(
		Object.entries(o).filter(
			([, v]) => v != null && !(Array.isArray(v) && v.length === 0),
		),
	);

function eventLocation(e: EventDetail, origin: string): JsonLd | undefined {
	const name = e.space?.name ?? e.locationName;
	if (name)
		return compact({
			"@type": "Place",
			name,
			url: e.space ? `${origin}/@${e.space.handle}` : undefined,
			address: e.locationAddress,
		});
	if (e.onlineUrl) return { "@type": "VirtualLocation", url: e.onlineUrl };
}

export function eventJsonLd(e: EventDetail, origin: string): JsonLd {
	const place = e.space?.name ?? e.locationName;
	const end = e.endsAt && new Date(e.endsAt) > new Date(e.startsAt);
	return compact({
		"@context": "https://schema.org",
		"@type": "Event",
		name: e.title,
		url: `${origin}/e/${e.id}`,
		startDate: e.allDay ? dayKey(e.startsAt) : e.startsAt,
		// 終日の終わりは次の日の 0 時。長さをこちらで決めないので書かない
		endDate: end && !e.allDay ? e.endsAt : undefined,
		eventStatus: `https://schema.org/Event${e.status === "cancelled" ? "Cancelled" : "Scheduled"}`,
		eventAttendanceMode: `https://schema.org/${!e.onlineUrl ? "Offline" : place ? "Mixed" : "Online"}EventAttendanceMode`,
		location: eventLocation(e, origin),
		description: e.description,
		image: e.flyerUrl
			? [e.flyerUrl.startsWith("/") ? origin + e.flyerUrl : e.flyerUrl]
			: undefined,
		organizer: e.hosts.map((h) => ({
			"@type": h.kind === "person" ? "Person" : "Organization",
			name: h.name,
			url: `${origin}/@${h.handle}`,
		})),
	});
}

// ハコと団体のページ。人のページには書かない（個人を検索結果で目立たせない）
export function actorJsonLd(a: ActorProfile, origin: string): JsonLd | null {
	if (a.kind === "person") return null;
	const image = a.headerUrl ?? a.avatarUrl;
	return compact({
		"@context": "https://schema.org",
		"@type":
			a.kind === "group"
				? "Organization"
				: a.address
					? "LocalBusiness"
					: "Place",
		name: a.name,
		url: `${origin}/@${a.handle}`,
		description: a.catch ?? lead(a.summary),
		image: image?.startsWith("/") ? origin + image : image,
		address: a.address,
		sameAs: [
			a.url,
			a.xHandle && `https://x.com/${a.xHandle}`,
			a.instagram && `https://www.instagram.com/${a.instagram}`,
		].filter(Boolean),
	});
}

// <svelte:head> に {@html} で置く。データなので CSP の script-src には掛からない
export const jsonLdScript = (ld: JsonLd) =>
	`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;

// Blooming Camp（さくらインターネット。大阪・うめきた）の予定を読む。iCal が無いので、公式のイベント一覧
// （bloomingcamp.sakura.ad.jp/events/）のページに埋め込まれた、開催予定の一覧（__NEXT_DATA__）を読む。
// 載っているのは、これから開く会だけ。日付（eventDate）と時刻（「17:00-19:00」のような文）は別の項目に入っている
import { IMPORTER_UA } from "./freecalend";
import type { IcsCalendar, IcsEvent } from "./ics";

const EVENTS_URL = "https://bloomingcamp.sakura.ad.jp/events/";
const JST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
const FETCH_TIMEOUT_MS = 15_000;

export function isBloomingCamp(url: string): boolean {
	return url.startsWith(EVENTS_URL);
}

const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s;
const TIME = /(\d{1,2}):(\d{2})(?:\s*[-‐–—~〜]\s*(\d{1,2}):(\d{2}))?/;

type Item = {
	id: string;
	title: string;
	eventDate: string;
	time?: string | null;
	place?: string | null;
	price?: string | null;
};

function toEvent(item: Item): IcsEvent {
	// その日の JST 0 時
	const day =
		Math.floor((Date.parse(item.eventDate) + JST_OFFSET_MS) / DAY_MS) * DAY_MS -
		JST_OFFSET_MS;
	const at = (h: string, m: string) => new Date(day + (+h * 60 + +m) * 60_000);
	const t = TIME.exec((item.time ?? "").normalize("NFKC"));
	const start = t ? at(t[1], t[2]) : new Date(day);
	let end = t ? (t[3] ? at(t[3], t[4]) : null) : new Date(day + DAY_MS);
	if (end && end <= start) end = new Date(end.getTime() + DAY_MS);
	return {
		uid: `bloomingcamp-${item.id}`,
		summary: item.title,
		description: [
			item.price && `参加費: ${item.price}`,
			`${EVENTS_URL}${item.id}/`,
		]
			.filter(Boolean)
			.join("\n"),
		location: item.place || null,
		start,
		end,
		allDay: !t,
		rrule: null,
		exdates: [],
		recurrenceId: null,
		cancelled: false,
	};
}

// 一覧の無いページ（作りが変わった）は読めなかったことにする。空の予定表として扱うと、写した会が消える
export function parseBloomingCampEvents(html: string): IcsEvent[] {
	const json = NEXT_DATA.exec(html)?.[1];
	const contents = json
		? JSON.parse(json)?.props?.pageProps?.eventListData?.contents
		: null;
	if (!Array.isArray(contents))
		throw new Error("Blooming Camp のイベントの一覧が見つからない");
	return (contents as Item[]).map(toEvent);
}

export async function fetchBloomingCamp(): Promise<IcsCalendar> {
	const res = await fetch(EVENTS_URL, {
		headers: { "user-agent": IMPORTER_UA },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return { name: null, events: parseBloomingCampEvents(await res.text()) };
}

// TimeTree の公開カレンダー（timetreeapp.com/public_calendars/{名前}、timetr.ee/p/{名前}）を読む。iCal が無いので、
// ページの JS が叩く GET /api/v2/public_calendars/{名前}/public_events を同じ形で呼ぶ。ログインは要らない。
import { IMPORTER_UA } from "./freecalend";
import type { IcsCalendar, IcsEvent } from "./ics";

const JST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
const FETCH_TIMEOUT_MS = 15_000;
// 1 ページは 300 件まで。続きは paging.next_cursor を cursor に渡して読む
const MAX_PAGES = 20;
// ページの JS が付けている、呼び出し元の印。無いと 404 が返る
const CLIENT = "web/2.1.0/ja";

export function timetreeAlias(url: string): string | null {
	return (
		/(?:timetreeapp\.com\/public_calendars|timetr\.ee\/p)\/([a-z_0-9]+)/.exec(
			url,
		)?.[1] ?? null
	);
}

type TimetreeEvent = {
	id: string;
	title: string;
	note: string | null;
	overview: string | null;
	link_url: string | null;
	location_name: string | null;
	all_day: boolean;
	// ミリ秒。終日の予定は、始まりの日と最後の日の、UTC の 0 時
	start_at: number;
	end_at: number;
	// 繰り返しの予定は ["RRULE:FREQ=…"]
	recurrences: string[] | null;
	// TimeTree の予定のページ
	url: string;
};

type TimetreePage = {
	paging?: { next: boolean; next_cursor: string };
	public_events: TimetreeEvent[];
};

function readPage(text: string): TimetreePage {
	const page = JSON.parse(text) as Partial<TimetreePage>;
	if (!Array.isArray(page.public_events))
		throw new Error("TimeTree の予定の並びが見つからない");
	return page as TimetreePage;
}

const toEvent = (e: TimetreeEvent): IcsEvent => ({
	uid: `timetree-${e.id}`,
	summary: e.title,
	// リンクは、会の告知先として説明に残す（run.ts の unwrapUrl が読む）。主催が貼ったものを先に、無ければ TimeTree の予定のページ
	description: [e.note || e.overview, e.link_url, e.url]
		.filter(Boolean)
		.join("\n"),
	location: e.location_name || null,
	start: new Date(e.all_day ? e.start_at - JST_OFFSET_MS : e.start_at),
	end: e.all_day
		? new Date(e.end_at - JST_OFFSET_MS + DAY_MS)
		: e.end_at > e.start_at
			? new Date(e.end_at)
			: null,
	allDay: e.all_day,
	rrule:
		e.recurrences
			?.find((r) => r.startsWith("RRULE:"))
			?.slice("RRULE:".length) ?? null,
	exdates: [],
	recurrenceId: null,
	cancelled: false,
});

export const parseTimetreeEvents = (text: string): IcsEvent[] =>
	readPage(text).public_events.map(toEvent);

export async function fetchTimetree(
	url: string,
	from: Date,
	to: Date,
): Promise<IcsCalendar> {
	const alias = timetreeAlias(url);
	if (!alias) throw new Error(`TimeTree の URL ではありません: ${url}`);
	const base = `https://timetreeapp.com/api/v2/public_calendars/${alias}/public_events?from=${from.getTime()}&to=${to.getTime()}`;
	const events: IcsEvent[] = [];
	let cursor: string | null = null;
	for (let i = 0; i < MAX_PAGES; i++) {
		const res = await fetch(
			cursor ? `${base}&cursor=${encodeURIComponent(cursor)}` : base,
			{
				headers: { "user-agent": IMPORTER_UA, "x-timetreea": CLIENT },
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const page = readPage(await res.text());
		events.push(...page.public_events.map(toEvent));
		if (!page.paging?.next) return { name: null, events };
		cursor = page.paging.next_cursor;
	}
	throw new Error("TimeTree の予定が多すぎる");
}

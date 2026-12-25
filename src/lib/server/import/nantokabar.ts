// なんとかBAR（高円寺）の予定を読む。iCal が無いので、公式の月ごとのページ
// （shirouto.org/nantokabar/schedule/YYYYMM）の表を読む。1 日に昼と夜の 2 枠で、枠の中身はその日の店主の店の名前。
import { IMPORTER_UA, monthsBetween } from "./freecalend";
import type { IcsCalendar, IcsEvent } from "./ics";

const JST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
// 公式ページの「夜はだいたい19時オープンです！」から
const NIGHT_OPEN_HOUR = 19;

export function isNantokabar(url: string): boolean {
	return /shirouto\.org\/nantokabar/.test(url);
}

const CELL =
	/<span class="daynum">(\d{1,2})\/(\d{1,2})\(.*?<p class="daytime">昼:(.*?)<\/p><p class="nighttime">夜:(.*?)<\/p>/gs;
// 店主の一言の付いた枠は、マウスを載せると出る吹き出し（overlib）に一言が入っている
const COMMENT = /overlib\('(.*)',CAPTION,'/s;
// 吹き出しの中身には <br> が入るので、タグを落とす前に、吹き出しを持つ開きタグごと落とす
const COMMENT_OPEN = /<span class="comment".*?onmouseout="[^"]*">/gs;

const unescapeHtml = (s: string) =>
	s
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/&amp;/g, "&");

// 表の無いページ（作りが変わった、工事中）は読めなかったことにする。空の月として扱うと、写した会が消える
export function parseNantokabarMonth(
	html: string,
	y: number,
	m: number,
): IcsEvent[] {
	const events: IcsEvent[] = [];
	let cells = 0;
	for (const [, month, day, noon, night] of html.matchAll(CELL)) {
		cells++;
		if (+month !== m) continue;
		const dayStart = Date.UTC(y, m - 1, +day) - JST_OFFSET_MS;
		const date = `${y}-${String(m).padStart(2, "0")}-${day.padStart(2, "0")}`;
		for (const [slot, cell] of [
			["noon", noon],
			["night", night],
		] as const) {
			const summary = unescapeHtml(
				cell.replace(COMMENT_OPEN, "").replace(/<[^>]+>/g, ""),
			).trim();
			if (!summary) continue;
			const comment = COMMENT.exec(cell)?.[1].replace(/\\'/g, "'");
			events.push({
				uid: `nantokabar-${date}-${slot}`,
				summary,
				description: comment || null,
				location: null,
				start: new Date(
					dayStart + (slot === "night" ? NIGHT_OPEN_HOUR * 3_600_000 : 0),
				),
				end: slot === "night" ? null : new Date(dayStart + DAY_MS),
				allDay: slot === "noon",
				rrule: null,
				exdates: [],
				recurrenceId: null,
				cancelled: false,
			});
		}
	}
	if (!cells) throw new Error("なんとかBAR の予定の表が見つからない");
	return events;
}

// 予定のページは 2010 年からあるが、1 月に 1 ページなので、さかのぼるのは先月まで
export async function fetchNantokabar(
	from: Date,
	to: Date,
): Promise<IcsCalendar> {
	const now = new Date(Date.now() + JST_OFFSET_MS);
	const lastMonth = new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1) - JST_OFFSET_MS,
	);
	const events: IcsEvent[] = [];
	for (const { y, m } of monthsBetween(
		from < lastMonth ? lastMonth : from,
		to,
	)) {
		const res = await fetch(
			`https://www.shirouto.org/nantokabar/schedule/${y}${String(m).padStart(2, "0")}`,
			{ headers: { "user-agent": IMPORTER_UA } },
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		events.push(...parseNantokabarMonth(await res.text(), y, m));
	}
	return { name: null, events };
}

import { dayKey } from "./date";

const pad2 = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;

// JST の暦日を UTC の Date として扱う（日付計算は UTC メソッドで行い、タイムゾーンの影響を受けない）
const utc = (y: number, m: number, d: number) =>
	new Date(Date.UTC(y, m - 1, d));

export function parseMonth(ym: string): { year: number; month: number } | null {
	const m = /^(\d{4})-(\d{2})$/.exec(ym);
	if (!m) return null;
	const year = Number(m[1]);
	const month = Number(m[2]);
	return month >= 1 && month <= 12 ? { year, month } : null;
}

export function currentMonth(now = new Date()): {
	year: number;
	month: number;
} {
	const [y, m] = dayKey(now).split("-").map(Number);
	return { year: y, month: m };
}

export function shiftMonth(
	year: number,
	month: number,
	delta: number,
): { year: number; month: number } {
	const d = utc(year, month + delta, 1);
	return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export const monthKey = (year: number, month: number) =>
	`${year}-${pad2(month)}`;

// 日曜始まり。前後の月の日で 7 の倍数に揃える。
export function monthGrid(year: number, month: number): string[][] {
	const first = utc(year, month, 1);
	const start = utc(year, month, 1 - first.getUTCDay());
	const daysInMonth = utc(year, month + 1, 0).getUTCDate();
	const last = utc(year, month, daysInMonth);
	const end = utc(year, month, daysInMonth + (6 - last.getUTCDay()));

	const weeks: string[][] = [];
	for (let t = start.getTime(); t <= end.getTime(); ) {
		const week: string[] = [];
		for (let i = 0; i < 7; i++, t += 86_400_000) {
			const d = new Date(t);
			week.push(key(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
		}
		weeks.push(week);
	}
	return weeks;
}

// グリッドが覆う範囲を JST 0 時基準の瞬間で返す（from 以上 to 未満）
export function gridRange(
	year: number,
	month: number,
): { from: Date; to: Date } {
	const grid = monthGrid(year, month);
	return daysRange(grid[0][0], grid.at(-1)?.at(-1) as string);
}

function daysRange(first: string, last: string): { from: Date; to: Date } {
	const jstMidnight = (k: string) => new Date(`${k}T00:00:00+09:00`);
	const to = new Date(jstMidnight(last).getTime() + 86_400_000);
	return { from: jstMidnight(first), to };
}

// 「2026-12-07」。実在する日だけ
export function parseDay(s: string): string | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
	const [y, m, d] = s.split("-").map(Number);
	const date = utc(y, m, d);
	return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? s : null;
}

export function shiftDay(day: string, delta: number): string {
	const [y, m, d] = day.split("-").map(Number);
	const t = utc(y, m, d + delta);
	return key(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// ハコや主催のページの、その日の会が並んでいる所（まとめの行・升から飛ぶ先）。
// ページのタイムラインが持つのは、これからの間と、これまでの数件だけ。
// それより前の日は「これまでの間」（/past）を、その日の終わりから前へ出す
export function actorDayHref(
	handle: string,
	day: string,
	now = new Date(),
): string {
	// 始まってから 1 日は「これから」に残る（types.ts の pastBefore と同じ境目）
	if (day >= dayKey(new Date(now.getTime() - 86_400_000)))
		return `/@${handle}#d-${day}`;
	const before = new Date(`${shiftDay(day, 1)}T00:00:00+09:00`).toISOString();
	return `/@${handle}/past?before=${encodeURIComponent(before)}#d-${day}`;
}

// その日を含む週（日曜始まりの 7 日）
export function weekOf(day: string): string[] {
	const [y, m, d] = day.split("-").map(Number);
	const start = shiftDay(day, -utc(y, m, d).getUTCDay());
	return Array.from({ length: 7 }, (_, i) => shiftDay(start, i));
}

// 週が覆う範囲（from 以上 to 未満）
export function weekRange(week: string[]): { from: Date; to: Date } {
	return daysRange(week[0], week[6]);
}

// 「2026年12月6日〜12日」。月や年をまたぐときだけ、終わりにも月や年を書く
export function weekLabel(week: string[]): string {
	const [y1, m1, d1] = week[0].split("-").map(Number);
	const [y2, m2, d2] = week[6].split("-").map(Number);
	const end = `${y2 !== y1 ? `${y2}年` : ""}${m2 !== m1 || y2 !== y1 ? `${m2}月` : ""}${d2}日`;
	return `${y1}年${m1}月${d1}日〜${end}`;
}

// カレンダーの項目に重ねるプレビューの位置（画面の座標）。右に入れば右、入らなければ左に出す。
// 上端は項目に揃え、画面からはみ出す分だけずらす
export function previewPosition(
	anchor: { left: number; right: number; top: number },
	size: { width: number; height: number },
	view: { width: number; height: number },
	gap = 8,
): { left: number; top: number } {
	const right = anchor.right + gap;
	const left = anchor.left - gap - size.width;
	const x =
		right + size.width <= view.width - gap
			? right
			: left >= gap
				? left
				: Math.max(gap, Math.min(right, view.width - size.width - gap));
	const y = Math.max(
		gap,
		Math.min(anchor.top, view.height - size.height - gap),
	);
	return { left: x, top: y };
}

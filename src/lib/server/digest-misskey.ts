// 「きょうの会」の Misskey での書き方。X と違い、長さに余裕があってリンクに料金がかからないので、
// 1 日 1 本にまとめ（続けて何本も出すのは、misskey.io の決まりが禁じている）、題を会のページへのリンクにする。
// 地域の見出しは、その地域で絞った一覧（/events?area=）へのリンクにする（きょうより先の会も、その地域のものだけ見られる）
import { compareArea } from "../area.ts";
import { formatDay } from "../date.ts";
import type { DigestRow } from "./digest.ts";
import { KANSAI } from "./digest-x.ts";

// cw は畳んだときに見える見出しと、一覧へのリンク（Misskey の「内容を隠す」）。text はその中身
export type MisskeyDraft = { cw: string; text: string; eventIds: string[] };

// ノートの長さの上限（サーバーの既定）
export const MISSKEY_LIMIT = 3000;
const TITLE = 60;
const TAGS = "#まがり #イベントバー";

// MFM（Misskey の記法）で、メンション・タグ・絵文字・装飾・リンクになる文字を、全角に替えて無くす。
// 題は店の予定表に誰かが書いた字なので、運営のアカウントのノートを飾らせない、人を呼ばせない
const WIDE: Record<string, string> = {
	"@": "＠",
	"#": "＃",
	"*": "＊",
	$: "＄",
	"[": "［",
	"]": "］",
	"(": "（",
	")": "）",
	"<": "＜",
	">": "＞",
	":": "：",
	"~": "〜",
	"`": "'",
};
export const mfmSafe = (text: string): string =>
	text
		.replace(/https?:\/\/[^\s)]+/g, "")
		.replace(/[@#*$[\]()<>:~`]/g, (c) => WIDE[c])
		.replace(/\s+/g, " ")
		.trim();

const groupOf = (area: string | null): string =>
	area && KANSAI.includes(area) ? "関西" : (area ?? "そのほか");

export function misskeyDraft(
	day: string,
	rows: DigestRow[],
	origin: string,
): MisskeyDraft | null {
	const events = rows
		.map((row) => ({
			row,
			title: [...mfmSafe(row.title)].slice(0, TITLE).join(""),
			venue: mfmSafe(
				(row.venue ?? "").replace(/^イベントバー/, "").split(/[,、]/)[0],
			),
		}))
		.filter((e) => e.title)
		// 東京、関西、そのほかの地域の順。同じ地域の中は、もとの順（始まる順）のまま
		.sort((a, b) => {
			const rank = (area: string | null) =>
				area === "東京" ? 0 : groupOf(area) === "関西" ? 1 : 2;
			return (
				rank(a.row.area) - rank(b.row.area) ||
				(rank(a.row.area) === 2 ? compareArea(a.row.area, b.row.area) : 0)
			);
		});
	if (!events.length) return null;
	// 「12月17日(木)」を「12/17(木)」に
	const date = formatDay(`${day}T00:00:00+09:00`)
		.replace("月", "/")
		.replace("日(", "(");
	const compose = (count: number) => {
		const lines: string[] = [];
		let group = "";
		for (const e of events.slice(0, count)) {
			if (groupOf(e.row.area) !== group) {
				group = groupOf(e.row.area);
				// 関西は、その日に会のある府県をまとめて選ぶ（会の無い府県を選んでも、一覧に何も足されない）
				const areas = [
					...new Set(
						events
							.filter((x) => groupOf(x.row.area) === group)
							.flatMap((x) => x.row.area ?? []),
					),
				];
				lines.push(
					areas.length
						? `【[${group}](${origin}/events?${new URLSearchParams({ area: areas.join(",") })})】`
						: `【${group}】`,
				);
			}
			lines.push(
				`${e.row.time}${e.venue ? ` ${e.venue}` : ""}`,
				`[${e.title}](${origin}/e/${e.row.eventId})`,
				"",
			);
		}
		if (count < events.length)
			lines.push(`ほか ${events.length - count} 件`, "");
		lines.push(TAGS);
		return lines.join("\n");
	};
	// 上限に収まるまで、後ろの会から省く
	let count = events.length;
	while (count > 1 && compose(count).length > MISSKEY_LIMIT) count--;
	return {
		cw: `${date} きょうの会 ${origin}/#events`,
		text: compose(count),
		eventIds: events.slice(0, count).map((e) => e.row.eventId),
	};
}

import { formatDay, formatWhen } from "#lib/date.ts";
import type { EventDetail } from "#lib/types.ts";

// 言葉で絞る。「静かに一人で飲める所」のような自由な一言と、これからの会の 1 件ずつが合うかを、
// Workers AI の決定モデル Clef（@cf/cloudflare/clef）に読ませる。Clef は文章を作らず、型つきの問いに確率で答える
// （使い方は hitalin/missmatch と同じ。あちらはサーバー、こちらは会）

export type ClefInput = {
	model: "clef";
	state: unknown;
	questions: Record<string, { type: "noul"; instructions: string }>;
	// 画像（data URI。4 枚まで。URL は渡せない）
	images?: string[];
};
export type ClefOutput = {
	answers: Record<string, { type: string; noul?: number }>;
	usage?: { input_tokens?: number };
};
export type ClefRunner = (input: ClefInput) => Promise<ClefOutput>;

export const clefRunner =
	(ai: Ai): ClefRunner =>
	(input) =>
		ai.run(
			"@cf/cloudflare/clef" as never,
			input as never,
		) as unknown as Promise<ClefOutput>;

// 読むのは、いまからこの日数のあいだの会だけ。Clef の費用は渡す文字の量で決まり
// （入力 100 万トークンで 21,818 Neurons。無料枠は 1 日 10,000 Neurons）、先まで読むと 1 日に数回で枠が尽きる
export const MATCH_DAYS = 14;
export const MAX_WISH = 200;
// 1 回に並べる会の数。同じ state に並ぶほど物差しがそろうが、多すぎると決定を返せなくなる（missmatch の実測で 16）
export const BATCH = 16;
const ABOUT_CHARS = 160;
// これ以上の確率なら合うとみなす
const THRESHOLD = 0.5;

// 判定に渡す会の項目
export type Readable = Pick<
	EventDetail,
	| "id"
	| "title"
	| "description"
	| "startsAt"
	| "endsAt"
	| "allDay"
	| "area"
	| "locationName"
	| "onlineUrl"
	| "feeText"
	| "space"
	| "hosts"
>;

// 問いの鍵は会の ID でなく e0, e1… にする（ID は長く、問いと state の両方に載るので文字の量が増える）
const key = (i: number) => `e${i}`;

function eventState(e: Readable, i: number): Record<string, string> {
	const where = [
		e.area,
		e.space?.name ?? e.locationName,
		e.onlineUrl && "オンライン",
	]
		.filter(Boolean)
		.join(" ");
	// 空の項目は載せない
	return Object.fromEntries(
		Object.entries({
			key: key(i),
			title: e.title,
			when: formatWhen(e),
			where,
			by: e.hosts.map((h) => h.name).join("、"),
			fee: e.feeText,
			about: e.description?.replace(/\s+/g, " ").slice(0, ABOUT_CHARS),
		}).filter((entry): entry is [string, string] => Boolean(entry[1])),
	);
}

const DAY_MS = 86_400_000;
// 「明日」「今週末」が何日かを、言葉で渡す（日付と曜日だけ並べても、今週末を金曜や翌週まで広げて読んだ）
function calendar(now: Date): string {
	const days = Array.from({ length: 7 }, (_, i) =>
		formatDay(new Date(now.getTime() + i * DAY_MS)),
	);
	// 次の日曜までの土日（土曜なら今日と明日、日曜なら今日だけ）
	const sunday = days.findIndex((d) => d.includes("(日)"));
	const weekend = days
		.slice(0, sunday + 1)
		.filter((d) => /\((土|日)\)/.test(d));
	return `今日は${days[0]}、明日は${days[1]}、今週末は${weekend.join("と")}`;
}

export function matchRequests(
	wish: string,
	events: Readable[],
	now: Date,
): ClefInput[] {
	const requests: ClefInput[] = [];
	for (let from = 0; from < events.length; from += BATCH) {
		const batch = events.slice(from, from + BATCH);
		requests.push({
			model: "clef",
			state: {
				calendar: calendar(now),
				wish,
				events: batch.map((e, i) => eventState(e, from + i)),
			},
			// 問いの文は会の数だけ繰り返すので、短くする
			questions: Object.fromEntries(
				batch.map((_, i) => [
					key(from + i),
					{
						type: "noul" as const,
						instructions: `events の ${key(from + i)} は、wish の望み（内容・雰囲気・日時・場所）に合う会か`,
					},
				]),
			),
		});
	}
	return requests;
}

// 読めなかった束を半分に割る。同じ束をそのまま投げ直しても、Clef が決定を返せない入力なら同じ結果になる（missmatch の実測）
function split(req: ClefInput): ClefInput[] {
	const keys = Object.keys(req.questions);
	if (keys.length < 2) return [req];
	const state = req.state as { events: { key: string }[] };
	const half = Math.ceil(keys.length / 2);
	return [keys.slice(0, half), keys.slice(half)].map((part) => ({
		...req,
		state: {
			...state,
			events: state.events.filter((e) => part.includes(e.key)),
		},
		questions: Object.fromEntries(part.map((k) => [k, req.questions[k]])),
	}));
}

// 合うと読んだ会の ID。束は並列に投げ、読めなかった束は半分に割ってもう一度だけ投げる。
// それでも読めなかった束の会は合わない側に置く（complete が false）。どの束も読めなければ null（無料枠が尽きたときなど）
export async function matchEvents(
	runner: ClefRunner,
	wish: string,
	events: Readable[],
	now: Date,
): Promise<{ ids: string[]; complete: boolean } | null> {
	const requests = matchRequests(wish, events, now);
	const attempt = async (reqs: ClefInput[]) => {
		const settled = await Promise.allSettled(reqs.map(runner));
		return {
			outputs: settled.flatMap((s) =>
				s.status === "fulfilled" ? [s.value] : [],
			),
			failed: reqs.filter((_, i) => settled[i].status === "rejected"),
			reason: settled.find((s) => s.status === "rejected")?.reason,
		};
	};
	const first = await attempt(requests);
	// 全部だめなら枠か障害なので、割って投げ直さない（投げるだけ無駄になる）
	if (requests.length && first.failed.length === requests.length) {
		console.error("[match]", first.reason);
		return null;
	}
	const second = await attempt(first.failed.flatMap(split));
	if (second.failed.length) console.error("[match]", second.reason);
	const answers = Object.assign(
		{},
		...[...first.outputs, ...second.outputs].map((o) => o.answers),
	) as ClefOutput["answers"];
	return {
		ids: events
			.filter((_, i) => (answers[key(i)]?.noul ?? 0) >= THRESHOLD)
			.map((e) => e.id),
		complete: second.failed.length === 0,
	};
}

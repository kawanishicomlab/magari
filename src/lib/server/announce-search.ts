// 写した会の告知のポストを、X の公式の API で探す（Cron から毎時 35 分。worker.ts）。
// 告知がまだポストでない会について、主催とハコのポストを検索し、機械が確かめられたもの（judgeAnnounce の accept）だけを
// 告知にして、画像をフライヤーに写す。人が知らせる入口（/e/{id}/announce）と同じ結果を、人の手を待たずに出す。
//
// 料金は、返ってきたポスト 1 件ごと（当たりが無ければかからない）。払い過ぎないための決まり:
//   - 会ごとに、前に探した時刻を控え、次はそこから先のポストだけを探す（同じポストに 2 度払わない）
//   - 探すのは 1 日 1 度まで、開催が近い会だけ
//   - 1 日に読むポストの数に上限を置く。読んだ数は控え、残高の見張り（digest-send.ts）の見込みに入れる
//   - 残高が少ない日は探さない（使い切ると、同じ開発者アカウントのログインも止まるおそれがある）
import { env } from "cloudflare:workers";
import {
	and,
	asc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	notLike,
	or,
	sql,
} from "drizzle-orm";
import { dayKey } from "#lib/date.ts";
import {
	announceState,
	MAX_REMOVALS,
	optedOut,
	pickAnnounce,
	xSearchQuery,
} from "./announce.ts";
import { warmCard } from "./card.ts";
import type { Db } from "./db/index.ts";
import { actors, events, xReads } from "./db/schema.ts";
import { accessToken, MIN_BALANCE, xEnv } from "./digest-send.ts";
import { postFacts } from "./import/normalize.ts";
import { deleteMedia } from "./media.ts";
import { postWebhook } from "./moderation.ts";
import { listOptOuts } from "./opt-out.ts";
import { putImageFlyers } from "./post-flyer.ts";
import { type XApi, xApi } from "./x-api.ts";

const DAY_MS = 86_400_000;
// 1 度に探す会の数と、写す画像の数（Workers の外への要求は、1 度の実行で 50 まで）
const PER_RUN = 20;
const IMAGES_PER_RUN = 10;
// 開催がこの日数より先の会は、まだ探さない
const AHEAD_DAYS = 30;
// 直近の検索でさかのぼれるのは 7 日。はじめて探す会は、その少し手前から
const BACK_MS = 7 * DAY_MS - 3_600_000;
// 1 日に読むポストの上限（200 件で $1）
export const DAILY_READS = 200;

export async function searchAnnounces(
	db: Db,
	origin: string,
	now = new Date(),
	api: XApi = xApi(),
): Promise<{ result: string }> {
	const done = (result: string) => {
		console.log(`announce search: ${result}`);
		return { result };
	};
	const { ANNOUNCE_SEARCH_ENABLED, X_POST_BEARER, REPORT_WEBHOOK_URL } = xEnv();
	if (ANNOUNCE_SEARCH_ENABLED !== "1")
		return done("無効（ANNOUNCE_SEARCH_ENABLED）");

	const day = dayKey(now);
	const [today] = await db.select().from(xReads).where(eq(xReads.day, day));
	if (today?.stopped) return done("X に断られたので、きょうは探しません");
	if ((today?.posts ?? 0) >= DAILY_READS)
		return done(`きょうの上限（${DAILY_READS} 件）まで読みました`);

	const rows = await db
		.select({
			id: events.id,
			title: events.title,
			description: events.description,
			url: events.url,
			urlOverride: events.urlOverride,
			urlUnverified: events.urlUnverified,
			urlRemovals: events.urlRemovals,
			startsAt: events.startsAt,
			coverKey: events.coverKey,
			searchedAt: events.announceSearchedAt,
			spaceX: actors.xHandle,
			spaceMisskey: actors.misskey,
		})
		.from(events)
		.leftJoin(actors, eq(actors.id, events.spaceActorId))
		.where(
			and(
				isNotNull(events.source),
				notLike(events.source, "%/manual"),
				eq(events.status, "published"),
				isNull(events.hiddenAt),
				gte(events.startsAt, now),
				lte(events.startsAt, new Date(now.getTime() + AHEAD_DAYS * DAY_MS)),
				lt(events.urlRemovals, MAX_REMOVALS),
				or(isNull(events.urlOverride), eq(events.urlUnverified, true)),
				or(
					isNull(events.announceSearchedAt),
					lt(events.announceSearchedAt, new Date(now.getTime() - DAY_MS)),
				),
			),
		)
		// まだ探していない会を先に、開催の近い順。あとは、前に探してから長い順
		.orderBy(asc(events.announceSearchedAt), asc(events.startsAt))
		.limit(PER_RUN * 3);
	const optOuts = await listOptOuts(db);
	// 探しようのない会（もう告知がポスト、主催もハコも分からない、掲載をやめた主催）は、探したことにして列から外す
	const targets: ((typeof rows)[number] & { query: string })[] = [];
	const skipped: string[] = [];
	for (const r of rows) {
		const query =
			announceState(r, false) === "closed" || optedOut(r, optOuts)
				? null
				: xSearchQuery(r);
		if (!query) skipped.push(r.id);
		else if (targets.length < PER_RUN) targets.push({ ...r, query });
	}
	const mark = (ids: string[]) =>
		ids.length
			? db
					.update(events)
					.set({ announceSearchedAt: now })
					.where(inArray(events.id, ids))
			: null;
	await mark(skipped);
	if (!targets.length) return done("探す会がありません");

	const token = await accessToken(db, api, now);
	if (!token) return done("トークンが使えないので、探しません");
	const balance = X_POST_BEARER ? await api.credits(X_POST_BEARER) : null;
	if (balance !== null && balance < MIN_BALANCE)
		return done(`残高が $${balance} なので、探しません`);

	let reads = 0;
	let found = 0;
	let imagesLeft = IMAGES_PER_RUN;
	let stopped = "";
	const searched: string[] = [];
	for (const t of targets) {
		if (imagesLeft <= 0 || (today?.posts ?? 0) + reads >= DAILY_READS) break;
		const since = new Date(
			Math.max(t.searchedAt?.getTime() ?? 0, now.getTime() - BACK_MS),
		);
		const res = await api.search(token, { query: t.query, since });
		if (res.outcome !== "ok") {
			// 届かなかった会は控えずに、次の回でもう一度
			if (res.outcome === "unknown") continue;
			stopped = res.note;
			break;
		}
		reads += res.posts.length;
		searched.push(t.id);
		const post = pickAnnounce(t, res.posts);
		if (!post) continue;
		const images = post.images.slice(0, imagesLeft);
		imagesLeft -= images.length;
		const coverKey =
			(await putImageFlyers(env.MEDIA, env.IMAGES, t.id, images))[0] ?? null;
		const facts = postFacts(post.text);
		// 確かめられていない告知を置き換えるときは、そのフライヤーも残さない
		const recover = !!coverKey || t.urlUnverified;
		await db
			.update(events)
			.set({
				urlOverride: post.url,
				flyerUrl: post.url,
				postFacts: Object.keys(facts).length ? facts : null,
				urlUnverified: false,
				...(recover ? { coverKey } : {}),
			})
			.where(eq(events.id, t.id));
		if (recover && t.coverKey && t.coverKey !== coverKey)
			await deleteMedia(env.MEDIA, t.coverKey);
		warmCard(db, t.id, origin);
		found++;
	}
	await mark(searched);
	if (reads || stopped)
		await db
			.insert(xReads)
			.values({ day, posts: reads, stopped: !!stopped })
			.onConflictDoUpdate({
				target: xReads.day,
				set: {
					posts: sql`${xReads.posts} + ${reads}`,
					...(stopped ? { stopped: true } : {}),
				},
			});
	if (stopped)
		await postWebhook(
			REPORT_WEBHOOK_URL,
			`イベントカレンダー◱の告知の検索: X に断られたので、きょうは止めます（${stopped}）`,
		);
	return done(
		`${searched.length} 件を探して、${reads} 件を読み、${found} 件の告知を載せました${stopped ? `（断られた: ${stopped}）` : ""}`,
	);
}

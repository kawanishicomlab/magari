// 写した会の告知のポストを、X の公式の API で探す（Cron から毎時 35 分。worker.ts）。
// 告知がまだポストでない会について、主催とハコのポストを検索し、その会の告知だと Clef（Workers AI）が読んだものだけを
// 告知にして、画像をフライヤーに写す。人が知らせる入口（/e/{id}/announce）と同じ結果を、人の手を待たずに出す。
//
// 料金は、返ってきたポスト 1 件ごと（当たりが無ければかからない）。払い過ぎないための決まり:
//   - 会ごとに、前に探した時刻を控え、次はそこから先のポストだけを探す（同じポストに 2 度払わない）
//   - 同じ日の会は、1 つの式にまとめて探す（店の「今週の予定」のようなポストに、会の数だけ払わない）
//   - 探すのは 1 日 1 度まで、開催が近い会だけ
//   - 1 日に読むポストの数に上限を置く。読んだ数は控え、残高の見張り（digest-send.ts）の見込みに入れる
//   - 残高が少ない日は探さない（使い切ると、同じ開発者アカウントのログインも止まるおそれがある）
import { env } from "cloudflare:workers";
import { Buffer } from "node:buffer";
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
	announceCandidates,
	announceHints,
	announceState,
	flyerRequest,
	flyerScores,
	JUDGE_IMAGES,
	judgeRequest,
	judgeScores,
	MAX_REMOVALS,
	optedOut,
	packSearches,
	pickAnnounce,
	THRESHOLD,
} from "./announce.ts";
import { warmCard } from "./card.ts";
import type { Db } from "./db/index.ts";
import { actors, events, xReads } from "./db/schema.ts";
import { accessToken, MIN_BALANCE, xEnv } from "./digest-send.ts";
import { postFacts } from "./import/normalize.ts";
import { type ClefRunner, clefRunner } from "./match.ts";
import { deleteMedia } from "./media.ts";
import { postWebhook } from "./moderation.ts";
import { listOptOuts } from "./opt-out.ts";
import { putImageFlyers } from "./post-flyer.ts";
import { remoteFile } from "./remote-fetch.ts";
import { type FoundPost, type XApi, xApi } from "./x-api.ts";

const DAY_MS = 86_400_000;
// 1 度に送る式の数と、写す画像の数（Workers の外への要求は、1 度の実行で 50 まで。ほかに、トークンの更新と残高で 2）
const QUERIES_PER_RUN = 12;
// 画像は、Clef に読ませる小さい版と、写す大きい版とで、1 枚に 2 度の要求
const IMAGES_PER_RUN = 14;
// Clef に読ませる画像（X の小さい版。長い辺が 680px）の大きさの上限
const JUDGE_BYTES = 1024 * 1024;
// 1 度に見る会の数（式にまとめる前）
const ROWS_PER_RUN = 150;
// 開催がこの日数より先の会は、毎日でなく FAR_EVERY_MS ごとに探す。直近の検索でさかのぼれるのは 7 日なので、
// 先の会も 7 日より短い間隔で探しておかないと、早く出た告知を拾えない
const AHEAD_DAYS = 30;
const FAR_EVERY_MS = 6 * DAY_MS;
// 直近の検索でさかのぼれるのは 7 日。はじめて探す会は、その少し手前から
const BACK_MS = 7 * DAY_MS - 3_600_000;
// はじめて探す会は、全期間の検索が使える契約なら、開催のこの日数前まで探す（写した会の告知の 9 割は、60 日前より後に出ていた）
const ARCHIVE_BACK_MS = 60 * DAY_MS;
// 1 度に Clef に読ませる会の数（Workers AI の無料枠は「言葉で探す」と分け合う。1 件で 1,500 トークンほど）
const JUDGES_PER_RUN = 25;
// 1 日に読むポストの上限（200 件で $1）
export const DAILY_READS = 200;

export async function searchAnnounces(
	db: Db,
	origin: string,
	now = new Date(),
	api: XApi = xApi(),
	clef: ClefRunner = clefRunner(env.AI),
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
			rejected: events.announceRejected,
			score: events.announceScore,
			spaceX: actors.xHandle,
			spaceMisskey: actors.misskey,
			spaceName: actors.name,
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
				lt(events.urlRemovals, MAX_REMOVALS),
				or(
					isNull(events.urlOverride),
					eq(events.urlUnverified, true),
					// 機械が載せた告知に画像が無ければ、画像の付いた告知を探し続ける（あとから画像つきで出し直す主催は多い）
					and(isNotNull(events.announceScore), isNull(events.coverKey)),
				),
				or(
					isNull(events.announceSearchedAt),
					lt(events.announceSearchedAt, new Date(now.getTime() - FAR_EVERY_MS)),
					and(
						lte(events.startsAt, new Date(now.getTime() + AHEAD_DAYS * DAY_MS)),
						lt(events.announceSearchedAt, new Date(now.getTime() - DAY_MS)),
					),
				),
			),
		)
		// まだ探していない会を先に、開催の近い順。あとは、前に探してから長い順
		.orderBy(asc(events.announceSearchedAt), asc(events.startsAt))
		.limit(ROWS_PER_RUN);
	const optOuts = await listOptOuts(db);
	// 探しようのない会（もう告知がポスト、主催もハコも分からない、掲載をやめた主催）は、探したことにして列から外す
	const open = rows
		.map((r) => ({ ...r, upgrade: r.score !== null && !r.urlUnverified }))
		.filter(
			(r) =>
				(r.upgrade || announceState(r, false) !== "closed") &&
				!optedOut(r, optOuts),
		)
		.map((r) => ({
			...r,
			since: new Date(
				Math.max(r.searchedAt?.getTime() ?? 0, now.getTime() - BACK_MS),
			),
		}));
	const batches = packSearches(open, now);
	const packed = new Set(batches.flatMap((b) => b.targets.map((t) => t.id)));
	const skipped = rows.filter((r) => !packed.has(r.id)).map((r) => r.id);
	// D1 は、1 つの文に渡せる値が 100 個まで
	const mark = async (ids: string[]) => {
		for (let i = 0; i < ids.length; i += 90)
			await db
				.update(events)
				.set({ announceSearchedAt: now })
				.where(inArray(events.id, ids.slice(i, i + 90)));
	};
	await mark(skipped);
	if (!batches.length) return done("探す会がありません");

	const token = await accessToken(db, api, now);
	if (!token) return done("トークンが使えないので、探しません");
	const balance = X_POST_BEARER ? await api.credits(X_POST_BEARER) : null;
	if (balance !== null && balance < MIN_BALANCE)
		return done(`残高が $${balance} なので、探しません`);

	let reads = 0;
	let found = 0;
	let queries = 0;
	let judgesLeft = JUDGES_PER_RUN;
	let tokens = 0;
	let imagesLeft = IMAGES_PER_RUN;
	let stopped = "";
	let clefDown = false;
	// 全期間の検索が使えるか。断られたら、この実行ではもう試さない
	let archive = true;
	const searched: string[] = [];
	for (const b of batches) {
		const room = DAILY_READS - (today?.posts ?? 0) - reads;
		// 読ませる数と写す数の残りは、式を送る前に見る。送ってから足りなくなると、読んだポストを次の回にもう一度読む（2 度払う）
		if (
			clefDown ||
			queries >= QUERIES_PER_RUN ||
			judgesLeft <= 0 ||
			imagesLeft <= 0 ||
			room <= 0
		)
			break;
		const max = Math.max(10, Math.min(100, room, 10 * b.targets.length));
		queries++;
		const res = await api.search(token, {
			query: b.query,
			since: b.since,
			max,
		});
		if (res.outcome !== "ok") {
			// 届かなかった会は控えずに、次の回でもう一度
			if (res.outcome === "unknown") continue;
			stopped = res.note;
			break;
		}
		const posts: FoundPost[] = res.posts;
		// はじめて探す会は、直近より前の告知も探す
		if (archive && b.targets.every((t) => !t.searchedAt)) {
			queries++;
			const old = await api.search(token, {
				query: b.archiveQuery,
				since: new Date(
					Math.min(...b.targets.map((t) => t.startsAt.getTime())) -
						ARCHIVE_BACK_MS,
				),
				until: b.since,
				max,
				archive: true,
			});
			if (old.outcome === "ok") posts.push(...old.posts);
			else if (old.outcome === "rejected") {
				archive = false;
				console.log(`announce search: 全期間は探せません（${old.note}）`);
			}
		}
		reads += posts.length;
		for (const t of b.targets) {
			// 画像を探している会は、いまの告知より良いもの（画像の付いたポスト）だけを見る
			const candidates = announceCandidates(t, posts, [
				...(t.rejected ?? []),
				...(t.upgrade && t.urlOverride ? [t.urlOverride] : []),
			]).filter((p) => !t.upgrade || p.images.length);
			let scores: number[] = [];
			if (candidates.length) {
				// 式を送ったら、その式の会はぜんぶ読ませる（残りを少し越えてもよい。読ませずに残すと、次の回にポストをもう一度読む）
				judgesLeft--;
				try {
					const output = await clef(judgeRequest(t, candidates, now));
					tokens += output.usage?.input_tokens ?? 0;
					scores = judgeScores(output, candidates);
				} catch (e) {
					// Clef に読ませられないとき（無料枠が尽きた、落ちている）は、載せない。この回はここで止めて、次の回でもう一度。
					// 文字合わせで代わりに決めると、違うポストを載せる（2026-12-28 の最初の回）
					console.error(`announce judge ${t.id}: ${e}`);
					clefDown = true;
					break;
				}
				console.log(
					`announce judge ${t.id}: ${candidates.map((c, i) => `${c.id}=${scores[i].toFixed(2)}`).join(" ")}`,
				);
			}
			const post = pickAnnounce(t, candidates, scores);
			// 画像を写す数が尽きたら、画像の付いた告知は次の回に回す（外への要求は 1 度の実行で 50 まで。載せてしまうと、画像を写す機会が無くなる）
			if (post?.images.length && imagesLeft <= 0) continue;
			searched.push(t.id);
			if (!t.upgrade) {
				const hints = announceHints(candidates, scores);
				if (!post && hints.length)
					await db
						.update(events)
						.set({ announceHints: hints })
						.where(eq(events.id, t.id));
			}
			if (!post) continue;
			// 写すのは、その会のフライヤーだと Clef が読んだ画像だけ。読ませられなければ、写さない（告知だけを載せる）
			const shown = post.images.slice(0, Math.min(JUDGE_IMAGES, imagesLeft));
			imagesLeft -= shown.length;
			let images: string[] = [];
			try {
				const small = await Promise.all(
					shown.map((url) =>
						remoteFile(url.replace("name=large", "name=small"), JUDGE_BYTES),
					),
				);
				const read = shown.flatMap((url, i) => {
					const file = small[i];
					return file ? [{ url, file }] : [];
				});
				if (read.length) {
					const output = await clef(
						flyerRequest(
							t,
							await Promise.all(
								read.map(
									async (r) =>
										`data:${r.file.type};base64,${Buffer.from(await r.file.arrayBuffer()).toString("base64")}`,
								),
							),
							now,
						),
					);
					tokens += output.usage?.input_tokens ?? 0;
					const flyer = flyerScores(output, read.length);
					console.log(
						`announce flyer ${t.id}: ${flyer.map((f) => f.toFixed(2)).join(" ")}`,
					);
					images = read
						.filter((_, i) => flyer[i] >= THRESHOLD)
						.map((r) => r.url);
				}
			} catch (e) {
				console.error(`announce flyer ${t.id}: ${e}`);
			}
			if (t.upgrade && !images.length) continue;
			const coverKey =
				(await putImageFlyers(env.MEDIA, env.IMAGES, t.id, images))[0] ?? null;
			if (t.upgrade && !coverKey) continue;
			const facts = postFacts(post.text);
			// 確かめられていない告知を置き換えるときは、そのフライヤーも残さない
			const recover = !!coverKey || t.urlUnverified;
			await db
				.update(events)
				.set({
					urlOverride: post.url,
					announceScore: post.score,
					announceHints: null,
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
		`${searched.length} 件を ${queries} 本の式で探して、${reads} 件を読み（Clef ${tokens} トークン）、${found} 件の告知を載せました${clefDown ? "（Clef に読ませられず、途中で止めた）" : ""}${stopped ? `（断られた: ${stopped}）` : ""}`,
	);
}

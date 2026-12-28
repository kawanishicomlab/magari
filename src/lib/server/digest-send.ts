// 運営のアカウントで「きょうの会」を X（@magari_cc）と Misskey に投稿する。何を出すかは digest.ts、書き方は digest-x.ts と digest-misskey.ts。
// 二重に出さないことを、出し損ねないことより先にする: その日の行を入れられた実行だけが送り、送れたか分からない投稿はやり直さない
import { env } from "cloudflare:workers";
import { and, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { dayKey } from "../date.ts";
import type { Db } from "./db/index.ts";
import { botChannels, botPosts, events, xReads } from "./db/schema.ts";
import { loadDigest } from "./digest-load.ts";
import { misskeyDraft } from "./digest-misskey.ts";
import { xDrafts } from "./digest-x.ts";
import { type MisskeyApi, misskeyApi } from "./misskey-api.ts";
import { postWebhook } from "./moderation.ts";
import { type XApi, type XTokens, xApi } from "./x-api.ts";

// X で投稿するアカウント。別のアカウントで許可してしまう間違いを、つなぐときに弾く
export const X_ACCOUNT = "magari_cc";

// X の投稿 1 本（リンクなし）の料金
const POST_COST = 0.015;
// 読んだポスト 1 件の料金
export const READ_COST = 0.005;
// 残高の減り方の余裕。同じ開発者アカウントの、ログイン用アプリの読み取りと投稿の削除もここに入る
const SLACK = 0.5;
// 画像を付けた 1 本でこれより減ったら、画像が高くついている（リンク付きの投稿は $0.20）
const IMAGE_SLACK = 0.1;
// これより残高が少ない日は投稿しない（使い切ると、同じアカウントのログインも止まるおそれがある）
export const MIN_BALANCE = 5;
const IMAGE_MAX_BYTES = 2_000_000;
const IMAGES_PER_DAY = 8;
// 1 本に付けられる画像の数（X の決まり）
const IMAGES_PER_POST = 4;
const REFRESH_BEFORE_MS = 600_000;
const REFRESH_LEASE_MS = 60_000;
const RETRACT_DAYS = 30;
const RETRACT_MAX = 5;
const DAY_MS = 86_400_000;

// secret は wrangler types の生成物に無いので、ここで型を付けて読む
export const xEnv = () =>
	env as unknown as {
		X_POST_ENABLED?: string;
		X_POST_CLIENT_ID?: string;
		X_POST_CLIENT_SECRET?: string;
		// 投稿用アプリの Bearer Token。残高を読むのに使う
		X_POST_BEARER?: string;
		// 告知のポストを X の API で探す（wrangler.jsonc の vars。src/lib/server/announce-search.ts）
		ANNOUNCE_SEARCH_ENABLED?: string;
		REPORT_WEBHOOK_URL?: string;
	};

const NAMES: Record<Channel, string> = { x: "X", misskey: "Misskey" };
const notify = (text: string, channel: Channel = "x") =>
	postWebhook(
		xEnv().REPORT_WEBHOOK_URL,
		`イベントカレンダー◱の ${NAMES[channel]} 投稿: ${text}`,
	);

// reads は、そのあいだに告知を探して読んだポストの数（src/lib/server/announce-search.ts）
export const overspent = (
	before: number | null,
	after: number,
	posts: number,
	reads = 0,
): boolean =>
	before !== null &&
	before - after > posts * POST_COST + reads * READ_COST + SLACK;

export const imageOk = (o: { size: number; type: string | undefined }) =>
	o.size <= IMAGE_MAX_BYTES &&
	["image/jpeg", "image/png", "image/webp"].includes(o.type ?? "");

type Post = typeof botPosts.$inferSelect;

// 消えた会を載せた投稿を、どうするか。cancel: まだ送っていないので送らない / remove: X から消す / unsure: 手で見てもらう
export function retractPlan(posts: Post[], eventIds: string[]) {
	const gone = new Set(eventIds);
	const hit = posts
		.filter((p) => p.eventIds.some((id) => gone.has(id)))
		.sort((a, b) => b.day.localeCompare(a.day) || a.seq - b.seq);
	const sent = hit.filter((p) => p.state === "sent");
	return {
		cancel: hit.filter((p) => p.state === "planned"),
		remove: sent.slice(0, RETRACT_MAX),
		unsure: [
			...sent.slice(RETRACT_MAX),
			...hit.filter((p) => p.state === "sending"),
		],
	};
}

export type Channel = "x" | "misskey";

// 出した投稿を開ける URL。運営への知らせに付けて、何が出たかをすぐ見られるようにする
export const postUrl = (
	channel: Channel,
	host: string | null,
	id: string,
): string =>
	channel === "x"
		? `https://x.com/${X_ACCOUNT}/status/${id}`
		: `https://${host}/notes/${id}`;

export const getChannel = async (db: Db, channel: Channel = "x") =>
	(
		await db
			.select()
			.from(botChannels)
			.where(eq(botChannels.channel, channel))
			.limit(1)
	)[0];

export async function saveTokens(db: Db, t: XTokens, now: Date) {
	const values = {
		accessToken: t.accessToken,
		refreshToken: t.refreshToken,
		expiresAt: new Date(now.getTime() + t.expiresIn * 1000),
		refreshingUntil: null,
	};
	await db
		.insert(botChannels)
		.values({ channel: "x", ...values })
		.onConflictDoUpdate({ target: botChannels.channel, set: values });
}

// 使えるアクセストークン。切れそうなら更新する。つないでいない、更新できない、ほかの実行が更新中なら null
export async function accessToken(
	db: Db,
	api: XApi,
	now: Date,
): Promise<string | null> {
	const { X_POST_CLIENT_ID: clientId, X_POST_CLIENT_SECRET: clientSecret } =
		xEnv();
	const ch = await getChannel(db);
	if (!ch?.accessToken || !ch.refreshToken || !ch.expiresAt) return null;
	if (ch.expiresAt.getTime() - now.getTime() > REFRESH_BEFORE_MS)
		return ch.accessToken;
	if (!clientId || !clientSecret) return null;
	// 更新用のトークンは 1 度しか使えないので、更新する実行を 1 つに絞る
	const lease = await db
		.update(botChannels)
		.set({ refreshingUntil: new Date(now.getTime() + REFRESH_LEASE_MS) })
		.where(
			and(
				eq(botChannels.channel, "x"),
				sql`(${botChannels.refreshingUntil} is null or ${botChannels.refreshingUntil} < ${Math.floor(now.getTime() / 1000)})`,
			),
		)
		.returning({ channel: botChannels.channel });
	if (!lease.length) return null;
	const got = await api.refresh({ clientId, clientSecret }, ch.refreshToken);
	if (got.outcome !== "ok") {
		await db
			.update(botChannels)
			.set({ refreshingUntil: null })
			.where(eq(botChannels.channel, "x"));
		await notify(
			`トークンを更新できません（${got.note}）。/admin/bot でつなぎ直してください`,
		);
		return null;
	}
	await saveTokens(db, got, now);
	return got.accessToken;
}

export async function sendDigest(
	db: Db,
	now = new Date(),
	api: XApi = xApi(),
): Promise<{ result: string }> {
	const done = async (result: string, quiet = false) => {
		if (!quiet) await notify(result);
		return { result };
	};
	const { X_POST_ENABLED, X_POST_BEARER } = xEnv();
	if (X_POST_ENABLED !== "1") return done("無効（X_POST_ENABLED）", true);
	const channel = await getChannel(db);
	if (!channel?.accessToken)
		return done("X をつないでいないので、投稿しません");
	if (channel.paused) return done("止めているので、投稿しません");

	const day = dayKey(now);
	const { rows, dropped, failing } = await loadDigest(db, day, now);
	const { drafts, dropped: unsafe } = xDrafts(day, rows);
	const notes = [
		...(failing.length ? [`予定表が読めていない: ${failing.join("、")}`] : []),
		...(unsafe.length ? [`書けなかった会: ${unsafe.length} 件`] : []),
	];
	const tail = notes.length ? `\n${notes.join("\n")}` : "";
	if (!drafts.length)
		return done(
			`${day} は出す会が無いので、投稿しません（落とした会 ${dropped.length} 件）${tail}`,
		);

	// その日の行が 1 つも無いときだけ、全部を 1 文で入れる。入れられた実行だけが送る（Cron が重ねて走っても、2 度は出ない）
	const planned = await db.run(sql`
		insert into bot_posts (channel, day, seq, text, event_ids, state)
		select 'x', ${day}, j.key, json_extract(j.value, '$.text'), json_extract(j.value, '$.eventIds'), 'planned'
		from json_each(${JSON.stringify(drafts)}) j
		where not exists (select 1 from bot_posts where channel = 'x' and day = ${day})`);
	if (!planned.meta.changes)
		return done(`${day} の分は、もう走っています`, true);

	const today = and(eq(botPosts.channel, "x"), eq(botPosts.day, day));
	const giveUp = () =>
		db
			.update(botPosts)
			.set({ state: "failed" })
			.where(and(today, eq(botPosts.state, "planned")));

	const token = await accessToken(db, api, now);
	if (!token) {
		await giveUp();
		return done(`${day} トークンが使えないので、投稿しません${tail}`);
	}

	// 残高。読めない間は、料金を見張れないので画像を付けない
	const before = X_POST_BEARER ? await api.credits(X_POST_BEARER) : null;
	let images = !channel.imagesOff && before !== null;
	if (before !== null && before < MIN_BALANCE) {
		await giveUp();
		return done(
			`${day} 残高が $${before} なので、投稿しません（$${MIN_BALANCE} 未満）${tail}`,
		);
	}
	if (before !== null && channel.balanceDay) {
		const [{ n }] = await db
			.select({ n: sql<number>`count(*)` })
			.from(botPosts)
			.where(
				and(
					eq(botPosts.channel, "x"),
					gte(botPosts.day, channel.balanceDay),
					lt(botPosts.day, day),
					ne(botPosts.state, "failed"),
				),
			);
		// 同じ残高から、告知を探して読んだポストのぶんも引かれている
		const [{ reads }] = await db
			.select({ reads: sql<number>`coalesce(sum(${xReads.posts}), 0)` })
			.from(xReads)
			.where(gte(xReads.day, channel.balanceDay));
		if (overspent(channel.balance, before, n, reads)) {
			images = false;
			await db
				.update(botChannels)
				.set({ imagesOff: true })
				.where(eq(botChannels.channel, "x"));
			notes.push(
				`残高が見込みより減っています（$${channel.balance} → $${before}、投稿 ${n} 本、読んだポスト ${reads} 件）。画像を止めました`,
			);
		}
	}

	let sent = 0;
	const urls: string[] = [];
	let uploaded = 0;
	let checked = false;
	let stopped = "";
	let previous: string | undefined;
	for (const [seq, draft] of drafts.entries()) {
		const mine = and(today, eq(botPosts.seq, seq));
		// 送る前に確保する。確保した後に何が起きても、この行は 2 度は送らない
		const claimed = await db
			.update(botPosts)
			.set({ state: "sending" })
			.where(and(mine, eq(botPosts.state, "planned")))
			.returning({ seq: botPosts.seq });
		if (!claimed.length) continue;

		const mediaIds: string[] = [];
		if (images)
			for (const key of draft.coverKeys.slice(0, IMAGES_PER_POST)) {
				if (uploaded >= IMAGES_PER_DAY) break;
				const object = await env.MEDIA.get(key);
				if (
					!object ||
					!imageOk({
						size: object.size,
						type: object.httpMetadata?.contentType,
					})
				)
					continue;
				const id = await api.upload(
					token,
					new Blob([await object.arrayBuffer()], {
						type: object.httpMetadata?.contentType,
					}),
				);
				if (!id) continue;
				mediaIds.push(id);
				uploaded++;
			}

		// 続きの本は、前の本への返信にする。返信が断られたら（API からの返信は、X が絞ることがある）、ふつうの投稿で出し直す。
		// 断られた投稿は出ていないので、出し直しても 2 つにはならない
		const replyTo = draft.continues ? previous : undefined;
		let res = await api.post(token, draft.text, mediaIds, replyTo);
		if (res.outcome === "rejected" && replyTo) {
			notes.push(`${seq + 1} 本目を返信でつなげませんでした（${res.note}）`);
			res = await api.post(token, draft.text, mediaIds);
		}
		if (res.outcome !== "sent") {
			// rejected は投稿されていない。unknown は投稿されたかもしれないので sending のまま残す（/admin/bot で見て片づける）
			if (res.outcome === "rejected")
				await db.update(botPosts).set({ state: "failed" }).where(mine);
			await giveUp();
			stopped =
				res.outcome === "rejected"
					? `${seq + 1} 本目が断られました（${res.note}）`
					: `${seq + 1} 本目が投稿されたか分かりません（${res.note}）。X を見て、/admin/bot で片づけてください`;
			break;
		}
		await db
			.update(botPosts)
			.set({ state: "sent", postId: res.id })
			.where(mine);
		sent++;
		previous = res.id;

		// 送っている間に掲載をやめた人の会が載っていたら、すぐ消す（取り下げの側は、まだ sent になっていない行を消せない）
		const left = await db
			.select({ id: events.id })
			.from(events)
			.where(inArray(events.id, draft.eventIds));
		if (left.length < draft.eventIds.length) {
			if (await api.remove(token, res.id))
				await db.update(botPosts).set({ state: "deleted" }).where(mine);
			else
				notes.push(
					`消えた会を載せた投稿を消せません: ${postUrl("x", null, res.id)}`,
				);
		} else urls.push(postUrl("x", null, res.id));

		// 画像を付けた最初の 1 本で、料金を確かめる
		if (mediaIds.length && !checked && X_POST_BEARER && before !== null) {
			checked = true;
			const after = await api.credits(X_POST_BEARER);
			if (after === null || before - after > sent * POST_COST + IMAGE_SLACK) {
				images = false;
				if (after !== null) {
					await db
						.update(botChannels)
						.set({ imagesOff: true })
						.where(eq(botChannels.channel, "x"));
					notes.push(
						`画像を付けた投稿で残高が $${(before - after).toFixed(3)} 減りました。画像を止めました`,
					);
				}
			}
		}
	}

	// 次の日に減り方を見るための控え。走る前の残高を、きょうの日付で持つ（きょうの分の料金は、次の判定で本数に数える）
	if (before !== null)
		await db
			.update(botChannels)
			.set({ balance: before, balanceDay: day })
			.where(eq(botChannels.channel, "x"));

	return done(
		[
			`${day} ${sent}/${drafts.length} 本を投稿（画像 ${uploaded} 枚、残高 ${before === null ? "読めず" : `$${before}`}）`,
			...(stopped ? [stopped] : []),
			...notes,
			...urls,
		].join("\n"),
	);
}

// 出した投稿を、送り先から消す。X はトークンが 2 時間で切れるので、ここで更新してから消す
export async function removePost(
	db: Db,
	channel: Channel,
	postId: string,
	now = new Date(),
): Promise<boolean> {
	if (channel === "x") {
		const api = xApi();
		const token = await accessToken(db, api, now);
		return token ? api.remove(token, postId) : false;
	}
	const ch = await getChannel(db, "misskey");
	return ch?.host && ch.accessToken
		? misskeyApi().remove(ch.host, ch.accessToken, postId)
		: false;
}

// Misskey に「きょうの会」を出す。1 日 1 本。二重に出さない決まりは X と同じ
export async function sendMisskeyDigest(
	db: Db,
	now = new Date(),
	api: MisskeyApi = misskeyApi(),
): Promise<{ result: string }> {
	const done = async (result: string, quiet = false) => {
		if (!quiet) await notify(result, "misskey");
		return { result };
	};
	const channel = await getChannel(db, "misskey");
	if (!channel?.accessToken || !channel.host)
		return done("Misskey をつないでいないので、投稿しません", true);
	if (channel.paused) return done("止めているので、投稿しません", true);

	const day = dayKey(now);
	const { rows, dropped, failing } = await loadDigest(db, day, now);
	const draft = misskeyDraft(day, rows, env.PUBLIC_ORIGIN);
	const tail = failing.length
		? `\n予定表が読めていない: ${failing.join("、")}`
		: "";
	if (!draft)
		return done(
			`${day} は出す会が無いので、投稿しません（落とした会 ${dropped.length} 件）${tail}`,
		);

	const planned = await db.run(sql`
		insert into bot_posts (channel, day, seq, text, event_ids, state)
		select 'misskey', ${day}, 0, ${`${draft.cw}\n\n${draft.text}`}, ${JSON.stringify(draft.eventIds)}, 'sending'
		where not exists (select 1 from bot_posts where channel = 'misskey' and day = ${day})`);
	if (!planned.meta.changes)
		return done(`${day} の分は、もう走っています`, true);
	const mine = and(
		eq(botPosts.channel, "misskey"),
		eq(botPosts.day, day),
		eq(botPosts.seq, 0),
	);

	const res = await api.post(
		channel.host,
		channel.accessToken,
		draft.text,
		draft.cw,
	);
	if (res.outcome !== "sent") {
		if (res.outcome === "rejected") {
			await db.update(botPosts).set({ state: "failed" }).where(mine);
			return done(`${day} 断られました（${res.note}）${tail}`);
		}
		// 出たかもしれないので sending のまま残す（/admin/bot で見て片づける）
		return done(
			`${day} 投稿されたか分かりません（${res.note}）。Misskey を見て、/admin/bot で片づけてください${tail}`,
		);
	}
	await db.update(botPosts).set({ state: "sent", postId: res.id }).where(mine);

	// 送っている間に掲載をやめた人の会が載っていたら、すぐ消す
	const left = await db
		.select({ id: events.id })
		.from(events)
		.where(inArray(events.id, draft.eventIds));
	if (left.length < draft.eventIds.length) {
		if (await api.remove(channel.host, channel.accessToken, res.id)) {
			await db.update(botPosts).set({ state: "deleted" }).where(mine);
			return done(
				`${day} 消えた会が載っていたので、出したノートを消しました${tail}`,
			);
		}
		return done(
			`${day} 消えた会を載せたノートを消せません: ${postUrl("misskey", channel.host, res.id)}${tail}`,
		);
	}
	return done(
		`${day} ${draft.eventIds.length} 件を 1 本で投稿${tail}\n${postUrl("misskey", channel.host, res.id)}`,
	);
}

// 掲載をやめた人の会を載せた投稿を、X と Misskey からも消す。止めている間（paused）も動く
export async function retractPosts(
	db: Db,
	eventIds: string[],
	now = new Date(),
): Promise<void> {
	if (!eventIds.length) return;
	const posts = await db
		.select()
		.from(botPosts)
		.where(
			and(
				gte(
					botPosts.day,
					dayKey(new Date(now.getTime() - RETRACT_DAYS * DAY_MS)),
				),
				inArray(botPosts.state, ["planned", "sending", "sent"]),
			),
		);
	for (const channel of ["x", "misskey"] as const) {
		const plan = retractPlan(
			posts.filter((p) => p.channel === channel),
			eventIds,
		);
		const at = (p: Post) =>
			and(
				eq(botPosts.channel, channel),
				eq(botPosts.day, p.day),
				eq(botPosts.seq, p.seq),
			);
		for (const p of plan.cancel)
			await db
				.update(botPosts)
				.set({ state: "failed" })
				.where(and(at(p), eq(botPosts.state, "planned")));
		const unsure = [...plan.unsure];
		for (const p of plan.remove) {
			if (p.postId && (await removePost(db, channel, p.postId, now)))
				await db.update(botPosts).set({ state: "deleted" }).where(at(p));
			else unsure.push(p);
		}
		if (unsure.length)
			await notify(
				`掲載をやめた人の会を載せた投稿を、消せていません。${NAMES[channel]} で確かめてください\n${unsure
					.map((p) => `${p.day} ${p.seq + 1} 本目 ${p.postId ?? "（ID なし）"}`)
					.join("\n")}`,
				channel,
			);
	}
}

import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { parsePost } from "#lib/post-embed.ts";
import {
	announceState,
	isHostX,
	judgeAnnounce,
	MAX_REMOVALS,
	xSearchLinks,
} from "#lib/server/announce.ts";
import { warmCard } from "#lib/server/card.ts";
import { checkX } from "#lib/server/claim.ts";
import { actors, events } from "#lib/server/db/schema.ts";
import { postFacts } from "#lib/server/import/normalize.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { postWebhook } from "#lib/server/moderation.ts";
import { putImageFlyers, readPost } from "#lib/server/post-flyer.ts";
import type { Actions, PageServerLoad } from "./$types";

const DAY_MS = 86_400_000;

// 知らせを受け取るのは、予定表から写した、これからの会で、告知がまだポストでないもの。
// もうポストが載っている会と、ハコの管理者や運営者が告知を差し替えた会は、ここからは替えられない（穴を埋めるだけ）。
// 確かめられていないポストが載っている会は別で、誰でも外せて、確かめられたポストで置き換えられる。
// X でログインしている主催本人は、載っている告知も替えられる（自分の会の告知は、本人が決める）
async function open(locals: App.Locals, id: string) {
	const [ev] = await locals.db
		.select({
			title: events.title,
			description: events.description,
			url: events.url,
			urlOverride: events.urlOverride,
			urlUnverified: events.urlUnverified,
			urlRemovals: events.urlRemovals,
			startsAt: events.startsAt,
			source: events.source,
			hiddenAt: events.hiddenAt,
			coverKey: events.coverKey,
			hints: events.announceHints,
			spaceX: actors.xHandle,
			spaceMisskey: actors.misskey,
		})
		.from(events)
		.leftJoin(actors, eq(actors.id, events.spaceActorId))
		.where(eq(events.id, id))
		.limit(1);
	const byHost = !!ev && isHostX(ev, locals.session?.user.xUsername ?? null);
	const state = ev ? announceState(ev, byHost) : "closed";
	if (
		!ev?.source ||
		ev.source.endsWith("/manual") ||
		ev.hiddenAt ||
		ev.startsAt.getTime() < Date.now() - DAY_MS ||
		state === "closed"
	)
		error(404, "その間は見つからないか、告知を受け付けていません");
	return { ...ev, byHost, state };
}

// 誰でも送れるので、同じ IP からは 1 分に 5 回まで。IP は保存しない
const limited = async (ip: string) =>
	!(await env.ANNOUNCE_LIMIT.limit({ key: ip })).success;

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const ev = await open(locals, params.id);
	return {
		// 運営の画面（/admin/announce）で当てたポスト（まだ載せていない。押して知らせる）
		prefill: url.searchParams.get("url") ?? "",
		id: params.id,
		title: ev.title,
		byHost: ev.byHost,
		// いま載っている、確かめられていない告知（外せる）
		unverified: ev.urlUnverified ? ev.urlOverride : null,
		search: xSearchLinks(ev),
		// 検索で見つけたが、告知とは言い切れなかったポスト
		hints: (ev.hints ?? []).map((h) => h.url),
	};
};

export const actions: Actions = {
	set: async ({ request, locals, params, url: here, getClientAddress }) => {
		if (await limited(getClientAddress()))
			return fail(429, {
				url: "",
				error: "少し休んでから、また送ってください",
			});
		const ev = await open(locals, params.id);
		const url = String((await request.formData()).get("url") ?? "").trim();
		// 覚えてある X の ID は本人が書き換えられるので、主催本人として扱う前に、X に聞いて確かめる
		if (ev.byHost) {
			const no = await checkX(
				locals,
				request,
				locals.session?.user.xUsername ?? "",
			);
			if (no) return fail(no.status, { url, error: no.error });
		}
		if (!parsePost(url))
			return fail(400, {
				url,
				error: "X のポストか、Misskey のノートの URL を入れてください",
			});
		const post = await readPost(url);
		if (!post) return fail(400, { url, error: "そのポストを読めませんでした" });
		const verdict = judgeAnnounce(ev, post, ev.byHost);
		if (verdict === "reject")
			return fail(400, { url, error: "閲覧注意のポストは載せられません" });
		// 確かめられていない告知を、また確かめられないポストで貼り替え合わない
		if (ev.state === "unverified" && verdict !== "accept")
			return fail(400, {
				url,
				error:
					"いまの告知を置き換えられるのは、主催かお店が、この会の日付か名前を書いているポストだけです。いまの告知が違うときは、上のボタンで外してください",
			});

		// 告知にして、画像をフライヤーに、本文の時刻と料金を控える。
		// 主催かハコのポストで、この会のことと確かめられなくても、そのまま載せる（確かめられていない印を付ける）
		const coverKey =
			(
				await putImageFlyers(env.MEDIA, env.IMAGES, params.id, post.images)
			)[0] ?? null;
		const facts = postFacts(post.text);
		// 確かめられていない告知を置き換えるときは、そのフライヤーも残さない
		const recover = !!coverKey || ev.urlUnverified;
		await locals.db
			.update(events)
			.set({
				urlOverride: url,
				flyerUrl: url,
				postFacts: Object.keys(facts).length ? facts : null,
				urlUnverified: verdict === "unverified",
				announceScore: null,
				announceHints: null,
				// 主催本人が決めたら、外された回数は数え直す
				...(ev.byHost ? { urlRemovals: 0 } : {}),
				...(recover ? { coverKey } : {}),
			})
			.where(eq(events.id, params.id));
		if (recover && ev.coverKey && ev.coverKey !== coverKey)
			await deleteMedia(env.MEDIA, ev.coverKey);
		warmCard(locals.db, params.id, here.origin);
		redirect(303, `/e/${params.id}`);
	},
	// 確かめられていない告知を外す。予定表から拾った URL に戻り、フライヤーも外れ、また誰でも載せられる
	remove: async ({ locals, params, url: here, getClientAddress }) => {
		if (await limited(getClientAddress()))
			return fail(429, {
				url: "",
				error: "少し休んでから、また送ってください",
			});
		const ev = await open(locals, params.id);
		if (!ev.urlUnverified)
			error(404, "その間は見つからないか、告知を受け付けていません");
		const urlRemovals = ev.urlRemovals + 1;
		await locals.db
			.update(events)
			.set({
				urlOverride: null,
				flyerUrl: null,
				postFacts: null,
				coverKey: null,
				urlUnverified: false,
				urlRemovals,
			})
			.where(eq(events.id, params.id));
		if (ev.coverKey) await deleteMedia(env.MEDIA, ev.coverKey);
		warmCard(locals.db, params.id, here.origin);
		// 貼り替え合いになった会は、受け付けを閉じて運営に知らせる（送るのは会のページだけ）
		if (urlRemovals >= MAX_REMOVALS) {
			const { REPORT_WEBHOOK_URL } = env as { REPORT_WEBHOOK_URL?: string };
			await postWebhook(
				REPORT_WEBHOOK_URL,
				`イベントカレンダー◱で、告知が ${MAX_REMOVALS} 回外された会の受け付けを閉じました\n${here.origin}/e/${params.id}/url`,
			);
		}
		redirect(303, `/e/${params.id}`);
	},
};

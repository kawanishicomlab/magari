import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { warmCard } from "#lib/server/card.ts";
import { events } from "#lib/server/db/schema.ts";
import { flyerKeys, saveFlyerKeys } from "#lib/server/flyers.ts";
import { listManagedActorIds, requireLogin } from "#lib/server/me.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { putPostFlyer } from "#lib/server/post-flyer.ts";
import { flyerSharedBeyond } from "#lib/server/series.ts";
import type { Actions, PageServerLoad } from "./$types";

// 写した会の告知の URL を差し替えられるのは、その会のハコの管理者と運営者だけ。
// 告知がまだポストでない会には誰でもポストを載せられるが（/e/{id}/announce）、載ったものを直すのはここ
async function replaceable(locals: App.Locals, id: string) {
	// ハコを引き取っただけの人は、自分のページ（人）を持たない
	const session = requireLogin(locals, `/e/${id}/url`);
	const actor = locals.actor;
	const [ev] = await locals.db
		.select({
			title: events.title,
			source: events.source,
			spaceActorId: events.spaceActorId,
			url: events.url,
			urlOverride: events.urlOverride,
			coverKey: events.coverKey,
			announceScore: events.announceScore,
			announceRejected: events.announceRejected,
		})
		.from(events)
		.where(eq(events.id, id))
		.limit(1);
	// 本人の会とハコが載せた会の告知の URL は、編集画面で書く
	const source = ev?.source;
	if (!ev || !source) error(404, "その間は見つからないか、差し替えられません");
	const operator = !!env.ADMIN_HANDLE && actor?.handle === env.ADMIN_HANDLE;
	if (!operator) {
		const managed = await listManagedActorIds(
			locals.db,
			session.user.id,
			actor,
		);
		if (!ev.spaceActorId || !managed.includes(ev.spaceActorId))
			error(404, "その間は見つからないか、差し替えられません");
	}
	return { ...ev, source };
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const ev = await replaceable(locals, params.id);
	return {
		id: params.id,
		title: ev.title,
		// 予定表から拾った URL と、差し替えた URL
		imported: ev.url,
		override: ev.urlOverride,
		// 告知のポストから写したフライヤーを、貼る順に。1 枚ずつ消せる。
		// 運営者が手で載せた会（/manual）のフライヤーは sources.ts のものなので、出さない
		flyers: ev.source.endsWith("/manual")
			? []
			: (await flyerKeys(env.MEDIA, ev.coverKey)).map((key) => ({
					key,
					url: `/i/${key}`,
				})),
	};
};

export const actions: Actions = {
	// 空で保存すると、予定表から拾った URL に戻る
	save: async ({ request, locals, params, url: here }) => {
		const ev = await replaceable(locals, params.id);
		const url = String((await request.formData()).get("url") ?? "").trim();
		if (url && !/^https?:\/\/\S+$/.test(url))
			return fail(400, {
				url,
				error: "告知の URL は http(s):// から始めてください",
			});
		// 差し替えた告知がポストなら、付いている画像をフライヤーにする。写した会のフライヤーは、いつも差し替えた告知のもの:
		// 替えれば替わり、戻せば外れる（主催に外してほしいと言われたら、告知の URL を戻せば画像も消える）。
		// 運営者が手で載せた会（/manual）のフライヤーは sources.ts のものなので、触らない
		const manual = ev.source.endsWith("/manual");
		const coverKey = manual
			? ev.coverKey
			: await putPostFlyer(env.MEDIA, env.IMAGES, params.id, url || null);
		await locals.db
			.update(events)
			// 空に戻したら、次の取り込みが予定表から拾った告知のフライヤーを写し直す
			// 人が見て決めたので、確かめられていない印と、外された回数は消す（知らせをまた受け付ける）
			.set({
				urlOverride: url || null,
				coverKey,
				flyerUrl: null,
				urlUnverified: false,
				urlRemovals: 0,
				announceScore: null,
				announceHints: null,
				// 機械が載せたポストを替えたら、そのポストは二度と載せない
				...(ev.announceScore !== null &&
				ev.urlOverride &&
				ev.urlOverride !== url
					? {
							announceRejected: [
								...(ev.announceRejected ?? []),
								ev.urlOverride,
							],
						}
					: {}),
			})
			.where(eq(events.id, params.id));
		if (ev.coverKey && ev.coverKey !== coverKey)
			await deleteMedia(env.MEDIA, ev.coverKey);
		warmCard(locals.db, params.id, here.origin);
		redirect(303, `/e/${params.id}`);
	},
	// 写したフライヤーを 1 枚消す（告知のポストに付いていた、関係のない画像を外す）。足すことはできない。
	// 写そうとした URL の控え（flyer_url）は残るので、次の取り込みが写し直すことはない
	removeFlyer: async ({ request, locals, params, url: here }) => {
		const ev = await replaceable(locals, params.id);
		const key = String((await request.formData()).get("key") ?? "");
		const old = await flyerKeys(env.MEDIA, ev.coverKey);
		if (!ev.coverKey || !old.includes(key) || ev.source.endsWith("/manual"))
			return fail(400, { error: "その画像は消せません" });
		const coverKey = await saveFlyerKeys(
			env.MEDIA,
			params.id,
			old,
			old.filter((k) => k !== key),
			await flyerSharedBeyond(locals.db, ev.coverKey, [params.id]),
		);
		await locals.db
			.update(events)
			.set({ coverKey })
			.where(eq(events.id, params.id));
		warmCard(locals.db, params.id, here.origin);
		return { removed: true };
	},
};

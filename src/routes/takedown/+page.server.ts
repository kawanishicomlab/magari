import { env, waitUntil } from "cloudflare:workers";
import { fail } from "@sveltejs/kit";
import { cardKeys } from "#lib/card.ts";
import { checkX } from "#lib/server/claim.ts";
import { retractPosts } from "#lib/server/digest-send.ts";
import { requireLogin } from "#lib/server/me.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { isOptedOut, optIn, optOut } from "#lib/server/opt-out.ts";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
	const x = locals.session?.user.xUsername ?? null;
	return {
		loggedIn: !!locals.session,
		xEnabled: !!env.X_CLIENT_ID,
		x,
		out: x ? await isOptedOut(locals.db, x) : false,
	};
};

// 決められるのは、X でログインしている本人だけ。覚えてある X の ID は本人が書き換えられるので、
// いまつないでいる X がその ID かを、X に聞いて確かめる
async function verifiedX({ locals, request }: RequestEvent) {
	const session = requireLogin(locals, "/takedown");
	const x = session.user.xUsername;
	if (!x)
		return {
			error:
				"X をつないでいません。「自分」のページで X をつなぐか、X でログインし直してください。",
			status: 403,
		};
	return (await checkX(locals, request, x)) ?? { x };
}

export const actions: Actions = {
	stop: async (event) => {
		const me = await verifiedX(event);
		if ("error" in me) return fail(me.status, { error: me.error });
		const gone = await optOut(event.locals.db, me.x);
		// 運営の X に載せていたら、その投稿も消す
		waitUntil(
			retractPosts(
				event.locals.db,
				gone.map((e) => e.id),
			),
		);
		// 写したフライヤーと共有カードも残さない
		for (const e of gone)
			if (e.coverKey) await deleteMedia(env.MEDIA, e.coverKey);
		const ids = gone.map((e) => e.id);
		for (let i = 0; i < ids.length; i += 400)
			await env.MEDIA.delete(cardKeys(ids.slice(i, i + 400)));
		return { stopped: gone.length };
	},
	resume: async (event) => {
		const me = await verifiedX(event);
		if ("error" in me) return fail(me.status, { error: me.error });
		await optIn(event.locals.db, me.x);
		return { resumed: true };
	},
};

import { env, waitUntil } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { cardKeys } from "#lib/card.ts";
import {
	checkMisskey,
	checkX,
	claimMisskey,
	claimX,
} from "#lib/server/claim.ts";
import { retractPosts } from "#lib/server/digest-send.ts";
import { requireLogin } from "#lib/server/me.ts";
import { deleteMedia } from "#lib/server/media.ts";
import {
	type CloseAction,
	canClose,
	closablePage,
	isManager,
	makePrivate,
	reopen,
	withdraw,
} from "#lib/server/takedown.ts";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

async function pageOf(locals: App.Locals, handle: string) {
	const page = await closablePage(locals.db, handle);
	if (!page) error(404, "見つかりません");
	return page;
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const page = await pageOf(locals, params.handle);
	const x = claimX(params.handle);
	const misskey = claimMisskey(params.handle);
	const manager =
		!!locals.session &&
		(await isManager(locals.db, page.id, locals.session.user.id));
	// 管理者がいなくて、店の X も Misskey も控えていないページは、運営への連絡で
	if (!manager && !x && !misskey)
		redirect(303, `/contact?kind=takedown&about=@${params.handle}`);
	return {
		handle: params.handle,
		name: page.name,
		x,
		misskey,
		manager,
		loggedIn: !!locals.session,
		xEnabled: !!env.X_CLIENT_ID,
		closed: page.closedBySelf,
		// 運営が非表示にしている（ここからは動かせない）
		byOperator: !!page.hiddenAt && !page.closedBySelf,
	};
};

// 決められるのは、そのページの管理者か、運営が控えた店の X・Misskey でログインした人（引き取りと同じ確かめ）
async function act(
	{ locals, params, request }: RequestEvent,
	action: CloseAction,
) {
	const { handle } = params;
	const session = requireLogin(locals, `/takedown/${handle}`);
	const page = await pageOf(locals, handle);
	if (!(await isManager(locals.db, page.id, session.user.id))) {
		const x = claimX(handle);
		const misskey = claimMisskey(handle);
		let no: { status: number; error: string } | null =
			x || misskey
				? null
				: { status: 403, error: "このページの管理者ではありません。" };
		if (misskey) no = await checkMisskey(locals.db, session.user.id, misskey);
		if (x && (no || !misskey)) no = await checkX(locals, request, x);
		if (no) return fail(no.status, { error: no.error });
	}
	if (!canClose(page, action))
		return fail(400, {
			error: "いまの状態では、その操作はできません。",
		});
	if (action === "private") await makePrivate(locals.db, page.id);
	else if (action === "reopen") await reopen(locals.db, page);
	else {
		const gone = await withdraw(locals.db, page);
		// 運営の X に載せていたら、その投稿も消す
		waitUntil(
			retractPosts(
				locals.db,
				gone.map((e) => e.id),
			),
		);
		// 写したフライヤーと共有カードも残さない
		for (const e of gone)
			if (e.coverKey) await deleteMedia(env.MEDIA, e.coverKey);
		const ids = gone.map((e) => e.id);
		for (let i = 0; i < ids.length; i += 400)
			await env.MEDIA.delete(cardKeys(ids.slice(i, i + 400)));
	}
	return { done: action };
}

export const actions: Actions = {
	private: (event) => act(event, "private"),
	withdraw: (event) => act(event, "withdraw"),
	reopen: (event) => act(event, "reopen"),
};

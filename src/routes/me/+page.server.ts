import { env } from "cloudflare:workers";
import { redirect } from "@sveltejs/kit";
import { cardKeys } from "#lib/card.ts";
import { getActorByHandle } from "#lib/server/events.ts";
import {
	deleteMyData,
	listHostedEventIds,
	listManagedActorIds,
	listMyEvents,
	requireLogin,
} from "#lib/server/me.ts";
import { deleteMedia } from "#lib/server/media.ts";
import { vapid } from "#lib/server/notify.ts";
import { flyerInUse } from "#lib/server/series.ts";
import { listManagedActors } from "#lib/server/spaces.ts";
import { reach } from "#lib/visibility.ts";
import type { Actions, PageServerLoad } from "./$types";

const PROVIDER_LABEL: Record<string, string> = {
	twitter: "X",
	miauth: "Misskey",
};

export const load: PageServerLoad = async ({ locals, request, url }) => {
	// 店の X でハコを引き取っただけの人は、自分のページ（人）を持たない
	const session = requireLogin(locals);
	const actor = locals.actor;
	const [actorIds, accounts, managed, profile, mine] = await Promise.all([
		listManagedActorIds(locals.db, session.user.id, actor, env.ADMIN_HANDLE),
		locals.auth.api.listUserAccounts({ headers: request.headers }),
		listManagedActors(locals.db, session.user.id),
		actor ? getActorByHandle(locals.db, actor.handle) : null,
		actor ? listHostedEventIds(locals.db, actor.id) : null,
	]);
	const all = await listMyEvents(locals.db, session.user.id, actorIds);
	const now = Date.now();
	// 自分が主催の、公開か「ページだけ」の会は、自分のページ（/@handle）に並ぶので、ここでは繰り返さない。
	// 出すのは、そこに並ばない会: 下書き、URL 限定、ログイン限定、管理しているハコ・団体の会（自分が主催に入っていないもの）
	const rest = all.filter(
		(e) =>
			e.status !== "draft" && (!reach(e.visibility).pages || !mine?.has(e.id)),
	);
	const toItem = (e: (typeof all)[number]) => ({
		id: e.id,
		title: e.title,
		startsAt: e.startsAt.toISOString(),
		endsAt: e.endsAt?.toISOString() ?? null,
		allDay: e.allDay,
		status: e.status,
		visibility: e.visibility,
		postedBySpace: e.postedBySpace,
	});
	return {
		actor,
		// 上のカードは自分のページと同じ名刺のカード。そのバナーの写真
		headerUrl: profile?.headerUrl ?? null,
		// 自分のページが無い人に出す、ログインしたアカウントの名前と顔
		account: { name: session.user.name, image: session.user.image ?? null },
		managed,
		// 運営者（ADMIN_HANDLE の本人）にだけ、運営の画面への入口を出す
		isAdmin: !!env.ADMIN_HANDLE && actor?.handle === env.ADMIN_HANDLE,
		xEnabled: !!env.X_CLIENT_ID,
		// 通知の公開鍵。鍵を置いていない環境では通知の欄を出さない
		vapidKey: vapid()?.publicKey ?? null,
		linkError: url.searchParams.get("error"),
		linked: url.searchParams.has("linked"),
		accounts: accounts.map((a) => ({
			// better-auth の行 ID。外すときに渡す
			id: a.id,
			providerId: a.providerId,
			label: PROVIDER_LABEL[a.providerId] ?? a.providerId,
			// Misskey は "username@host" で保存しているので、そのまま見せる
			detail: a.providerId === "miauth" ? `@${a.accountId}` : null,
		})),
		drafts: all.filter((e) => e.status === "draft").map(toItem),
		upcoming: rest
			.filter((e) => e.startsAt.getTime() >= now - 86_400_000)
			.reverse()
			.map(toItem),
		past: rest
			.filter((e) => e.startsAt.getTime() < now - 86_400_000)
			.map(toItem),
	};
};

export const actions: Actions = {
	deleteAccount: async ({ request, locals }) => {
		const session = requireLogin(locals);
		const gone = await deleteMyData(locals.db, session.user.id, locals.actor);
		// 本人が上げた画像を R2 に残さない（行が消えても、URL を知っていれば開けてしまう）。
		// カード画像。R2 は 1 度に 1000 個まで
		const ids = gone.events.map((e) => e.id);
		for (let i = 0; i < ids.length; i += 400)
			await env.MEDIA.delete(cardKeys(ids.slice(i, i + 400)));
		// フライヤー。ほかに主催がいて残った会（繰り返しのほかの回）がまだ使っている画像は残す
		for (const key of new Set(gone.events.map((e) => e.coverKey)))
			if (key && !(await flyerInUse(locals.db, key)))
				await deleteMedia(env.MEDIA, key);
		// ページの写真とポスター
		for (const key of gone.pageKeys) await deleteMedia(env.MEDIA, key);
		await locals.auth.api.deleteUser({ headers: request.headers, body: {} });
		// 表示専用の Cookie を hooks が消すように
		locals.session = null;
		redirect(303, "/");
	},
};

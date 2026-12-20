import { error, redirect } from "@sveltejs/kit";
import { cacheLike } from "#lib/cache.ts";
import { cardImagePath } from "#lib/card.ts";
import type { EventDetail } from "#lib/types.ts";
import { reach } from "#lib/visibility.ts";
import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ fetch, params, setHeaders }) => {
	const res = await fetch(`/api/events/${params.id}`);
	// 「ログインした人だけ」の会は、ログインしてからここへ戻す
	if (res.status === 401)
		redirect(302, `/login?next=${encodeURIComponent(`/e/${params.id}`)}`);
	if (!res.ok) error(res.status, "間が見つかりません");
	cacheLike(res, setHeaders);
	const event = (await res.json()) as EventDetail;
	// 下書きはカードを作らない（外から見えないので撮れない）。
	// URL を知っている人だけの会は、貼られても中身が広がらないよう既定の画像にする
	return {
		event,
		// この会の落書きの壁（Graffiti が読む。無ければ共有の地面）
		wall: event.wall,
		// og:image（Misskey など）には、フライヤーを中央に置いた版。画像の中央だけを切り出されても、フライヤーが欠けない
		ogImage: !reach(event.visibility).share
			? undefined
			: event.status === "draft"
				? event.flyerUrl
				: cardImagePath(event, "center"),
		// twitter:image（X）には、左にフライヤー・右に題と日時の横長の版
		xImage:
			reach(event.visibility).share && event.status !== "draft"
				? cardImagePath(event)
				: undefined,
	};
};

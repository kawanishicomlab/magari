// 引っぱって更新と、戻ってきたときの読み直し（PullRefresh.svelte）の決め事

// ここまで印が降りたら、離したときに読み直す（px）
export const PULL_READY = 56;
const PULL_MAX = 80;

// 指を下へ dy 引いたとき、印が降りる深さ。指の半分だけ動いて、決めた深さで止まる
export const pullBy = (dy: number) => Math.min(Math.max(dy, 0) * 0.5, PULL_MAX);

// これより長く画面を離れていたら、戻ったときに読み直す。公開の応答をキャッシュに持たせる長さ（CACHE_PUBLIC の 5 分）と同じ
const AWAY_MS = 5 * 60_000;

// left: 画面を離れた時刻（離れていなければ null）
export const awayLong = (left: number | null, now: number) =>
	left !== null && now - left > AWAY_MS;

// 引っぱって更新と、戻ってきたときの読み直し（PullRefresh.svelte）の決め事

// ここまで印が降りたら、離したときに読み直す（px）
export const PULL_READY = 56;
const PULL_MAX = 110;

// 指を下へ dy 引いたとき、印が降りる深さ。引き始めは指の半分ほどの速さでついてきて、引くほど重くなる。
// 決めた深さで急に止めない（止まると、引いても応えない硬い手応えになる）。PULL_MAX には近づくだけで届かない
export const pullBy = (dy: number) =>
	PULL_MAX * (1 - Math.exp((-0.55 * Math.max(dy, 0)) / PULL_MAX));

// これより長く画面を離れていたら、戻ったときに読み直す。公開の応答をキャッシュに持たせる長さ（CACHE_PUBLIC の 5 分）と同じ
const AWAY_MS = 5 * 60_000;

// left: 画面を離れた時刻（離れていなければ null）
export const awayLong = (left: number | null, now: number) =>
	left !== null && now - left > AWAY_MS;

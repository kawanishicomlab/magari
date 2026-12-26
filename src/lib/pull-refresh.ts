// 引っぱって更新（PullRefresh.svelte）の決め事

// ここまで印が降りたら、離したときに読み直す（px）
export const PULL_READY = 56;
const PULL_MAX = 80;

// 指を下へ dy 引いたとき、印が降りる深さ。指の半分だけ動いて、決めた深さで止まる
export const pullBy = (dy: number) => Math.min(Math.max(dy, 0) * 0.5, PULL_MAX);

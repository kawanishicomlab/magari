// イベントの見せ方（タイムライン・フライヤー・カレンダー）を替えても、それぞれを送っていた位置を覚えておく（X や Misskey のタブと同じ）。
// 見せ方はそれぞれ別のページなので、替えるとページごと作り直される。出るときに位置を覚え、戻ったときに返す（+layout.svelte）。
// タイムラインは、足して読んだ先も一緒に預かる（無いとページが短くなり、同じ位置に戻れない）。
// 覚えるのは、開いているあいだだけ。タブを替えずに着いたとき（ナビから、ほかのページから）は、今までどおり一番上から

type Kept = { y: number; state?: unknown };
const kept = new Map<string, Kept>();
// いま替えている途中の、出るタブと入るタブ
let moving: { from: string; to: string } | null = null;

// タグで絞った一覧は、絞らない一覧と別に覚える
export const tabKey = (pathname: string, group: string | null) =>
	group ? `${pathname}?group=${group}` : pathname;

// タブを替え始めた。出るタブの位置を覚える
export function leaveTab(from: string, to: string, y: number) {
	moving = { from, to };
	kept.set(from, { y });
}

// 出るページが、位置のほかに戻したい中身を預ける
export function keepTabState(key: string, state: unknown) {
	const entry = moving?.from === key && kept.get(key);
	if (entry) entry.state = state;
}

// 入るページが、前に預けた中身を受け取る
export function takeTabState<T>(key: string): T | undefined {
	return moving?.to === key ? (kept.get(key)?.state as T) : undefined;
}

// 替え終わった。入ったタブを前に送っていた位置（覚えていなければ undefined）
export function arriveTab(key: string): number | undefined {
	if (moving?.to !== key) return undefined;
	moving = null;
	return kept.get(key)?.y;
}

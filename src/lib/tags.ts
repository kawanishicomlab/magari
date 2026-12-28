// タグ: 団体（界隈）を、一覧の絞り込みに使う。選んだタグは URL の ?group= に持つ（エリアと違って、端末には覚えない）

// path の一覧を tag で絞った行き先。current（いま選んでいるタグ）と同じなら外す
export function tagHref(
	path: string,
	tag: string | null,
	current?: string | null,
): string {
	return tag && tag !== current ? `${path}?group=${tag}` : path;
}

// グループの一覧（/groups、/api/groups/list）の 1 行
export type GroupSummary = Tag & {
	// 束ねている、一覧に出るハコの数
	spaces: number;
	// 管理者のいない団体
	unofficial: boolean;
	// 絞り込み用のエリア: 束ねているハコのエリアと、今から先の会のエリア
	areas: string[];
	// バナーの写真（プラカードと顔ぶれで出す）
	headerUrl: string | null;
	// つながり: この団体の会が、よく開かれているハコの団体（会の数の多い順）。運営が書くのでなく、会から数える
	ties: { handle: string; held: number }[];
};

// イベントの一覧に出すタグ（/api/groups）
export type Tag = {
	handle: string;
	name: string;
	avatarUrl: string | null;
	// 今から先の公開の間の数
	upcoming: number;
};

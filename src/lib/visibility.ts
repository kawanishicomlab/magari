// 会の公開範囲と、それぞれがどこまで流れるか。SNS（Misskey）の公開範囲と同じく、
// 1 つの値で、載る所と共有（RN に当たる）の可否をまとめて決める。各所はここの答えを見る。
//   public   公開。一覧・カレンダー・壁と、主催とハコのページに出る
//   home     ページだけ（Misskey のホーム）。一覧には出さず、主催とハコのページ・feed.ics にだけ出る
//   login    ログインした人だけ。どこにも載せず、会のページもログインしていない人には出さない（誰がログインしたかは問わない。見せる相手の名簿は持たない）
//   unlisted URL を知っている人だけ。どこにも載せず、共有ボタンもリンクカードの中身も出さない
// フォロワー限定と指名は持たない（フォローや宛先の名簿は、人を会に結びつける情報なので預からない）
export const VISIBILITIES = ["public", "home", "login", "unlisted"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export type Reach = {
	// 一覧・カレンダー・壁
	lists: boolean;
	// 主催とハコのページ（/@handle、/@handle/past、/@handle/feed.ics）
	pages: boolean;
	// 共有ボタンと、リンクカード（og:title・説明・カード画像）の中身
	share: boolean;
	// 検索エンジン（noindex と sitemap）
	index: boolean;
	// ログインしていない人が、会のページ（/e/{id}）を開ける
	anyone: boolean;
};

export function reach(v: Visibility): Reach {
	const shown = v === "public" || v === "home";
	return {
		lists: v === "public",
		pages: shown,
		share: shown,
		index: shown,
		anyone: v !== "login",
	};
}

// その出口に出る公開範囲（SQL の絞り込みに使う）
export const visibilitiesWhere = (exit: keyof Reach): Visibility[] =>
	VISIBILITIES.filter((v) => reach(v)[exit]);

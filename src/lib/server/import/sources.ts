import type { Visibility } from "../../visibility";
import { googleIcal as gcal } from "./calendar-url";
import type { StoreHours } from "./normalize";

// 運営が先に立てたページの控え。各団体は今のカレンダー（Google カレンダー、フリカレ）で運用を続け、イベントカレンダー◱が鏡写しにする。
// 写すときに読むのは、ページごとの予定表（actors.calendar_url）。ここの calendar は、管理者のいないページにそれを入れるための控え（run.ts）。

export type SourceActor = {
	handle: string;
	kind: "space" | "group";
	name: string;
	summary: string;
	url?: string;
	// 公式ページのほかに出すリンク（店が自分のサイトを持つときの、本部の店舗ページなど）
	links?: { label: string; url: string }[];
	xHandle?: string;
	// 公式の Misskey（"name@host"）
	misskey?: string;
	// Instagram のユーザー名
	instagram?: string;
	// 住所。エリアの都道府県から書く（公式ページにあるもの）。場所を公開していない店は「非公開」（ADDRESS_HIDDEN）
	address?: string;
	// ハコのページがどこまで流れるか（src/lib/visibility.ts）。書かなければ公開。店自身の開き方に合わせる:
	// 住所を自分で公開していない店と、人が住んでいる所は home（ハコの一覧に出さない）、
	// 来る人を店が選んでいる所（招待制）は unlisted（検索にも載せない）。引き取った管理者は編集画面で選び直せる
	visibility?: Visibility;
	// 間取り（floor-plan.ts の記法）。店が公開している見取り図から起こす
	floorPlan?: string;
	// ハコ一覧のバナー（公式ページの og:image など）。取り込みのときに R2 へ写す。
	// photo と icon は、/ で始めると static/ に置いた画像を指す
	photo?: string;
	// ハコのページで名前の左に丸く出すアイコン（X のアイコン）。見本を出す環境だけ、取り込みのときに R2 へ写す
	icon?: string;
};

// 公開の予定表が無い店の会を、店に頼まれて運営が手で書いたもの。写した会と同じ扱いで載る
export type SourceEvent = {
	// 取り込み元の中で変えない名前。会の ID はここと日付から決まる
	uid: string;
	title: string;
	// JST の日付（YYYY-MM-DD）。from から to（その日を含む）まで、1 日ずつの終日の会にする
	from: string;
	to: string;
	locationName?: string;
	locationAddress?: string;
	// 告知のページ。無ければ取り込み元の公式ページ
	url?: string;
	// フライヤー。static/ に置いた画像を、取り込みのときに R2 へ写す
	flyer?: string;
};

export type Source = {
	id: string;
	actor: SourceActor;
	// space: 会の「場」として付く / host: 会の「主催」として付く
	role: "space" | "host";
	// 場の所在エリア（都道府県名）。会のエリアに使う
	area?: string;
	// このハコが入る界隈（団体の控えの handle。いくつも入るなら並べる）。取り込みのたびに、ページの界隈（actor_groups）をこれに揃える
	// （管理者が自分で入った、控えに無い団体はそのまま残す）
	group?: string | string[];
	// 団体の控えだけ。題にこの語が入った写した会を、店や開く人を問わず、この団体に入れる（events.group_id）。
	// 全角半角・大文字小文字・空白は区別しない（titleGroup）
	titles?: string[];
	// 写してくる予定表。管理者のいないあいだ、ページの予定表（actors.calendar_url）に入れておく。引き取った管理者は編集画面で差し替えられる
	calendar?: string;
	// 1 つのフリカレに何店かを書く店の、この店の札（＜浜松町＞ の中身）。この札の会だけを写す
	calendarShop?: string;
	// 店の営業日や休みも書いてある予定表の、会ではない予定の題に入る語。題に入っていれば写さない
	skipTitles?: string[];
	// 場所の予約も書いてある予定表の、だれでも来られる会の題に入る語（「募集」）。題に入っている予定だけを写す
	onlyTitles?: string[];
	// 会場の名前（LOCATION）にこの語が入った予定は写さない。その会場の予定表から、もう写している会のため
	skipPlaces?: string[];
	// 題が地名や回数だけの予定表で、題の頭に付ける会の名前
	titlePrefix?: string;
	// 店の営業時間（公式の店舗ページから）。時刻の無い 1 日の会をこの時間に置く
	storeHours?: StoreHours;
	events?: SourceEvent[];
};

const ABEER_LOGO =
	"https://prd.storage.lit.link/images/creators/9c2bed52-c7b3-4b9c-bf90-67bfd7d3f9bb/f3a2cd12-b8a6-4bf5-a65b-f685bf2cb305.png";

// 控えのハコが入る界隈（団体の handle の並び）
export const sourceGroups = (src: Pick<Source, "group">): string[] =>
	[src.group ?? []].flat();

export const SOURCES: Source[] = [
	// 同じ名前で、あちこちの店で開かれる会を束ねる団体。題の語で拾うので、開く人が違う会も同じページに並ぶ
	{
		id: "misskey-bar",
		actor: {
			handle: "misskey_bar",
			kind: "group",
			// バナー: 公式の Misskey（Misskey_bar@misskey.io）のバナー。上下を切って横長にした
			photo: "/sources/misskey-bar.jpg",
			name: "Misskeyバー",
			summary: "",
			// Misskey のアイコン（misskey-dev/assets、CC BY-NC-SA 4.0）
			icon: "https://raw.githubusercontent.com/misskey-dev/assets/main/public/icon.png",
			// Misskeyを語るバー公式
			misskey: "Misskey_bar@misskey.io",
		},
		role: "host",
		titles: ["Misskeyバー", "Misskeyを語る"],
	},
	{
		id: "shinitai-bar",
		actor: {
			handle: "shinitai_bar",
			kind: "group",
			// バナー: 公式の X（@shinitai_bar）のヘッダー
			photo: "/sources/shinitai-bar.jpg",
			name: "死にたいバー",
			summary: "",
			// 死にたいバー公式の X（@shinitai_bar）のアイコン
			icon: "https://pbs.twimg.com/profile_images/2011878565709848576/CjULu_Sm_400x400.jpg",
			xHandle: "shinitai_bar",
		},
		role: "host",
		titles: ["死にたいバー", "死にたいカフェ"],
		// 公式の予定表。題は「名古屋vol.6」のように地名と回数だけ。
		// エデンの店で開く回は各店の予定表から写しているので、ここからはほかの会場（名古屋・仙台・札幌など）の回だけを写す
		calendar: gcal("shinitai.bar@gmail.com"),
		titlePrefix: "死にたいバー",
		skipPlaces: ["エデン"],
		skipTitles: ["出展"],
	},
	// エデンの各店を束ねる団体。会は持たず、各店の会がこのページに並ぶ
	{
		id: "eventbar-eden",
		actor: {
			handle: "eventbar_eden",
			kind: "group",
			// バナー: 公式サイト（eventbareden.com）の og:image のロゴの所を、横長に切り出した
			photo: "/sources/eventbar-eden.jpg",
			name: "イベントバーエデン",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/",
			// エデンの公式 X（@Eventbar_Eden）のアイコン。本店と同じもの
			icon: "https://pbs.twimg.com/profile_images/1536944061898141696/Qm7wKaHz_400x400.jpg",
		},
		role: "host",
	},
	// イベントバーエデン各店。店舗ページに埋め込まれた Google カレンダーの公開 iCal（神戸だけフリカレ）。
	// Fu は予定なしのため未登録。
	{
		id: "eden",
		group: "eventbar_eden",
		area: "東京",
		actor: {
			handle: "eden",
			kind: "space",
			name: "イベントバーエデン要町本店",
			address: "東京都豊島区千早2-18-4 富有マンション1階",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/bar-list/toshima/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/toshima-min.png",
			xHandle: "Eventbar_Eden",
			icon: "https://pbs.twimg.com/profile_images/1536944061898141696/Qm7wKaHz_400x400.jpg",
		},
		role: "space",
		calendar: gcal("jjl7dmes381n9kt27u225g6lr0@group.calendar.google.com"),
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-kanda",
		group: "eventbar_eden",
		area: "東京",
		actor: {
			handle: "eden_kanda",
			kind: "space",
			name: "イベントバーエデン神田",
			address: "東京都千代田区神田多町2-11 第19岡崎ビルB1",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/bar-list/kanda/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/kanda-min.png",
			xHandle: "eden_kanda",
			icon: "https://pbs.twimg.com/profile_images/1138112108048990208/z9UgHlig_400x400.png",
		},
		role: "space",
		calendar: gcal("baredenkanda@gmail.com"),
		storeHours: { hours: ["17:00", "23:00"] },
	},
	{
		id: "eden-nippori",
		group: "eventbar_eden",
		area: "東京",
		actor: {
			handle: "eden_nippori",
			kind: "space",
			name: "イベントバーエデン日暮里",
			address: "東京都文京区千駄木3-44-9 パレ・ドール千駄木Ⅱ B102",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://velvety-smakager-4f84d7.netlify.app/",
			links: [
				{
					label: "エデン公式の店舗ページ",
					url: "https://eventbareden.com/bar-list/nippori/",
				},
			],
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/nippori-min.png",
			xHandle: "EBE_Nippori",
			icon: "https://pbs.twimg.com/profile_images/1575890597432684544/b6RqcoEs_400x400.jpg",
		},
		role: "space",
		calendar: gcal("ebe.nippori@gmail.com"),
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-yokohama",
		group: "eventbar_eden",
		area: "神奈川",
		actor: {
			handle: "eden_yokohama",
			kind: "space",
			name: "イベントバーエデン横浜",
			address: "神奈川県横浜市西区浅間町5-388-10 ケンモチビル2 二階",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/bar-list/yokohama/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/yokohama-min.png",
			xHandle: "eden_yokohama",
			icon: "https://pbs.twimg.com/profile_images/1598532315290144768/fbCb0rE1_400x400.jpg",
		},
		role: "space",
		calendar: gcal("eden.yokohama@gmail.com"),
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-nagoya",
		group: "eventbar_eden",
		area: "愛知",
		actor: {
			handle: "eden_nagoya",
			kind: "space",
			name: "イベントバーエデン名古屋",
			address: "愛知県名古屋市中区大須2-31-15 大大須ビルヂング3F",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/bar-list/nagoya/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/64f2632f8c21e2fc9609a872562d16d1.jpg",
			xHandle: "EBE_Nagoya",
			icon: "https://pbs.twimg.com/profile_images/1402351276495572992/9TocAeGK_400x400.jpg",
		},
		role: "space",
		calendar: gcal("edenstoneee@gmail.com"),
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-kyoto",
		group: "eventbar_eden",
		area: "京都",
		actor: {
			handle: "eden_kyoto",
			kind: "space",
			name: "イベントバーエデン京都",
			address: "京都府京都市東山区祇園町北側347-152 加納ビル2階",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://morio0220.github.io/edenkyoto_links/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/kyoto_1-100.jpg",
			xHandle: "EBE_Kyoto",
			icon: "https://pbs.twimg.com/profile_images/2070429086888214528/YzDMnuOd_400x400.jpg",
		},
		role: "space",
		calendar: gcal(
			"749335330c9086df78a7b71da0baa4ae4dd4e7968ee0b6b307e91743946be5d1@group.calendar.google.com",
		),
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-namba",
		group: "eventbar_eden",
		area: "大阪",
		actor: {
			handle: "eden_namba",
			kind: "space",
			name: "イベントバーエデン難波",
			address: "大阪府大阪市中央区西心斎橋2丁目4-8 大㐂ビル5階ヒダリ",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://eventbareden.com/bar-list/namba/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/namba-min.png",
			xHandle: "eden_namba",
			icon: "https://pbs.twimg.com/profile_images/1363495601652965380/Y_6kamec_400x400.jpg",
		},
		role: "space",
		calendar: gcal("baredennamba@gmail.com"),
		storeHours: { hours: ["17:30", "23:00"], dayHours: ["13:00", "17:00"] },
	},
	{
		id: "eden-kobe",
		group: "eventbar_eden",
		area: "兵庫",
		actor: {
			handle: "eden_kobe",
			kind: "space",
			name: "イベントバーエデン神戸",
			address: "兵庫県神戸市中央区加納町4丁目9-29 神戸真亜ビル505号",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://mougou.co.jp/edenkobe/",
			links: [
				{
					label: "エデン公式の店舗ページ",
					url: "https://eventbareden.com/bar-list/kobe/",
				},
			],
			photo:
				"https://eventbareden.com/wp-content/uploads/2026/07/koube-100.jpg",
			xHandle: "ebe_kobe",
			icon: "https://pbs.twimg.com/profile_images/2068261297737936896/uVv8jPHb_400x400.jpg",
			// 店のサイトの店内の模型（580×366cm の平面図の寸法）から、実寸で起こした。左が入口の壁、上が客席側の壁。
			// 区画の範囲（入口・ホール・バーの境目）と、ベンチを 1 台 2 席としたのは、こちらで決めた。扉の開く向きは分からないので書いていない
			floorPlan: `実寸 580 366
区画 入口 0,0 104,106
区画 トイレ 104,0 294,106
区画 ホール 0,106 294,106 294,0 580,0 580,291 420,233 171,233 171,270 112,270 112,207 0,207
区画 清掃用具置場 0,207 112,270
区画 調理場 0,270 112,366
区画 バー 112,270 171,270 171,233 420,233 580,291 580,366 112,366
壁 104,0 104,106 294,106 294,0
壁 0,207 112,207 112,366
壁 0,270 112,270 高さ0
扉 0,20 0,96
扉 205,106 275,106
台 171,233 420,233 580,291 580,355 409,293 171,293 高さ106
椅子 194,203 236,203 277,203 318,203 359,203 400,203 480,225 540,247 高さ70
台 112,340 480,366 高さ94
台 112,338 480,366 高さ155-235
長椅子 302,3 397,38 席2
机 302,46 397,86 高さ45
長椅子 412,3 507,38 席2
机 412,46 507,86 高さ45
台 520,0 580,60 高さ70`,
		},
		role: "space",
		calendar: "https://freecalend.com/open/mem317765",
		storeHours: { hours: ["18:00", "23:00"] },
	},
	{
		id: "eden-fukuoka",
		group: "eventbar_eden",
		area: "福岡",
		actor: {
			handle: "eden_fukuoka",
			kind: "space",
			name: "イベントバーエデン福岡",
			address: "福岡県福岡市博多区南本町1-3-11 松隈ビル2F",
			summary: "誰でも1日店長になれるイベントバー。",
			url: "https://sites.google.com/view/ebe-fukuoka/",
			photo:
				"https://eventbareden.com/wp-content/uploads/2022/12/fukuoka-min.png",
			xHandle: "EBE_Fukuoka",
			icon: "https://pbs.twimg.com/profile_images/1054756806562467841/jAMgB2Ru_400x400.jpg",
		},
		role: "space",
		calendar: gcal("ebe.fukuoka@gmail.com"),
		storeHours: { hours: ["17:00", "23:00"] },
	},
	// エデン池袋総本店。2026-12-18 プレオープン予定の新店で、eventbareden.com にまだ店舗ページが無い。
	// 店長の告知（https://x.com/FWTK_banba/status/2127018091389579581）にある Google カレンダーから写す。
	{
		id: "eden-ikebukuro",
		group: "eventbar_eden",
		area: "東京",
		actor: {
			handle: "eden_ikebukuro",
			kind: "space",
			name: "エデン池袋総本店",
			summary: "池袋駅 C6 出口から徒歩 2 分のイベントバー。",
			// 店の X のアイコンと、その丸い縁の緑を地にしてバナーの形に広げたもの
			photo: "/sources/eden-ikebukuro-banner.jpg",
			xHandle: "EBE_Ikebukuro",
			instagram: "ebe_ikebukuro",
			icon: "/sources/eden-ikebukuro-icon.jpg",
			// 開店の告知に付いた店内の絵と、店長に聞いた席数から起こした（机と椅子が左 3・右 7、カウンターの椅子が左 2・右 10）。
			// 寸法の資料は無い。絵の縦横の比（およそ 2:1）と椅子の間隔から 900×450cm と見立てた目分量で、家具の位置も絵からの読み取り。
			// 入口の位置は分からないので扉は書いていない。右端の通路は推測
			floorPlan: `実寸 900 450
区画 ソファ席 0,0 60,0 60,35 200,35 200,245 815,245 815,450 0,450
区画 本棚 60,0 200,35
区画 カウンター席 200,0 325,0 325,120 815,120 815,245 200,245
区画 厨房 325,0 815,120
区画 通路 815,0 900,450
台 0,0 60,50 高さ240
台 60,0 200,30 高さ180
台 270,0 325,175 高さ105
台 325,120 815,175 高さ105
椅子 237,60 237,120 高さ70
椅子 345,208 394,208 443,208 492,208 541,208 590,208 639,208 688,208 737,208 786,208 高さ70
台 340,0 520,50 高さ90
台 340,0 520,22 高さ150-200
台 530,0 590,45 高さ240
台 600,0 790,50 高さ90
台 600,0 790,22 高さ150-200
長椅子 0,50 55,450
長椅子 55,395 815,450
机 72,70 122,120
机 72,150 122,200
机 72,230 122,280
椅子 160,95 160,175 160,255
机 190,335 240,380
机 285,335 335,380
机 380,335 430,380
机 475,335 525,380
机 570,335 620,380
机 665,335 715,380
机 760,335 810,380
椅子 215,300 310,300 405,300 500,300 595,300 690,300 785,300
台 840,395 900,450 高さ240`,
		},
		role: "space",
		calendar: gcal("ebe2026ikebukuro@gmail.com"),
		// 店の X のプロフィールにある「基本営業時間18:00-23:00」
		storeHours: { hours: ["18:00", "23:00"] },
	},
	// 早稲田あかね。店が公開している Google カレンダー（早稲田あかねイベントカレンダー）。
	{
		id: "waseda-akane",
		area: "東京",
		actor: {
			handle: "waseda_akane",
			kind: "space",
			name: "早稲田あかね",
			address: "東京都新宿区西早稲田2-1-17 酒井ビル1F",
			summary: "みんなで自主営業している、早稲田の非営利の交流バー。",
			url: "https://waseda-akane.jimdosite.com/",
			photo: "/sources/waseda-akane.webp",
			xHandle: "waseda_akane",
			instagram: "waseda.akane",
			icon: "/sources/waseda-akane-icon.webp",
		},
		role: "space",
		calendar: gcal(
			"b0dafb1ab08dc20f4344a8ea5d3fd233cadddbce0f684797d6e3460373828a1b@group.calendar.google.com",
		),
		// 公式の表記は「19:00頃〜終電頃」
		storeHours: { hours: ["19:00", "24:00"] },
	},
	// 京橋URA。サイトは無く、公開 Google カレンダーと X で告知している
	// 京橋URA とスパイスカレーミルズ大阪店を束ねる団体。ミルズは引き取られているので、ページの側で入れてある
	{
		id: "miyakojima-wonderland",
		actor: {
			handle: "miyakojimawonderland",
			kind: "group",
			// バナー: 束ねている 1 店（シーシャ SANGAMA）の写真。界隈そのものの画像は無い
			photo: "/sources/shisha-sangama.jpg",
			name: "都島ワンダーランド",
			summary: "",
			// スパイスカレーミルズの X（@spicecurrymills）のアイコン
			icon: "https://pbs.twimg.com/profile_images/1878315190342856704/YtsO7AH9_400x400.jpg",
		},
		role: "host",
	},
	{
		id: "kyobashi-ura",
		group: "miyakojimawonderland",
		area: "大阪",
		actor: {
			handle: "kyobashi_ura",
			visibility: "home",
			kind: "space",
			name: "京橋URA",
			address: "非公開",
			summary:
				"京橋駅から歩いて行ける多目的オルタナスペース。ボドゲ会、上映会、コワーク、ワークショップなど。",
			xHandle: "URA_Kyobashi",
			photo:
				"https://pbs.twimg.com/profile_images/1508651562658562049/d0D0eAkB_400x400.jpg",
			icon: "https://pbs.twimg.com/profile_images/1508651562658562049/d0D0eAkB_400x400.jpg",
		},
		role: "space",
		calendar: gcal("kyobashi.ura@gmail.com"),
	},
	// とよなかリレーションハウス。運営する NPO 法人ウィークタイが、公式サイトに埋め込んでいる Google カレンダー。
	// ウィークタイの行事の予定表なので、ほかの会場（公民館など）で開く会も混じる
	{
		id: "relation-house",
		area: "大阪",
		actor: {
			handle: "relation_house",
			kind: "space",
			name: "とよなかリレーションハウス",
			address: "大阪府豊中市曽根西町2丁目17−7",
			summary: "NPO法人ウィークタイが運営する居場所・イベント・宿泊の拠点。",
			url: "https://weaktie.org/relation-house.html",
			// 公式サイトのトップにある、建物の前で撮った写真
			photo: "/sources/relation-house.webp",
			xHandle: "npoweaktie",
			instagram: "npoweaktie",
			icon: "https://pbs.twimg.com/profile_images/1613199833837502464/DbtbUHcs_400x400.jpg",
		},
		role: "space",
		calendar: gcal("npoweaktie@gmail.com"),
		// 公式の表記は「オープンデー：火〜土 10:00〜22:00」
		storeHours: { hours: ["10:00", "22:00"] },
	},
	// イベントバーABEER の 3 店。店のリンク集（lit.link/eventbarabeer）にあるフリカレ。
	// 浜松町店と目黒店は 1 つのカレンダーに書かれ、会ごとに ＜浜松町＞ ＜目黒＞ の札が付く。六本木店は別のカレンダー。
	// X と Instagram は 3 店で 1 つなので、アイコン（ロゴ）とバナー（X のヘッダー）も 3 店で同じ
	// ABEER の 3 店を束ねる団体。会は持たず、各店の会がこのページに並ぶ
	{
		id: "eventbar-abeer",
		actor: {
			handle: "eventbar_abeer",
			kind: "group",
			// バナー: 公式の X（@eventbarabeer）のヘッダー。3 店のページと同じ画像
			photo: "/sources/abeer-header.jpg",
			name: "イベントバーABEER",
			summary: "",
			url: "https://lit.link/eventbarabeer",
			xHandle: "eventbarabeer",
			instagram: "eventbarabeer",
			icon: ABEER_LOGO,
		},
		role: "host",
	},
	{
		id: "abeer-hamamatsucho",
		group: "eventbar_abeer",
		area: "東京",
		actor: {
			handle: "abeer_hamamatsucho",
			kind: "space",
			name: "イベントバーABEER 浜松町店",
			address: "東京都港区芝公園2-3-7 ソリューション玉川ビル5F",
			summary: "浜松町・大門・芝公園駅から行ける、芝公園のイベントバー。",
			url: "https://lit.link/eventbarabeer",
			photo: "/sources/abeer-header.jpg",
			xHandle: "eventbarabeer",
			instagram: "eventbarabeer",
			icon: ABEER_LOGO,
		},
		role: "space",
		calendar: "https://freecalend.com/open/mem188316",
		calendarShop: "浜松町",
	},
	{
		id: "abeer-meguro",
		group: "eventbar_abeer",
		area: "東京",
		actor: {
			handle: "abeer_meguro",
			kind: "space",
			name: "イベントバーABEER 目黒店",
			address: "東京都目黒区三田1-9-16 ビサンテ恵比寿B1",
			summary: "目黒・恵比寿駅から行ける、目黒区三田のイベントバー。",
			url: "https://lit.link/eventbarabeer",
			photo: "/sources/abeer-header.jpg",
			xHandle: "eventbarabeer",
			instagram: "eventbarabeer",
			icon: ABEER_LOGO,
		},
		role: "space",
		calendar: "https://freecalend.com/open/mem188316",
		calendarShop: "目黒",
	},
	{
		id: "abeer-roppongi",
		group: "eventbar_abeer",
		area: "東京",
		actor: {
			handle: "abeer_roppongi",
			kind: "space",
			name: "イベントバーABEER 六本木店",
			address: "東京都港区六本木4-12-11 秀栄ビル6F",
			summary: "六本木・乃木坂駅から行ける、六本木のイベントバー。",
			url: "https://lit.link/eventbarabeer",
			photo: "/sources/abeer-header.jpg",
			xHandle: "eventbarabeer",
			instagram: "eventbarabeer",
			icon: ABEER_LOGO,
		},
		role: "space",
		calendar: "https://freecalend.com/open/mem216594",
	},
	// Oktoberklub。店主から「載せてください」と頼まれて先に立てたページ。店の X で引き取ってもらう（claim.ts）。
	// 会は、店主に教わった店の Google カレンダーから写す。events は、カレンダーを教わる前に手で書いた会。
	{
		id: "oktoberklub",
		area: "大阪",
		actor: {
			handle: "oktoberklub",
			kind: "space",
			name: "Oktoberklub",
			address: "大阪府大阪市港区波除3-1-16 スイングプラザ弁天4階",
			summary:
				"本、酒、レコード、電子音楽。1930年代の工場と前衛文化をモチーフにした大阪・弁天町のBar",
			url: "https://oktoberklub.momon-ga.online/",
			// 店の X のヘッダー画像とアイコン
			photo: "/sources/oktoberklub.jpg",
			xHandle: "oktoberklub_bar",
			instagram: "oktoberklub_bar",
			icon: "/sources/oktoberklub-icon.jpg",
		},
		role: "space",
		calendar: gcal("oktoberklub1@gmail.com"),
		storeHours: { hours: ["18:00", "23:30"] },
		events: [
			{
				uid: "saikou-sonzai-2026",
				title: "最高存在の祭典",
				from: "2026-11-22",
				to: "2026-11-24",
				locationName: "Bar OktoberKlub",
				locationAddress: "大阪市港区波除3-1-16 スイングプラザ弁天4階",
				url: "https://x.com/Bardamu_1124/status/2121958687132774788",
				flyer: "/sources/oktoberklub-saikou-sonzai.jpg",
			},
		],
	},
	// まとも書房。店が公開している Google カレンダー（まとも書房営業カレンダー）。
	// 営業日・休業日・棚主の搬入・よその催しへの出店も同じ予定表に書かれるので、それらは写さない
	{
		id: "matomo-shobo",
		area: "大阪",
		actor: {
			handle: "matomo_shobo",
			kind: "space",
			name: "まとも書房",
			address: "大阪府枚方市枚方元町4-70 白-2",
			summary:
				"誰もが本をつくり、本を届け、本を読み、本を語らう、枚方のシェア型書店。",
			url: "https://matomo-shobo.com/",
			// 公式サイトのロゴと og:image
			photo:
				"https://storage.googleapis.com/studio-design-asset-files/projects/9YWyzwQ0OM/s-3000x1124_v-frms_webp_28bbccae-7df0-4159-a1c9-6383367a5c3d_middle.webp",
			// 公式サイトが X として載せているアカウント
			xHandle: "NEMO_YOKAISM",
			instagram: "matomoshobo",
			icon: "https://storage.googleapis.com/production-os-assets/assets/48d82761-b923-4b88-9629-ee0dc329fd22",
		},
		role: "space",
		calendar: gcal(
			"ba711d50ab1fcd819033bb5ca8b89e19ef06affbb5868ec5055285903d94fb4f@group.calendar.google.com",
		),
		skipTitles: ["営業", "休業", "搬入", "発送", "出張"],
	},
	// 駅前アジト＠新宿。店ではなく、毎週金曜の夜に新宿駅東口の広場で開く集まり。公開の予定表は無いので、会は写さない
	{
		id: "ekimae-ajito",
		area: "東京",
		actor: {
			handle: "ekimaeajito",
			kind: "space",
			name: "駅前アジト＠新宿",
			// 屋外で、番地は無い。公式ページの書き方（雨の日と 22:30 からは別の場所へ移る）
			address: "東京都新宿区 新宿駅東口ロータリー",
			summary: "話をしに来るもよし聞きに来るもよし。毎週金曜20:00〜23:00開催",
			url: "https://ajito1.wixsite.com/ajito",
			// X のヘッダー画像とアイコン
			photo: "/sources/ekimae-ajito.jpg",
			xHandle: "ekimaeajito",
			instagram: "anarcho_clitorist",
			icon: "/sources/ekimae-ajito-icon.jpg",
		},
		role: "space",
	},
	// 祇園 或いは、「 」と歌舞伎町 あまつさえ、を束ねる団体。名前は、オーナー（@oryo_ka）の X での呼び方
	{
		id: "aruiha-amatsusae",
		actor: {
			handle: "aruiha_amatsusae",
			kind: "group",
			// バナー: 系列の 1 店（祇園 あるいは）の写真。アイコンと同じ店のもの
			photo: "/sources/gion-aruiha.jpg",
			name: "、「」系列",
			summary: "",
			// 祇園 或いは、「 」の X のアイコン
			icon: "/sources/gion-aruiha-icon.png",
		},
		role: "host",
	},
	// 歌舞伎町 あまつさえ、。祇園 或いは、「 」の姉妹店。公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから
	{
		id: "kabuki-amatsusae",
		group: "aruiha_amatsusae",
		area: "東京",
		actor: {
			handle: "kabukiamatsusae",
			kind: "space",
			name: "歌舞伎町 あまつさえ、",
			address: "東京都新宿区歌舞伎町1-3-10 思い出の抜け道 花道会館",
			summary: "祇園 或いは、「 」の姉妹店。20時オープン、金土は朝まで。",
			// X のヘッダー画像とアイコン
			photo: "/sources/kabuki-amatsusae.jpg",
			xHandle: "kabukiamatsusae",
			instagram: "kabuki_amatsusae",
			icon: "/sources/kabuki-amatsusae-icon.jpg",
		},
		role: "space",
	},
	// 祇園 或いは、「 」。公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから
	{
		id: "gion-aruiha",
		group: "aruiha_amatsusae",
		area: "京都",
		actor: {
			handle: "gion_aruiha",
			kind: "space",
			name: "祇園 或いは、「 」",
			address: "京都府京都市東山区林下町422 円山ビル5階",
			summary: "スナックとサロンと保健室と図書室とアカデミアの間。",
			// X のヘッダー画像とアイコン
			photo: "/sources/gion-aruiha.jpg",
			xHandle: "gion_aruiha",
			icon: "/sources/gion-aruiha-icon.png",
		},
		role: "space",
	},
	// かみな秋葉原と池袋店を束ねる団体。名前は、2 つの店に共通の呼び名
	{
		id: "kamina",
		actor: {
			handle: "kamina",
			kind: "group",
			name: "かみな",
			summary: "",
			// かみな秋葉原の X のポスト（2026-09-28）の店の写真
			photo: "/sources/kamina.jpg",
			// かみな秋葉原の X のアイコン
			icon: "/sources/kamina-akihabara-icon.jpg",
			// 2 つの店は招待制で URL 限定。グループの一覧に名前が並ぶと店があると分かるので、一覧には出さない
			visibility: "home",
		},
		role: "host",
	},
	// フルーツ×ウイスキーBar かみな秋葉原。招待制で、場所は公開していない。公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから
	{
		id: "kamina-akihabara",
		group: "kamina",
		area: "東京",
		actor: {
			handle: "hermit_crab58",
			visibility: "unlisted",
			kind: "space",
			// X の表示名は「フルーツ×ウイスキーBar かみな秋葉原【招待制】」。池袋店の書き方にそろえる
			name: "招待制Bar『かみな』秋葉原店",
			address: "非公開",
			summary:
				"招待制のフルーツ×ウイスキーBar。23時30分〜朝5時、火曜定休。相互フォローの方のみ、DM で予約。",
			xHandle: "hermit_crab58",
			// X にヘッダー画像が無いので、バナーにも X のアイコンを使う
			photo: "/sources/kamina-akihabara-icon.jpg",
			icon: "/sources/kamina-akihabara-icon.jpg",
		},
		role: "space",
	},
	// 招待制Bar『かみな』池袋店。かみな秋葉原と同じ店の池袋のアカウント。場所は公開していない（池袋駅から徒歩5分とだけ）。
	// 公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから
	{
		id: "kamina-ikebukuro",
		group: "kamina",
		area: "東京",
		actor: {
			handle: "hermit_crab55",
			visibility: "unlisted",
			kind: "space",
			name: "招待制Bar『かみな』池袋店",
			address: "非公開",
			summary:
				"招待制のBar。池袋駅から徒歩5分、24時すぎから朝まで。来店は DM で事前に連絡。",
			// バナーにも X のアイコンを使う（秋葉原店とそろえる）
			photo: "/sources/kamina-ikebukuro-icon.jpg",
			xHandle: "hermit_crab55",
			icon: "/sources/kamina-ikebukuro-icon.jpg",
		},
		role: "space",
	},
	// 嗜好品天国。湯島の同じ店で、夜はバー（@shikohintengoku）、昼は喫茶（@cafe_shikoten）。1 つのハコとして載せる。
	// 公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから
	{
		id: "shikohintengoku",
		area: "東京",
		actor: {
			handle: "shikohintengoku",
			kind: "space",
			name: "嗜好品天国",
			address: "東京都文京区湯島3-43-8 クリスタルユシマ1F奥",
			summary:
				"様々な嗜好品を味わいながら楽しくお話できるショットバー。昼（14時〜18時）は、クリームソーダが自慢の喫茶。",
			links: [
				{
					label: "喫茶嗜好品天国（昼営業）の X",
					url: "https://x.com/cafe_shikoten",
				},
			],
			// バーの X のヘッダー画像とアイコン
			photo: "/sources/shikohintengoku.jpg",
			xHandle: "shikohintengoku",
			instagram: "shikohintengoku",
			icon: "/sources/shikohintengoku-icon.jpg",
		},
		role: "space",
	},
	// シーシャサンガマ。スパイスカレーミルズ大阪店（@spicecurrymills。本人が立てたページ）と同じ場所の夜営業なので、同じ界隈に入れる。
	// 公式サイトも公開の予定表も無いので、会は写さない。中身は店の X のプロフィールから。住所はミルズ大阪店のページのもの
	{
		id: "shisha-sangama",
		group: "miyakojimawonderland",
		area: "大阪",
		actor: {
			handle: "shisha_sangama",
			kind: "space",
			name: "シーシャサンガマ",
			address: "大阪府大阪市都島区都島本通2-8-10",
			summary:
				"谷町線 都島駅 2号出口から徒歩3分。19時〜25時（月曜のみ24時まで）、定休日なし。飲食物持ち込み可、Wi-Fi・電源あり。",
			// X のヘッダー画像とアイコン
			photo: "/sources/shisha-sangama.jpg",
			xHandle: "shisha_sangama",
			instagram: "shisha_sangama",
			icon: "/sources/shisha-sangama-icon.jpg",
		},
		role: "space",
	},
	// オープンシェアハウス サクラ荘。公開の予定表は無いので、会は写さない。中身は公式サイトの「コンセプト」から。
	// 人の住むシェアハウスで、公式サイトにも番地は無い（「百万遍から東」などの書き方だけ）。
	// 代表が祇園 或いは、「 」を経営している（公式サイトの九号館の説明）ので、同じ界隈に入れる
	{
		id: "sakurasou",
		group: "aruiha_amatsusae",
		area: "京都",
		actor: {
			handle: "sakurasou_kyoto",
			visibility: "home",
			kind: "space",
			name: "サクラ荘",
			address: "非公開",
			summary:
				"京都大学の近くにあるオープンシェアハウス。どなたでも歓迎します。宿泊もできます。",
			url: "https://kyotosakurasou.wixsite.com/skr-kyoto",
			// X のヘッダー画像とアイコン
			photo: "/sources/sakurasou.jpg",
			xHandle: "sakurasou_kyoto",
			instagram: "sakurasoukyoto",
			icon: "/sources/sakurasou-icon.jpg",
		},
		role: "space",
	},
	// リバ邸大阪。リバ邸総合サイトの物件ページから。公開の予定表は無いので、会は写さない。
	// 入居者にスパイスカレーミルズ大阪店のカレーが付く物件なので、同じ界隈に入れる。
	// X は管理人の個人のもの（@MeitokuNorikun）しか無いので、入れない
	{
		id: "liverty-osaka",
		group: "miyakojimawonderland",
		area: "大阪",
		actor: {
			handle: "liverty_osaka",
			visibility: "home",
			kind: "space",
			name: "リバ邸大阪",
			address: "大阪府守口市南寺方中通1丁目10-3",
			summary:
				"大阪の駆け込み寺シェアハウス。大阪メトロ清水駅からすぐ。入居者はスパイスカレーミルズ大阪店のカレーライスが1日1杯無料。短期滞在も可能。",
			url: "https://liverty-house.com/liverty/osaka/",
			// 物件ページのいちばん上にあるロゴ。丸いので、アイコンにも使う
			photo:
				"https://liverty-house.com/wp-content/uploads/2026/11/Gemini_Generated_Image_o8yr93o8yr93o8yr.jpg",
			icon: "https://liverty-house.com/wp-content/uploads/2026/11/Gemini_Generated_Image_o8yr93o8yr93o8yr.jpg",
		},
		role: "space",
	},
	// ギークハウスZERO。ギークハウスプロジェクトの一覧では「ギークハウス御徒町（ZERO）」（満室もしくは状況不明）。
	// 名前は pha の日記（2016-01-03）から。公開の予定表は無いので、会は写さない。
	// ハウスの X は無いので、プロジェクト全体のもの（@geekhouse_jp）を入れる
	{
		id: "geekhouse-zero",
		area: "東京",
		actor: {
			handle: "geekhouse_zero",
			kind: "space",
			name: "ギークハウスZERO",
			address: "東京都台東区元浅草1-15-9",
			summary:
				"パソコンやネット好きが集まるシェアハウス「ギークハウス」の御徒町の拠点。新御徒町駅から徒歩3分。同じビルの2階に、もくもく作業する場所「ギークスペース御徒町」がある。",
			url: "https://geekhouse.github.io/rooms/",
			// ギークハウスプロジェクトの Tumblr のヘッダー画像とアイコン
			photo:
				"https://64.media.tumblr.com/e110f2835d3f5c18a3aa115709138dfc/tumblr_nt8pyiyvNU1qex81ro1_1280.jpg",
			xHandle: "geekhouse_jp",
			icon: "https://64.media.tumblr.com/avatar_573b62f9399a_128.png",
			links: [
				{
					label: "ギークハウス御徒町のページ",
					url: "https://geekhouse.tumblr.com/post/41336302168/okachimachi",
				},
			],
		},
		role: "space",
	},
	// Bar三代目赤坂店。1日店長が日替わりで会を開くイベントバー。名前は店の X の表示名から。
	// 会は、店が公開しているフリカレから写す。スタッフの立つ「通常営業」の日も同じ予定表に書かれるので、それは写さない。
	// 中身は食べログの店舗ページ（https://tabelog.com/tokyo/A1308/A130801/13242999/）から
	{
		id: "bar-3daime",
		area: "東京",
		actor: {
			handle: "bar3daime",
			kind: "space",
			name: "Bar三代目赤坂店",
			address: "東京都港区赤坂2-13-8 赤坂ロイヤルプラザ 2F",
			summary:
				"多彩なジャンルの日替わりイベントが開催されるBar。千代田線 赤坂駅から徒歩3分。17時〜23時、不定休（イベントのない日はお休み）。1日店長も募集中。",
			url: "https://lit.link/bar3daime",
			// X のヘッダー画像とアイコン
			photo: "/sources/bar-3daime.jpg",
			xHandle: "Bar3daime",
			instagram: "bar3daime",
			icon: "/sources/bar-3daime-icon.jpg",
		},
		role: "space",
		calendar: "https://freecalend.com/open/mem129052",
		skipTitles: ["通常営業"],
		storeHours: { hours: ["17:00", "23:00"] },
	},
	// BAR でんでん（野毛でんでん）。名前と中身は、店の Instagram（@bar__denden）のプロフィールから。handle は短く denden。
	// 公式サイトも公開の予定表も見つからないので、会は写さない。
	{
		id: "bar-denden",
		area: "神奈川",
		actor: {
			handle: "denden",
			kind: "space",
			name: "BAR でんでん",
			address: "神奈川県横浜市中区宮川町2丁目52-4 宮川TKビル 3F",
			summary:
				"知らない人同士がいつの間にか仲良くなれる野毛のかけこみ寺。京急本線 日ノ出町駅から徒歩4分、JR桜木町駅 新南口から徒歩7分。20時〜翌5時。",
			// X のヘッダー画像とアイコン
			photo: "/sources/bar-denden.jpg",
			xHandle: "bar_denden",
			instagram: "bar__denden",
			icon: "/sources/bar-denden-icon.jpg",
		},
		role: "space",
	},
	// HACK.BAR の各店を束ねる団体。会は持たず、各店の会がこのページに並ぶ。
	// 団体としての X や Instagram は無い（どれも各店のもの）
	{
		id: "hackbar",
		actor: {
			handle: "hackbar",
			kind: "group",
			// バナー: 公式サイト（hack.bar）の og:image のロゴを、横長に切り出した
			photo: "/sources/hackbar.jpg",
			name: "HACK.BAR",
			summary:
				"エンジニアが集まるバー。プログラミング言語をテーマにしたオリジナルカクテルと、技術の話ができる空間。",
			url: "https://hack.bar/",
			// 神戸本店の X（@HackBarKobe）のアイコン
			icon: "/sources/hackbar-kobe-icon.png",
		},
		role: "host",
	},
	// HACK.BAR の各店。中身は各店のサイト（kobe.hack.bar、shinsaibashi.hack.bar）から。
	// 公開の予定表は無く、会は各店の SNS で知らせているので、会は写さない。
	// 京都店は準備中（2027年1月グランドオープン予定）なので、まだ入れない。
	// アイコンは各店の X のアイコン。バナーは各店のサイトの og:image
	{
		id: "hackbar-kobe",
		group: "hackbar",
		area: "兵庫",
		actor: {
			handle: "hackbar_kobe",
			kind: "space",
			name: "HACK.BAR 神戸本店",
			address: "兵庫県神戸市中央区中山手通2丁目10 ほらふきビル4F",
			summary:
				"神戸・三宮のエンジニアバー。2022年5月にオープンしたHACK.BARの1号店。地下鉄 三宮駅から徒歩約5分。18時〜23時、毎日営業。",
			url: "https://kobe.hack.bar/",
			photo: "https://kobe.hack.bar/images/common/ogp-kobe.png",
			xHandle: "HackBarKobe",
			instagram: "hack.bar_kobe",
			icon: "/sources/hackbar-kobe-icon.png",
		},
		role: "space",
	},
	{
		id: "hackbar-shinsaibashi",
		group: "hackbar",
		area: "大阪",
		actor: {
			handle: "hackbar_shinsaibashi",
			kind: "space",
			name: "HACK.BAR 心斎橋店",
			address:
				"大阪府大阪市中央区西心斎橋2丁目9-3 日宝サンフラワービル 3階 301",
			summary:
				"大阪・心斎橋のエンジニアバー。2026年7月にオープンしたHACK.BAR初のフランチャイズ店。大阪メトロ なんば駅から徒歩約5分。19時〜23時、日曜・月曜定休。",
			url: "https://shinsaibashi.hack.bar/",
			photo: "https://shinsaibashi.hack.bar/images/common/ogp-shinsaibashi.png",
			xHandle: "HackBarOsaka",
			icon: "/sources/hackbar-shinsaibashi-icon.jpg",
		},
		role: "space",
	},
	// 川西のハコを束ねる団体。会は持たず、各ハコの会がこのページに並ぶ
	{
		id: "kawanishicomlab",
		actor: {
			handle: "kawanishicomlab",
			kind: "group",
			// バナー: 公式の lit.link（lit.link/kawanishicomlab）に載っている鹿の絵を、横長に切り出した（元が幅 400px なので少し甘い）
			photo: "/sources/kawanishicomlab.jpg",
			name: "かわにしコミュニティラボ",
			summary: "",
			url: "https://lit.link/kawanishicomlab",
			// GitHub の組織（kawanishicomlab）のアイコン。lit.link のアイコンと同じ鹿の絵
			icon: "/sources/kawanishicomlab-icon.jpg",
		},
		role: "host",
	},
	// ケプリ。Instagram（@500biryani）の表示名は「500円ビリヤニのケプリ」で、名前はその屋号だけ。中身はプロフィールから。
	// 住所は、プロフィールに貼ってある Google マップのもの。
	// 系列店はスパイスカレーミルズ（プロフィールの記載）だが、店は川西にあるので、界隈は川西のほうに入れる。
	// 公式サイトも公開の予定表も無いので、会は写さない。
	// アイコンは Instagram のプロフィール画像、バナーは Instagram の投稿（2025-05-31）のビリヤニの写真
	{
		id: "500biryani",
		group: "kawanishicomlab",
		area: "兵庫",
		actor: {
			handle: "500biryani",
			kind: "space",
			name: "ケプリ",
			address: "兵庫県川西市小花1丁目5-7",
			summary:
				"川西能勢口駅 東出口から徒歩1分の、500円ビリヤニのお店。2025年6月オープン。11時30分〜14時30分、月・火定休。系列店はスパイスカレーミルズ。",
			photo: "/sources/500biryani.jpg",
			instagram: "500biryani",
			icon: "/sources/500biryani-icon.jpg",
		},
		role: "space",
	},
	// ロロココ。Instagram（@500ycurry）の表示名は「カレースペース ロロココ」で、名前はその屋号だけ。
	// 中身は Instagram のプロフィールと公式サイト（500curry.space）から。住所は公式サイトのもの。
	// 公開の予定表は無いので、会は写さない。
	// アイコンは Instagram のプロフィール画像、バナーは Instagram の投稿（2026-04-23）のカレーの写真
	{
		id: "500ycurry",
		area: "大阪",
		actor: {
			handle: "500ycurry",
			kind: "space",
			name: "ロロココ",
			address: "大阪府池田市石橋1丁目13-5",
			summary:
				"阪大OBが石橋商店街で営む、500円のカレースペース。改札から徒歩30秒。7種のスパイスカレー。1階はカウンター6席、2階は10席。予約は Instagram の DM で。",
			url: "https://500curry.space/",
			photo: "/sources/500ycurry.jpg",
			xHandle: "500curry",
			instagram: "500ycurry",
			icon: "/sources/500ycurry-icon.jpg",
		},
		role: "space",
	},
	// Torary Nand（トラリーナンド）。Torary project のバー。味園ビル 2 階から、2025 年に本町橋へ移った（岸本さんの note）。
	// 中身は X（@torarynand）と Instagram（@torary_nand）のプロフィールから。住所は X のプロフィールのもの（ビルの名前は、2 階の Twindisc の店舗案内から）。
	// 公式サイトも公開の予定表も無いので、会は写さない。
	// アイコンは X のアイコン、バナーは岸本さんの note の見出しの写真
	{
		id: "torary-nand",
		area: "大阪",
		actor: {
			handle: "torary_nand",
			kind: "space",
			name: "Torary Nand",
			address: "大阪府大阪市中央区本町橋7-13 松井ビル3階",
			summary: "Torary project のアジト的BAR。2階はレコード店の Twindisc。",
			photo: "/sources/torary-nand.webp",
			xHandle: "torarynand",
			instagram: "torary_nand",
			icon: "/sources/torary-nand-icon.jpg",
		},
		role: "space",
	},
	// 鹿児島交流3cafe.Lab。延べ 5,200 人以上が参加した交流会「鹿児島交流3cafe会」が、天文館に開いた店。扉の表記は 3cafe.Lab。
	// 中身は CAMPFIRE のページ（camp-fire.jp/projects/935074）と扉の表記から。住所と行き方は、知人から聞いたもの。
	// 公式サイトも公開の予定表も無い（予約と予定は Instagram）ので、会は写さない。
	// バナーとアイコンは、知人が撮った扉の写真（アイコンは屋号のところを切り出したもの）
	{
		id: "3cafe-lab",
		area: "鹿児島",
		actor: {
			handle: "3cafe_lab",
			kind: "space",
			name: "鹿児島交流3cafe.Lab",
			address: "鹿児島県鹿児島市東千石町8-18 4F",
			summary:
				"家でも職場でもない「第3の居場所」。天文館のコワーキングラウンジとカフェバーで、レンタルや1日オーナー体験もできる。交流会「鹿児島交流3cafe会」の拠点。2026年3月プレオープン。天文館通駅から徒歩4分、鹿児島中央駅から徒歩20分。予約と予定は Instagram から。",
			photo: "/sources/3cafe-lab.jpg",
			instagram: "kagoshima_koryu3cafekai",
			icon: "/sources/3cafe-lab-icon.jpg",
		},
		role: "space",
	},
	// 鹿角ラボ。鹿角タコスが営む、秋田・鹿角のイベントバー。出店にはエデン横浜が関わっている（知人の話）。エデンの店ではないので、界隈には入れない。
	// 中身は X（@kazunolab）のプロフィールと、鹿角タコスの note（2024-05-24「鹿角ラボの遊ばれ方あるいは遊び方」）から。住所は X のプロフィールとポケモンカードの店舗検索のもの。
	// 予定表は TimeTree の公開カレンダー（X のプロフィールにある）。
	// バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "kazuno-lab",
		area: "秋田",
		actor: {
			handle: "kazunolab",
			kind: "space",
			name: "鹿角ラボ",
			address: "秋田県鹿角市花輪字堰向11 2階",
			summary:
				"イベントスペースであり、カフェであり、飲食店。誰でも1日店長ができ、ハコ代はかからない。鹿角タコスが営み、ブルーコーンを使った料理が食べられる。2022年11月オープン。チャージ500円のワンオーダー制、高校生以下はチャージ無料。JR花輪線 鹿角花輪駅から徒歩約5分。",
			photo: "/sources/kazuno-lab.jpg",
			xHandle: "kazunolab",
			instagram: "kazuno_laboratory",
			icon: "/sources/kazuno-lab-icon.jpg",
		},
		role: "space",
		calendar: "https://timetr.ee/p/kazunolab",
	},
	// なんとかBAR。高円寺の、店主が日替わりのバー（素人の乱）。2010 年オープン。
	// 中身は公式ページ（shirouto.org/nantokabar）と、高円寺中通り商店街の店舗ページ（nakadori.jp/shop/nantokabar.html）から。住所は商店街のページのもの。
	// 予定表は公式の月ごとのページ（/nantokabar/schedule/YYYYMM）の表。iCal は無いので、表を読む（nantokabar.ts）。
	// バナーは商店街のページの、店の入口の写真。アイコンは素人の乱のサイト（shirouto.org）の、なんとかBAR のボタンの絵。X は無い
	{
		id: "nantoka-bar",
		area: "東京",
		actor: {
			handle: "nantoka_bar",
			kind: "space",
			name: "なんとかBAR",
			address: "東京都杉並区高円寺北3-4-12",
			summary:
				"高円寺にある、日替わり店主のBAR。その日の店主によって、メニューも値段も雰囲気も客層も変わる。キタコレビルの角を入ってすぐ、高円寺駅から徒歩3分。夜はだいたい19時オープン、不定休。",
			url: "https://www.shirouto.org/nantokabar/",
			photo: "/sources/nantoka-bar.jpg",
			instagram: "nantoka_bar",
			icon: "/sources/nantoka-bar-icon.png",
		},
		role: "space",
		calendar: "https://www.shirouto.org/nantokabar/schedule/",
	},
	// BAR moja2。江古田の、みんなが営業するバー。中身と住所は X（@bar_moja2）のプロフィールから。公式サイトは無い。
	// 予定表は X のプロフィールに貼ってある公開の Google カレンダー。店の「通常営業」と貸切も書いてあるので、それは写さない。
	// バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "bar-moja2",
		area: "東京",
		actor: {
			handle: "bar_moja2",
			kind: "space",
			name: "BAR moja2",
			address: "東京都練馬区栄町21-10 サンライズ江古田 地下1階",
			summary:
				"みんなが営業するバー。新桜台駅から徒歩1分、江古田駅から徒歩5分。1日店長はノルマなし。チャージ500円、ソフトドリンク500円〜、アルコール700円〜。",
			photo: "/sources/bar-moja2.jpg",
			xHandle: "bar_moja2",
			icon: "/sources/bar-moja2-icon.jpg",
		},
		role: "space",
		calendar: gcal("moja.ekoda@gmail.com"),
		skipTitles: ["通常営業", "貸切", "貸し切り"],
	},
	// Queer+s（クイアーズ）。名古屋・栄の、LGBTIQA オールミックスのダイニングバー。中身と住所は公式サイト（queer-s.info）から。
	// 予定表は公式サイトのイベントカレンダー（Event Organiser）の iCal。2015 年からの会が入っている。
	// 1 回きりの会は 2025 年 10 月から先が入っていない（いまの予定は X で知らせている）が、毎月第 3 土曜の虹色交流会は繰り返しで入っている。
	// 定休日（月・火・木）も繰り返しで入っているので、それは写さない。時刻の無い会は、公式の営業時間（19 時〜25 時）に置く
	// バナーは公式サイトのロゴ、アイコンは X のアイコン
	{
		id: "queer-s",
		area: "愛知",
		actor: {
			handle: "queer_s",
			kind: "space",
			name: "Queer+s",
			address: "愛知県名古屋市中区栄4丁目13-18 栄スパークビル5F",
			summary:
				"セクシュアリティに関係なく、どんな方でも気軽に楽しめる、LGBTIQA オールミックスのダイニングバー。地下鉄 栄駅 12番・13番出口から徒歩5分。水・金・土・日の19時〜25時（水タバコは水・土・日）。",
			url: "https://queer-s.info/",
			photo: "/sources/queer-s.jpg",
			xHandle: "Queer_s",
			icon: "/sources/queer-s-icon.jpg",
		},
		role: "space",
		calendar: "https://queer-s.info/feed/eo-events/",
		skipTitles: ["定休日"],
		storeHours: { hours: ["19:00", "25:00"] },
	},
	// イベントバーリコード（LiCoD）。東村山の、1 日店長のバー。中身と住所は X（@LiCoD_record）のプロフィールから。
	// 予定表は X のプロフィールに貼ってある公開の Google カレンダー。2019 年からの会が入っている。
	// 休みと通常営業・貸切の印、併設のカレー屋（スパイスカレーリコード）の毎日の営業は写さない。
	// 会の多くは終日の予定で、始まりの時刻は題（「15時〜政治カフェ＆バー」）に書いてあるので、営業時間には置かない。
	// 公式サイトは無い。バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "licod",
		area: "東京",
		actor: {
			handle: "licod",
			kind: "space",
			name: "イベントバーリコード",
			address: "東京都東村山市本町3-9-40",
			summary:
				"「好きを、遠慮なく言える場所。」東村山の、1日店長のイベントバー。ノルマなし、箱代なしで1日店長ができる。カレー屋を併設。東村山駅東口から徒歩7分。",
			photo: "/sources/licod.jpg",
			xHandle: "LiCoD_record",
			icon: "/sources/licod-icon.jpg",
		},
		role: "space",
		calendar: gcal("0415licod@gmail.com"),
		skipTitles: [
			"おやすみ",
			"休み",
			"休業",
			"通常営業",
			"【営業】",
			"営業時間",
			"フリー営業",
			"貸切",
			"貸し切り",
			"スパイスカレーリコード",
		],
	},
	// Layover（レイオーバー）。新宿の、毎日ちがう人が 1 日店長をするバー。中身と住所は公式サイト（layover-shinjyuku.com）から。
	// 予定表は公式サイトと X（@layovershinjuku）に貼ってある公開の Google カレンダー。店休日と通常営業は写さない。
	// バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "layover",
		area: "東京",
		actor: {
			handle: "layover",
			kind: "space",
			name: "Layover",
			address: "東京都新宿区大久保1-11-1 大森ビル5F",
			summary:
				"日替わりで毎日ちがう人が1日店長をしているBAR。箱代・ノルマなし。東新宿駅 A1出口から徒歩4分、西武新宿駅から徒歩6分、JR新大久保駅から徒歩9分。18時〜23時か24時、不定休。",
			url: "https://layover-shinjyuku.com/",
			photo: "/sources/layover.jpg",
			xHandle: "layovershinjuku",
			instagram: "lay_over_shinjuku",
			icon: "/sources/layover-icon.jpg",
		},
		role: "space",
		calendar: gcal("barkisi2018@gmail.com"),
		skipTitles: ["店休日", "通常営業"],
		storeHours: { hours: ["18:00", "23:00"] },
	},
	// 性格分析barカラクト。板橋・大山のバー。中身は X（@barcharact）のプロフィールから。住所はプロフィールに貼ってある Google マップのもの。
	// 予定表は X のプロフィールに貼ってある公開の Google カレンダー（2025 年 10 月から先は入っていない。予定は X に画像で出している）。
	// 公式サイトは無い。Instagram（@barcharact）は検索で見つけたもの。バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "charact",
		area: "東京",
		actor: {
			handle: "charact",
			kind: "space",
			name: "性格分析barカラクト",
			address: "東京都板橋区大山金井町34-9",
			summary:
				"あなたの性格に合ったお酒や出会いが楽しめるバー。東武東上線 大山駅から徒歩5分。18時〜23時、火・水定休。チャージ1000円（お通し付き）。支払いは現金か PayPay。店内禁煙。",
			photo: "/sources/charact.jpg",
			xHandle: "barcharact",
			instagram: "barcharact",
			icon: "/sources/charact-icon.jpg",
		},
		role: "space",
		calendar: gcal("charact2034@gmail.com"),
		storeHours: { hours: ["18:00", "23:00"], dayHours: ["13:00", "17:30"] },
	},
	// BAR ミズサー。新宿・歌舞伎町のバーとイベントスペース。中身と住所は X（@BarMizucir）のプロフィールから。
	// 公式サイトも公開の予定表も見つからない（予定は X に月の前半・後半ごとに書いている）ので、会は写さない。
	// バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "bar-mizucir",
		area: "東京",
		actor: {
			handle: "bar_mizucir",
			kind: "space",
			name: "BAR ミズサー",
			address: "東京都新宿区歌舞伎町2-22-8 第八金嶋ビル304号室",
			summary:
				"新宿のインディペンデント・カルチャースペース。貸切やトークライブなどのイベント、スタジオ利用までできる。大学のお水飲み比べサークルの大学生たちが2021年1月に創業。原則19時過ぎオープン。チャージ800円、ドリンク500円〜。",
			photo: "/sources/bar-mizucir.jpg",
			xHandle: "BarMizucir",
			icon: "/sources/bar-mizucir-icon.jpg",
		},
		role: "space",
	},
	// The Velvet House（ザ・ベルベット・ハウス）。川西のクィア・フェミニストカフェ。中身は Instagram（@the_velvet_house）のプロフィールと公式の note から。
	// 住所は地元の媒体の開店の記事（kawanishi.love、2023-04-30）から。店のページには「川西能勢口駅から徒歩3分」としか無い。
	// 公開の予定表は見つからないので、会は写さない。店の X は無い（店主の個人の X だけ）。
	// バナーとアイコンは note のヘッダー画像とアイコン
	{
		id: "velvet-house",
		group: "kawanishicomlab",
		area: "兵庫",
		actor: {
			handle: "the_velvet_house",
			kind: "space",
			name: "The Velvet House",
			address: "兵庫県川西市小花1-5-7",
			summary:
				"みんなのためのクィア・フェミニストカフェ。金・土の11時〜16時。阪急川西能勢口駅から徒歩3分。",
			url: "https://note.com/the_velvet_house",
			photo: "/sources/velvet-house.jpg",
			instagram: "the_velvet_house",
			icon: "/sources/velvet-house-icon.jpg",
		},
		role: "space",
	},
	// 川西市まちなか交流拠点マチノマ。川西市中心市街地活性化協議会が営む、駅前の交流スペース。
	// 中身と住所は公式ページ（kawanishi-machi.com/machinoma）から。定休日は Instagram（@machinoma.kawanishi）のプロフィールのもの。
	// 開室時間と設備は、公式ページにあるパンフレット（2025-04）から。
	// 予定表は、公式ページにある TimeTree の公開カレンダー（予約状況）。場所の予約（「予約あり」「貸切:親子学級」）や休みも
	// 書いてあるので、店が参加者を募っている印（「【募集】」「【貸切・募集】」）の付いた予定だけを写す。
	// バナーは公式ページのロゴ、アイコンは Instagram のアイコン
	{
		id: "machinoma",
		group: "kawanishicomlab",
		area: "兵庫",
		actor: {
			handle: "machinoma",
			kind: "space",
			name: "マチノマ",
			address: "兵庫県川西市栄町20-1 ベルフローラ・かわにし1階",
			summary:
				"川西市まちなか交流拠点。まちのにぎわいづくりをめざして、みんなで育てていく施設。交流スペースは、セミナー・会議・イベント・ワークショップ・交流会に使え、予約が無いときは誰でも自由に使える（自習やワークスペースにも）。定員20名、3時間以内、申込みは利用日の7日前まで。参加費を取るなら資料・材料費程度まで。机・椅子・プロジェクター・ホワイトボード・ワイヤレスマイク、Wi-Fi、キッズスペースがある。商品を木箱1つぶん展示・販売できる「まちなか木箱ショップ」（月2000円）も。10時〜16時、水曜と年末年始は休み。阪急川西能勢口駅と川西バスターミナルからすぐ。",
			url: "https://www.kawanishi-machi.com/machinoma/",
			links: [
				{
					label: "Facebook",
					url: "https://www.facebook.com/machinoma.kawanishi",
				},
			],
			photo: "/sources/machinoma.jpg",
			xHandle: "machinoma_kawa",
			instagram: "machinoma.kawanishi",
			icon: "/sources/machinoma-icon.jpg",
			// 公式ページにあるパンフレット（2025-04）の見取り図から、升目で起こした。寸法の資料は無く、区画の広さと家具の位置は絵からの読み取り。
			// 上の棚は絵では 1 本で、左を情報コーナー、右を木箱ショップと見立てた。扉の絵のある下の色の違う床を入口と見立てた（絵に「入口」の字は無い）。
			// 席は絵の椅子の数のまま（交流スペース 17、事務と受付に 1 つずつ）
			floorPlan: `J■ J J J J■ A I■ I■ M■ M■ A C C C
J■ J J J J■ A○ A A A A A C C C
J■ J J J J■ A○ A A○ A○ A A A○ A○ A
J■ J J J J■ A○ A A□ A□ A□ A A□ A□ A□
J■ J J J J■ A A A○ A○ A A A○ A○ A
J■ J J J□ J A A A A A A A○ A○ A
J■ J J J○ U U■ A A□ A□ A A A□ A□ A□
J■ J J J U○ U■ A A A A A A A○ A○
J J J J U U E E E E E A○ A□ A○
K K K K U U E E E E E A A A
. S S W W W . . . . . T T T
. S S W W W . . . . . T T T
J = 事務スペース
A = 交流スペース
I = 情報コーナー
M = まちなか木箱ショップ
C = キッズスペース
U = 受付
K = キッチン
E = 入口
S = 倉庫
W = 女性専用W.C
T = W.C`,
		},
		role: "space",
		calendar: "https://timetreeapp.com/public_calendars/machinoma_kawanishi",
		onlyTitles: ["募集"],
	},
	// 羊の結論。梅田・堂山町の、ラムステーキ食べ放題の店（梅田羊肉串を継いだ）。
	// 中身は Instagram（@hitujinoketuron）のプロフィールと、全日本一人呑み協会の掲載ページから。住所は X（@hitujinoketuron）のプロフィールのもの。
	// 公式サイトも公開の予定表も見つからないので、会は写さない。ハコの一覧には出さない（運営の判断）。
	// アイコンは X のアイコン（店の前の看板）。バナーは Instagram の動画（2026-11-23「ラムステーキバル 羊の結論 システムについて」）の表紙から、ラムステーキの皿を切り出したもの
	{
		id: "hitujinoketuron",
		area: "大阪",
		actor: {
			handle: "hitujinoketuron",
			visibility: "home",
			kind: "space",
			name: "羊の結論",
			address: "大阪府大阪市北区堂山町6-14",
			summary:
				"梅田の、ラムステーキ食べ放題の店。1時間3000円でマトン汁と飲み放題が付き、以降は10分200円。支払いは電子決済のみ。18時頃〜終電頃、日曜定休。各線の梅田駅から徒歩5〜10分、阪急東通りの近く。",
			photo: "/sources/hitujinoketuron.jpg",
			xHandle: "hitujinoketuron",
			instagram: "hitujinoketuron",
			icon: "/sources/hitujinoketuron-icon.jpg",
		},
		role: "space",
	},
	// おともだちポーカー。天神橋の、初心者向けのポーカーの店。中身と住所は Instagram（@otomodachipoker）のプロフィールと、
	// そこに貼ってある公式の予約サイト（otomodachi-poker.web.app）の料金のページから。営業時間は予約サイトの中で日ごとに出るだけなので書かない。
	// 公開の予定表は無いので、会は写さない。店の X は確かめられていない。ハコの一覧には出さない（運営の判断）。
	// アイコンは Instagram のアイコン。店の人の写っていない店の写真が見つからないので、バナーは、アイコンをその地の色でバナーの形に広げたもの
	{
		id: "otomodachipoker",
		area: "大阪",
		actor: {
			handle: "otomodachipoker",
			visibility: "home",
			kind: "space",
			name: "おともだちポーカー",
			address: "大阪府大阪市北区天神橋1-19-16 木田鹿第一ビル2階",
			summary:
				"初心者やポーカーフェイスのできない人向けの、わいわいポーカー屋さん。ルールの説明は予約なしでいつでも受けられる。入場料は1日1000円（ドリンク1本付き）で、18歳未満は無料。支払いはキャッシュレスのみ。席の予約と空席の確認は公式サイトから。",
			url: "https://otomodachi-poker.web.app/",
			photo: "/sources/otomodachipoker.jpg",
			instagram: "otomodachipoker",
			icon: "/sources/otomodachipoker-icon.jpg",
		},
		role: "space",
	},
	// げいじゅつ と、ごはん スペースAKEBI.。大阪・本庄西の、食堂と喫茶と店内ギャラリー。中身と住所は Instagram（@akebi.gohan）のプロフィールから。
	// 公式サイトも公開の予定表も見つからない（月の予定は Instagram に画像で出している）ので、会は写さない。店の X は見つかっていない。
	// アイコンは Instagram のアイコン。店の写真が見つからないので、バナーは、アイコンをその地の色でバナーの形に広げたもの
	{
		id: "akebi",
		area: "大阪",
		actor: {
			handle: "akebi_gohan",
			kind: "space",
			name: "げいじゅつ と、ごはん スペースAKEBI.",
			address: "大阪府大阪市北区本庄西2-12-1",
			summary:
				"合言葉は「季節を食べる！」。気軽な食堂・喫茶店で、店内のギャラリーでは展覧会も開く。場所を使ってみたい人を、ゆるく募集している。月・木・金・土の12時〜18時と、月曜の19時〜23時。",
			links: [
				{
					label: "Facebook",
					url: "https://www.facebook.com/akebi.gohan/",
				},
			],
			photo: "/sources/akebi.jpg",
			instagram: "akebi.gohan",
			icon: "/sources/akebi-icon.jpg",
		},
		role: "space",
	},
	// HOSULI +CAFE（前の名前は HOSULI BAKERY+CAFE）。大阪・都島のカフェとバー。店でライブも開く。中身は Instagram（@hosuli.bc）のプロフィールから。
	// 住所は、店が Instagram に出したライブの告知（2026-09-10「HOSULI LIVE '26」）のもの。
	// 公式サイト（hosuli.com）は無くなっている。公開の予定表も見つからないので、会は写さない。店の X は見つかっていない。
	// アイコンは Instagram のアイコン。バナーは Instagram の店内の写真（2026-12-01）から切り出したもの
	{
		id: "hosuli",
		group: "miyakojimawonderland",
		area: "大阪",
		actor: {
			handle: "hosuli_bc",
			kind: "space",
			name: "HOSULI +CAFE",
			address: "大阪府大阪市都島区友渕町1-7-27",
			summary:
				"大阪・都島のカフェとバー。スペシャルティコーヒーとお酒が飲める。店でライブも開く。",
			photo: "/sources/hosuli.jpg",
			instagram: "hosuli.bc",
			icon: "/sources/hosuli-icon.jpg",
		},
		role: "space",
	},
	// シェアハウス他力亭。中野区のシェアハウス。中身は X（@tarikitei）のプロフィールと、公式の note のプロフィールから。
	// 人の住むシェアハウスで、X にも note にも番地は無い（「中野区、最寄り駅徒歩3分」とだけ）ので、住所は出さず、ハコの一覧にも出さない。
	// 公開の予定表は無い（会の知らせは note と X に書いている）ので、会は写さない。
	// バナーとアイコンは X のヘッダー画像とアイコン
	{
		id: "tarikitei",
		area: "東京",
		actor: {
			handle: "tarikitei",
			visibility: "home",
			kind: "space",
			name: "シェアハウス他力亭",
			address: "非公開",
			summary:
				"シェアするものがない者たちのシェアハウス。中野区、最寄り駅から徒歩3分。運営メンバーと、出入りする半住民たちがいる。住みたい人と半住民の問い合わせは、X の DM かリプライで。",
			url: "https://note.com/tarikitei",
			photo: "/sources/tarikitei.jpg",
			xHandle: "tarikitei",
			icon: "/sources/tarikitei-icon.jpg",
		},
		role: "space",
	},
	// Blooming Camp。さくらインターネットが開いている、大阪・うめきた（グラングリーン大阪）の共創の拠点。中身と住所は公式サイトから。
	// 予定は、公式のイベント一覧のページから読む（bloomingcamp.ts）。月ごとの「〜月のイベントまとめ」は会の一覧の知らせなので写さない。
	// アイコンは X のアイコン。バナーは公式サイトの拠点の見取り図の絵
	{
		id: "bloomingcamp",
		area: "大阪",
		actor: {
			handle: "bloomingcamp_umd",
			kind: "space",
			name: "Blooming Camp",
			address: "大阪府大阪市北区大深町6-38 グラングリーン大阪 北館 JAM BASE 3F",
			summary:
				"さくらインターネットが開いている、「やりたいこと」を「できる」に変える共創の拠点。カフェ（Blooming Kitchen）のあるオープンコミュニケーションエリアは誰でも使える。勉強会や交流会を年に200回以上開く。平日10時〜20時（カフェは土日も）。JR 大阪駅から徒歩約7分。",
			url: "https://bloomingcamp.sakura.ad.jp/",
			links: [
				{
					label: "Facebook",
					url: "https://www.facebook.com/people/Blooming-Camp大阪梅田/61562108983972/",
				},
			],
			photo: "/sources/bloomingcamp.jpg",
			xHandle: "BloomingCampUmd",
			instagram: "bloomingcamp_umd",
			icon: "/sources/bloomingcamp-icon.jpg",
			// 公式サイトの拠点の見取り図の絵（斜め上から見た等角投影。バナーと同じ絵）から、床の平面に戻して実寸で起こした。
			// 寸法の資料は無い。絵の中の人の背丈（1.7m）を物差しにした目分量で、数十 cm〜1m の狂いはある。区画の角は、壁の向きに揃えて丸めた。
			// 区画の名前は公式の 3 つ（イベントスクエア・コネクトエリア・オープンコミュニケーションエリア）。「テラス」「ステップ」「バックヤード」は絵からの見立てで付けた名前。
			// 机と椅子の数と位置は絵からの読み取りで、イベントスクエアは 6 列 × 6 の机に 2 脚ずつ並べた見立て。扉の位置は読み取れないので書いていない
			floorPlan: `実寸 5500 5048
外形 0,0 1400,0 3214,1323 3512,1080 5500,1080 5500,3950 5003,4391 3356,5048 3281,3983 2605,3317 1791,2447 0,1785
区画 イベントスクエア 0,0 1400,0 1400,1785 0,1785
区画 テラス 1400,150 3214,1323 2566,1589 2411,1766 2131,2109 1791,2447 1400,1785
区画 コネクトエリア 1791,2447 2131,2109 2411,1766 2566,1589 3214,1323 3562,1588 3474,2180 2605,3317
区画 オープンコミュニケーションエリア 3562,1588 4414,1680 5500,1680 5500,3950 5003,4391 4957,3950 4629,3695 4139,4034 3731,4067 3514,3009 3474,2180
区画 ステップ 3731,4067 4139,4034 4629,3695 4957,3950 5003,4391 3356,5048 3281,3983
区画 バックヤード 3512,1080 5500,1080 5500,1680 4414,1680 3562,1588
台 0,1285 150,635 高さ20
台 946,1515 996,1465 高さ300
台 941,294 991,244 高さ300
机 305,1530 355,1380
机 305,1315 355,1165
机 305,1100 355,950
机 305,885 355,735
机 305,670 355,520
机 305,455 355,305
机 465,1530 515,1380
机 465,1315 515,1165
机 465,1100 515,950
机 465,885 515,735
机 465,670 515,520
机 465,455 515,305
机 625,1530 675,1380
机 625,1315 675,1165
机 625,1100 675,950
机 625,885 675,735
机 625,670 675,520
机 625,455 675,305
机 785,1530 835,1380
机 785,1315 835,1165
机 785,1100 835,950
机 785,885 835,735
机 785,670 835,520
机 785,455 835,305
机 945,1530 995,1380
机 945,1315 995,1165
机 945,1100 995,950
机 945,885 995,735
机 945,670 995,520
机 945,455 995,305
机 1105,1530 1155,1380
机 1105,1315 1155,1165
机 1105,1100 1155,950
机 1105,885 1155,735
机 1105,670 1155,520
机 1105,455 1155,305
椅子 385,1493 385,1417 385,1278 385,1202 385,1063 385,987 385,848 385,772 385,633 385,557 385,418 385,342 545,1493 545,1417 545,1278 545,1202 545,1063 545,987 545,848 545,772 545,633 545,557 545,418 545,342 705,1493 705,1417 705,1278 705,1202 705,1063 705,987 705,848 705,772 705,633 705,557 705,418 705,342 865,1493 865,1417 865,1278 865,1202 865,1063 865,987 865,848 865,772 865,633 865,557 865,418 865,342 1025,1493 1025,1417 1025,1278 1025,1202 1025,1063 1025,987 1025,848 1025,772 1025,633 1025,557 1025,418 1025,342 1185,1493 1185,1417 1185,1278 1185,1202 1185,1063 1185,987 1185,848 1185,772 1185,633 1185,557 1185,418 1185,342 高さ45
台 2410,2012 3077,1616 3136,1746 2473,2150 高さ100
机 1872,2442 1992,2322
机 2261,2355 2381,2235
机 2624,2250 2744,2130
机 2951,2009 3071,1889
机 3258,2126 3378,2006
机 2174,2758 2294,2638
机 2614,2648 2734,2528
机 2858,2400 2978,2280
机 2480,2967 2600,2847
椅子 1932,2287 1837,2382 高さ45
椅子 1932,2477 2027,2382 2321,2390 2321,2200 2226,2295 2416,2295 2684,2285 2684,2095 2589,2190 2779,2190 3011,2044 3011,1854 2916,1949 3106,1949 3318,2161 3318,1971 3223,2066 3413,2066 2234,2793 2234,2603 2139,2698 2329,2698 2674,2683 2674,2493 2579,2588 2769,2588 2918,2435 2918,2245 2823,2340 3013,2340 2540,3002 2540,2812 2445,2907 2635,2907 高さ45
台 3625,1459 3907,1542 3907,1638 3633,1551 高さ100
台 4353,3246 4348,2555 4540,2390 4719,2539 4823,3301 4609,3515 高さ100
台 3606,2586 3835,2867 3865,3200 3721,3420 3666,3349 3782,3141 3770,2896 3589,2670 高さ45
机 3742,2677 3812,2607
机 3873,2868 3943,2798
机 3896,3089 3966,3019
机 3831,3311 3901,3241
机 3832,2462 3902,2392
机 4148,2472 4218,2402
机 4127,2694 4197,2624
机 3989,1832 4059,1762
机 3759,1840 3829,1770
机 4180,3248 4250,3178
机 4222,3460 4292,3390
机 3946,3683 4016,3613
机 4238,3665 4308,3595
椅子 3842,2642 3973,2833 3996,3054 3931,3276 3867,2492 3867,2362 4183,2502 4183,2372 4162,2724 4162,2594 4024,1862 4024,1732 3794,1870 3794,1740 4215,3278 4215,3148 4257,3490 4257,3360 3981,3713 3981,3583 4273,3695 4273,3565 高さ45
台 4865,2395 5050,2118 5276,3634 5027,3748 高さ90
台 4113,4123 4614,3759 4707,3890 4167,4291 高さ135
台 4149,4300 4687,3919 4780,4050 4203,4468 高さ90
台 4185,4476 4760,4078 4853,4209 4240,4644 高さ45`,
		},
		role: "space",
		calendar: "https://bloomingcamp.sakura.ad.jp/events/",
		skipTitles: ["イベントまとめ"],
	},
	// 渋家（シブハウス。X は @shibuhouse）。2008 年に始まった、家を作品にするシェアハウスで、渋谷のまわりを 6 軒移ってきた。
	// 2021-07 に体制を解体して家は無く、2023-01 に家を持たないまま再開している（元メンバーの note）。代表にできる家が無いので、ハコではなく団体として立てる。
	// 紹介は公式の説明（doukei.com/SHIBUHOUSE）から。公式サイト（shibuhouse.com）は別の会社のものになっているので、付けない。
	// アイコンは X のアイコン。公開の予定表は無いので、会は写さない
	{
		id: "shibuhouse",
		actor: {
			handle: "shibuhouse",
			kind: "group",
			// バナー: 公式の X（@shibuhouse）のヘッダー
			photo: "/sources/shibuhouse.jpg",
			name: "渋家",
			summary:
				"渋家（シブハウス）。2008年にランドアートとして設立された現代美術作品。作品をつくるうえでのコミュニティや場でもあり、池尻大橋・駒場東大前・恵比寿・南平台・本町・北新宿と家を移ってきた。",
			xHandle: "shibuhouse",
			icon: "/sources/shibuhouse-icon.jpg",
		},
		role: "host",
	},
];

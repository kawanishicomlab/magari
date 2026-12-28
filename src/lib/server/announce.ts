// 写した会の告知のポストは、誰でも知らせられる（/e/{id}/announce。ログインは要らず、誰が知らせたかは残さない）。
// 知らされたポストは、閲覧注意のものを除いて、そのまま告知にする（善意を信じる。見てから載せると、見る人の手が回らない）。
// 「その会の告知らしい」と機械が確かめられなかったものは、誰でも外せて、確かめられたポストで置き換えられる（載せるのと同じ軽さで戻せる）
import { parsePost } from "../post-embed.ts";
import { fold, hostHandles, xProfile } from "./import/normalize.ts";
import type { PostRead } from "./post-flyer.ts";

export type AnnounceTarget = {
	title: string;
	description: string | null;
	// 予定表から拾った告知の URL（主催の X のプロフィールのことが多い）
	url: string | null;
	startsAt: Date;
	// 会のハコの公式アカウント
	spaceX: string | null;
	spaceMisskey: string | null;
};

const JST_OFFSET_MS = 9 * 3_600_000;
// 題の括弧の中（主催の名前や「昼」）
const BRACKETED = /[([【][^)\]】]*[)\]】]/g;

// ポストの文に、会の日付（JST）か題が出てくるか
function about(target: AnnounceTarget, text: string): boolean {
	const plain = text.normalize("NFKC");
	const jst = new Date(target.startsAt.getTime() + JST_OFFSET_MS);
	const m = jst.getUTCMonth() + 1;
	const d = jst.getUTCDate();
	const dated = new RegExp(
		`(?<!\\d)${m}\\s*[/.月]\\s*${d}(?!\\d)|(?<![\\d/.月])${d}日`,
	).test(plain);
	// 題のうち、括弧の中を除いた部分
	const name = fold(target.title.normalize("NFKC").replace(BRACKETED, ""));
	return dated || (name.length >= 4 && fold(plain).includes(name));
}

// 会の主催の X の ID（小文字）。予定表の告知のアカウントと、題・説明に書かれた ID
const hostsOf = (target: {
	title: string;
	description?: string | null;
	url?: string | null;
}): string[] =>
	[
		...hostHandles(`${target.title}\n${target.description ?? ""}`),
		xProfile(target.url ?? null)
			?.slice("https://x.com/".length)
			.toLowerCase(),
	].filter((h) => h !== undefined);

// X でログインしている人が、その会の主催本人か（X のログインで本人と確かめてある）
export const isHostX = (target: AnnounceTarget, x: string | null): boolean =>
	!!x && hostsOf(target).includes(x.toLowerCase());

// 載せないと本人が決めた主催（/takedown。xs は小文字の X の ID）の会か
export const optedOut = (
	target: Parameters<typeof hostsOf>[0],
	xs: ReadonlySet<string>,
): boolean => hostsOf(target).some((h) => xs.has(h));

// byHost: 知らせたのが、ログイン中の主催本人。本人が決めた告知なので、ポストの中身は確かめない
export function judgeAnnounce(
	target: AnnounceTarget,
	post: PostRead,
	byHost = false,
): "accept" | "unverified" | "reject" {
	if (post.sensitive) return "reject";
	if (byHost) return "accept";
	const author = post.author?.toLowerCase();
	const known = [
		...hostsOf(target),
		target.spaceX?.toLowerCase(),
		target.spaceMisskey?.toLowerCase(),
	];
	if (!author || !known.includes(author)) return "unverified";
	return about(target, `${post.text}\n${post.quoted?.text ?? ""}`)
		? "accept"
		: "unverified";
}

// 告知のポストを、人が X で探すための検索。知らせる人が自分の X で開く（機械が探すほうは、下の xSearchQuery）。
// 絞り込みの強い順に 3 つ。どれも新しい順（告知は開催の近くに出るので、上から見れば早い）
// byDate: 主催とハコのポストと、ハコに宛てたポスト（予定表に名前の無い主催は、店を @ で呼んでいることが多い）のうち、会の日付を書いたもの
// byTitle: 題を書いたポスト。誰のものでも（人が見つけた告知の 6 割は、予定表からは分からないアカウントが出していた）
// byMedia: 主催とハコの、画像や動画の付いたポスト。日付を「明日」「今週土曜」と書いた告知は、上の 2 つに出ない
// 開催のこの日数前から当日まで（写した会の告知の 9 割は、60 日前より後に出ていた）
const SEARCH_BACK_DAYS = 90;
export function xSearchLinks(target: AnnounceTarget): {
	byDate: string | null;
	byTitle: string;
	byMedia: string | null;
} {
	const jst = target.startsAt.getTime() + JST_OFFSET_MS;
	const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
	// until はその日を含まない
	const span = `since:${day(jst - SEARCH_BACK_DAYS * 86_400_000)} until:${day(jst + 86_400_000)}`;
	const link = (q: string) =>
		`https://x.com/search?${new URLSearchParams({ q: `${q} ${span}`, f: "live" })}`;
	const m = new Date(jst).getUTCMonth() + 1;
	const d = new Date(jst).getUTCDate();
	const hosts = [...new Set(hostsOf(target))];
	const accounts =
		target.spaceX && !hosts.includes(target.spaceX.toLowerCase())
			? [...hosts, target.spaceX]
			: hosts;
	const from = accounts.map((a) => `from:${a}`);
	const title = target.title.normalize("NFKC");
	const name = title.replace(BRACKETED, "").trim();
	const head = name.split(/\s+/)[0];
	return {
		byDate: accounts.length
			? link(
					`(${[...from, ...(target.spaceX ? [`@${target.spaceX}`] : [])].join(" OR ")}) ("${m}/${d}" OR "${m}月${d}日" OR "${d}日")`,
				)
			: null,
		byTitle: link(head.length >= 4 ? head : name || title),
		byMedia: accounts.length
			? link(`(${from.join(" OR ")}) filter:media`)
			: null,
	};
}

// 告知のポストを、X の公式の API で探すための式（src/lib/server/announce-search.ts）。
// 主催とハコのポストのうち、会の日付か題を書いたもの。料金は返ってきたポストの数で決まるので、judgeAnnounce が通す形にだけ絞る
const SEARCH_ACCOUNTS = 6;
export function xSearchQuery(target: AnnounceTarget): string | null {
	const hosts = [...new Set(hostsOf(target))];
	const accounts = (
		target.spaceX && !hosts.includes(target.spaceX.toLowerCase())
			? [...hosts, target.spaceX]
			: hosts
	).slice(0, SEARCH_ACCOUNTS);
	if (!accounts.length) return null;
	const jst = new Date(target.startsAt.getTime() + JST_OFFSET_MS);
	const m = jst.getUTCMonth() + 1;
	const d = jst.getUTCDate();
	const name = target.title
		.normalize("NFKC")
		.replace(BRACKETED, "")
		.replaceAll('"', "")
		.trim();
	const words = [`"${m}/${d}"`, `"${m}月${d}日"`, `"${d}日"`];
	if (fold(name).length >= 4) words.push(`"${name}"`);
	return `(${accounts.map((a) => `from:${a}`).join(" OR ")}) -is:retweet (${words.join(" OR ")})`;
}

// 見つかったポストから、告知にするものを選ぶ。機械が確かめられたものだけ（確かめられないポストを、機械では載せない）。
// 主催のポストをハコのポストより先に、画像の付いたものを先に。あとは返ってきた順（新しい順）
export function pickAnnounce<P extends PostRead & { id: string }>(
	target: AnnounceTarget,
	posts: P[],
): (P & { url: string }) | null {
	const hosts = hostsOf(target);
	const rank = (p: P) =>
		(hosts.includes(p.author?.toLowerCase() ?? "") ? 0 : 2) +
		(p.images.length ? 0 : 1);
	const [best] = posts
		.filter((p) => judgeAnnounce(target, p) === "accept")
		.sort((a, b) => rank(a) - rank(b));
	return best
		? { ...best, url: `https://x.com/${best.author}/status/${best.id}` }
		: null;
}

// 確かめられなかった告知が、1 つの会でこの回数外されたら、知らせを受け付けなくなる（貼り替え合いを止めて、運営に知らせる）
export const MAX_REMOVALS = 3;

// 会が知らせを受け付けるか。
// open: 告知がまだポストでない（誰でも載せられる）。主催本人は、載っている告知も替えられる
// unverified: 確かめられていないポストが載っている（誰でも外せて、確かめられたポストで置き換えられる）
// closed: もうポストが載っているか、ハコの管理者や運営者が差し替えたか、外され過ぎた
export function announceState(
	ev: {
		url: string | null;
		urlOverride: string | null;
		urlUnverified: boolean;
		urlRemovals: number;
	},
	byHost: boolean,
): "open" | "unverified" | "closed" {
	if (byHost) return "open";
	if (ev.urlRemovals >= MAX_REMOVALS) return "closed";
	if (ev.urlOverride) return ev.urlUnverified ? "unverified" : "closed";
	return parsePost(ev.url) ? "closed" : "open";
}

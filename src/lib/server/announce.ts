// 写した会の告知のポストは、誰でも知らせられる（/e/{id}/announce。ログインは要らず、誰が知らせたかは残さない）。
// 知らされたポストは、閲覧注意のものを除いて、そのまま告知にする（善意を信じる。見てから載せると、見る人の手が回らない）。
// 「その会の告知らしい」と機械が確かめられなかったものは、誰でも外せて、確かめられたポストで置き換えられる（載せるのと同じ軽さで戻せる）
import { formatDay, formatTime } from "../date.ts";
import { parsePost } from "../post-embed.ts";
import { fold, hostHandles, xProfile } from "./import/normalize.ts";
import type { ClefInput, ClefOutput } from "./match.ts";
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

// ポストの文に、会の日付（JST）や題が出てくるか。full は月まで書いた日付、day は「26日」だけ
function mentions(target: AnnounceTarget, text: string) {
	const plain = text.normalize("NFKC");
	const jst = new Date(target.startsAt.getTime() + JST_OFFSET_MS);
	const m = jst.getUTCMonth() + 1;
	const d = jst.getUTCDate();
	// 題のうち、括弧の中を除いた部分
	const name = fold(target.title.normalize("NFKC").replace(BRACKETED, ""));
	return {
		full: new RegExp(`(?<!\\d)${m}\\s*[/.月]\\s*${d}(?!\\d)`).test(plain),
		day: new RegExp(`(?<![\\d/.月])${d}日`).test(plain),
		name: name.length >= 4 && fold(plain).includes(name),
	};
}
const about = (target: AnnounceTarget, text: string): boolean =>
	Object.values(mentions(target, text)).some(Boolean);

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

const byHostOrSpace = (target: AnnounceTarget, post: PostRead): boolean => {
	const author = post.author?.toLowerCase();
	return (
		!!author &&
		[
			...hostsOf(target),
			target.spaceX?.toLowerCase(),
			target.spaceMisskey?.toLowerCase(),
		].includes(author)
	);
};

// byHost: 知らせたのが、ログイン中の主催本人。本人が決めた告知なので、ポストの中身は確かめない
export function judgeAnnounce(
	target: AnnounceTarget,
	post: PostRead,
	byHost = false,
): "accept" | "unverified" | "reject" {
	if (post.sensitive) return "reject";
	if (byHost) return "accept";
	if (!byHostOrSpace(target, post)) return "unverified";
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

// ポストから、会を当てる（運営の画面 /admin/announce。ポストを貼るだけで、どの会の告知かを探す）。
// sure は、主催かお店のポストで、その会の日付か題が書かれた会。same は、同じ主催かお店の、ほかの会
export function matchAnnounce<T extends AnnounceTarget>(
	targets: T[],
	post: PostRead,
): { sure: T[]; same: T[] } {
	const sure: T[] = [];
	const same: T[] = [];
	for (const t of targets) {
		const verdict = judgeAnnounce(t, post, false);
		if (verdict === "accept") sure.push(t);
		else if (verdict === "unverified" && byHostOrSpace(t, post)) same.push(t);
	}
	return { sure, same };
}

// 告知のポストを、X の公式の API で探すための式（src/lib/server/announce-search.ts）。
// 主催とハコのポストのうち、会の日付か題を書いたもの。料金は返ってきたポストの数で決まるので、告知らしい形にだけ絞る。
// リポストと返信は除く（「26日行きます」という返信は告知ではない）。
// 今日と明日の会は、「本日」「明日」と書いたポストも探す（当日の告知は、日付を書かないことが多い）。
// 同じ日の会は 1 つの式にまとめる（店の「今週の予定」のようなポストに、会の数だけ払わない）。まとめるのは、前に探した時刻（since）も同じ会だけ。
// archiveQuery は、全期間を探すときの式。「26日」「本日」は入れない（どの月の 26 日にも、どの日の「本日」にも当たる）
const SEARCH_ACCOUNTS = 6;
const BARE_DAY_MS = 10 * 86_400_000;
const QUERY_MAX = 512;
const jstDay = (at: Date) =>
	new Date(at.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
export function packSearches<T extends AnnounceTarget & { since: Date }>(
	targets: T[],
	now: Date,
): { query: string; archiveQuery: string; since: Date; targets: T[] }[] {
	const today = jstDay(now);
	const tomorrow = jstDay(new Date(now.getTime() + 86_400_000));
	const parts = (t: T) => {
		const hosts = [...new Set(hostsOf(t))];
		const jst = new Date(t.startsAt.getTime() + JST_OFFSET_MS);
		const m = jst.getUTCMonth() + 1;
		const d = jst.getUTCDate();
		const day = jstDay(t.startsAt);
		const [head] = t.title
			.normalize("NFKC")
			.replace(BRACKETED, "")
			.replaceAll('"', "")
			.trim()
			.split(/\s+/);
		return {
			day,
			accounts: (t.spaceX && !hosts.includes(t.spaceX.toLowerCase())
				? [...hosts, t.spaceX]
				: hosts
			).slice(0, SEARCH_ACCOUNTS),
			dates: [`"${m}/${d}"`, `"${m}月${d}日"`, `"${m}.${d}"`],
			name: fold(head).length >= 4 ? `"${head}"` : null,
			loose: [
				// 「26日」とだけ書くのは、開催が近いときだけ。先の会で探すと、どの月の 26 日にも当たる
				...(t.startsAt.getTime() - now.getTime() < BARE_DAY_MS
					? [`"${d}日"`]
					: []),
				...(day === today ? ['"本日"', '"今日"', '"今夜"'] : []),
				...(day === tomorrow ? ['"明日"'] : []),
			],
		};
	};
	const write = (accounts: Set<string>, words: string[]) =>
		`(${[...accounts].map((a) => `from:${a}`).join(" OR ")}) -is:retweet -is:reply (${words.join(" OR ")})`;
	type Batch = {
		accounts: Set<string>;
		words: Set<string>;
		loose: string[];
		since: Date;
		targets: T[];
	};
	const full = (b: Pick<Batch, "accounts" | "words" | "loose">) =>
		write(b.accounts, [...b.words, ...b.loose]);
	const open = new Map<string, Batch>();
	const out: Batch[] = [];
	for (const t of [...targets].sort(
		(a, b) =>
			a.startsAt.getTime() - b.startsAt.getTime() ||
			a.since.getTime() - b.since.getTime(),
	)) {
		const p = parts(t);
		if (!p.accounts.length) continue;
		const key = `${p.day} ${t.since.getTime()}`;
		const batch = open.get(key);
		const names = p.name ? [p.name] : [];
		if (batch) {
			const known = [...batch.accounts].map((a) => a.toLowerCase());
			const grown = {
				accounts: new Set([
					...batch.accounts,
					...p.accounts.filter((a) => !known.includes(a.toLowerCase())),
				]),
				words: new Set([...batch.words, ...names]),
				loose: batch.loose,
			};
			if (full(grown).length <= QUERY_MAX) {
				Object.assign(batch, grown);
				batch.targets.push(t);
				continue;
			}
		}
		const fresh = {
			accounts: new Set(p.accounts),
			words: new Set([...p.dates, ...names]),
			loose: p.loose,
			since: t.since,
			targets: [t],
		};
		open.set(key, fresh);
		out.push(fresh);
	}
	return out.map((b) => ({
		query: full(b),
		archiveQuery: write(b.accounts, [...b.words]),
		since: b.since,
		targets: b.targets,
	}));
}

// 検索で見つけたポスト（x-api.ts の search）
type Found = PostRead & { id: string; postedAt: Date | null };

// 見つかったポストのうち、告知になりうるもの: 主催かハコのポストで、閲覧注意でないもの。
// 誰のポストなら載せてよいかは、機械に読ませて決めない（人が知らせたときと同じ線）。その会の告知かどうかは、このあと Clef が読む
export const JUDGE_POSTS = 8;
const authors = (target: AnnounceTarget) => {
	const space = target.spaceX?.toLowerCase();
	const hosts = [...new Set(hostsOf(target))].filter((h) => h !== space);
	return { space, hosts };
};
export function announceCandidates<P extends Found>(
	target: AnnounceTarget,
	posts: P[],
	// 前に載せて、人に外されたポストの URL
	rejected: string[] = [],
): P[] {
	const { space, hosts } = authors(target);
	return posts
		.filter((p) => {
			const author = p.author?.toLowerCase();
			return (
				!rejected.some((url) => url.endsWith(`/status/${p.id}`)) &&
				!p.sensitive &&
				!!author &&
				(hosts.includes(author) || author === space)
			);
		})
		.slice(0, JUDGE_POSTS);
}

// 候補のポストが、その会の告知かを Clef に問う（Workers AI の決定モデル。match.ts と同じ使い方）。答えは 1 件ずつの確率。
// 文字合わせ（日付か題が本文にあるか）では、「本日やります」を拾えず、同じ日の別の会や別の店の告知、先月の回のお礼を通してしまう。
// 短い問いでも読めるが、告知とそうでないものの確率の開きが小さくなるので、決まりは問いに書く（2026-12-28 に手元で比べた）
const POST_CHARS = 400;
const eventState = (target: AnnounceTarget & { spaceName: string | null }) =>
	Object.fromEntries(
		Object.entries({
			title: target.title,
			when: `${formatDay(target.startsAt)} ${formatTime(target.startsAt)}`,
			where: target.spaceName,
			by: authors(target)
				.hosts.map((h) => `@${h}`)
				.join("、"),
		}).filter(([, v]) => v),
	);
export function judgeRequest(
	target: AnnounceTarget & { spaceName: string | null },
	posts: Found[],
	now: Date,
): ClefInput {
	const { hosts } = authors(target);
	const key = (i: number) => `p${i}`;
	return {
		model: "clef",
		state: {
			today: formatDay(now),
			event: eventState(target),
			posts: posts.map((p, i) => ({
				key: key(i),
				by: `@${p.author}（${hosts.includes(p.author?.toLowerCase() ?? "") ? "主催" : "会場"}）`,
				...(p.postedAt ? { posted: formatDay(p.postedAt) } : {}),
				text: p.text.replace(/\s+/g, " ").slice(0, POST_CHARS),
			})),
		},
		questions: Object.fromEntries(
			posts.map((_, i) => [
				key(i),
				{
					type: "noul" as const,
					instructions: `posts の ${key(i)} は、event の会そのもの（同じ日・同じ場所・同じ会）の開催を知らせる告知のポストか。何日ぶんもの予定を並べたポスト、済んだ会のお礼、別の日や別の場所や別の会の告知、会と関係のないポストは違う`,
				},
			]),
		),
	};
}
export const judgeScores = (output: ClefOutput, posts: Found[]): number[] =>
	posts.map((_, i) => output.answers[`p${i}`]?.noul ?? 0);

// 告知に選んだポストの画像が、その会の告知の画像（フライヤー）かを Clef に問う。
// ポストが告知でも、付いた画像がフライヤーとは限らない（2026-12-28 に本番で写した 12 枚のうち 8 枚が、
// 店の外観、風景、1 週間の予定の表、別の日の回のフライヤーだった）。手元で読ませると、フライヤーは 0.99、それ以外は 0.06 以下
export const JUDGE_IMAGES = 4;
export function flyerRequest(
	target: AnnounceTarget & { spaceName: string | null },
	images: string[],
	now: Date,
): ClefInput {
	return {
		model: "clef",
		images,
		state: {
			today: formatDay(now),
			event: eventState(target),
		},
		questions: Object.fromEntries(
			images.map((_, i) => [
				`i${i}`,
				{
					type: "noul" as const,
					instructions: `${i + 1} 枚目の画像は、event の会そのもの（同じ日・同じ会）を知らせるために作られた告知の画像（フライヤー）か。店の外観や風景や料理や人物をただ写した写真、何日ぶんもの予定を並べた表、別の日や別の会の告知、店そのものの宣伝は違う`,
				},
			]),
		),
	};
}
export const flyerScores = (output: ClefOutput, count: number): number[] =>
	Array.from({ length: count }, (_, i) => output.answers[`i${i}`]?.noul ?? 0);

// 告知とは言い切れなかった候補。会の「告知を知らせる」ページに出して、人に選んでもらう（events.announce_hints）
const HINT_MIN = 0.2;
const HINTS = 3;
export type AnnounceHint = { url: string; score: number };
const postUrl = (p: Found) => `https://x.com/${p.author}/status/${p.id}`;
export const announceHints = (
	posts: Found[],
	scores: number[],
): AnnounceHint[] =>
	posts
		.map((p, i) => ({ url: postUrl(p), score: scores[i] ?? 0 }))
		.filter((h) => h.score >= HINT_MIN && h.score < THRESHOLD)
		.sort((a, b) => b.score - a.score)
		.slice(0, HINTS);

// 候補から、告知にするものを選ぶ。確率が THRESHOLD 以上のものだけ。
// 主催のポストをハコのポストより先に、画像の付いたものを先に。あとは確率の高い順
export const THRESHOLD = 0.5;
export function pickAnnounce<P extends Found>(
	target: AnnounceTarget,
	posts: P[],
	scores: number[],
): (P & { url: string; score: number }) | null {
	const { hosts } = authors(target);
	const rank = (p: P) =>
		(hosts.includes(p.author?.toLowerCase() ?? "") ? 0 : 2) +
		(p.images.length ? 0 : 1);
	const [best] = posts
		.map((post, i) => ({ post, score: scores[i] ?? 0 }))
		.filter((c) => c.score >= THRESHOLD)
		.sort((a, b) => rank(a.post) - rank(b.post) || b.score - a.score);
	return best
		? {
				...best.post,
				score: best.score,
				url: postUrl(best.post),
			}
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

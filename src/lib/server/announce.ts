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
// 主催とハコのポストのうち、会の日付か題を書いたもの。料金は返ってきたポストの数で決まるので、judgeAnnounce が通す形にだけ絞る。
// リポストと返信は除く（「26日行きます」という返信は告知ではない）。
// 同じ日の会は 1 つの式にまとめる（店の「今週の予定」のようなポストに、会の数だけ払わない）。まとめるのは、前に探した時刻（since）も同じ会だけ
const SEARCH_ACCOUNTS = 6;
const QUERY_MAX = 512;
export function packSearches<T extends AnnounceTarget & { since: Date }>(
	targets: T[],
): { query: string; since: Date; targets: T[] }[] {
	const parts = (t: T) => {
		const hosts = [...new Set(hostsOf(t))];
		const jst = new Date(t.startsAt.getTime() + JST_OFFSET_MS);
		const m = jst.getUTCMonth() + 1;
		const d = jst.getUTCDate();
		const [head] = t.title
			.normalize("NFKC")
			.replace(BRACKETED, "")
			.replaceAll('"', "")
			.trim()
			.split(/\s+/);
		return {
			day: jst.toISOString().slice(0, 10),
			accounts: (t.spaceX && !hosts.includes(t.spaceX.toLowerCase())
				? [...hosts, t.spaceX]
				: hosts
			).slice(0, SEARCH_ACCOUNTS),
			dates: [`"${m}/${d}"`, `"${m}月${d}日"`, `"${d}日"`],
			name: fold(head).length >= 4 ? `"${head}"` : null,
		};
	};
	const write = (accounts: Set<string>, words: Set<string>) =>
		`(${[...accounts].map((a) => `from:${a}`).join(" OR ")}) -is:retweet -is:reply (${[...words].join(" OR ")})`;
	type Batch = {
		accounts: Set<string>;
		words: Set<string>;
		since: Date;
		targets: T[];
	};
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
			const accounts = new Set([
				...batch.accounts,
				...p.accounts.filter(
					(a) =>
						![...batch.accounts].some(
							(b) => b.toLowerCase() === a.toLowerCase(),
						),
				),
			]);
			const words = new Set([...batch.words, ...names]);
			if (write(accounts, words).length <= QUERY_MAX) {
				Object.assign(batch, { accounts, words });
				batch.targets.push(t);
				continue;
			}
		}
		const fresh = {
			accounts: new Set(p.accounts),
			words: new Set([...p.dates, ...names]),
			since: t.since,
			targets: [t],
		};
		open.set(key, fresh);
		out.push(fresh);
	}
	return out.map((b) => ({
		query: write(b.accounts, b.words),
		since: b.since,
		targets: b.targets,
	}));
}

// 見つかったポストから、告知にするものを選ぶ。機械が確かめられたものだけで、人が知らせたときより厳しく見る
// （人は、そのポストを見て選んでいる。機械は、式に当たったポストを見ずに載せる）:
//   - ハコのポストは、題か主催の名前が書かれているものだけ（日付だけの「今週の予定」は、その日のどの会にも当たる）
//   - 「26日」とだけ書いた主催のポストは、開催が近い会だけ（先月の回の話かもしれない）
// 主催のポストをハコのポストより先に、画像の付いたものを先に。あとは返ってきた順（新しい順）
const BARE_DAY_MS = 10 * 86_400_000;
export function pickAnnounce<P extends PostRead & { id: string }>(
	target: AnnounceTarget,
	posts: P[],
	now: Date,
): (P & { url: string }) | null {
	const space = target.spaceX?.toLowerCase();
	const hosts = hostsOf(target).filter((h) => h !== space);
	const byHost = (p: P) => hosts.includes(p.author?.toLowerCase() ?? "");
	const sure = (p: P) => {
		const text = `${p.text}\n${p.quoted?.text ?? ""}`;
		const hit = mentions(target, text);
		if (hit.name || (byHost(p) && hit.full)) return true;
		return byHost(p)
			? hit.day && target.startsAt.getTime() - now.getTime() < BARE_DAY_MS
			: hostHandles(text).some((h) => hosts.includes(h));
	};
	const rank = (p: P) => (byHost(p) ? 0 : 2) + (p.images.length ? 0 : 1);
	const [best] = posts
		.filter((p) => judgeAnnounce(target, p) === "accept" && sure(p))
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

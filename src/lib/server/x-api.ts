// X の API を呼ぶ所。運営のアカウント（@magari_cc）で投稿するのに使う。
// 認証は OAuth 2.0（PKCE）。OAuth 1.0a は新しいアプリでは使えず、2027-03-31 に無くなる
import type { PostRead } from "./post-flyer.ts";

const API = "https://api.x.com/2";
const TIMEOUT_MS = 15_000;
// 掲載をやめた人のフォームの裏で走るので、短く切る
const REMOVE_TIMEOUT_MS = 5_000;

export type Fetch = (
	input: string | URL | Request,
	init?: RequestInit,
) => Promise<Response>;

export type XCreds = { clientId: string; clientSecret: string };
export type XTokens = {
	accessToken: string;
	refreshToken: string;
	expiresIn: number;
};

// sent: 投稿された / rejected: 投稿されていない（4xx） / unknown: 投稿されたか分からない（5xx、時間切れ、通信の失敗）。
// unknown はやり直さない（やり直すと、同じ投稿が 2 つ出ることがある）
export type PostResult =
	| { outcome: "sent"; id: string; text: string }
	| { outcome: "rejected" | "unknown"; note: string };

export type RefreshResult =
	| ({ outcome: "ok" } & XTokens)
	| { outcome: "rejected" | "unknown"; note: string };

export function authorizeUrl(p: {
	clientId: string;
	redirectUri: string;
	state: string;
	challenge: string;
}): string {
	return `https://x.com/i/oauth2/authorize?${new URLSearchParams({
		response_type: "code",
		client_id: p.clientId,
		redirect_uri: p.redirectUri,
		scope: "tweet.read tweet.write users.read media offline.access",
		state: p.state,
		code_challenge: p.challenge,
		code_challenge_method: "S256",
	})}`;
}

// 残高の応答から、残高（ドル）を読む。数が読めなければ null（0 とみなして止めたり、読めたことにして進めたりしない）
export function readBalance(body: unknown): number | null {
	const at = (o: unknown) =>
		o && typeof o === "object" && "total_balance" in o
			? o.total_balance
			: undefined;
	const raw = at(body) ?? at((body as { data?: unknown } | null)?.data);
	if (typeof raw !== "number" && (typeof raw !== "string" || raw === ""))
		return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}

// 検索で見つけたポスト。引用した先は取らない（取ると、そのぶんも 1 件と数えられる）
export type FoundPost = PostRead & { id: string; postedAt: Date | null };
export type SearchResult =
	| { outcome: "ok"; posts: FoundPost[] }
	| { outcome: "rejected" | "unknown"; note: string };

// 検索の応答から、ポストを読む。長いポストの本文は note_tweet にある（text は途中で切れている）
function readSearch(body: unknown): FoundPost[] {
	const b = body as {
		data?: {
			id: string;
			text: string;
			author_id: string;
			created_at?: string;
			possibly_sensitive?: boolean;
			note_tweet?: { text?: string };
			attachments?: { media_keys?: string[] };
		}[];
		includes?: {
			users?: { id: string; username: string }[];
			media?: { media_key: string; type: string; url?: string }[];
		};
	} | null;
	const users = new Map(b?.includes?.users?.map((u) => [u.id, u.username]));
	const photos = new Map(
		b?.includes?.media
			// 写す大きさは、埋め込みの口から読むとき（post-flyer.ts の xPostImages）と同じ
			?.filter(
				(m) =>
					m.type === "photo" &&
					m.url?.startsWith("https://pbs.twimg.com/media/"),
			)
			.map((m) => [m.media_key, `${m.url}?name=large`]),
	);
	return (b?.data ?? []).map((t) => ({
		id: t.id,
		postedAt: t.created_at ? new Date(t.created_at) : null,
		author: users.get(t.author_id) ?? null,
		text: t.note_tweet?.text ?? t.text,
		quoted: null,
		images: (t.attachments?.media_keys ?? []).flatMap(
			(k) => photos.get(k) ?? [],
		),
		sensitive: !!t.possibly_sensitive,
	}));
}

const tokens = (body: unknown): XTokens | null => {
	const b = body as {
		access_token?: unknown;
		refresh_token?: unknown;
		expires_in?: unknown;
	} | null;
	return typeof b?.access_token === "string" &&
		typeof b.refresh_token === "string" &&
		typeof b.expires_in === "number"
		? {
				accessToken: b.access_token,
				refreshToken: b.refresh_token,
				expiresIn: b.expires_in,
			}
		: null;
};

const note = async (res: Response) =>
	`HTTP ${res.status} ${(await res.text()).slice(0, 300)}`;

export function xApi(fetchImpl: Fetch = fetch) {
	const call = (url: string, init: RequestInit, ms = TIMEOUT_MS) =>
		fetchImpl(url, { ...init, signal: AbortSignal.timeout(ms) });
	const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
	const token = (creds: XCreds, params: Record<string, string>) =>
		call(`${API}/oauth2/token`, {
			method: "POST",
			headers: {
				authorization: `Basic ${btoa(`${creds.clientId}:${creds.clientSecret}`)}`,
				"content-type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams(params).toString(),
		});

	return {
		async exchange(
			creds: XCreds,
			p: { code: string; verifier: string; redirectUri: string },
		): Promise<XTokens | null> {
			try {
				const res = await token(creds, {
					grant_type: "authorization_code",
					code: p.code,
					code_verifier: p.verifier,
					redirect_uri: p.redirectUri,
				});
				// 断られた理由は、運営者がつなぐときにしか見ないのでログに残す（X のエラーの本文に、秘密の値は入らない）
				if (!res.ok) {
					console.error("x token exchange", await note(res));
					return null;
				}
				const body = await res.json();
				const got = tokens(body);
				if (!got)
					console.error(
						"x token exchange: 形が違う",
						Object.keys(body as object).join(","),
					);
				return got;
			} catch (e) {
				console.error("x token exchange", String(e));
				return null;
			}
		},

		// 更新のたびに、更新用のトークンも新しくなる（前のものは使えなくなる）
		async refresh(creds: XCreds, refreshToken: string): Promise<RefreshResult> {
			try {
				const res = await token(creds, {
					grant_type: "refresh_token",
					refresh_token: refreshToken,
				});
				if (res.status >= 400 && res.status < 500)
					return { outcome: "rejected", note: await note(res) };
				const got = res.ok ? tokens(await res.json()) : null;
				return got
					? { outcome: "ok", ...got }
					: { outcome: "unknown", note: `HTTP ${res.status}` };
			} catch (e) {
				return { outcome: "unknown", note: String(e) };
			}
		},

		async me(accessToken: string): Promise<string | null> {
			try {
				const res = await call(`${API}/users/me`, {
					headers: bearer(accessToken),
				});
				if (!res.ok) return null;
				const body = (await res.json()) as { data?: { username?: unknown } };
				return typeof body.data?.username === "string"
					? body.data.username
					: null;
			} catch {
				return null;
			}
		},

		// 開発者アカウントの残高（ドル）。アプリの Bearer Token で読む
		async credits(appBearer: string): Promise<number | null> {
			try {
				const res = await call(`${API}/usage/credits`, {
					headers: bearer(appBearer),
				});
				return res.ok ? readBalance(await res.json()) : null;
			} catch {
				return null;
			}
		},

		async upload(accessToken: string, image: Blob): Promise<string | null> {
			try {
				const form = new FormData();
				form.set("media", image);
				form.set("media_category", "tweet_image");
				const res = await call(`${API}/media/upload`, {
					method: "POST",
					headers: bearer(accessToken),
					body: form,
				});
				if (!res.ok) return null;
				const body = (await res.json()) as { data?: { id?: unknown } };
				return typeof body.data?.id === "string" ? body.data.id : null;
			} catch {
				return null;
			}
		},

		async post(
			accessToken: string,
			text: string,
			mediaIds: string[],
			replyTo?: string,
		): Promise<PostResult> {
			try {
				const res = await call(`${API}/tweets`, {
					method: "POST",
					headers: {
						...bearer(accessToken),
						"content-type": "application/json",
					},
					body: JSON.stringify({
						text,
						...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}),
						...(replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : {}),
					}),
				});
				if (res.status >= 400 && res.status < 500)
					return { outcome: "rejected", note: await note(res) };
				if (!res.ok) return { outcome: "unknown", note: await note(res) };
				const body = (await res.json()) as {
					data?: { id?: unknown; text?: unknown };
				};
				return typeof body.data?.id === "string"
					? {
							outcome: "sent",
							id: body.data.id,
							text: typeof body.data.text === "string" ? body.data.text : "",
						}
					: { outcome: "unknown", note: `HTTP ${res.status} ID が読めない` };
			} catch (e) {
				return { outcome: "unknown", note: String(e) };
			}
		},

		// 直近（7 日）のポストを、式で探す。料金は、返ってきたポスト 1 件ごと（当たりが無ければかからない）。
		// archive は、全期間を探す口。契約によっては使えない（そのときは rejected）
		async search(
			accessToken: string,
			// max は、1 度に返すポストの数（10〜100）。料金の上限でもある
			p: {
				query: string;
				since: Date;
				// ここより前のポストだけ（無ければ今まで）
				until?: Date;
				max?: number;
				archive?: boolean;
			},
		): Promise<SearchResult> {
			try {
				const res = await call(
					`${API}/tweets/search/${p.archive ? "all" : "recent"}?${new URLSearchParams(
						{
							query: p.query,
							start_time: p.since.toISOString(),
							...(p.until ? { end_time: p.until.toISOString() } : {}),
							max_results: String(p.max ?? 10),
							"tweet.fields":
								"created_at,possibly_sensitive,attachments,note_tweet",
							expansions: "author_id,attachments.media_keys",
							"media.fields": "type,url",
							"user.fields": "username",
						},
					)}`,
					{ headers: bearer(accessToken) },
				);
				if (res.status >= 400 && res.status < 500)
					return { outcome: "rejected", note: await note(res) };
				if (!res.ok) return { outcome: "unknown", note: `HTTP ${res.status}` };
				return { outcome: "ok", posts: readSearch(await res.json()) };
			} catch (e) {
				return { outcome: "unknown", note: String(e) };
			}
		},

		async remove(accessToken: string, postId: string): Promise<boolean> {
			try {
				const res = await call(
					`${API}/tweets/${postId}`,
					{ method: "DELETE", headers: bearer(accessToken) },
					REMOVE_TIMEOUT_MS,
				);
				return res.ok || res.status === 404;
			} catch {
				return false;
			}
		},
	};
}

export type XApi = ReturnType<typeof xApi>;

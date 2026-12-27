// 組み上げた Worker を手元で立てて、ひと通り叩く（pnpm smoke。CI でも走る）。
// 型・lint・単体テストでは見えない決め事を見張る: 公開と本人だけの応答の分け方、ログイン、間の作成と繰り返し。
// D1 は専用の置き場（.wrangler/smoke）に作り直すので、開発用のデータには触らない。先に pnpm build が要る。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import {
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";

const PORT = 8798;
const BASE = `http://localhost:${PORT}`;
const STATE = ".wrangler/smoke";
const TOKEN = "smoke-session-token";
const GUEST_TOKEN = "smoke-guest-token";
const ADMIN_TOKEN = "smoke-admin-token";
const KEEPER_TOKEN = "smoke-keeper-token";
const LEAVER_TOKEN = "smoke-leaver-token";
const SHOP_TOKEN = "smoke-shop-token";
const FIRST_TOKEN = "smoke-first-token";
// アカウントを消す人が R2 に置いている画像（フライヤー、ページの写真、会のカード）
const LEAVER_MEDIA = [
	"flyers/smkleaving/leave.png",
	"headers/a7/leave.png",
	"cards/smkleaving.png",
	"cards/smkleaving-center.png",
];

if (!existsSync(".svelte-kit/cloudflare"))
	throw new Error("先に pnpm build を走らせてください");

const wrangler = (...args) =>
	execFileSync("pnpm", ["exec", "wrangler", ...args], {
		stdio: ["ignore", "pipe", "pipe"],
		env: { ...process.env, CI: "1" },
	}).toString();

// --- 用意: 空の D1 にマイグレーションを当て、ログイン済みの人を 1 人入れる
rmSync(STATE, { recursive: true, force: true });
wrangler(
	"d1",
	"migrations",
	"apply",
	"magari",
	"--local",
	"--persist-to",
	STATE,
);
const now = Math.floor(Date.now() / 1000);
writeFileSync(
	`${STATE}/seed.sql`,
	`INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u1','煙','smoke@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s1','${TOKEN}','u1',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,user_id,name,facilities,links,created_at,updated_at) VALUES ('a1','smoke_test','person','u1','煙','[]','[]',${now},${now});
INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u2','客','guest@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s2','${GUEST_TOKEN}','u2',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,user_id,name,facilities,links,created_at,updated_at) VALUES ('a2','smoke_guest','person','u2','客','[]','[]',${now},${now});
INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u3','運営','admin@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s3','${ADMIN_TOKEN}','u3',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,user_id,name,facilities,links,created_at,updated_at) VALUES ('a3','hitalin','person','u3','運営','[]','[]',${now},${now});
INSERT INTO bot_channels (channel,access_token) VALUES ('x','t');
INSERT INTO bot_channels (channel,access_token,host,account) VALUES ('misskey','t','yami.ski','magari');
INSERT INTO actors (id,handle,kind,name,facilities,links,created_at,updated_at) VALUES ('a4','smoke_vacant','space','空き家','[]','[]',${now},${now});
INSERT INTO events (id,title,starts_at,status,space_actor_id,url,source,source_uid,created_at,updated_at) VALUES ('smkcmxxxxx','写した会',${now + 86400},'published','a4','https://x.com/smoke_x/status/1','smoke/main','x1',${now},${now});
INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u4','店主','keeper@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s4','${KEEPER_TOKEN}','u4',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,user_id,name,facilities,links,created_at,updated_at) VALUES ('a5','smoke_keeper','person','u4','店主','[]','[]',${now},${now});
INSERT INTO actors (id,handle,kind,name,facilities,links,created_at,updated_at) VALUES ('a6','smoke_kept','space','引き取った店','[]','[]',${now},${now});
INSERT INTO actor_members (actor_id,user_id,role,created_at) VALUES ('a6','u4','owner',${now});
INSERT INTO events (id,title,starts_at,status,space_actor_id,url,source,source_uid,created_at,updated_at) VALUES ('smkcmzzzzz','引き取った店の写した会',${now + 86400},'published','a6','https://example.invalid/','kept/main','x3',${now},${now});
INSERT INTO events (id,title,starts_at,status,space_actor_id,url,source,source_uid,created_at,updated_at) VALUES ('smkcmyyyyy','告知のない会',${now + 86400},'published','a4','https://example.invalid/','smoke/main','x2',${now},${now});
INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u5','去る人','leaver@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s5','${LEAVER_TOKEN}','u5',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,user_id,name,facilities,links,header_key,created_at,updated_at) VALUES ('a7','smoke_leaver','person','u5','去る人','[]','[]','headers/a7/leave.png',${now},${now});
INSERT INTO events (id,title,starts_at,status,created_by_user_id,cover_key,created_at,updated_at) VALUES ('smkleaving','去る人の会',${now + 86400},'published','u5','flyers/smkleaving/leave.png',${now},${now});
INSERT INTO event_hosts (event_id,actor_id) VALUES ('smkleaving','a7');
INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('u6','店のアカウント','shop@example.invalid',0,${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s6','${SHOP_TOKEN}','u6',${now + 3600}000,${now}000,${now}000);
INSERT INTO actors (id,handle,kind,name,facilities,links,created_at,updated_at) VALUES ('a9','smoke_orphan','group','管理者のいない界隈','[]','[]',${now},${now});
INSERT INTO actors (id,handle,kind,name,facilities,links,created_at,updated_at) VALUES ('a8','smoke_shop','space','X で引き取った店','[]','[]',${now},${now});
INSERT INTO actor_groups (actor_id,group_id,created_at) VALUES ('a8','a9',${now});
INSERT INTO actor_members (actor_id,user_id,role,created_at) VALUES ('a8','u6','owner',${now});
INSERT INTO account (id,account_id,provider_id,user_id,created_at,updated_at) VALUES ('ac6','misskey_bar@misskey.io','miauth','u6',${now}000,${now}000);
INSERT INTO actors (id,handle,kind,name,facilities,links,created_at,updated_at) VALUES ('a10','misskey_bar','group','Misskeyバー','[]','[]',${now},${now});
INSERT INTO user (id,name,email,email_verified,x_username,created_at,updated_at) VALUES ('u7','はじめての人','first@example.invalid',0,'Smoke_First',${now}000,${now}000);
INSERT INTO session (id,token,user_id,expires_at,created_at,updated_at) VALUES ('s7','${FIRST_TOKEN}','u7',${now + 3600}000,${now}000,${now}000);`,
);
wrangler(
	"d1",
	"execute",
	"magari",
	"--local",
	"--persist-to",
	STATE,
	"--file",
	`${STATE}/seed.sql`,
);
for (const key of LEAVER_MEDIA)
	wrangler(
		"r2",
		"object",
		"put",
		`magari-media/${key}`,
		"--local",
		"--persist-to",
		STATE,
		"--file",
		"static/icon-192.png",
		"--content-type",
		"image/png",
	);

// better-auth のセッション Cookie（値に署名を付けたもの）
const secret = /^BETTER_AUTH_SECRET="?([^"\n]+)/m.exec(
	readFileSync(".dev.vars", "utf8"),
)?.[1];
assert(secret, ".dev.vars に BETTER_AUTH_SECRET が要ります");
const sessionCookie = (token) =>
	`better-auth.session_token=${encodeURIComponent(
		`${token}.${createHmac("sha256", secret).update(token).digest("base64")}`,
	)}`;
const SESSION = sessionCookie(TOKEN);
// 会を主催したことのない、ログインしただけの人
const GUEST = sessionCookie(GUEST_TOKEN);
// 運営者（wrangler.jsonc の ADMIN_HANDLE の本人）
const ADMIN = sessionCookie(ADMIN_TOKEN);
// 引き取った店（smoke_kept）の管理者
const KEEPER = sessionCookie(KEEPER_TOKEN);
// アカウントを消す人
const LEAVER = sessionCookie(LEAVER_TOKEN);
// 店の X でハコ（smoke_shop）を引き取っただけの人。自分のページ（人）は無い
const SHOP = sessionCookie(SHOP_TOKEN);
// ログインしただけの、はじめての人。X の ID は Smoke_First
const FIRST = sessionCookie(FIRST_TOKEN);

const server = spawn(
	"pnpm",
	// --local: Workers AI（言葉で絞る）は本物にしかつながらず、Cloudflare にログインしていないと起動で止まるので、つながない
	[
		"exec",
		"wrangler",
		"dev",
		"--local",
		"--port",
		String(PORT),
		"--persist-to",
		STATE,
	],
	{ stdio: ["ignore", "pipe", "pipe"], detached: true },
);
let log = "";
server.stdout.on("data", (d) => {
	log += d;
});
server.stderr.on("data", (d) => {
	log += d;
});
const stop = () => {
	try {
		process.kill(-server.pid);
	} catch {}
};

const get = (path, { cookie, ...init } = {}) =>
	fetch(BASE + path, {
		redirect: "manual",
		...init,
		headers: {
			accept: "text/html",
			...(cookie ? { cookie } : {}),
			...init.headers,
		},
	});
const post = (path, fields, { cookie = SESSION, origin = BASE } = {}) =>
	get(path, {
		method: "POST",
		cookie,
		headers: { origin, "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(fields),
	});
const json = async (path, opts) => (await get(path, opts)).json();
const cacheControl = (res) => res.headers.get("cache-control") ?? "";
// 作った間は「あした」から。日付は JST
const day = (offset) =>
	new Date(Date.now() + (offset * 24 + 9) * 3_600_000)
		.toISOString()
		.slice(0, 10);

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check("運営の画面は運営者だけに見え、概要から各画面へ行ける", async () => {
	for (const path of [
		"/admin",
		"/admin/abuses",
		"/admin/moderation",
		"/admin/users",
		"/admin/graffiti",
		"/admin/bot",
	]) {
		assert.equal((await get(path)).status, 404, path);
		assert.equal((await get(path, { cookie: GUEST })).status, 404, path);
		const res = await get(path, { cookie: ADMIN });
		assert.equal(res.status, 200, path);
		assert.match(await res.text(), /href="\/admin\/abuses"/, path);
	}
	// 分けた先のページで、操作が通る（非表示にして、戻す）
	const hide = await post(
		"/admin/moderation?/hide",
		{ target: "@smoke_kept" },
		{ cookie: ADMIN },
	);
	assert.equal(hide.status, 200);
	assert.match(
		await (await get("/admin/moderation", { cookie: ADMIN })).text(),
		/@smoke_kept/,
	);
	await post(
		"/admin/moderation?/unhide",
		{ target: "@smoke_kept" },
		{ cookie: ADMIN },
	);
	assert.equal(
		(
			await post(
				"/admin/moderation?/hide",
				{ target: "@smoke_kept" },
				{ cookie: GUEST },
			)
		).status,
		404,
	);
	// 前の場所からは、新しい場所へ送る（運営者にだけ）
	assert.equal((await get("/admin/reports")).status, 404);
	const old = await get("/admin/reports", { cookie: ADMIN });
	assert.equal(old.status, 308);
	assert.equal(old.headers.get("location"), "/admin/abuses");
});

check("運営の X の投稿は、運営者だけが操作できる", async () => {
	assert.equal((await get("/api/admin/digest")).status, 401);
	assert.equal(
		(
			await get("/api/admin/digest", {
				method: "POST",
				headers: { origin: BASE },
			})
		).status,
		401,
	);
	assert.equal((await get("/admin/bot", { cookie: GUEST })).status, 404);
	const res = await get("/admin/bot", { cookie: ADMIN });
	assert.equal(res.status, 200);
	assert.match(await res.text(), /つないでいません|無効/);
	// 「X をつなぐ」は X の許可の画面へ送る（クライアント ID が無い環境では、その旨を返す）
	const connect = await post("/admin/bot?/connect", {}, { cookie: ADMIN });
	if (connect.status === 303)
		assert.match(
			connect.headers.get("location"),
			/^https:\/\/x\.com\/i\/oauth2\/authorize\?/,
		);
	else assert.match(await connect.text(), /X_POST_CLIENT_ID/);
	// Misskey は、サーバーの名前とアクセストークンが要る（外のサーバーは呼ばずに断る）
	const mk = await post(
		"/admin/bot?/connectMisskey",
		{ host: "localhost", token: "x" },
		{ cookie: ADMIN },
	);
	assert.match(
		await mk.text(),
		/サーバー（misskey.io など）とアクセストークン/,
	);
	assert.equal(
		(
			await get("/api/admin/digest?channel=misskey", {
				method: "POST",
				headers: { origin: BASE },
			})
		).status,
		401,
	);
	// X の許可の画面から戻ってきても、始めた印（Cookie）が無ければ受けない
	assert.equal(
		(await get("/admin/bot/x?code=a&state=b", { cookie: ADMIN })).status,
		400,
	);
});

check("公開ページは公開の応答で、書き込みで消せる札が付く", async () => {
	// トップの節は、URL で指せる（/#events など）
	const top = await (await get("/")).text();
	// 運営がつないでいる X と Misskey への入口が、トップと奥付にある（行き先は bot_channels から）
	assert.equal(top.match(/href="https:\/\/x\.com\/magari_cc"/g)?.length, 2);
	assert.equal(
		top.match(/href="https:\/\/misskey\.io\/@magari@yami\.ski"/g)?.length,
		2,
	);
	for (const id of ["events", "spaces", "areas"])
		assert.match(top, new RegExp(`<section[^>]* id="${id}"`), id);
	for (const path of [
		"/",
		"/events",
		"/events/calendar",
		"/events/calendar/month",
		"/events/wall",
		"/spaces",
		"/spaces/list",
		"/spaces/plan",
		"/groups",
		"/groups/list",
		"/groups/map",
	]) {
		const res = await get(path);
		assert.equal(res.status, 200, path);
		assert.match(cacheControl(res), /public/, path);
		assert.equal(res.headers.get("cache-tag"), "data", path);
		assert.equal(res.headers.get("set-cookie"), null, path);
		assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
	}
});

check("前の一覧の URL（/home）は /events へ送る", async () => {
	const res = await get("/home?area=東京都");
	assert.equal(res.status, 301);
	assert.equal(
		res.headers.get("location"),
		`/events?area=${encodeURIComponent("東京都")}`,
	);
});

check(
	"タブの前の URL（/wall、/calendar、?tab=）は、いまの URL へ送る",
	async () => {
		for (const [from, to] of [
			["/wall", "/events/wall"],
			["/calendar/month?group=eden", "/events/calendar/month?group=eden"],
			["/spaces?tab=list", "/spaces/list"],
			["/spaces?tab=board&group=eden", "/spaces?group=eden"],
			["/@nobody_here?tab=wall", "/@nobody_here/wall"],
			["/@nobody_here?tab=timeline", "/@nobody_here"],
		]) {
			const res = await get(from);
			assert.equal(res.status, 301, from);
			assert.equal(res.headers.get("location"), to, from);
		}
		// 無いタブは、ページとして無い
		assert.equal((await get("/spaces/nope")).status, 404);
	},
);

check("公開と書いていない応答は、キャッシュに載せない", async () => {
	for (const path of ["/terms", "/login", "/contact", "/e/zzzzzzzzzz"])
		assert.equal(cacheControl(await get(path)), "private, no-store", path);
});

check("ログインの要るページは、未ログインなら /login へ送る", async () => {
	for (const path of ["/me", "/me/export.json", "/@smoke_test/edit"]) {
		const res = await get(path);
		assert.equal(res.status, 303, path);
		assert.match(res.headers.get("location"), /^\/login/, path);
		assert.equal(cacheControl(res), "private, no-store", path);
	}
});

check(
	"開ける画面とハコの登録は、ログインの前から書ける（送るのはログインのあと）",
	async () => {
		for (const [path, verb] of [
			["/new", "開ける"],
			["/spaces/new", "作る"],
		]) {
			const res = await get(path);
			assert.equal(res.status, 200, path);
			assert.equal(cacheControl(res), "private, no-store", path);
			const html = await res.text();
			assert.match(html, new RegExp(`パスキーで${verb}`), path);
			assert.doesNotMatch(html, /type="submit"/, path);
		}
		// ログインしていない人の書き込みは通さない
		const res = await post(
			"/new?/save",
			{ title: "名無しの会", date: day(1), status: "published" },
			{ cookie: "" },
		);
		assert.equal(res.status, 303);
		assert.match(res.headers.get("location"), /^\/login/);
	},
);

check("別のサイトからの書き込みは断る", async () => {
	const res = await post("/logout", {}, { origin: "https://evil.example" });
	assert.equal(res.status, 403);
});

check("ログイン中は、表示専用の Cookie が置かれる", async () => {
	const res = await get("/me", { cookie: SESSION });
	assert.equal(res.status, 200);
	assert.equal(cacheControl(res), "private, no-store");
	assert.match(res.headers.get("set-cookie") ?? "", /^me=%7B.*smoke_test/);
});

let first;
let occurrences;
check("毎週の間を、終わりの日つきで開ける", async () => {
	const res = await post("/new?/save", {
		title: "煙の会",
		date: day(1),
		startTime: "19:00",
		status: "published",
		repeat: "weekly",
		repeatUntil: day(15),
	});
	assert.equal(res.status, 303);
	first = /^\/e\/([a-z0-9]+)\?opened$/.exec(res.headers.get("location"))?.[1];
	assert(first, `転送先: ${res.headers.get("location")}`);
	const all = await json("/api/events");
	occurrences = all.filter((e) => e.title === "煙の会");
	// あした・1 週間後・2 週間後
	assert.equal(occurrences.length, 3);
});

check("間のページは公開で、繰り返しの決まりと先の回が付く", async () => {
	const res = await get(`/api/events/${first}`);
	assert.match(cacheControl(res), /public/);
	const event = await res.json();
	assert.match(event.series.label, /^毎週.曜$/);
	assert.equal(event.series.prev, null);
	assert.equal(event.series.next.length, 2);
	assert(event.series.until);
});

check("公開ページの HTML は、だれが見ても同じ", async () => {
	for (const path of ["/events", `/e/${first}`, "/@smoke_test"]) {
		const anonymous = await get(path);
		const loggedIn = await get(path, { cookie: SESSION });
		assert.match(cacheControl(loggedIn), /public/, path);
		assert.equal(loggedIn.headers.get("set-cookie"), null, path);
		assert.equal(await loggedIn.text(), await anonymous.text(), path);
	}
});

check("下書きは本人にだけ見え、キャッシュに載らない", async () => {
	const res = await post("/new?/save", {
		id: "smk2345678",
		title: "下書きの会",
		date: day(2),
		startTime: "19:00",
		status: "draft",
	});
	assert.equal(res.status, 303);
	assert.equal((await get("/api/events/smk2345678")).status, 404);
	const mine = await get("/api/events/smk2345678", { cookie: SESSION });
	assert.equal(mine.status, 200);
	assert.equal(cacheControl(mine), "private, no-store");
	const page = await get("/e/smk2345678", { cookie: SESSION });
	assert.equal(page.status, 200);
	assert.equal(cacheControl(page), "private, no-store");
});

check("フライヤーは 4 枚まで足せて、1 枚ずつ消して並べ替えられる", async () => {
	const edit = "/e/smk2345678/edit";
	const flyers = async () => {
		const ev = await json("/api/events/smk2345678", { cookie: SESSION });
		return [ev.flyerUrl, ...(ev.moreFlyerUrls ?? [])].filter(Boolean);
	};
	const upload = (name) => {
		const body = new FormData();
		body.set("flyer", new File([name], name, { type: "image/png" }));
		return get(`${edit}?/flyer`, {
			method: "POST",
			cookie: SESSION,
			headers: { origin: BASE },
			body,
		});
	};
	const key = (url) => url.replace("/i/", "");
	const bodyOf = async (url) => (await get(url)).text();
	for (const name of ["a.png", "b.png", "c.png", "d.png"])
		assert.equal((await upload(name)).status, 200, name);
	const four = await flyers();
	assert.equal(four.length, 4);
	assert.deepEqual(await Promise.all(four.map(bodyOf)), [
		"a.png",
		"b.png",
		"c.png",
		"d.png",
	]);
	// 5 枚目は受け取らない
	assert.equal((await upload("e.png")).status, 400);
	// 2 枚目を前へ。1 枚目（壁と共有の画像）が入れ替わる
	await post(`${edit}?/moveFlyer`, { forward: key(four[1]) });
	assert.deepEqual(await flyers(), [four[1], four[0], four[2], four[3]]);
	// 1 枚目を消すと、次の 1 枚が 1 枚目になる。消した画像は R2 からも消える
	await post(`${edit}?/removeOneFlyer`, { key: key(four[1]) });
	assert.deepEqual(await flyers(), [four[0], four[2], four[3]]);
	assert.equal((await get(four[1])).status, 404);
	await post(`${edit}?/removeOneFlyer`, { key: key(four[2]) });
	assert.deepEqual(await flyers(), [four[0], four[3]]);
	assert.equal(await bodyOf(four[3]), "d.png");
	// 編集画面には、1 枚ずつ消すボタンが出る
	assert.match(
		await (await get(edit, { cookie: SESSION })).text(),
		/\?\/removeOneFlyer/,
	);
	// 自動のビラに戻すと、残りもまとめて消える
	await post(`${edit}?/removeFlyer`, {});
	assert.deepEqual(await flyers(), []);
	assert.equal((await get(four[0])).status, 404);
	assert.equal((await get(four[3])).status, 404);
});

check("「この先の回もまとめて直す」は、先の回すべてに効く", async () => {
	const res = await post(`/e/${first}/edit?/save`, {
		title: "煙の会 改",
		date: day(1),
		startTime: "20:00",
		status: "published",
		following: "on",
	});
	assert.equal(res.status, 303);
	const all = await json("/api/events");
	assert.equal(all.filter((e) => e.title === "煙の会 改").length, 3);
	assert.equal(all.filter((e) => e.title === "煙の会").length, 0);
});

check("この回だけ直すと、繰り返しから外れる", async () => {
	const second = occurrences[1].id;
	const res = await post(`/e/${second}/edit?/save`, {
		title: "煙の会 特別回",
		date: occurrences[1].startsAt.slice(0, 10),
		startTime: "20:00",
		status: "published",
	});
	assert.equal(res.status, 303);
	assert.equal((await json(`/api/events/${second}`)).series, null);
	assert.equal((await json(`/api/events/${first}`)).series.next.length, 1);
});

check("ハコは見取り図（間取り）を持てる", async () => {
	assert.equal(
		(
			await post("/spaces/new", {
				handle: "smoke_house",
				name: "煙の家",
				kind: "space",
			})
		).status,
		303,
	);
	const saved = await post("/@smoke_house/edit?/profile", {
		name: "煙の家",
		floorPlan: "リビング リビング 屋上\nリビング リビング 屋上",
		region: "東京都",
	});
	assert.equal(saved.status, 303);
	const { actor } = await json("/api/actors/smoke_house");
	assert.deepEqual(actor.rooms, [
		{ name: "リビング", x: 0, y: 0, w: 2, h: 2 },
		{ name: "屋上", x: 2, y: 0, w: 1, h: 2 },
	]);
	// 同じ名前の升が離れている見取り図は断る（L 字の区画は描ける）
	const bad = await post("/@smoke_house/edit?/profile", {
		name: "煙の家",
		floorPlan: "リビング 屋上 リビング",
	});
	assert.equal(bad.status, 400);
});

check("間取りは、人のページには付かない", async () => {
	const res = await post("/@smoke_test/edit?/profile", {
		name: "煙",
		floorPlan: "A B",
	});
	assert.equal(res.status, 303);
	const { actor } = await json("/api/actors/smoke_test");
	assert.deepEqual(actor.rooms, []);
});

check("ハコは、一覧に出さないようにできる（ページは開ける）", async () => {
	const listed = async () =>
		(await json("/api/spaces")).some((x) => x.handle === "smoke_house");
	const inSitemap = async () =>
		(await (await get("/sitemap.xml")).text()).includes("/@smoke_house<");
	const set = async (visibility) =>
		assert.equal(
			(
				await post("/@smoke_house/edit?/profile", {
					name: "煙の家",
					visibility,
				})
			).status,
			303,
		);
	assert.equal(await listed(), true);
	assert.equal(await inSitemap(), true);
	// ページだけ: ハコの一覧から外れる。ページは開けて、検索には載る
	await set("home");
	assert.equal(await listed(), false);
	assert.equal(await inSitemap(), true);
	const page = await get("/@smoke_house");
	assert.equal(page.status, 200);
	assert(!(await page.text()).includes('content="noindex"'));
	// URL を知っている人だけ: 検索にも載せず、リンクカードに名前を出さない
	await set("unlisted");
	assert.equal(await listed(), false);
	assert.equal(await inSitemap(), false);
	const hidden = await (await get("/@smoke_house")).text();
	assert(hidden.includes('content="noindex"'));
	assert(!hidden.includes('property="og:title" content="煙の家"'));
	// 人のページには付かない
	await post("/@smoke_test/edit?/profile", {
		name: "煙",
		visibility: "unlisted",
	});
	assert.equal(
		(await json("/api/actors/smoke_test")).actor.visibility,
		"public",
	);
	await set("public");
	assert.equal(await listed(), true);
});

const roof = {
	title: "屋上の会",
	date: day(2),
	startTime: "19:00",
	status: "published",
	space: "smoke_house",
};
let roofId;
check("間は、ハコの間取りにある区画でだけ開けられる", async () => {
	const wrong = await post("/new?/save", { ...roof, room: "地下" });
	assert.equal(wrong.status, 400);
	assert.match(await wrong.text(), /リビング/);
	const res = await post("/new?/save", { ...roof, room: "屋上" });
	assert.equal(res.status, 303);
	roofId = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
	const event = await json(`/api/events/${roofId}`);
	assert.equal(event.room, "屋上");
	// 会のページは、ハコの見取り図の上でその区画を塗る
	assert.deepEqual(
		event.plan.map((r) => r.name),
		["リビング", "屋上"],
	);
});

check(
	"ハコが間取りを直しても、開けてある間は前の区画のまま直せる",
	async () => {
		const saved = await post("/@smoke_house/edit?/profile", {
			name: "煙の家",
			floorPlan: "リビング",
		});
		assert.equal(saved.status, 303);
		const kept = await post(`/e/${roofId}/edit?/save`, {
			...roof,
			title: "屋上の会（改）",
			room: "屋上",
		});
		assert.equal(kept.status, 303);
		assert.equal((await json(`/api/events/${roofId}`)).room, "屋上");
		// 別の区画に書き換えるなら、いまの間取りと照らす
		const moved = await post(`/e/${roofId}/edit?/save`, {
			...roof,
			room: "地下",
		});
		assert.equal(moved.status, 400);
	},
);

const lent = {
	title: "借りる人の会",
	date: day(3),
	startTime: "19:00",
	status: "published",
	space: "smoke_house",
	postedBySpace: "on",
	visibility: "home",
	url: "https://example.com/post/1",
};
let lentId;
check(
	"ハコの管理者は、自分のハコにほかの人の会を、元の告知があれば載せられる",
	async () => {
		const { url, ...noUrl } = lent;
		assert.equal((await post("/new?/save", noUrl)).status, 400);
		// 管理していないハコには載せられない
		const guest = await post("/new?/save", lent, { cookie: GUEST });
		assert.equal(guest.status, 400);
		const res = await post("/new?/save", { ...lent, description: "説明" });
		assert.equal(res.status, 303);
		lentId = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
		const event = await json(`/api/events/${lentId}`);
		assert.deepEqual(event.hosts, []);
		assert.equal(event.postedBySpace, true);
		assert.equal(event.description, null);
		assert.equal(event.space.handle, "smoke_house");
		const html = await (await get(`/e/${lentId}`)).text();
		assert.match(html, /noindex/);
		assert.match(html, /煙の家が載せた情報です/);
	},
);

check("ページだけの会は、一覧に出ず、ハコのページに出る", async () => {
	const listed = await json("/api/events");
	assert(!listed.some((e) => e.id === lentId));
	const { events } = await json("/api/actors/smoke_house");
	assert(events.some((e) => e.id === lentId));
	// 主催を持たないので、載せた人のページには出ない
	const mine = await json("/api/actors/smoke_test");
	assert(!mine.events.some((e) => e.id === lentId));
});

check("ページだけの本人の会は、主催のページに出る", async () => {
	const res = await post("/new?/save", {
		title: "家の会",
		date: day(4),
		startTime: "19:00",
		status: "published",
		visibility: "home",
	});
	assert.equal(res.status, 303);
	const id = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
	assert(!(await json("/api/events")).some((e) => e.id === id));
	const { events } = await json("/api/actors/smoke_test");
	assert(events.some((e) => e.id === id));
});

check("何日も続く会は、始まったあとも終わるまで並ぶ", async () => {
	// きのうから、あしたまで
	const res = await post("/new?/save", {
		title: "三日の会",
		date: day(-1),
		endDate: day(1),
		allDay: "on",
		status: "published",
	});
	assert.equal(res.status, 303);
	const id = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
	const event = await json(`/api/events/${id}`);
	assert.equal(
		new Date(event.endsAt) - new Date(event.startsAt),
		3 * 86_400_000,
	);
	// これから始まる会だけの問い合わせには出ず、続いている会も入れる問い合わせ（一覧・カレンダー）に出る
	assert(!(await json("/api/events")).some((e) => e.id === id));
	assert((await json("/api/events?ongoing=1")).some((e) => e.id === id));
	const { events } = await json("/api/actors/smoke_test");
	assert(events.some((e) => e.id === id));
	// 直す画面に、終わりの日が入っている
	const edit = await get(`/e/${id}/edit`, { cookie: SESSION });
	assert((await edit.text()).includes(`value="${day(1)}"`));
});

check(
	"URL を知っている人だけの会は、共有ボタンもカードの中身も出さない",
	async () => {
		const res = await post("/new?/save", {
			title: "内緒の会",
			date: day(5),
			startTime: "19:00",
			status: "published",
			visibility: "unlisted",
		});
		assert.equal(res.status, 303);
		const id = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
		assert.equal((await json(`/api/events/${id}`)).title, "内緒の会");
		const html = await (await get(`/e/${id}`)).text();
		assert.match(html, /noindex/);
		assert.doesNotMatch(html, /x\.com\/intent/);
		assert.doesNotMatch(html, /<title>内緒の会/);
		assert.doesNotMatch(html, /og:title" content="内緒の会/);
		// カード画像は、会のものでなくサイト既定の画像
		assert.doesNotMatch(html, /og\.png\?v=/);
		const { events } = await json("/api/actors/smoke_test");
		assert(!events.some((e) => e.id === id));
	},
);

check("ほかの人の会は、ハコの管理者だけが直し、主催は足せない", async () => {
	const edit = `/e/${lentId}/edit`;
	assert.equal((await get(edit, { cookie: GUEST })).status, 404);
	assert.equal(
		(await post(`${edit}?/addHost`, { handle: "smoke_guest" })).status,
		400,
	);
	// 別のハコへは移せない
	const moved = await post(`${edit}?/save`, { ...lent, space: "" });
	assert.equal(moved.status, 400);
	// 一覧に広げるのは、載せるハコが選ぶ
	const saved = await post(`${edit}?/save`, { ...lent, visibility: "public" });
	assert.equal(saved.status, 303);
	const listed = await json("/api/events");
	assert(listed.some((e) => e.id === lentId && e.hosts.length === 0));
});
check(
	"運営者は、管理者のいないハコに、ほかの人の会を代わりに載せて直せる",
	async () => {
		const proxy = { ...lent, title: "空き家の会", space: "smoke_vacant" };
		// 運営者でなければ載せられない
		assert.equal((await post("/new?/save", proxy)).status, 400);
		// 管理者のいるハコには、運営者でも載せられない
		const managed = await post("/new?/save", lent, { cookie: ADMIN });
		assert.equal(managed.status, 400);
		const res = await post("/new?/save", proxy, { cookie: ADMIN });
		assert.equal(res.status, 303);
		const id = /^\/e\/([a-z0-9]+)/.exec(res.headers.get("location"))?.[1];
		const event = await json(`/api/events/${id}`);
		assert.equal(event.byOperator, true);
		assert.deepEqual(event.hosts, []);
		assert.equal((await json(`/api/events/${lentId}`)).byOperator, false);
		const html = await (await get(`/e/${id}`)).text();
		// 誰が載せたかと、本人の掲載でないことだけを書く（店の許しを得たとは書かない）
		assert.match(
			html,
			/イベントカレンダー◱が載せた情報です（ご本人の掲載ではありません）/,
		);
		assert.doesNotMatch(html, /許しを得て/);
		const edit = `/e/${id}/edit`;
		assert.equal((await get(edit, { cookie: SESSION })).status, 404);
		assert.equal((await get(edit, { cookie: ADMIN })).status, 200);
		const saved = await post(
			`${edit}?/save`,
			{ ...proxy, title: "空き家の会（改）" },
			{ cookie: ADMIN },
		);
		assert.equal(saved.status, 303);
		assert.equal((await json(`/api/events/${id}`)).title, "空き家の会（改）");
		// ハコのページから来たら、はじめから「ほかの人の会」に印が付いている（付け忘れると運営者が主催になる）
		const fresh = await (
			await get("/new?space=smoke_vacant", { cookie: ADMIN })
		).text();
		assert.match(fresh, /name="postedBySpace"[^>]*checked/);
		const own = await (await get("/new?space=smoke_house")).text();
		assert.doesNotMatch(own, /name="postedBySpace"[^>]*checked/);
		// 印を付け忘れて運営者が主催になった会は、あとからほかの人の会に変えられる
		const { postedBySpace, ...mine } = proxy;
		const wrong = await post(
			"/new?/save",
			{ ...mine, description: "説明", locationName: "奥の部屋" },
			{ cookie: ADMIN },
		);
		const wrongId = /^\/e\/([a-z0-9]+)/.exec(
			wrong.headers.get("location"),
		)?.[1];
		assert.equal((await json(`/api/events/${wrongId}`)).hosts.length, 1);
		const made = await post(
			`/e/${wrongId}/edit?/makeOthers`,
			{},
			{ cookie: ADMIN },
		);
		assert.equal(made.status, 200);
		const fixed = await json(`/api/events/${wrongId}`);
		assert.deepEqual(fixed.hosts, []);
		assert.equal(fixed.byOperator, true);
		assert.equal(fixed.description, null);
		assert.equal(fixed.locationName, null);
		// 管理していないハコで開く自分の会は、変えられない
		const theirs = await post("/new?/save", { ...mine, visibility: "public" });
		const theirsId = /^\/e\/([a-z0-9]+)/.exec(
			theirs.headers.get("location"),
		)?.[1];
		const refused = await post(`/e/${theirsId}/edit?/makeOthers`, {});
		assert.equal(refused.status, 400);
		assert.equal((await json(`/api/events/${theirsId}`)).hosts.length, 1);
		await post(`/e/${theirsId}/edit?/delete`, {});
		// 店の許しを得て載せるので、元の告知の URL が無くてもよい
		const { url, ...noUrl } = proxy;
		const bare = await post("/new?/save", noUrl, { cookie: ADMIN });
		assert.equal(bare.status, 303);
		assert.match(
			await (await get("/me", { cookie: ADMIN })).text(),
			/空き家の会/,
		);
	},
);

const ng = { kind: "ng", a: "@smoke_house", b: "@smoke_test" };
check("主催どうしの関係のメモは、ページの管理者にだけ見える", async () => {
	const added = await post("/@smoke_house/moderation?/add", ng);
	assert.equal(added.status, 200);
	const page = await get("/@smoke_house/moderation", { cookie: SESSION });
	assert.equal(page.status, 200);
	assert.equal(cacheControl(page), "private, no-store");
	assert.match(await page.text(), /@smoke_test/);
	// 管理者でない人には、無いページ。未ログインは /login へ
	assert.equal(
		(await get("/@smoke_house/moderation", { cookie: GUEST })).status,
		404,
	);
	assert.equal((await get("/@smoke_house/moderation")).status, 303);
	assert.equal(
		(await post("/@smoke_house/moderation?/add", ng, { cookie: GUEST })).status,
		404,
	);
	// 公開の出口と書き出しには出ない
	for (const path of ["/@smoke_house", "/api/actors/smoke_house"])
		assert.doesNotMatch(await (await get(path)).text(), /共演|sealed/, path);
	const exported = await get("/me/export.json", { cookie: SESSION });
	assert.doesNotMatch(await exported.text(), /共演|sealed/);
});

check("メモに書けるのは、主催として載っているページだけ", async () => {
	// ログインしただけの人（客かもしれない）は書けない
	const guest = await post("/@smoke_house/moderation?/add", {
		kind: "authority",
		a: "@smoke_guest",
	});
	assert.equal(guest.status, 400);
	// @ID でない名前の自由記述も書けない
	const free = await post("/@smoke_house/moderation?/add", {
		kind: "authority",
		a: "山田さん",
	});
	assert.equal(free.status, 400);
});

check("メモは D1 に封じて置かれ、消せる", async () => {
	const dir = `${STATE}/v3/d1/miniflare-D1DatabaseObject`;
	const rows = readdirSync(dir)
		.filter((f) => f.endsWith(".sqlite"))
		.flatMap((f) => {
			const db = new DatabaseSync(`${dir}/${f}`, { readOnly: true });
			try {
				return db.prepare("SELECT id, sealed FROM host_moderations").all();
			} catch {
				return [];
			} finally {
				db.close();
			}
		});
	assert.equal(rows.length, 1);
	assert.doesNotMatch(rows[0].sealed, /ng|a1|smoke/);
	const removed = await post("/@smoke_house/moderation?/remove", {
		id: rows[0].id,
	});
	assert.equal(removed.status, 200);
	const page = await get("/@smoke_house/moderation", { cookie: SESSION });
	assert.doesNotMatch(await page.text(), /@smoke_test/);
});

// 落書きを残す（ログイン不要）
const draw = (body) =>
	get("/api/graffiti", {
		method: "POST",
		headers: { origin: BASE, "content-type": "application/json" },
		body: JSON.stringify(body),
	});

check("落書きは共有の地面に残り、上塗りで消せる札が付く", async () => {
	assert.equal((await draw({ d: "c0 10,20 30,40" })).status, 201);
	const res = await get("/api/graffiti");
	assert.equal(res.headers.get("cache-tag"), "data");
	assert.deepEqual(
		(await res.json()).map((s) => s.d),
		["c0 10,20 30,40"],
	);
	// 上塗りの印は、描く人からは送れない
	assert.equal((await draw({ d: "x" })).status, 400);
	assert.equal((await get("/api/graffiti?wall=../x")).status, 400);
});

check(
	"ページの壁ははじめから開いていて、管理者が上塗りと閉じるができる",
	async () => {
		const page = async () => (await json("/api/actors/smoke_house")).actor;
		const { id } = await page();
		const wall = `a-${id}`;
		const lines = async () =>
			(await json(`/api/graffiti?wall=${wall}`)).map((s) => s.d);
		// 開けなくても、はじめから描ける
		assert.equal((await page()).wall, wall);
		assert.equal((await draw({ d: "m1 1,1", wall })).status, 201);
		assert.deepEqual(await lines(), ["m1 1,1"]);
		// 共有の地面とは混ざらない
		assert(!(await json("/api/graffiti")).some((s) => s.d === "m1 1,1"));
		// 管理者でない人は閉じられない
		assert.equal(
			(await post("/@smoke_house/edit?/wall", {}, { cookie: GUEST })).status,
			404,
		);
		assert.equal((await page()).wall, wall);
		// 上塗りすると、前の線は配られず、塗った印だけが残る。その上にはまた描ける
		assert.equal((await post("/@smoke_house/edit?/paint", {})).status, 200);
		assert.deepEqual(await lines(), ["x"]);
		assert.equal((await draw({ d: "p2 5,5", wall })).status, 201);
		assert.deepEqual(await lines(), ["x", "p2 5,5"]);
		// 閉じると描けなくなり、開け直しても前の線は出ない
		assert.equal((await post("/@smoke_house/edit?/wall", {})).status, 200);
		assert.equal((await page()).wall, null);
		assert.equal((await draw({ d: "m1 1,1", wall })).status, 404);
		assert.equal(
			(await post("/@smoke_house/edit?/wall", { open: "1" })).status,
			200,
		);
		assert.equal((await page()).wall, wall);
		assert.deepEqual(await lines(), ["x"]);
	},
);

check("会の壁は、編集できる人だけが開け閉めと上塗りをできる", async () => {
	assert.equal(
		(await post(`/e/${first}/edit?/wall`, { open: "1" }, { cookie: GUEST }))
			.status,
		404,
	);
	assert.equal(
		(await post(`/e/${first}/edit?/wall`, { open: "1" })).status,
		200,
	);
	const wall = `e-${first}`;
	assert.equal((await json(`/api/events/${first}`)).wall, wall);
	assert.equal((await draw({ d: "s3 9,9", wall })).status, 201);
	assert.equal((await post(`/e/${first}/edit?/paint`, {})).status, 200);
	assert.deepEqual(
		(await json(`/api/graffiti?wall=${wall}`)).map((s) => s.d),
		["x"],
	);
});

check("自分のデータを JSON で書き出せる", async () => {
	const res = await get("/me/export.json", { cookie: SESSION });
	assert.equal(res.status, 200);
	assert.equal(cacheControl(res), "private, no-store");
	const doc = await res.json();
	assert.equal(doc.pages[0].handle, "smoke_test");
	// 煙の会の 4 回と、屋上の会、ハコに載せた借りる人の会、家の会、三日の会、内緒の会
	assert.equal(doc.events.length, 9);
	assert.equal(doc.events.filter((e) => e.postedBySpace).length, 1);
	assert(doc.events.some((e) => e.room === "屋上"));
	assert.equal(doc.events.filter((e) => e.repeat === "FREQ=WEEKLY").length, 2);
});

check("ハコは団体（界隈）に入れて、団体のページに会が並ぶ", async () => {
	assert.equal(
		(
			await post("/spaces/new", {
				handle: "smoke_scene",
				name: "煙の界隈",
				kind: "group",
			})
		).status,
		303,
	);
	// 作った団体は、丸いアイコンを上げて替えられる。外すと頭文字に戻る。人のページには無い（ログイン元から写す）
	const upAvatar = (handle) => {
		const body = new FormData();
		body.set("avatar", new File(["png"], "icon.png", { type: "image/png" }));
		return get(`/@${handle}/edit?/avatar`, {
			method: "POST",
			cookie: SESSION,
			headers: { origin: BASE },
			body,
		});
	};
	assert.equal((await upAvatar("smoke_scene")).status, 200);
	const sceneIcon = (await json("/api/actors/smoke_scene")).actor.avatarUrl;
	assert.match(sceneIcon, /^\/i\/avatars\//);
	assert.equal((await get(sceneIcon)).status, 200);
	assert.equal(
		(await post("/@smoke_scene/edit?/removeAvatar", {})).status,
		200,
	);
	assert.equal(
		(await json("/api/actors/smoke_scene")).actor.avatarUrl ?? null,
		null,
	);
	assert.equal((await get(sceneIcon)).status, 404);
	assert.equal((await upAvatar("smoke_test")).status, 404);
	const join = (group, opts) =>
		post("/@smoke_kept/edit?/group", { group }, { cookie: KEEPER, ...opts });
	// ハコの管理者でない人、人のページは断る
	assert.equal((await join("@smoke_scene", { cookie: GUEST })).status, 404);
	assert.equal(
		(await post("/@smoke_test/edit?/group", { group: "@smoke_scene" })).status,
		404,
	);
	// 団体でないページ、無いページには入れない
	assert.equal((await join("@smoke_house")).status, 400);
	assert.equal((await join("@smoke_nowhere")).status, 400);
	assert.equal((await join("@smoke_scene")).status, 200);
	const kept = await json("/api/actors/smoke_kept");
	assert.deepEqual(
		kept.actor.groups.map((g) => g.handle),
		["smoke_scene"],
	);
	assert(kept.events.length > 0);
	const scene = await json("/api/actors/smoke_scene");
	assert.deepEqual(
		scene.actor.spaces.map((s) => s.handle),
		["smoke_kept"],
	);
	for (const e of kept.events) assert(scene.events.some((x) => x.id === e.id));
	// ハコの一覧にも、入っている団体が付く（一覧の上の帯に使う）
	const listedSpaces = await json("/api/spaces");
	assert.deepEqual(
		listedSpaces
			.find((x) => x.handle === "smoke_kept")
			.groups.map((g) => g.handle),
		["smoke_scene"],
	);
	assert.deepEqual(
		listedSpaces.find((x) => x.handle === "smoke_house").groups,
		[],
	);
	// 団体の側から外せる（団体の管理者だけ）
	const drop = (opts) =>
		post("/@smoke_scene/edit?/dropSpace", { space: "smoke_kept" }, opts);
	assert.equal((await drop({ cookie: KEEPER })).status, 404);
	assert.equal((await drop()).status, 200);
	const after = await json("/api/actors/smoke_scene");
	assert.deepEqual(after.actor.spaces, []);
	assert.deepEqual(after.events, []);
	assert.deepEqual((await json("/api/actors/smoke_kept")).actor.groups, []);
	// ハコの側から、空で保存しても抜けられる
	assert.equal((await join("@smoke_scene")).status, 200);
	assert.equal((await join("")).status, 200);
	assert.deepEqual((await json("/api/actors/smoke_kept")).actor.groups, []);
});

check(
	"取り込みで入った界隈は、引き取ったあともそのまま保存できる",
	async () => {
		const join = (handle, group, cookie) =>
			post(`/@${handle}/edit?/group`, { group }, { cookie });
		// 管理者のいない団体に、いま入っているハコは、欄をそのまま保存できる
		assert.equal((await join("smoke_shop", "@smoke_orphan", SHOP)).status, 200);
		assert.deepEqual(
			(await json("/api/actors/smoke_shop")).actor.groups.map((g) => g.handle),
			["smoke_orphan"],
		);
		// ハコは、いくつもの団体に入れる（@ID を空白で区切って並べる）。どちらの団体のページにも並ぶ
		assert.equal(
			(await join("smoke_shop", "@smoke_orphan @smoke_scene", SHOP)).status,
			200,
		);
		assert.deepEqual(
			(await json("/api/actors/smoke_shop")).actor.groups
				.map((g) => g.handle)
				.sort(),
			["smoke_orphan", "smoke_scene"],
		);
		for (const g of ["smoke_orphan", "smoke_scene"])
			assert(
				(await json(`/api/actors/${g}`)).actor.spaces.some(
					(s) => s.handle === "smoke_shop",
				),
				g,
			);
		// 1 つだけ残して保存すると、外した団体からだけ抜ける
		assert.equal((await join("smoke_shop", "@smoke_orphan", SHOP)).status, 200);
		assert.deepEqual(
			(await json("/api/actors/smoke_shop")).actor.groups.map((g) => g.handle),
			["smoke_orphan"],
		);
		// 入っていないハコは、管理者のいない団体には入れない
		assert.equal(
			(await join("smoke_kept", "@smoke_orphan", KEEPER)).status,
			400,
		);
	},
);

check(
	"公式の Misskey をつないでいる人は、団体のページを引き取れる",
	async () => {
		// sources.ts に控えた公式の Misskey（Misskey_bar@misskey.io）で照らす
		const page = await (await get("/claim/misskey_bar")).text();
		assert.match(page, /@Misskey_bar@misskey\.io/);
		// その Misskey をつないでいない人は断る
		assert.equal(
			(await post("/claim/misskey_bar", {}, { cookie: GUEST })).status,
			403,
		);
		assert.equal(
			(await post("/claim/misskey_bar", {}, { cookie: SHOP })).status,
			303,
		);
		assert.equal(
			(await get("/@misskey_bar/edit", { cookie: SHOP })).status,
			200,
		);
	},
);

check(
	"会も団体（界隈）に入れて、ハコをまたいで団体のページに並ぶ",
	async () => {
		// 客が、毎週の会を開ける
		const res = await post(
			"/new?/save",
			{
				title: "煙のまとめの会",
				date: day(2),
				startTime: "20:00",
				status: "published",
				repeat: "weekly",
				repeatUntil: day(9),
			},
			{ cookie: GUEST },
		);
		const id = /^\/e\/([a-z0-9]+)\?opened$/.exec(
			res.headers.get("location"),
		)?.[1];
		assert(id, `転送先: ${res.headers.get("location")}`);
		const setGroup = (group, opts) =>
			post(`/e/${id}/group`, { group }, { cookie: GUEST, ...opts });
		// 会を直せない人は入れられない。団体でないページ、無いページには入れない
		assert.equal(
			(await setGroup("@smoke_scene", { cookie: KEEPER })).status,
			404,
		);
		assert.equal((await setGroup("@smoke_house")).status, 400);
		assert.equal((await setGroup("@smoke_nowhere")).status, 400);
		assert.equal((await setGroup("@smoke_scene")).status, 303);
		const event = await json(`/api/events/${id}`);
		assert.equal(event.group.handle, "smoke_scene");
		// 繰り返しの回は、どれも団体のページに並ぶ
		const inScene = async () =>
			(await json("/api/actors/smoke_scene")).events.filter(
				(e) => e.title === "煙のまとめの会",
			).length;
		assert.equal(await inScene(), 2);
		// 団体はタグになる: 一覧を ?group= で絞れて、タグの並びに会の数つきで出る
		const tagged = await json("/api/events?group=smoke_scene");
		assert.equal(tagged.length, 2);
		assert(tagged.every((e) => e.title === "煙のまとめの会"));
		const tags = await json("/api/groups");
		assert.equal(tags.find((t) => t.handle === "smoke_scene").upcoming, 2);
		for (const path of [
			"/events",
			"/events/wall",
			"/events/calendar",
			"/spaces",
		]) {
			const page = await get(`${path}?group=smoke_scene`);
			assert.equal(page.status, 200, path);
		}
		assert.match(
			await (await get("/events?group=smoke_scene")).text(),
			/煙のまとめの会/,
		);
		// 団体でないページや、無いタグでは絞れない
		assert.equal((await get("/api/events?group=smoke_house")).status, 404);
		assert.equal((await get("/events?group=smoke_nowhere")).status, 404);
		// 団体の管理者は、会を直せなくても外せる
		assert.equal((await setGroup("", { cookie: SESSION })).status, 303);
		assert.equal(await inScene(), 0);
		assert.equal((await json(`/api/events/${id}`)).group, null);
		// 外したあとは、団体の管理者には触れない
		assert.equal((await setGroup("", { cookie: SESSION })).status, 404);
	},
);

check("ハコの予定表は、読めるものだけつなげる", async () => {
	const connect = (calendar, opts) =>
		post("/@smoke_house/edit?/calendar", { calendar }, opts);
	// 管理者でない人と、人のページは断る
	assert.equal((await connect("a@gmail.com", { cookie: GUEST })).status, 404);
	assert.equal(
		(await post("/@smoke_test/edit?/calendar", { calendar: "a@gmail.com" }))
			.status,
		404,
	);
	// 予定表の URL でないもの、読めない予定表
	assert.equal((await connect("うちの予定表")).status, 400);
	assert.equal((await connect("https://calendar.invalid/a.ics")).status, 400);
	// 空で保存すると外れる
	assert.equal((await connect("")).status, 200);
	// 実在の公開 iCal（外へ取りに行く）
	if (process.env.SMOKE_CALENDAR) {
		const res = await connect(process.env.SMOKE_CALENDAR);
		assert.equal(res.status, 200);
		assert.match(await res.text(), /この先の [1-9]\d* 件の会を写しました/);
	}
});

check(
	"自分の会を載せないと決められるのは、X で本人と確かめた人だけ",
	async () => {
		assert.match(await (await get("/takedown")).text(), /自分の会を載せない/);
		// X をつないでいない人は断る。会は残る
		assert.equal((await post("/takedown?/stop", {})).status, 403);
		assert.equal((await post("/takedown?/resume", {})).status, 403);
		assert.equal((await get("/e/smkcmxxxxx")).status, 200);
	},
);

check("写した会は、告知に書かれた X の本人だけが引き取れる", async () => {
	// 告知が X のアカウントの会にだけ、入口が出る
	const page = await (await get("/e/smkcmxxxxx")).text();
	assert.match(page, /\/e\/smkcmxxxxx\/claim/);
	assert.match(await (await get("/e/smkcmxxxxx/claim")).text(), /@smoke_x/);
	assert.doesNotMatch(await (await get("/e/smkcmyyyyy")).text(), /\/claim"/);
	const other = await get("/e/smkcmyyyyy/claim");
	assert.equal(other.status, 303);
	assert.equal(other.headers.get("location"), "/e/smkcmyyyyy");
	// その X をつないでいない人は断る。会は写した会のまま（直せない）
	assert.equal((await post("/e/smkcmxxxxx/claim", {})).status, 403);
	assert.equal(
		(await get("/e/smkcmxxxxx/edit", { cookie: SESSION })).status,
		404,
	);
});

check(
	"写した会の告知の URL は、そのハコの管理者と運営者だけが差し替えられる",
	async () => {
		const note = "https://misskey.invalid/notes/abcdefgh12";
		const replace = (id, url, cookie) =>
			post(`/e/${id}/url?/save`, { url }, { cookie });
		const urlOf = async (id) => (await json(`/api/events/${id}`)).url;
		// 関係のない人と、よその店の管理者は替えられない
		assert.equal(
			(await get("/e/smkcmzzzzz/url", { cookie: GUEST })).status,
			404,
		);
		assert.equal((await replace("smkcmzzzzz", note, GUEST)).status, 404);
		assert.equal((await replace("smkcmxxxxx", note, KEEPER)).status, 404);
		// その店の管理者は替えられる。URL でないものは断る
		assert.equal(
			(await replace("smkcmzzzzz", "うちの告知", KEEPER)).status,
			400,
		);
		assert.equal((await replace("smkcmzzzzz", note, KEEPER)).status, 303);
		assert.equal(await urlOf("smkcmzzzzz"), note);
		// 運営者は、管理者のいない店の会も替えられる
		const tweet = "https://x.com/smoke_y/status/1";
		assert.equal((await replace("smkcmyyyyy", tweet, ADMIN)).status, 303);
		assert.equal(await urlOf("smkcmyyyyy"), tweet);
		// 替えた先が X のアカウントなら、その本人が引き取れるようになる
		assert.match(await (await get("/e/smkcmyyyyy/claim")).text(), /@smoke_y/);
		// 空にすると、予定表から拾った URL に戻る
		assert.equal((await replace("smkcmzzzzz", "", KEEPER)).status, 303);
		assert.equal(await urlOf("smkcmzzzzz"), "https://example.invalid/");
		// 本人の会は、編集画面で書く
		assert.equal((await get(`/e/${first}/url`, { cookie: ADMIN })).status, 404);
	},
);

check(
	"ログインしていない人の POST は、書き込みと数えず /login へ送る",
	async () => {
		const res = await post("/new?/save", { title: "x" }, { cookie: "" });
		assert.equal(res.status, 303);
		assert.match(res.headers.get("location"), /^\/login/);
	},
);

check("Service Worker とオフラインのページを配る", async () => {
	assert.equal((await get("/service-worker.js")).status, 200);
	assert.equal((await get("/offline")).status, 200);
});

check("アカウントを消すと、上げた画像も R2 から消える", async () => {
	// カードは /i では配らないので、フライヤーとページの写真で確かめる
	const shown = LEAVER_MEDIA.filter((k) => !k.startsWith("cards/"));
	for (const key of shown) assert.equal((await get(`/i/${key}`)).status, 200);
	const res = await post("/me?/deleteAccount", {}, { cookie: LEAVER });
	assert.equal(res.status, 303, await res.text());
	assert.equal((await get("/e/smkleaving")).status, 404);
	assert.equal((await get("/@smoke_leaver")).status, 404);
	for (const key of shown) assert.equal((await get(`/i/${key}`)).status, 404);
});

check("無い画像は 404", async () => {
	assert.equal((await get("/i/nope/x.jpg?w=480")).status, 404);
});

check("通知の届け先は、ログイン中の人だけが控えられ、消せる", async () => {
	const subscription = {
		endpoint: "https://fcm.googleapis.com/fcm/send/smoke",
		keys: {
			p256dh:
				"BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
			auth: "BTBZMqHH6r4Tts7J_aSIgg",
		},
	};
	const send = (method, body, cookie = SESSION) =>
		get("/api/push", {
			method,
			cookie,
			headers: { origin: BASE, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	const dir = `${STATE}/v3/d1/miniflare-D1DatabaseObject`;
	const count = () =>
		readdirSync(dir)
			.filter((f) => f.endsWith(".sqlite"))
			.flatMap((f) => {
				const db = new DatabaseSync(`${dir}/${f}`, { readOnly: true });
				try {
					return db.prepare("SELECT endpoint FROM push_subscriptions").all();
				} catch {
					return [];
				} finally {
					db.close();
				}
			}).length;
	assert.equal((await send("POST", subscription, "")).status, 401);
	// 配り先でない宛先は控えない
	assert.equal(
		(await send("POST", { ...subscription, endpoint: `${BASE}/x` })).status,
		400,
	);
	assert.equal((await send("POST", subscription)).status, 200);
	assert.equal((await send("POST", subscription)).status, 200);
	assert.equal(count(), 1);
	// ほかの人には消せない
	await send("DELETE", { endpoint: subscription.endpoint }, GUEST);
	assert.equal(count(), 1);
	assert.equal(
		(await send("DELETE", { endpoint: subscription.endpoint })).status,
		200,
	);
	assert.equal(count(), 0);
});

check("ログアウトで、表示専用の Cookie が消える", async () => {
	const res = await post("/logout", {}, { cookie: `${SESSION}; me=x` });
	assert.equal(res.status, 303);
	assert.match(res.headers.get("set-cookie") ?? "", /me=; .*Max-Age=0/);
});

check(
	"運営者は、引き取られたページの中身を直せる（管理者・予定表・壁は触れない）",
	async () => {
		const opts = { cookie: ADMIN };
		const page = await get("/@smoke_kept/edit", opts);
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.match(html, /運営者として/);
		assert.doesNotMatch(html, /\?\/addMember|\?\/calendar|\?\/wall/);
		const saved = await post(
			"/@smoke_kept/edit?/profile",
			{ name: "引き取った店", url: "https://example.invalid/kept" },
			opts,
		);
		assert.equal(saved.status, 303);
		const { actor } = await json("/api/actors/smoke_kept");
		assert.equal(actor.url, "https://example.invalid/kept");
		for (const [action, fields] of [
			["addMember", { person: "smoke_guest" }],
			["removeMember", { userId: "u4" }],
			["calendar", { calendar: "" }],
			["wall", { open: "1" }],
			["paint", {}],
		])
			assert.equal(
				(await post(`/@smoke_kept/edit?/${action}`, fields, opts)).status,
				404,
				action,
			);
		// 管理者のいないハコは、運営者がポスターだけ替えられる（紹介と写真は取り込みが書き戻すので、触らせない）
		const vacant = await get("/@smoke_vacant/edit", opts);
		assert.equal(vacant.status, 200);
		const vacantHtml = await vacant.text();
		assert.match(vacantHtml, /\?\/poster/);
		assert.doesNotMatch(vacantHtml, /\?\/profile|\?\/header|見られた数/);
		for (const action of ["profile", "header", "removeHeader", "removeAvatar"])
			assert.equal(
				(await post(`/@smoke_vacant/edit?/${action}`, { name: "空き家" }, opts))
					.status,
				404,
				action,
			);
		// ポスターは何枚も貼れる（メニュー表や QR コードも合わせて）。外すのは、選んだ 1 枚だけ
		for (const name of ["menu.png", "qr.png"]) {
			const body = new FormData();
			body.set("poster", new File(["png"], name, { type: "image/png" }));
			const res = await get("/@smoke_vacant/edit?/poster", {
				method: "POST",
				cookie: opts.cookie,
				headers: { origin: BASE },
				body,
			});
			assert.equal(res.status, 200, name);
		}
		const posted = (await json("/api/actors/smoke_vacant")).actor.posterUrls;
		assert.equal(posted.length, 2);
		// 並べ替えられる（2 枚目を前へ）
		await post(
			"/@smoke_vacant/edit?/movePoster",
			{ key: posted[1].replace("/i/", "") },
			opts,
		);
		const pinned = (await json("/api/actors/smoke_vacant")).actor.posterUrls;
		assert.deepEqual(pinned, [posted[1], posted[0]]);
		assert.equal(
			(
				await post(
					"/@smoke_vacant/edit?/removePoster",
					{ key: pinned[0].replace("/i/", "") },
					opts,
				)
			).status,
			200,
		);
		assert.deepEqual(
			(await json("/api/actors/smoke_vacant")).actor.posterUrls,
			[pinned[1]],
		);
		assert.equal(
			(await post("/@smoke_vacant/edit?/removePoster", {}, opts)).status,
			200,
		);
		assert.equal(
			(await get("/@smoke_vacant/edit", { cookie: GUEST })).status,
			404,
		);
		// 人のページは、運営者にも開かない。ほかの人には、引き取られたページも開かない
		assert.equal((await get("/@smoke_guest/edit", opts)).status, 404);
		assert.equal(
			(await get("/@smoke_kept/edit", { cookie: GUEST })).status,
			404,
		);
	},
);

check(
	"ハコの管理者は、ページを自分で非公開にして、取り下げて、戻せる",
	async () => {
		const shown = async () => (await get("/api/actors/smoke_shop")).status;
		assert.match(
			await (await get("/takedown/smoke_shop", { cookie: SHOP })).text(),
			/非公開にする・取り下げる/,
		);
		// 管理者でも、控えた店のアカウントでもない人には決めさせない（店のアカウントを控えていないページなので、運営への連絡へ送る）
		const no = await post(
			"/takedown/smoke_shop?/private",
			{},
			{ cookie: GUEST },
		);
		assert.equal(no.status, 303);
		assert.match(no.headers.get("location"), /^\/contact\?kind=takedown/);
		assert.equal(await shown(), 200);
		const act = async (action) =>
			(await post(`/takedown/smoke_shop?/${action}`, {}, { cookie: SHOP }))
				.status;
		// 出ているページに、戻すものは無い
		assert.equal(await act("reopen"), 400);
		assert.equal(await act("private"), 200);
		assert.equal(await shown(), 404);
		assert.equal(await act("withdraw"), 200);
		assert.equal(await shown(), 404);
		assert.equal(await act("reopen"), 200);
		assert.equal(await shown(), 200);
	},
);

check(
	"店の X で引き取っただけの人は、自分のページが無くても、店のページを直せる",
	async () => {
		const opts = { cookie: SHOP };
		const me = await get("/me", opts);
		assert.equal(me.status, 200);
		assert.match(await me.text(), /店のアカウント[\s\S]*X で引き取った店/);
		const page = await get("/@smoke_shop/edit", opts);
		assert.equal(page.status, 200);
		// 管理者の欄には、ログインしたアカウントの名前で出る
		assert.match(await page.text(), /作った人[\s\S]*店のアカウント/);
		const saved = await post(
			"/@smoke_shop/edit?/profile",
			{ name: "X で引き取った店", region: "大阪府" },
			opts,
		);
		assert.equal(saved.status, 303);
		assert.equal((await json("/api/actors/smoke_shop")).actor.region, "大阪府");
		// ほかの人の会は主催を持たないので、自分のページを作らずに載せられる
		const lent = await post(
			"/new?/save",
			{
				title: "店が載せた会",
				date: day(3),
				startTime: "19:00",
				status: "published",
				space: "smoke_shop",
				postedBySpace: "on",
				url: "https://example.invalid/lent",
			},
			opts,
		);
		assert.equal(lent.status, 303);
		assert.match(lent.headers.get("location"), /^\/e\/[a-z0-9]+\?opened$/);
		assert.doesNotMatch(
			(await get("/me", opts)).headers.get("set-cookie") ?? "",
			/handle/,
		);
		// ハコの登録も、自分のページ無しで開く
		assert.equal((await get("/spaces/new", opts)).status, 200);
	},
);

check(
	"はじめての人は、開ける画面で自分のページも決めて、そのまま開けられる",
	async () => {
		const opts = { cookie: FIRST };
		const page = await get("/new", opts);
		assert.equal(page.status, 200);
		// ID の候補は X の ID、名前はログインしたアカウントのもの
		const html = await page.text();
		assert.match(html, /name="pageHandle"[^>]*value="smoke_first"/);
		assert.match(html, /name="pageName"[^>]*value="はじめての人"/);
		const event = {
			title: "はじめての会",
			date: day(4),
			startTime: "19:00",
			status: "published",
		};
		// 使えない ID は断り、会も作らない
		const bad = await post(
			"/new?/save",
			{ ...event, pageHandle: "smoke_test", pageName: "はじめての人" },
			opts,
		);
		assert.equal(bad.status, 400);
		assert.match(await bad.text(), /その ID は使われています/);
		// 空のままなら、X の ID とアカウントの名前（ログインの前に書いた人は、空のまま送れる）
		const res = await post(
			"/new?/save",
			{ ...event, pageHandle: "", pageName: "" },
			opts,
		);
		assert.equal(res.status, 303);
		const id = /^\/e\/([a-z0-9]+)\?opened$/.exec(
			res.headers.get("location"),
		)?.[1];
		assert(id, `転送先: ${res.headers.get("location")}`);
		const made = await json(`/api/events/${id}`);
		assert.deepEqual(
			made.hosts.map((h) => [h.handle, h.name]),
			[["smoke_first", "はじめての人"]],
		);
		// 2 度目からは、欄は出ない
		assert.doesNotMatch(await (await get("/new", opts)).text(), /pageHandle/);
	},
);

check("ハコは、都道府県を入れて作れる", async () => {
	const opts = { cookie: KEEPER };
	const res = await post(
		"/spaces/new",
		{
			kind: "space",
			handle: "smoke_fresh",
			name: "作りたての店",
			region: "京都府",
		},
		opts,
	);
	assert.equal(res.status, 303);
	assert.equal(res.headers.get("location"), "/@smoke_fresh/edit");
	assert.equal((await json("/api/actors/smoke_fresh")).actor.region, "京都府");
	// 読み取れない予定表は、作る前に断る
	const bad = await post(
		"/spaces/new",
		{
			kind: "space",
			handle: "smoke_nocal",
			name: "予定表の変な店",
			calendar: "これは URL ではない",
		},
		opts,
	);
	assert.equal(bad.status, 400);
	assert.equal((await get("/api/actors/smoke_nocal")).status, 404);
});

check("予定の一覧だけは、よそのサイトに貼れる", async () => {
	const res = await get("/@smoke_kept/embed");
	assert.equal(res.status, 200);
	assert.match(cacheControl(res), /public/);
	assert.equal(res.headers.get("x-frame-options"), null);
	assert.match(
		res.headers.get("content-security-policy") ?? "",
		/frame-ancestors \*/,
	);
	assert.match(await res.text(), /引き取った店の写した会/);
	const page = await get("/@smoke_kept");
	assert.equal(page.headers.get("x-frame-options"), "DENY");
	assert.match(
		page.headers.get("content-security-policy") ?? "",
		/frame-ancestors 'none'/,
	);
});
check("貼る一覧は、URL で暗い見た目にできる", async () => {
	const res = await get("/@smoke_kept/embed?theme=dark&flyers=0");
	assert.equal(res.status, 200);
	const html = await res.text();
	assert.doesNotMatch(html, /prefers-color-scheme/);
	assert.match(html, /webcal:\/\/[^"]+\/@smoke_kept\/feed\.ics/);
});

check(
	"予定をまとめて告知するページは、誰でも開けて検索に載らない",
	async () => {
		const res = await get("/@smoke_kept/schedule");
		assert.equal(res.status, 200);
		assert.match(await res.text(), /<meta name="robots" content="noindex"/);
	},
);

check(
	"見られた数は、ログインしていない人のぶんだけ数え、管理者にだけ見せる",
	async () => {
		const view = (cookie) =>
			get("/api/views", {
				method: "POST",
				cookie,
				headers: { origin: BASE, "content-type": "application/json" },
				body: JSON.stringify({ kind: "actor", key: "smoke_kept" }),
			});
		assert.equal((await view()).status, 204);
		assert.equal((await view(KEEPER)).status, 204);
		const edit = await (
			await get("/@smoke_kept/edit", { cookie: KEEPER })
		).text();
		assert.match(edit, /この 7 日に 1 回、30 日に 1 回/);
		assert.doesNotMatch(await (await get("/@smoke_kept")).text(), /見られた数/);
	},
);

check(
	"引き取った店のページには、検索エンジン向けの構造化データが付く",
	async () => {
		const html = await (await get("/@smoke_kept")).text();
		const [, ld] =
			/<script type="application\/ld\+json">(.+?)<\/script>/.exec(html) ?? [];
		assert.equal(JSON.parse(ld).name, "引き取った店");
	},
);

check("ページのタブは、2 段目に持つ（タイムラインは 2 段目なし）", async () => {
	for (const [path, current] of [
		["/@smoke_kept", "タイムライン"],
		["/@smoke_kept/wall", "フライヤー"],
		["/@smoke_kept/calendar", "カレンダー"],
	]) {
		const res = await get(path);
		assert.equal(res.status, 200, path);
		assert.match(cacheControl(res), /public/, path);
		const html = await res.text();
		assert.match(
			html,
			new RegExp(`<a href="[^"]*" aria-current="page"[^>]*>${current}</a>`),
			path,
		);
		// どのタブからも、ほかのタブへはパスで行く
		assert.match(html, /href="\/@smoke_kept\/wall"/, path);
		assert.doesNotMatch(html, /\?tab=/, path);
	}
	assert.equal((await get("/@smoke_kept/nope")).status, 404);
});

check(
	"ハコの管理者は、開け方の案内と空きを出す曜日を決められ、外すこともできる",
	async () => {
		const save = (fields) =>
			post(
				"/@smoke_kept/edit?/profile",
				{ name: "引き取った店", ...fields },
				{ cookie: KEEPER },
			);
		assert.equal(
			(await save({ hostGuide: "1 日 5,000 円", openDays: "135" })).status,
			303,
		);
		let { actor } = await json("/api/actors/smoke_kept");
		assert.equal(actor.hostGuide, "1 日 5,000 円");
		assert.equal(actor.openDays, "135");
		assert.match(await (await get("/@smoke_kept")).text(), /1 日 5,000 円/);
		assert.equal((await save({ hostGuide: "", openDays: "" })).status, 303);
		({ actor } = await json("/api/actors/smoke_kept"));
		assert.equal(actor.openDays, null);
	},
);

let failed = 0;
try {
	for (let i = 0; ; i++) {
		try {
			if ((await fetch(`${BASE}/terms`)).ok) break;
		} catch {}
		if (i > 120) throw new Error(`サーバーが立ち上がりません\n${log}`);
		await new Promise((r) => setTimeout(r, 500));
	}
	for (const [name, fn] of checks) {
		try {
			await fn();
			console.log(`✓ ${name}`);
		} catch (e) {
			failed++;
			console.error(
				`✗ ${name}\n  ${String(e.message).replaceAll("\n", "\n  ")}`,
			);
		}
	}
} finally {
	stop();
}
if (failed) {
	console.error(`\n${failed} 件が通りませんでした`);
	process.exit(1);
}
console.log(`\n${checks.length} 件すべて通りました`);
process.exit(0);

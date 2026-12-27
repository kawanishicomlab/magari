import { env } from "cloudflare:workers";
import {
	and,
	asc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	like,
	lt,
	ne,
	notLike,
	or,
} from "drizzle-orm";
import { detectArea } from "#lib/area.ts";
import { cardKeys } from "#lib/card.ts";
import { eventDays } from "#lib/date.ts";
import { parsePost } from "#lib/post-embed.ts";
import { mediaUrl } from "#lib/types.ts";
import { optedOut } from "../announce.ts";
import type { Db } from "../db/index.ts";
import {
	actorGroups,
	actorMembers,
	actors,
	eventHosts,
	events,
} from "../db/schema.ts";
import { deleteMedia } from "../media.ts";
import { listBlockedHandles, listBlockedTitles } from "../moderation.ts";
import { listOptOuts } from "../opt-out.ts";
import { putPostFlyers } from "../post-flyer.ts";
import { setHeaderKey } from "../spaces.ts";
import { alertCalendar, shouldAlert } from "./alert.ts";
import { fetchBloomingCamp, isBloomingCamp } from "./bloomingcamp";
import { fetchFreecalend, freecalendMemNo, IMPORTER_UA } from "./freecalend";
import { type IcsCalendar, parseIcs } from "./ics";
import { fetchNantokabar, isNantokabar } from "./nantokabar";
import {
	allDays,
	describedFee,
	describedTime,
	describedTitle,
	descriptionText,
	expandOccurrences,
	hostHandleUrl,
	inferStoreHours,
	inheritInSeries,
	type PostFacts,
	parseEdenTitle,
	plainDescription,
	postFacts,
	storeHoursFor,
	titleBlocked,
	titleClosed,
	titleGroup,
	unwrapUrl,
} from "./normalize";
import { SOURCES, type Source, sourceGroups } from "./sources";
import { fetchTimetree, timetreeAlias } from "./timetree";

const DAY_MS = 86_400_000;
const ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

// 取り込み元 + UID + 回から決まる ID。再取り込みで同じ会が同じ ID になる。
async function stableId(key: string): Promise<string> {
	const buf = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(key),
	);
	return [...new Uint8Array(buf).slice(0, 10)]
		.map((b) => ID_ALPHABET[b % ID_ALPHABET.length])
		.join("");
}

type Row = typeof events.$inferInsert;

// 予定表を読めなかった（公開されていない、iCal でない、応答が遅い・大きすぎる）
export class CalendarFetchError extends Error {}

// 予定表の URL は管理者が入れるので、時間と大きさを切って読む
const FETCH_TIMEOUT_MS = 15_000;
const MAX_ICS_BYTES = 10 * 1024 * 1024;

async function fetchIcs(url: string): Promise<IcsCalendar> {
	const res = await fetch(url, {
		headers: { "user-agent": IMPORTER_UA },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > MAX_ICS_BYTES) {
			await reader.cancel();
			throw new Error("大きすぎる");
		}
		text += decoder.decode(value, { stream: true });
	}
	text += decoder.decode();
	if (!text.includes("BEGIN:VCALENDAR")) throw new Error("iCal ではない");
	return parseIcs(text);
}

// 公開 iCal か、フリカレ（freecalend.com）か、TimeTree の公開カレンダーか、なんとかBAR・Blooming Camp の予定のページか
async function fetchCalendar(
	url: string,
	from: Date,
	to: Date,
	shop?: string,
): Promise<IcsCalendar> {
	try {
		if (freecalendMemNo(url)) return await fetchFreecalend(url, from, to, shop);
		if (timetreeAlias(url)) return await fetchTimetree(url, from, to);
		if (isNantokabar(url)) return await fetchNantokabar(from, to);
		if (isBloomingCamp(url)) return await fetchBloomingCamp();
		return await fetchIcs(url);
	} catch (e) {
		throw new CalendarFetchError(String(e));
	}
}

// 取り込み元のページは名前・公式へのリンク・エリアと、X のアイコン、公式ページの店の写真。紹介文は
// 見本を出す環境（IMPORT_SAMPLES=1。開発だけ）でしか写さない
const withSamples = () => env.IMPORT_SAMPLES === "1";

// 引き取られたページ（管理者がいる）は本人のものなので、取り込みでは書き換えない。会だけを写す
async function managedActorId(db: Db, handle: string): Promise<string | null> {
	const [row] = await db
		.select({ id: actors.id })
		.from(actors)
		.innerJoin(actorMembers, eq(actorMembers.actorId, actors.id))
		.where(eq(actors.handle, handle))
		.limit(1);
	return row?.id ?? null;
}

// 告知のページが無い会のリンク先。ウェブサイトの無い店は Instagram、それも無ければ X
const officialUrl = (a: Source["actor"]) =>
	a.url ??
	(a.instagram
		? `https://www.instagram.com/${a.instagram}/`
		: a.xHandle
			? `https://x.com/${a.xHandle}`
			: null);

async function upsertActor(
	db: Db,
	src: Source,
): Promise<{ id: string; headerKey: string | null; avatarUrl: string | null }> {
	const a = src.actor;
	const summary = withSamples() ? { summary: a.summary } : {};
	const [row] = await db
		.insert(actors)
		.values({
			handle: a.handle,
			kind: a.kind,
			name: a.name,
			...summary,
			url: a.url ?? null,
			links: a.links ?? [],
			xHandle: a.xHandle ?? null,
			misskey: a.misskey ?? null,
			instagram: a.instagram ?? null,
			floorPlan: a.floorPlan ?? null,
			address: a.address ?? null,
			visibility: a.visibility ?? "public",
			region: src.area ?? null,
			calendarUrl: src.calendar ?? null,
		})
		.onConflictDoUpdate({
			target: actors.handle,
			set: {
				name: a.name,
				...summary,
				url: a.url ?? null,
				links: a.links ?? [],
				xHandle: a.xHandle ?? null,
				misskey: a.misskey ?? null,
				instagram: a.instagram ?? null,
				floorPlan: a.floorPlan ?? null,
				address: a.address ?? null,
				visibility: a.visibility ?? "public",
				region: src.area ?? null,
				calendarUrl: src.calendar ?? null,
				updatedAt: new Date(),
			},
		})
		.returning({
			id: actors.id,
			headerKey: actors.headerKey,
			avatarUrl: actors.avatarUrl,
		});
	if (a.kind === "space") await syncGroups(db, row.id, sourceGroups(src));
	return row;
}

// ハコの界隈を、控えに揃える。控えの団体（sources.ts にある団体）のうち、書いてあるものに入れ、書いていないものからは外す。
// 控えに無い団体（管理者が自分で入ったもの）には触らない。団体のページがまだ無ければ入れず、次の取り込みで入る
async function syncGroups(
	db: Db,
	spaceId: string,
	handles: string[],
): Promise<void> {
	const known = SOURCES.filter((s) => s.actor.kind === "group").map(
		(s) => s.actor.handle,
	);
	const groups = await db
		.select({ id: actors.id, handle: actors.handle })
		.from(actors)
		.where(and(inArray(actors.handle, known), eq(actors.kind, "group")));
	const wanted = groups.filter((g) => handles.includes(g.handle));
	const dropped = groups.filter((g) => !handles.includes(g.handle));
	if (dropped.length)
		await db.delete(actorGroups).where(
			and(
				eq(actorGroups.actorId, spaceId),
				inArray(
					actorGroups.groupId,
					dropped.map((g) => g.id),
				),
			),
		);
	if (wanted.length)
		await db
			.insert(actorGroups)
			.values(wanted.map((g) => ({ actorId: spaceId, groupId: g.id })))
			.onConflictDoNothing();
}

// 取り込み元の画像を R2 に写す。キーは画像の URL から決まるので、同じ画像は二度取らない
const imageKey = async (dir: string, actorId: string, url: string) =>
	`${dir}/${actorId}/src-${await stableId(url)}`;

// url が / で始まるものは、このリポジトリの static/ に置いた画像（公式ページから直接は取れない店）
async function copyImage(key: string, url: string): Promise<void> {
	const res = url.startsWith("/")
		? await env.ASSETS.fetch(new URL(url, env.PUBLIC_ORIGIN))
		: await fetch(url, { headers: { "user-agent": IMPORTER_UA } });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const type = res.headers.get("content-type")?.split(";")[0] ?? "";
	if (!type.startsWith("image/")) throw new Error(`画像ではない: ${type}`);
	await env.MEDIA.put(key, await res.arrayBuffer(), {
		httpMetadata: { contentType: type },
	});
}

// 一覧のバナーは header_key、ページの丸いアイコンは avatar_url（人のアイコンと同じ列）に置く
async function syncImages(
	db: Db,
	src: Source,
	actor: { id: string; headerKey: string | null; avatarUrl: string | null },
): Promise<void> {
	const { photo, icon } = src.actor;
	if (photo) {
		const key = await imageKey("headers", actor.id, photo);
		if (actor.headerKey !== key) {
			await copyImage(key, photo);
			await setHeaderKey(db, actor.id, key);
		}
	}
	if (icon) {
		const key = await imageKey("avatars", actor.id, icon);
		if (actor.avatarUrl !== mediaUrl(key)) {
			await copyImage(key, icon);
			await db
				.update(actors)
				.set({ avatarUrl: mediaUrl(key), updatedAt: new Date() })
				.where(eq(actors.id, actor.id));
		}
	}
}

export type ImportResult = {
	source: string;
	calendar: string;
	fetched: number;
	upserted: number;
	deleted: number;
	error?: string;
};

// 予定表を写すページ
export type CalendarActor = Pick<
	typeof actors.$inferSelect,
	"id" | "handle" | "kind" | "name" | "url" | "region"
>;

// ページの予定表を写すときの取り込み元。sources.ts に控えのあるページは、その控え（営業時間などと、前からの source。会の ID が変わらない）。
// ほかは、管理者が自分で予定表を入れたページ
function sourceOf(actor: CalendarActor): Source {
	return (
		SOURCES.find((s) => s.actor.handle === actor.handle) ?? {
			id: `actor-${actor.id}`,
			actor: {
				handle: actor.handle,
				kind: "space",
				name: actor.name,
				summary: "",
				url: actor.url ?? undefined,
			},
			role: "space",
			area: detectArea(actor.region) ?? undefined,
		}
	);
}

const calendarSourceKey = (src: Source) => `${src.id}/main`;

// 題の語で会を入れる団体（sources.ts の titles）と、そのページの ID。まだページの無い団体は、次の取り込みから
async function titleGroups(
	db: Db,
): Promise<{ id: string; titles: string[] }[]> {
	const sources = SOURCES.filter((s) => s.titles?.length);
	if (!sources.length) return [];
	const rows = await db
		.select({ id: actors.id, handle: actors.handle })
		.from(actors)
		.where(
			and(
				eq(actors.kind, "group"),
				inArray(
					actors.handle,
					sources.map((s) => s.actor.handle),
				),
			),
		);
	return rows.map((r) => ({
		id: r.id,
		titles: sources.find((s) => s.actor.handle === r.handle)?.titles ?? [],
	}));
}

async function importCalendar(
	db: Db,
	src: Source,
	url: string,
	actorId: string,
	from: Date,
	to: Date,
	blockedTitles: string[],
	optOuts: ReadonlySet<string>,
): Promise<ImportResult> {
	const sourceKey = calendarSourceKey(src);
	const parsed = await fetchCalendar(url, from, to, src.calendarShop);

	// RECURRENCE-ID 付きは個別回の上書き。生成した回と衝突したら上書き側を採用する。
	const overridden = new Set(
		parsed.events
			.filter((e) => e.recurrenceId)
			.map((e) => `${e.uid}:${e.recurrenceId?.toISOString()}`),
	);
	const now = new Date();
	const rows: (Row & {
		title: string;
		startsAt: Date;
		fallbackUrl: boolean;
	})[] = [];
	// 時刻が分からず終日のままの会（rows の位置）。営業時間の控えの無い店だけ
	const waiting: number[] = [];
	// 前の取り込みで、告知のポストの本文から読んだ時刻と料金（copyPostFlyers）。告知がそのポストのあいだ使う
	const facts = new Map(
		(
			await db
				.select({
					id: events.id,
					url: events.flyerUrl,
					override: events.urlOverride,
					facts: events.postFacts,
				})
				.from(events)
				.where(and(eq(events.source, sourceKey), isNotNull(events.postFacts)))
		).map((r) => [r.id, r]),
	);
	const hostRows: { eventId: string }[] = [];
	// 店が休み・貸切・仮押さえの日。会としては載せず、日付だけを控える（空いている日に出さないため）
	const busy = new Set<string>();
	const groups = await titleGroups(db);

	for (const ev of parsed.events) {
		// 載せないでと言われた主催の会は写さない。前に写したぶんは、下の「元から消えた会」と同じく消える
		if (titleBlocked(ev.summary, blockedTitles)) continue;
		if (titleBlocked(ev.summary, src.skipTitles ?? [])) continue;
		if (src.onlyTitles && !titleBlocked(ev.summary, src.onlyTitles)) continue;
		if (titleBlocked(ev.location ?? "", src.skipPlaces ?? [])) continue;
		const summary = src.titlePrefix
			? `${src.titlePrefix} ${ev.summary}`
			: ev.summary;
		// 説明に書かれていることは、手で直さなくても会の項目になるように読む（正式名・時刻・料金・主催の X）
		const text = descriptionText(ev.description);
		const named = describedTitle(text);
		for (const occ of expandOccurrences(ev, from, to)) {
			if (
				!ev.recurrenceId &&
				ev.rrule &&
				overridden.has(`${ev.uid}:${occ.occurrenceKey}`)
			)
				continue;
			let title = summary;
			let start = occ.start;
			let end = occ.end;
			let allDay = ev.allDay;
			// 題に書かれた時刻（「13-17 ◯◯カフェ」）。エデンの書き方で、ほかの店は、時刻の無い予定の、
			// 「:」か「時」のある書き方だけを読む（「1-2月の予定」を時刻にしない）
			const t = parseEdenTitle(ev.summary, occ.start);
			if (
				src.id.startsWith("eden") ||
				(ev.allDay &&
					t.start &&
					/[:：時]/.test(ev.summary.replace(t.title, "")))
			) {
				title = t.title;
				if (t.start) {
					start = t.start;
					end = t.end;
					allDay = false;
				}
			}
			if (titleClosed(title)) {
				if (!ev.cancelled && (end ?? start) >= now)
					for (const d of eventDays({ startsAt: start, endsAt: end }))
						busy.add(d);
				continue;
			}
			const id = await stableId(`${sourceKey}:${ev.uid}:${occ.occurrenceKey}`);
			// 告知ページが無い会は、題や説明に書かれた主催の X、それも無ければ取り込み元の公式ページを出典にする
			const announced =
				unwrapUrl(ev.description) ??
				hostHandleUrl(`${ev.summary}\n${text ?? ""}`);
			const url = announced ?? officialUrl(src.actor);
			const known = facts.get(id);
			// 告知が、読んだポストのまま（予定表の告知か、知らされて載せた告知）のあいだ使う
			const posted: PostFacts =
				(known?.url === (known?.override ?? url) && known.facts) || {};
			// 時刻の無い 1 日の会は、説明か告知のポストに書かれた時刻か、店の営業時間に置く（複数日にまたがる会は終日のまま）
			if (allDay && end && end.getTime() - start.getTime() === DAY_MS) {
				const at = (min: number) => new Date(start.getTime() + min * 60_000);
				const h =
					describedTime(text, start) ??
					(posted.start !== undefined && posted.end !== undefined
						? { start: at(posted.start), end: at(posted.end) }
						: null) ??
					(src.storeHours && storeHoursFor(title, start, src.storeHours));
				if (h) {
					start = h.start;
					end = h.end;
					allDay = false;
				} else if (!src.storeHours) waiting.push(rows.length);
			}
			// 場のエリア > 会場文字列の都道府県
			const area = src.area ?? detectArea(ev.location) ?? null;
			rows.push({
				id,
				title: (named ?? title).slice(0, 200),
				description: plainDescription(ev.description),
				startsAt: start,
				endsAt: end,
				allDay,
				status: ev.cancelled ? "cancelled" : "published",
				visibility: "public",
				spaceActorId: src.role === "space" ? actorId : null,
				groupId: titleGroup(summary, groups)?.id ?? null,
				area,
				locationName: ev.location?.slice(0, 200) ?? null,
				url,
				fallbackUrl: !announced,
				feeText: describedFee(text) ?? posted.fee ?? null,
				source: sourceKey,
				sourceUid: ev.uid,
				updatedAt: now,
			});
			if (src.role === "host") hostRows.push({ eventId: id });
		}
	}

	// 営業時間の控えの無い店は、時刻の分かっている会から営業時間を推し量って、時刻の無い会を置く
	const inferred =
		waiting.length > 0 &&
		inferStoreHours(
			rows
				.filter((r) => !r.allDay)
				.map((r) => ({
					title: r.title,
					start: r.startsAt,
					end: r.endsAt ?? null,
				})),
		);
	if (inferred)
		for (const i of waiting) {
			const r = rows[i];
			const h = storeHoursFor(r.title, r.startsAt, inferred);
			if (h)
				Object.assign(r, { startsAt: h.start, endsAt: h.end, allDay: false });
		}
	inheritInSeries(rows);
	// 載せないと本人が決めた主催（/takedown）の会は写さない。前に写したぶんは、下の「元から消えた会」と同じく消える
	for (let i = rows.length - 1; i >= 0; i--)
		if (optedOut(rows[i], optOuts)) rows.splice(i, 1);
	const kept = new Set(rows.map((r) => r.id as string));

	// D1 は 1 文の bind 変数が 100 までなので、1 行ずつの upsert を batch で送る
	const CHUNK = 50;
	for (let i = 0; i < rows.length; i += CHUNK) {
		const chunk = rows.slice(i, i + CHUNK);
		const stmts = chunk.map(({ fallbackUrl: _, ...r }) =>
			db
				.insert(events)
				.values(r)
				.onConflictDoUpdate({
					target: events.id,
					set: {
						title: r.title,
						description: r.description,
						startsAt: r.startsAt,
						endsAt: r.endsAt,
						allDay: r.allDay,
						status: r.status,
						spaceActorId: r.spaceActorId,
						groupId: r.groupId,
						area: r.area,
						locationName: r.locationName,
						url: r.url,
						feeText: r.feeText,
						updatedAt: now,
					},
					// 主催が引き取った会（source を外してある）は本人のものなので、書き換えない。
					// 同じ ID のまま残るので、写し直して二つ並ぶこともない
					setWhere: isNotNull(events.source),
				}),
		);
		await db.batch(stmts as [(typeof stmts)[number], ...typeof stmts]);
	}
	const hosted = hostRows.filter((h) => kept.has(h.eventId));
	for (let i = 0; i < hosted.length; i += CHUNK) {
		const stmts = hosted
			.slice(i, i + CHUNK)
			.map((h) =>
				db
					.insert(eventHosts)
					.values({ eventId: h.eventId, actorId, role: "host" })
					.onConflictDoNothing(),
			);
		await db.batch(stmts as [(typeof stmts)[number], ...typeof stmts]);
	}

	// 元のカレンダーから消えた会を消す（この取り込み元の、まだ始まっていないものだけ）。
	// 始まった会は消さない: 題の時刻や営業時間で開始をずらした会は、翌日に元の開始（0 時）が範囲から外れて
	// rows に入らなくなるので、from で切ると済んだ会がぜんぶ消える。済んだ会の URL は残す
	const existing = await db
		.select({ id: events.id })
		.from(events)
		.where(
			and(
				eq(events.source, sourceKey),
				gte(events.startsAt, now),
				lt(events.startsAt, to),
			),
		);
	const stale = existing.map((e) => e.id).filter((id) => !kept.has(id));
	for (let i = 0; i < stale.length; i += 90) {
		await db.delete(events).where(inArray(events.id, stale.slice(i, i + 90)));
	}
	await dropCards(stale);
	if (src.role === "space")
		await db
			.update(actors)
			.set({ busyDays: [...busy].sort() })
			.where(eq(actors.id, actorId));

	return {
		source: src.id,
		calendar: "main",
		fetched: parsed.events.length,
		upserted: rows.length,
		deleted: stale.length,
	};
}

// 手で書いた会（sources.ts の events）。予定表から写した会と同じ形で入れ、sources.ts から消したら消す。
// 予定表と違って範囲で切らない（済んだ会も、sources.ts にあるあいだは残す）
async function importManual(
	db: Db,
	src: Source,
	actorId: string,
): Promise<ImportResult> {
	const sourceKey = `${src.id}/manual`;
	const now = new Date();
	const keep: string[] = [];
	for (const ev of src.events ?? []) {
		for (const { date, start, end } of allDays(ev.from, ev.to)) {
			const id = await stableId(`${sourceKey}:${ev.uid}:${date}`);
			keep.push(id);
			const row = {
				title: ev.title,
				startsAt: start,
				endsAt: end,
				allDay: true,
				spaceActorId: src.role === "space" ? actorId : null,
				area: src.area ?? null,
				locationName: ev.locationName ?? null,
				locationAddress: ev.locationAddress ?? null,
				url: ev.url ?? officialUrl(src.actor),
				updatedAt: now,
			};
			const [saved] = await db
				.insert(events)
				.values({
					id,
					...row,
					status: "published",
					visibility: "public",
					source: sourceKey,
					sourceUid: ev.uid,
				})
				.onConflictDoUpdate({ target: events.id, set: row })
				.returning({ coverKey: events.coverKey });
			if (src.role === "host")
				await db
					.insert(eventHosts)
					.values({ eventId: id, actorId, role: "host" })
					.onConflictDoNothing();
			if (ev.flyer) {
				const key = await imageKey("flyers", id, ev.flyer);
				if (saved.coverKey !== key) {
					await copyImage(key, ev.flyer);
					await db
						.update(events)
						.set({ coverKey: key })
						.where(eq(events.id, id));
				}
			}
		}
	}
	const existing = await db
		.select({ id: events.id })
		.from(events)
		.where(eq(events.source, sourceKey));
	const stale = existing.map((e) => e.id).filter((id) => !keep.includes(id));
	if (stale.length) await db.delete(events).where(inArray(events.id, stale));
	await dropCards(stale);
	return {
		source: src.id,
		calendar: "manual",
		fetched: keep.length,
		upserted: keep.length,
		deleted: stale.length,
	};
}

// 写した会の告知がポスト（X のポスト、Misskey のノート）なら、付いている画像をフライヤーにする。
// 予定表の説明に告知のポストを書くのは載せる側なので、手で差し替えなくても出るようにした（2026-12-13 に決めた）。
// 1 度の取り込みで写すのは FLYERS_PER_RUN 枚まで（何枚か付いたポストは、その枚数を数える）（Workers の外への要求の数に限りがあり、X の口は公式の API でもない）。
// 残りは次の取り込みで、始まりの近い会から。写そうとした URL を控えるので、画像の無いポストは 1 度しかたずねない。
// 差し替えた告知（url_override）のある会は、そちらのフライヤーなので触らない。運営者が手で載せた会（/manual）も触らない
// 相手に届かなかった（落ちている、数の限りに当たった）ポストは控えずに次の取り込みでたずね直す。
// 届かないポストが先頭に並んでも後ろが進むよう、たずねる数は FLYER_TRIES_PER_RUN まで
const FLYERS_PER_RUN = 5;
const FLYER_TRIES_PER_RUN = 10;
async function copyPostFlyers(db: Db): Promise<void> {
	const rows = await db
		.select({
			id: events.id,
			url: events.url,
			coverKey: events.coverKey,
			flyerUrl: events.flyerUrl,
		})
		.from(events)
		.where(
			and(
				isNotNull(events.source),
				notLike(events.source, "%/manual"),
				isNull(events.urlOverride),
				isNotNull(events.url),
				gte(events.startsAt, new Date()),
				or(isNull(events.flyerUrl), ne(events.flyerUrl, events.url)),
				// ポストらしい URL か、前に写したことのある会（告知がポストでなくなったら外す）
				or(
					like(events.url, "%/status/%"),
					like(events.url, "%/notes/%"),
					isNotNull(events.flyerUrl),
				),
			),
		)
		.orderBy(asc(events.startsAt))
		.limit(50);
	let left = FLYERS_PER_RUN;
	let tries = FLYER_TRIES_PER_RUN;
	for (const r of rows) {
		const post = parsePost(r.url);
		if (!post && !r.flyerUrl) continue;
		if (post && (left <= 0 || tries-- <= 0)) break;
		let coverKey: string | null = null;
		// 本文から読んだ時刻と料金。次の取り込みで、予定表に無い項目に入る
		let read: PostFacts = {};
		if (post) {
			try {
				// 画像が何枚か付いたポストは、残りの枚数まで写す
				const keys = await putPostFlyers(
					env.MEDIA,
					env.IMAGES,
					r.id,
					r.url,
					true,
					(text) => {
						read = postFacts(text);
					},
					left,
				);
				coverKey = keys[0] ?? null;
				left -= Math.max(1, keys.length);
			} catch (e) {
				// 取れなかった会は控えずに、次の取り込みでもう一度
				console.error(`flyer ${r.id}: ${e}`);
				continue;
			}
		}
		await db
			.update(events)
			.set({
				coverKey,
				flyerUrl: r.url,
				postFacts: Object.keys(read).length ? read : null,
			})
			.where(eq(events.id, r.id));
		if (r.coverKey && r.coverKey !== coverKey)
			await deleteMedia(env.MEDIA, r.coverKey);
	}
}

// 予定表をはじめて写すときに、さかのぼる日数（20 年）。済んだ会も、元の予定表に残っているだけ写す
const ALL_PAST_DAYS = 7300;

const importRange = (opts: { pastDays?: number; futureDays?: number } = {}) => {
	const now = Date.now();
	return {
		from: new Date(now - (opts.pastDays ?? 1) * DAY_MS),
		to: new Date(now + (opts.futureDays ?? 120) * DAY_MS),
	};
};

// 管理者が編集画面で入れた予定表を、その場で写して、ページの予定表にする。
// 読めなければ CalendarFetchError を投げ、何も変えない
export async function connectCalendar(
	db: Db,
	actor: CalendarActor,
	url: string,
): Promise<ImportResult> {
	const { from, to } = importRange({ pastDays: ALL_PAST_DAYS });
	const blockedTitles = (await listBlockedTitles(db)).map((b) => b.phrase);
	const result = await importCalendar(
		db,
		sourceOf(actor),
		url,
		actor.id,
		from,
		to,
		blockedTitles,
		await listOptOuts(db),
	);
	await copyPostFlyers(db);
	await db
		.update(actors)
		.set({ calendarUrl: url, updatedAt: new Date() })
		.where(eq(actors.id, actor.id));
	return result;
}

// 消した会のカード画像を R2 から消す（R2 は 1 度に 1000 個まで）
async function dropCards(ids: string[]): Promise<void> {
	for (let i = 0; i < ids.length; i += 400)
		await env.MEDIA.delete(cardKeys(ids.slice(i, i + 400)));
}

// 予定表を写すのをやめる。この先の写した会は消し、済んだ会は残す
export async function disconnectCalendar(
	db: Db,
	actor: CalendarActor,
): Promise<void> {
	await db
		.update(actors)
		.set({ calendarUrl: null, busyDays: null, updatedAt: new Date() })
		.where(eq(actors.id, actor.id));
	const gone = await db
		.delete(events)
		.where(
			and(
				eq(events.source, calendarSourceKey(sourceOf(actor))),
				gte(events.startsAt, new Date()),
			),
		)
		.returning({ id: events.id });
	await dropCards(gone.map((g) => g.id));
}

export async function runImports(
	db: Db,
	opts: { pastDays?: number; futureDays?: number } = {},
): Promise<ImportResult[]> {
	const { from, to } = importRange(opts);
	const results: ImportResult[] = [];
	const blockedTitles = (await listBlockedTitles(db)).map((b) => b.phrase);
	const blocked = new Set((await listBlockedHandles(db)).map((b) => b.handle));
	const optOuts = await listOptOuts(db);
	// 運営が先に立てたページ（sources.ts）。管理者のいないあいだは、控えのとおりに保つ（予定表も）
	for (const src of SOURCES) {
		// 掲載を断られた取り込み元は飛ばす
		if (blocked.has(src.actor.handle)) continue;
		let actorId = await managedActorId(db, src.actor.handle);
		if (!actorId) {
			const actor = await upsertActor(db, src);
			actorId = actor.id;
			// 画像が取れなくても会の取り込みは続ける
			await syncImages(db, src, actor).catch((e) =>
				console.error(`images ${src.id}: ${e}`),
			);
		}
		if (src.events) {
			try {
				results.push(await importManual(db, src, actorId));
			} catch (e) {
				results.push({
					source: src.id,
					calendar: "manual",
					fetched: 0,
					upserted: 0,
					deleted: 0,
					error: String(e),
				});
			}
		}
	}
	// 予定表の入っているページを、どれも同じに写す（上の控えから入ったものも、管理者が入れたものも）
	const connected = await db
		.select({
			id: actors.id,
			handle: actors.handle,
			kind: actors.kind,
			name: actors.name,
			url: actors.url,
			region: actors.region,
			calendarUrl: actors.calendarUrl,
			calendarFails: actors.calendarFails,
		})
		.from(actors)
		.where(isNotNull(actors.calendarUrl));
	// まだ 1 つも写していない予定表（sources.ts に足したばかりのハコ）は、さかのぼってぜんぶ写す。
	// 毎時ぜんぶの予定表をさかのぼると重いので、はじめの 1 度だけ
	const copied = new Set(
		(
			await db
				.selectDistinct({ source: events.source })
				.from(events)
				.where(isNotNull(events.source))
		).map((r) => r.source),
	);
	const first = importRange({ ...opts, pastDays: ALL_PAST_DAYS });
	const { REPORT_WEBHOOK_URL } = env as { REPORT_WEBHOOK_URL?: string };
	for (const actor of connected) {
		if (blocked.has(actor.handle) || !actor.calendarUrl) continue;
		const src = sourceOf(actor);
		// 続けて読めなかった回数。読めたら戻し、続いたら運営に知らせる
		let fails = 0;
		try {
			results.push(
				await importCalendar(
					db,
					src,
					actor.calendarUrl,
					actor.id,
					copied.has(calendarSourceKey(src)) ? from : first.from,
					to,
					blockedTitles,
					optOuts,
				),
			);
		} catch (e) {
			results.push({
				source: src.id,
				calendar: "main",
				fetched: 0,
				upserted: 0,
				deleted: 0,
				error: String(e),
			});
			fails = actor.calendarFails + 1;
			if (shouldAlert(fails))
				await alertCalendar(
					REPORT_WEBHOOK_URL,
					env.PUBLIC_ORIGIN,
					actor.handle,
					fails,
				);
		}
		if (fails !== actor.calendarFails)
			await db
				.update(actors)
				.set({ calendarFails: fails })
				.where(eq(actors.id, actor.id));
	}
	await copyPostFlyers(db).catch((e) => console.error(`flyers: ${e}`));
	return results;
}

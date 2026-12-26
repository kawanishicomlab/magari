import { env } from "cloudflare:workers";
import { fail, redirect } from "@sveltejs/kit";
import { dayKey } from "#lib/date.ts";
import {
	EMPTY_EVENT_FORM,
	type EventFormValues,
	isSameSubmission,
	parseEventForm,
	readEventForm,
	sharedUrl,
} from "#lib/event-form.ts";
import { type FlyerLook, parseFlyerLook } from "#lib/flyer.ts";
import { isShortId, shortId } from "#lib/id.ts";
import { parseRepeat, parseUntil, repeatRule } from "#lib/repeat.ts";
import { RESUME } from "#lib/resume.ts";
import { warmCard } from "#lib/server/card.ts";
import { toFormValues } from "#lib/server/event-values.ts";
import { checkFlyer, putFlyer } from "#lib/server/flyer-upload.ts";
import {
	createEvent,
	ensureActor,
	firstPageDefaults,
	getEditableEvent,
	listManagedActorIds,
	listUnmanagedSpaces,
	readFirstPage,
	requireLogin,
	setEventFlyer,
	toEventValues,
} from "#lib/server/me.ts";
import { imageSize } from "#lib/server/media.ts";
import { notifySpace } from "#lib/server/notify.ts";
import { putPostFlyer } from "#lib/server/post-flyer.ts";
import { startSeries } from "#lib/server/series.ts";
import { listManagedActors, resolveSpace } from "#lib/server/spaces.ts";
import type { Actions, PageServerLoad } from "./$types";

// 運営者（ADMIN_HANDLE の本人）。店の許しを得て代わりに載せるので、元の告知の URL が無くてもよい
const isOperator = (actor: { handle: string } | null) =>
	!!env.ADMIN_HANDLE && actor?.handle === env.ADMIN_HANDLE;

export const load: PageServerLoad = async ({ locals, url }) => {
	// ログインしていなくても開く。書いてから、ログインしてそのまま開ける（GuestSubmit.svelte）。
	// はじめての人は、自分のページの ID と名前もこの画面で決める（別の画面を挟まない）
	const { session, actor } = locals;
	const first = actor
		? null
		: session
			? await firstPageDefaults(locals.db, session)
			: { handle: "", name: "" };
	const from = url.searchParams.get("from");
	// ハコのページの「ここでまがりする」から来たら、ハコを入れておく
	// 日付は今日を入れておく（ひとことだけで開けられるように）。複製は、日を選び直してもらうので空のまま
	let values: EventFormValues = {
		...EMPTY_EVENT_FORM,
		date: dayKey(new Date()),
		space: url.searchParams.get("space") ?? "",
		// X や Misskey のポストを「共有」でここへ渡されたら（share_target）、告知の欄に入れておく
		url: sharedUrl(url.searchParams),
	};
	// 運営者にだけ、管理者のいないハコ。そこへは店の許しを得て代わりに載せるので、はじめから「ほかの人の会」にしておく
	// （印を付け忘れると、運営者が主催の会になる）
	const proxySpaces = isOperator(actor)
		? (await listUnmanagedSpaces(locals.db)).map((s) => s.handle)
		: null;
	if (proxySpaces?.includes(values.space.toLowerCase()))
		values = { ...values, postedBySpace: true, visibility: "home" };
	let look: FlyerLook | null = null;
	if (from && session) {
		const actorIds = await listManagedActorIds(
			locals.db,
			session.user.id,
			actor,
			env.ADMIN_HANDLE,
		);
		const src = await getEditableEvent(
			locals.db,
			from,
			session.user.id,
			actorIds,
		);
		if (src) {
			values = { ...toFormValues(src), date: "", endDate: "" };
			look = parseFlyerLook(src.flyerVariant, src.flyerColor);
		}
	}
	// ビラの傾きと、型と差し色の最初の組は ID から決まるので、先に ID を決めて画面のビラと保存後のビラを同じにする
	// 入っているハコの間取り（区画の候補）
	const space = await resolveSpace(locals.db, values.space || null);
	const rooms = "error" in space ? [] : space.rooms;
	// 複製元の区画が、いまの間取りにもう無ければ空にする（新しい間は、いまの間取りから選ぶ）
	if (!rooms.some((r) => r.name === values.room))
		values = { ...values, room: "" };
	return {
		values,
		look,
		id: shortId(),
		host: actor?.name ?? first?.name ?? null,
		first,
		rooms,
		// 管理しているハコ（運営者は、管理者のいないハコも）。ここを「ハコ」に書いたときだけ、ほかの人の会として載せられる
		spaces: session
			? [
					...(await listManagedActors(locals.db, session.user.id))
						.filter((a) => a.kind === "space")
						.map((a) => a.handle),
					...(proxySpaces ?? []),
				]
			: [],
		proxySpaces,
		guest: session ? null : { xEnabled: !!env.X_CLIENT_ID },
		// ログインから戻ってきた。ログインの前に書いた中身を、そのまま送る
		resume: !!session && url.searchParams.has(RESUME),
	};
};

export const actions: Actions = {
	save: async ({ request, locals, url }) => {
		const session = requireLogin(locals);
		const actor = locals.actor;
		const form = await request.formData();
		const values = readEventForm((k) => (form.get(k) as string | null) ?? null);
		const look = parseFlyerLook(
			form.get("flyerVariant") as string | null,
			form.get("flyerColor") as string | null,
		);
		const repeat = parseRepeat(form.get("repeat") as string | null);
		const repeatUntil = String(form.get("repeatUntil") ?? "");
		// 送り直しで、打った内容を欄に戻す
		const again = {
			values,
			look,
			repeat,
			repeatUntil,
			first: actor ? null : readFirstPage(form),
		};
		const parsed = parseEventForm(values, !isOperator(actor));
		if (!parsed.ok) return fail(400, { error: parsed.error, ...again });
		const until = parseUntil(repeat ? repeatUntil : "", parsed.event.startsAt);
		if (!until.ok) return fail(400, { error: until.error, ...again });
		// 自分のフライヤー（任意）。会を作る前に確かめ、だめな画像で会だけ出来ないようにする
		const flyer = form.get("flyer");
		const file = flyer instanceof File && flyer.size > 0 ? flyer : null;
		const flyerError = file && checkFlyer(file);
		if (flyerError)
			return fail(400, { error: `フライヤー: ${flyerError}`, ...again });
		const others = parsed.event.postedBySpace;
		// 主催の画像を、主催の許しなく載せない
		if (others && file)
			return fail(400, {
				error: "ほかの人の会には、フライヤーの画像を付けられません",
				...again,
			});
		const ev = await toEventValues(locals.db, parsed.event);
		if ("error" in ev) return fail(400, { error: ev.error, ...again });
		// ほかの人の会を載せられるのは、自分が管理しているハコにだけ
		const actorIds = others
			? await listManagedActorIds(
					locals.db,
					session.user.id,
					actor,
					env.ADMIN_HANDLE,
				)
			: [];
		if (others && !(ev.spaceActorId && actorIds.includes(ev.spaceActorId)))
			return fail(400, {
				error: "ほかの人の会を載せられるのは、自分が管理しているハコだけです",
				...again,
			});
		// はじめての人は、ここで自分のページも作る。ほかの人の会は主催を持たないので、作らない
		const host = others ? actor : await ensureActor(locals, form);
		if (host && "error" in host)
			return fail(400, { error: host.error, ...again });
		const wanted = (form.get("id") as string | null) ?? "";
		const id = await createEvent(
			locals.db,
			{ ...ev, flyerVariant: look?.variant, flyerColor: look?.color },
			host?.id ?? null,
			session.user.id,
			isShortId(wanted) ? wanted : undefined,
		);
		const done = (id: string) =>
			// 開けた直後は「貼る」（共有）を先頭に出す
			redirect(
				303,
				parsed.event.status === "draft" ? "/me" : `/e/${id}?opened`,
			);
		if (id) {
			// フライヤーを上げていなければ、告知のポストに付いた画像を使う。
			// ほかの人の会も同じ（写した会と揃える。手で上げた画像は付けられないが、主催が告知に付けた画像は使う）
			const coverKey = file
				? await putFlyer(env.MEDIA, id, file, await imageSize(env.IMAGES, file))
				: await putPostFlyer(env.MEDIA, env.IMAGES, id, ev.url);
			if (coverKey) await setEventFlyer(locals.db, id, coverKey);
			// 繰り返すなら、先の回もここで作る（フライヤーを付けたあと。先の回は同じ画像を指す）
			if (repeat)
				await startSeries(
					locals.db,
					id,
					repeatRule(repeat, parsed.event.startsAt),
					until.until,
				);
			// 開けた直後に「貼る」を押されても間に合うよう、カード画像を作り始めておく
			if (parsed.event.status !== "draft") warmCard(locals.db, id, url.origin);
			// ハコを指して開けたなら、そのハコの管理者に知らせる（繰り返しは最初の回だけ）
			notifySpace(locals.db, id, null, session.user.id);
			done(id);
		}
		// その ID がもう使われている。二度押しで自分が今作った間なら、そのまま続きへ
		const saved = await getEditableEvent(
			locals.db,
			wanted,
			session.user.id,
			actorIds,
		);
		if (saved && isSameSubmission(saved, parsed.event)) done(saved.id);
		return fail(400, {
			error: "保存できませんでした。もう一度お試しください",
			...again,
		});
	},
};

import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { type LinkedSns, shownSns } from "#lib/actor.ts";
import { wallKey } from "#lib/graffiti.ts";
import { parseHandleInput, shortId } from "#lib/id.ts";
import { linkedSns } from "#lib/server/events.ts";
import { checkFlyer, putPoster } from "#lib/server/flyer-upload.ts";
import { overpaint, setWallOpen } from "#lib/server/graffiti.ts";
import { parseCalendarInput } from "#lib/server/import/calendar-url.ts";
import {
	CalendarFetchError,
	connectCalendar,
	disconnectCalendar,
} from "#lib/server/import/run.ts";
import { SOURCES, sourceGroups } from "#lib/server/import/sources.ts";
import { requireLogin } from "#lib/server/me.ts";
import { deleteMedia, imageSize } from "#lib/server/media.ts";
import {
	addMember,
	dropFromGroup,
	getClaimedActor,
	getManagedActor,
	getUnmanagedSpace,
	listGroupSpaces,
	listGroupsOf,
	listMembers,
	type ManagedActor,
	removeMember,
	setAvatarUrl,
	setGroups,
	setHeaderKey,
	setPosterKeys,
	updateActorPage,
} from "#lib/server/spaces.ts";
import { viewTotals } from "#lib/server/views.ts";
import { actorSns } from "#lib/sns.ts";
import {
	parseSpaceForm,
	readSpaceForm,
	type SpaceFormValues,
} from "#lib/space-form.ts";
import { mediaUrl } from "#lib/types.ts";
import type { Actions, PageServerLoad } from "./$types";

async function managed(locals: App.Locals, handle: string) {
	const session = requireLogin(locals, `/@${handle}/edit`);
	const actor = await getManagedActor(locals.db, handle, session.user.id);
	if (!actor) error(404, "そのページは見つからないか、編集できません");
	return actor;
}

// ページの中身（紹介・写真・ポスター）は、運営者（ADMIN_HANDLE の本人）も直せる。店に頼まれたときと、明らかな誤りを直すとき。
// 管理者・予定表・壁は、引き取った本人だけ（managed）。
// 管理者のいないハコは、運営者がポスターだけ替えられる（posterOnly。紹介と写真は取り込みが毎時書き戻すので、sources.ts で直す）
async function editable(
	locals: App.Locals,
	handle: string,
	// ポスターを見せる・替える・外すときだけ、管理者のいないハコも通す
	poster = false,
) {
	// 店の X で引き取っただけの人は、自分のページ（人）を持たない
	const session = requireLogin(locals, `/@${handle}/edit`);
	const own = await getManagedActor(locals.db, handle, session.user.id);
	if (own) return { actor: own, asOperator: false, posterOnly: false };
	const operator =
		env.ADMIN_HANDLE && locals.actor?.handle === env.ADMIN_HANDLE;
	const claimed = operator ? await getClaimedActor(locals.db, handle) : null;
	if (claimed) return { actor: claimed, asOperator: true, posterOnly: false };
	const vacant =
		operator && poster ? await getUnmanagedSpace(locals.db, handle) : null;
	if (!vacant) error(404, "そのページは見つからないか、編集できません");
	return { actor: vacant, asOperator: true, posterOnly: true };
}

// いまの値をフォームの形に
function formValues(actor: ManagedActor, linked?: LinkedSns): SpaceFormValues {
	// 人の X の欄はやめた。つないでいない人が前に手で書いた値は、リンクの 1 行にして見せる（保存するとリンクへ移る）
	const moveX = actor.kind === "person" && !linked?.hasX;
	const oldX = moveX ? shownSns(actor, linked).xHandle : null;
	return {
		name: actor.name,
		catch: actor.catch ?? "",
		summary: actor.summary ?? "",
		facilities: actor.facilities.join(", "),
		floorPlan: actor.floorPlan ?? "",
		address: actor.address ?? "",
		region: actor.region ?? "",
		access: actor.access ?? "",
		hours: actor.hours ?? "",
		closedDays: actor.closedDays ?? "",
		hostGuide: actor.hostGuide ?? "",
		openDays: actor.openDays ?? "",
		visibility: actor.visibility,
		operator: actor.operator ?? "",
		url: actor.url ?? "",
		xHandle: moveX ? "" : (actor.xHandle ?? ""),
		// Instagram の欄はハコ・団体だけ。人が前に書いた値は、リンクの 1 行にして見せる（保存するとリンクへ移る）
		instagram: actor.kind === "person" ? "" : (actor.instagram ?? ""),
		misskey: actor.misskey ?? "",
		links: [
			...(oldX ? [`https://x.com/${oldX}`] : []),
			...(actor.kind === "person" && actor.instagram
				? [`https://www.instagram.com/${actor.instagram}/`]
				: []),
			...actor.links.map((l) => `${l.label} ${l.url}`),
		].join("\n"),
	};
}

async function linkedOf(db: App.Locals["db"], actor: ManagedActor) {
	return actor.kind === "person" && actor.userId
		? (await linkedSns(db, [actor.userId])).get(actor.userId)
		: undefined;
}

// ハコのページに貼れるポスターの枚数（メニュー表や QR コードも合わせて貼れるように）
const MAX_POSTERS = 6;

const str = (form: FormData, k: string) => String(form.get(k) ?? "");

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const { actor, asOperator, posterOnly } = await editable(
		locals,
		params.handle,
		true,
	);
	const members =
		actor.kind === "person" || asOperator
			? []
			: await listMembers(locals.db, actor.id);
	// 人のページの X と Misskey は、ログインでつないだアカウント。欄は無く、いま出ているものを見せるだけ
	const linked = await linkedOf(locals.db, actor);
	const values = formValues(actor, linked);
	return {
		linked:
			actor.kind === "person" && linked
				? actorSns({
						xHandle: linked.hasX ? shownSns(actor, linked).xHandle : null,
						misskey: linked.misskey,
						instagram: null,
						links: [],
					}).sns
				: [],
		handle: actor.handle,
		kind: actor.kind,
		// 見られた回数（この 7 日と 30 日）。見せるのは管理者にだけ
		views: await viewTotals(locals.db, actor.id),
		asOperator,
		posterOnly,
		headerUrl: mediaUrl(actor.headerKey),
		avatarUrl: actor.avatarUrl,
		posters: actor.posterKeys.map((key) => ({ key, url: `/i/${key}` })),
		maxPosters: MAX_POSTERS,
		calendarUrl: actor.calendarUrl ?? "",
		// 登録のときに入れた予定表が読めなかった（/spaces/new から）。ここで入れ直してもらう
		calendarTried: actor.calendarUrl ? null : url.searchParams.get("calendar"),
		// 運営が非表示にしている（公開のページは出ていない）
		hidden: actor.hiddenAt !== null,
		// 店・団体の本人が、自分で非公開にしたか取り下げた（/takedown/{handle} で戻せる）
		closedBySelf: actor.closedBySelf,
		wallOpen: !actor.wallClosed,
		// ハコが入っている界隈と、団体が束ねているハコ
		groups:
			actor.kind === "space" ? await listGroupsOf(locals.db, actor.id) : [],
		// pinned: 控え（sources.ts）で入っている、管理者のいないハコ。外しても次の取り込みで戻るので、外すボタンを出さない
		spaces:
			actor.kind === "group"
				? (await listGroupSpaces(locals.db, actor.id)).map((s) => ({
						...s,
						pinned:
							s.unofficial &&
							SOURCES.some(
								(src) =>
									src.actor.handle === s.handle &&
									sourceGroups(src).includes(actor.handle),
							),
					}))
				: [],
		values,
		members,
		myUserId: locals.session?.user.id ?? null,
	};
};

const IMAGE_TYPES: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
};
const MAX_IMAGE = 5 * 1024 * 1024;

export const actions: Actions = {
	removeMember: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		const form = await request.formData();
		const userId = str(form, "userId");
		if (!(await removeMember(locals.db, actor.id, userId)))
			return fail(400, {
				section: "members",
				error: "最後の 1 人は外せません",
			});
		// 自分を外したら、もう編集できないのでページへ
		if (userId === locals.session?.user.id) redirect(303, `/@${actor.handle}`);
		return { section: "members", ok: true };
	},
	// 一緒に営む人を管理者に加える。相手は、イベントカレンダー◱に自分のページを持っている人
	addMember: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		if (actor.kind === "person") error(404, "見つかりません");
		const form = await request.formData();
		const person = parseHandleInput(str(form, "person"));
		if (!person)
			return fail(400, {
				section: "members",
				error: "加える人の @ID を入れてください",
			});
		const result = await addMember(locals.db, actor.handle, person);
		if ("error" in result)
			return fail(400, { section: "members", error: result.error });
		return { section: "members", ok: true };
	},
	profile: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle);
		const form = await request.formData();
		// 人のページの編集画面は、ハコ向けの欄（設備・アクセスなど）を出さない。来なかった欄は今の値を保つ
		const current = formValues(actor, await linkedOf(locals.db, actor));
		const values = readSpaceForm((k) =>
			// 間取り・「ここで開けるには」はハコだけのもの。人・団体のページには、送られてきても付けない。
			// 公開範囲はハコと団体のもの（団体は、グループの一覧に出るかどうか）
			(actor.kind !== "space" &&
				(k === "floorPlan" || k === "hostGuide" || k === "openDays")) ||
			(actor.kind === "person" && k === "visibility")
				? ""
				: form.has(k)
					? String(form.get(k))
					: current[k as keyof SpaceFormValues],
		);
		const parsed = parseSpaceForm(values);
		if (!parsed.ok)
			return fail(400, { section: "profile", error: parsed.error, values });
		await updateActorPage(locals.db, actor.id, parsed.values);
		redirect(303, `/@${actor.handle}`);
	},
	header: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle);
		const form = await request.formData();
		const file = form.get("header");
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { section: "header", error: "画像を選んでください" });
		const ext = IMAGE_TYPES[file.type];
		if (!ext)
			return fail(400, { section: "header", error: "JPEG / PNG / WebP だけ" });
		if (file.size > MAX_IMAGE)
			return fail(400, { section: "header", error: "5MB までにしてください" });
		const key = `headers/${actor.id}/${shortId()}.${ext}`;
		await env.MEDIA.put(key, await file.arrayBuffer(), {
			httpMetadata: { contentType: file.type },
		});
		await setHeaderKey(locals.db, actor.id, key);
		if (actor.headerKey) await deleteMedia(env.MEDIA, actor.headerKey);
		return { section: "header", ok: true };
	},
	// ハコ・団体の丸いアイコン。人のアイコンはログイン元から写すので、ここでは替えない
	avatar: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle);
		if (actor.kind === "person") error(404, "見つかりません");
		const form = await request.formData();
		const file = form.get("avatar");
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { section: "avatar", error: "画像を選んでください" });
		const ext = IMAGE_TYPES[file.type];
		if (!ext)
			return fail(400, { section: "avatar", error: "JPEG / PNG / WebP だけ" });
		if (file.size > MAX_IMAGE)
			return fail(400, { section: "avatar", error: "5MB までにしてください" });
		const key = `avatars/${actor.id}/${shortId()}.${ext}`;
		await env.MEDIA.put(key, await file.arrayBuffer(), {
			httpMetadata: { contentType: file.type },
		});
		await setAvatarUrl(locals.db, actor.id, mediaUrl(key));
		// 前のアイコンが R2 にあれば消す（外の URL のままなら何もしない）
		if (actor.avatarUrl?.startsWith("/i/"))
			await deleteMedia(env.MEDIA, actor.avatarUrl.slice(3));
		return { section: "avatar", ok: true };
	},
	removeAvatar: async ({ locals, params }) => {
		const { actor } = await editable(locals, params.handle);
		if (actor.kind === "person") error(404, "見つかりません");
		if (actor.avatarUrl) {
			await setAvatarUrl(locals.db, actor.id, null);
			if (actor.avatarUrl.startsWith("/i/"))
				await deleteMedia(env.MEDIA, actor.avatarUrl.slice(3));
		}
		return { section: "avatar", ok: true };
	},
	// ポスターを 1 枚足す（人・団体・ハコのどのページにも）。ページに、会のフライヤーと同じように貼る
	poster: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle, true);
		const form = await request.formData();
		const file = form.get("poster");
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { section: "poster", error: "画像を選んでください" });
		const invalid = checkFlyer(file);
		if (invalid) return fail(400, { section: "poster", error: invalid });
		if (actor.posterKeys.length >= MAX_POSTERS)
			return fail(400, {
				section: "poster",
				error: `貼れるのは ${MAX_POSTERS} 枚まで。どれかを外してから足してください`,
			});
		const key = await putPoster(
			env.MEDIA,
			actor.id,
			file,
			await imageSize(env.IMAGES, file),
		);
		await setPosterKeys(locals.db, actor.id, [...actor.posterKeys, key]);
		return { section: "poster", ok: true };
	},
	// ポスターを 1 つ前か後ろへ動かす（貼る順を変える）
	movePoster: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle, true);
		const form = await request.formData();
		const keys = [...actor.posterKeys];
		const from = keys.indexOf(str(form, "key"));
		const to = from + (str(form, "to") === "back" ? 1 : -1);
		if (from >= 0 && to >= 0 && to < keys.length) {
			[keys[from], keys[to]] = [keys[to], keys[from]];
			await setPosterKeys(locals.db, actor.id, keys);
		}
		return { section: "poster", ok: true };
	},
	removePoster: async ({ request, locals, params }) => {
		const { actor } = await editable(locals, params.handle, true);
		const key = str(await request.formData(), "key");
		// 消すのは、このページに貼ってある画像だけ
		if (actor.posterKeys.includes(key)) {
			await setPosterKeys(
				locals.db,
				actor.id,
				actor.posterKeys.filter((k) => k !== key),
			);
			await deleteMedia(env.MEDIA, key);
		}
		return { section: "poster", ok: true };
	},
	// ハコの予定表をつなぐ・外す。つなぐと、その場で写し、あとは毎時の取り込みが写し続ける
	calendar: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		if (actor.kind !== "space") error(404, "見つかりません");
		const form = await request.formData();
		const input = str(form, "calendar").trim();
		if (!input) {
			await disconnectCalendar(locals.db, actor);
			return { section: "calendar", ok: true, count: null };
		}
		const url = parseCalendarInput(input);
		if (!url)
			return fail(400, {
				section: "calendar",
				error:
					"予定表の URL を読み取れませんでした。Google カレンダーの URL かカレンダー ID、iCal の URL（https://）を入れてください",
				calendar: input,
			});
		try {
			const result = await connectCalendar(locals.db, actor, url);
			return { section: "calendar", ok: true, count: result.upserted };
		} catch (e) {
			if (!(e instanceof CalendarFetchError)) throw e;
			return fail(400, {
				section: "calendar",
				error:
					"予定表を読めませんでした。だれでも見られる設定（一般公開）になっているか、確かめてください",
				calendar: input,
			});
		}
	},
	// ハコの入る界隈（団体のページ）を、送られた並びに揃える。@ID を空白か読点で区切って並べる。空で送ると全部抜ける
	group: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		if (actor.kind !== "space") error(404, "見つかりません");
		const form = await request.formData();
		const input = str(form, "group").trim();
		const handles = input
			.split(/[\s,、，]+/)
			.filter(Boolean)
			.map(parseHandleInput);
		if (handles.some((h) => !h))
			return fail(400, {
				section: "group",
				error: "団体の @ID を入れてください",
				group: input,
			});
		const result = await setGroups(locals.db, actor, handles as string[]);
		if ("error" in result)
			return fail(400, { section: "group", error: result.error, group: input });
		return { section: "group", ok: true };
	},
	// 団体の側から、入ってきたハコを外す
	dropSpace: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		if (actor.kind !== "group") error(404, "見つかりません");
		const form = await request.formData();
		await dropFromGroup(locals.db, actor.id, str(form, "space"));
		return { section: "spaces", ok: true };
	},
	// このページだけの落書きの壁を開ける・閉じる
	wall: async ({ request, locals, params }) => {
		const actor = await managed(locals, params.handle);
		const form = await request.formData();
		await setWallOpen(
			locals.db,
			{ type: "actor", id: actor.id },
			form.get("open") !== null,
		);
		return { section: "wall", ok: true };
	},
	// 壁をまるごと上塗りする
	paint: async ({ locals, params }) => {
		const actor = await managed(locals, params.handle);
		await overpaint(locals.db, wallKey("actor", actor.id));
		return { section: "wall", ok: true, painted: true };
	},
	removeHeader: async ({ locals, params }) => {
		const { actor } = await editable(locals, params.handle);
		if (actor.headerKey) {
			await setHeaderKey(locals.db, actor.id, null);
			await deleteMedia(env.MEDIA, actor.headerKey);
		}
		return { section: "header", ok: true };
	},
};

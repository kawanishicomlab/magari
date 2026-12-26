import { describe, expect, it } from "vitest";
import { ADDRESS_HIDDEN, fullAddress } from "../../area";
import { parsePlan } from "../../floor-plan";
import { titleBlocked, titleGroup } from "./normalize";
import { SOURCES } from "./sources";

describe("SOURCES", () => {
	it("控えた間取りは、どれも記法として読める", () => {
		const plans = SOURCES.flatMap((s) =>
			s.actor.floorPlan ? [parsePlan(s.actor.floorPlan)] : [],
		);
		expect(plans.length).toBeGreaterThan(0);
		for (const p of plans) expect(p).toMatchObject({ ok: true });
	});

	it("控えた住所は、エリアの都道府県から書くか、非公開", () => {
		const withAddress = SOURCES.filter((s) => s.actor.address);
		expect(withAddress.length).toBeGreaterThan(0);
		for (const s of withAddress) {
			const a = s.actor.address as string;
			if (a !== ADDRESS_HIDDEN) expect(a.startsWith(s.area ?? "")).toBe(true);
		}
	});

	it("住所を公開していない店は、ハコの一覧に出さない", () => {
		const hidden = SOURCES.filter((s) => s.actor.address === ADDRESS_HIDDEN);
		expect(hidden.length).toBeGreaterThan(0);
		for (const s of hidden)
			expect(s.actor.visibility ?? "public").not.toBe("public");
	});

	it("招待制の店は、URL を知っている人だけ", () => {
		const invite = SOURCES.filter((s) => s.actor.name.includes("招待制"));
		expect(invite.length).toBeGreaterThan(0);
		for (const s of invite) expect(s.actor.visibility).toBe("unlisted");
	});

	it("控えた界隈は、団体の控えを指す。ハコだけが入る", () => {
		const joined = SOURCES.filter((s) => s.group);
		expect(joined.length).toBeGreaterThan(0);
		for (const s of joined) {
			expect(s.actor.kind).toBe("space");
			expect(SOURCES.find((g) => g.actor.handle === s.group)?.actor.kind).toBe(
				"group",
			);
		}
	});

	it("エデンの各店は、エデンの団体に入る", () => {
		const eden = SOURCES.filter(
			(s) => s.id.startsWith("eden-") || s.id === "eden",
		);
		expect(eden.length).toBeGreaterThan(5);
		for (const s of eden) expect(s.group).toBe("eventbar_eden");
	});
});

describe("titles", () => {
	const groups = SOURCES.flatMap((s) =>
		s.titles ? [{ handle: s.actor.handle, titles: s.titles }] : [],
	);
	const groupOf = (title: string) => titleGroup(title, groups)?.handle ?? null;

	it("題に語が入った会は、店や開く人を問わず、その団体に入る", () => {
		for (const t of [
			"Misskeyバー",
			"Misskeyバー（猫吉よりお）",
			"Misskeyを語るバー(猫吉よりお@nekokitiyorio )",
			"Ｍｉｓｓｋｅｙを語るカフェ",
		])
			expect(groupOf(t)).toBe("misskey_bar");
		for (const t of [
			"死にたいバー",
			"死にたいバー(死にたいバー公式@shinitai_bar )",
			"死にたいカフェ(死にたいバー公式@shinitai_bar )",
			"死にたいバー　presented byひるねちゃん",
		])
			expect(groupOf(t)).toBe("shinitai_bar");
	});

	it("語の入っていない会は、どこにも入らない", () => {
		for (const t of ["ポーカーバー（さくら）", "哲学対話", "Mastodonバー"])
			expect(groupOf(t)).toBeNull();
	});

	it("題の語を持つのは、団体の控えだけ", () => {
		expect(groups.length).toBeGreaterThan(0);
		for (const s of SOURCES.filter((s) => s.titles))
			expect(s.actor.kind).toBe("group");
	});
});

describe("skipTitles", () => {
	it("まとも書房の営業日や搬入は写さず、会は写す", () => {
		const skip = SOURCES.find((s) => s.id === "matomo-shobo")?.skipTitles ?? [];
		for (const t of [
			"通常営業（10時～20時）",
			"店舗休業",
			"【搬入】HkyO",
			"出張イベント出店「ZINEフェス大阪」",
		])
			expect(titleBlocked(t, skip)).toBe(true);
		for (const t of ["哲学対話", "【2階】ZINEお茶会（棚主限定／要予約）"])
			expect(titleBlocked(t, skip)).toBe(false);
	});
});

describe("死にたいバーの公式の予定表", () => {
	const src = SOURCES.find((s) => s.id === "shinitai-bar");
	const groups = SOURCES.flatMap((s) =>
		s.titles ? [{ handle: s.actor.handle, titles: s.titles }] : [],
	);

	it("エデンの店の回は店の予定表から写しているので、公式からは写さない", () => {
		const skip = src?.skipPlaces ?? [];
		for (const p of [
			"イベントバーエデン 池袋本店",
			"エデン難波",
			"バーエデン神田",
			"イベントバー エデン 横浜",
		])
			expect(titleBlocked(p, skip)).toBe(true);
		for (const p of [
			"オースランド",
			"ミリヨン東照宮（宮城県仙台市青葉区）",
			"",
		])
			expect(titleBlocked(p, skip)).toBe(false);
	});

	it("題は地名と回数だけなので、会の名前を頭に付けて、団体に入れる", () => {
		expect(src?.titlePrefix).toBe("死にたいバー");
		expect(titleGroup(`${src?.titlePrefix} 名古屋vol.6`, groups)?.handle).toBe(
			"shinitai_bar",
		);
	});

	it("会でない予定（出展）は写さない", () => {
		expect(titleBlocked("文学フリマ出展", src?.skipTitles ?? [])).toBe(true);
		expect(titleBlocked("仙台Vol.4", src?.skipTitles ?? [])).toBe(false);
	});
});

describe("公式のアカウント", () => {
	const actor = (id: string) => SOURCES.find((s) => s.id === id)?.actor;
	it("死にたいバーは X、Misskeyバーは Misskey の公式を控える", () => {
		expect(actor("shinitai-bar")?.xHandle).toBe("shinitai_bar");
		expect(actor("misskey-bar")?.misskey).toBe("Misskey_bar@misskey.io");
	});
});

describe("fullAddress", () => {
	it("非公開の住所は、地図に渡す住所にしない", () => {
		expect(fullAddress("大阪", ADDRESS_HIDDEN)).toBeNull();
	});
});

describe("onlyTitles", () => {
	it("マチノマは、参加者を募っている予定だけを写す", () => {
		const only = SOURCES.find((s) => s.id === "machinoma")?.onlyTitles ?? [];
		expect(titleBlocked("【募集】りんごの会", only)).toBe(true);
		expect(titleBlocked("【貸切・募集】おやつミーテイング", only)).toBe(true);
		expect(titleBlocked("予約あり", only)).toBe(false);
		expect(titleBlocked("貸切:親子学級", only)).toBe(false);
		expect(titleBlocked("定休日", only)).toBe(false);
	});
});

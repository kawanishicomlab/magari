import { describe, expect, it } from "vitest";
import { spaceGroups } from "./space-groups";

const eden = {
	handle: "eden_g",
	name: "エデン",
	avatarUrl: null as string | null,
};
const miyako = { handle: "miyako", name: "都島", avatarUrl: "/i/a" };
const space = (
	handle: string,
	area: string,
	...groups: (typeof eden | null)[]
) => ({
	handle,
	area,
	groups: groups.filter((g) => g !== null),
});

const all = [
	space("a", "東京", eden),
	space("b", "東京", eden),
	space("c", "大阪", eden),
	space("d", "大阪", miyako),
	space("e", "大阪", miyako),
	space("f", "東京", null),
];

describe("spaceGroups", () => {
	it("ハコを束ねている団体を、軒数の多い順に並べる", () => {
		expect(spaceGroups(all, all)).toEqual([
			{ ...eden, count: 3 },
			{ ...miyako, count: 2 },
		]);
	});

	it("絞り込んだときは、出ているハコのある団体だけを残す。軒数は全体のまま", () => {
		const tokyo = all.filter((s) => s.area === "東京");
		expect(spaceGroups(all, tokyo)).toEqual([{ ...eden, count: 3 }]);
	});

	it("軒数が同じなら名前の順", () => {
		const two = [space("a", "東京", miyako), space("b", "東京", eden)];
		expect(spaceGroups(two, two).map((g) => g.name)).toEqual([
			"エデン",
			"都島",
		]);
	});

	it("団体に入っているハコが無ければ空", () => {
		expect(spaceGroups([space("f", "東京", null)], [])).toEqual([]);
	});

	it("いくつもの団体に入っているハコは、それぞれの団体で 1 軒と数える", () => {
		const both = [space("a", "東京", eden, miyako), space("b", "東京", eden)];
		expect(spaceGroups(both, both)).toEqual([
			{ ...eden, count: 2 },
			{ ...miyako, count: 1 },
		]);
	});
});

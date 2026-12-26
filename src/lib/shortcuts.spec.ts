import { describe, expect, it } from "vitest";
import { shortcutFor } from "./shortcuts.ts";

const press = (
	key: string,
	more: Partial<Parameters<typeof shortcutFor>[0]> = {},
) => shortcutFor({ key, ...more }, { typing: false, modal: false });

describe("shortcutFor", () => {
	it("キーごとに、することが決まっている", () => {
		expect(press("j")).toBe("next");
		expect(press("k")).toBe("prev");
		expect(press("ArrowLeft")).toBe("tab-prev");
		expect(press("ArrowRight")).toBe("tab-next");
		expect(press("/")).toBe("search");
		expect(press(".")).toBe("refresh");
		expect(press("n")).toBe("new");
		expect(press("?", { shiftKey: true })).toBe("help");
	});
	it("決めていないキーでは何もしない", () => {
		expect(press("x")).toBeNull();
		expect(press("J", { shiftKey: true })).toBeNull();
	});
	it("ブラウザや OS のショートカット（Ctrl・⌘・Alt との組み合わせ）は取らない", () => {
		expect(press("n", { ctrlKey: true })).toBeNull();
		expect(press("k", { metaKey: true })).toBeNull();
		expect(press("ArrowLeft", { altKey: true })).toBeNull();
	});
	it("日本語の変換中は取らない", () => {
		expect(press("j", { isComposing: true })).toBeNull();
	});
	it("字を打っているあいだと、窓が開いているあいだは取らない", () => {
		const at = { typing: false, modal: false };
		expect(shortcutFor({ key: "n" }, { ...at, typing: true })).toBeNull();
		expect(shortcutFor({ key: "j" }, { ...at, modal: true })).toBeNull();
	});
});

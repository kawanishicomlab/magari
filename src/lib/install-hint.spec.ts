import { describe, expect, it } from "vitest";
import { installHint } from "./install-hint.ts";

const base = {
	standalone: false,
	touch: true,
	visits: 3,
	dismissed: false,
	canPrompt: false,
	iosSafari: false,
};

describe("installHint", () => {
	it("入れるボタンを出せるブラウザ（Android の Chrome など）では、ボタンで案内する", () => {
		expect(installHint({ ...base, canPrompt: true })).toBe("prompt");
	});
	it("iOS の Safari では、手順を言葉で案内する", () => {
		expect(installHint({ ...base, iosSafari: true })).toBe("ios");
	});
	it("入れる手段が無いブラウザでは出さない", () => {
		expect(installHint(base)).toBeNull();
	});
	it("何度か来た人にだけ出す", () => {
		expect(installHint({ ...base, canPrompt: true, visits: 2 })).toBeNull();
	});
	it("もう入れてある・閉じた・指で使わない端末では出さない", () => {
		const can = { ...base, canPrompt: true };
		expect(installHint({ ...can, standalone: true })).toBeNull();
		expect(installHint({ ...can, dismissed: true })).toBeNull();
		expect(installHint({ ...can, touch: false })).toBeNull();
	});
});

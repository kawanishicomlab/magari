import { defineParams } from "@sveltejs/kit/params";
import { GROUP_TABS, PAGE_TABS, SPACE_TABS } from "#lib/tab-url.ts";

export const params = defineParams({
	// /@handle 形式のセグメントだけに一致し、先頭の @ を外した handle を params に渡す
	at: (param) =>
		/^@[a-z0-9_]{3,20}$/.test(param) ? param.slice(1) : undefined,
	// タブ（見せ方）は 2 段目に持つ。既定のタブは 2 段目なし（src/lib/tab-url.ts）
	spacetab: (param) => (SPACE_TABS.includes(param) ? param : undefined),
	grouptab: (param) => (GROUP_TABS.includes(param) ? param : undefined),
	pagetab: (param) => (PAGE_TABS.includes(param) ? param : undefined),
});

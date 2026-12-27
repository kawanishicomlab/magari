import { describe, expect, it } from "vitest";
import {
	arriveTab,
	keepTabState,
	leaveTab,
	tabKey,
	takeTabState,
} from "./tab-scroll.ts";

const events = tabKey("/events", null);
const wall = tabKey("/events/wall", null);

describe("タブごとの送り位置", () => {
	it("替えて戻ると、出たときの位置が返る", () => {
		leaveTab(events, wall, 1200);
		expect(arriveTab(wall)).toBeUndefined();
		leaveTab(wall, events, 300);
		expect(arriveTab(events)).toBe(1200);
	});
	it("タブを替えずに着いたページでは、位置を返さない", () => {
		leaveTab(events, wall, 1200);
		arriveTab(wall);
		expect(arriveTab(events)).toBeUndefined();
	});
	it("タグで絞った一覧は、絞らない一覧と別に覚える", () => {
		const tagged = tabKey("/events", "misskey");
		leaveTab(tagged, wall, 800);
		arriveTab(wall);
		leaveTab(wall, events, 0);
		expect(arriveTab(events)).not.toBe(800);
	});
	it("出るページが預けた中身を、戻ったページが受け取る", () => {
		leaveTab(events, wall, 1200);
		keepTabState(events, { more: 2 });
		arriveTab(wall);
		leaveTab(wall, events, 0);
		expect(takeTabState(events)).toEqual({ more: 2 });
	});
	it("タブを替えて出るのでなければ、中身を預からない", () => {
		leaveTab(events, wall, 1200);
		arriveTab(wall);
		keepTabState(wall, { stale: true });
		leaveTab(events, wall, 0);
		expect(takeTabState(wall)).toBeUndefined();
	});
});

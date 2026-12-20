import type { EventFormValues } from "#lib/event-form.ts";

const pad2 = (n: number) => String(n).padStart(2, "0");
function jstParts(d: Date) {
	const t = new Date(d.getTime() + 9 * 3_600_000);
	return {
		date: `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`,
		time: `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`,
	};
}

// 既存の会からフォーム値を作る（複製・編集）
export function toFormValues(e: {
	title: string;
	startsAt: Date;
	endsAt: Date | null;
	allDay: boolean;
	spaceHandle?: string | null;
	room: string | null;
	locationName: string | null;
	locationAddress: string | null;
	locationVisibility: "public" | "attendees";
	onlineUrl: string | null;
	description: string | null;
	feeText: string | null;
	url: string | null;
	visibility: EventFormValues["visibility"];
	postedBySpace: boolean;
	detailsInPost: boolean;
	status: string;
}): EventFormValues {
	const s = jstParts(e.startsAt);
	// 丸 1 日より長い会だけ、終わりの日を入れる（夜通しの会は「終了が開始より前なら翌日」のまま）。
	// 終日の会の終わりは次の日の 0 時なので、その手前の日
	const multi =
		e.endsAt && e.endsAt.getTime() - e.startsAt.getTime() > 86_400_000;
	return {
		title: e.title,
		date: s.date,
		endDate:
			multi && e.endsAt
				? jstParts(e.allDay ? new Date(e.endsAt.getTime() - 1) : e.endsAt).date
				: "",
		allDay: e.allDay,
		startTime: e.allDay ? "19:00" : s.time,
		endTime: e.allDay || !e.endsAt ? "" : jstParts(e.endsAt).time,
		space: e.spaceHandle ?? "",
		room: e.room ?? "",
		locationName: e.locationName ?? "",
		locationAddress: e.locationAddress ?? "",
		locationVisibility: e.locationVisibility,
		onlineUrl: e.onlineUrl ?? "",
		description: e.description ?? "",
		feeText: e.feeText ?? "",
		url: e.url ?? "",
		visibility: e.visibility,
		postedBySpace: e.postedBySpace,
		detailsInPost: e.detailsInPost,
		status: e.status === "draft" ? "draft" : "published",
	};
}

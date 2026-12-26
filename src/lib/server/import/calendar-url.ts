// ハコの管理者が入れた「予定表」を、取り込みで読む URL に直す（純粋関数）。
// 読めるのは Google カレンダー（公開 iCal・埋め込み・共有リンク・ID だけ）、ほかの公開 iCal（webcal:// も）、フリカレ、TimeTree の公開カレンダー。

const MAX_LENGTH = 500;

export const googleIcal = (calendarId: string) =>
	`https://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`;

const isCalendarId = (s: string) => /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(s);

// 共有リンクの cid は、ID をそのまま入れたものと base64 にしたものがある
function decodeCid(cid: string): string | null {
	if (isCalendarId(cid)) return cid;
	try {
		const id = atob(cid.replace(/-/g, "+").replace(/_/g, "/"));
		return isCalendarId(id) ? id : null;
	} catch {
		return null;
	}
}

// 読めない入力は null
export function parseCalendarInput(input: string): string | null {
	let s = input.trim();
	// 埋め込みコード（<iframe src="…">）を貼られたら、src だけ取り出す
	const iframe = /<iframe[^>]*\ssrc="([^"]+)"/i.exec(s);
	if (iframe) s = iframe[1].replace(/&amp;/g, "&");
	if (!s || s.length > MAX_LENGTH) return null;
	if (isCalendarId(s)) return googleIcal(s);

	let url: URL;
	try {
		url = new URL(s.replace(/^webcal:\/\//i, "https://"));
	} catch {
		return null;
	}
	if (url.protocol !== "https:") return null;
	if (url.hostname !== "calendar.google.com") return url.href;

	if (url.pathname.startsWith("/calendar/ical/")) return url.href;
	const src = url.searchParams.get("src");
	if (src && isCalendarId(src)) return googleIcal(src);
	const cid = url.searchParams.get("cid");
	const id = cid ? decodeCid(cid) : null;
	return id ? googleIcal(id) : null;
}

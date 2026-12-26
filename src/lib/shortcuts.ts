// キーボードでの操作（Shortcuts.svelte）。指での操作（タブを送る、引っぱって更新）と同じことを、キーでもできるようにする。
// 割り当ては X や Misskey に寄せる（j / k で次・前、n で新しく書く、/ で探す、. で読み直す、? で一覧）

export type Shortcut =
	| "next"
	| "prev"
	| "tab-prev"
	| "tab-next"
	| "search"
	| "refresh"
	| "new"
	| "help";

// 一覧（? で出す窓）に並べる順。label は押すキーの見せ方
export const SHORTCUTS: { keys: string[]; label: string }[] = [
	{ keys: ["j", "k"], label: "次の間・前の間へ（Enter で開く）" },
	{ keys: ["←", "→"], label: "見せ方のタブを替える" },
	{ keys: ["/"], label: "探す" },
	{ keys: ["."], label: "読み直す" },
	{ keys: ["n"], label: "まがり（間を開ける）" },
	{ keys: ["?"], label: "この一覧" },
];

const KEYS: Record<string, Shortcut> = {
	j: "next",
	k: "prev",
	ArrowLeft: "tab-prev",
	ArrowRight: "tab-next",
	"/": "search",
	".": "refresh",
	n: "new",
	"?": "help",
};

// 押されたキーですること。取らないときは null（ブラウザに任せる）。
// typing: 字を打つ欄や、矢印を自分で使う物の上。modal: 窓（<dialog>）が開いている
export function shortcutFor(
	e: {
		key: string;
		ctrlKey?: boolean;
		metaKey?: boolean;
		altKey?: boolean;
		shiftKey?: boolean;
		isComposing?: boolean;
	},
	at: { typing: boolean; modal: boolean },
): Shortcut | null {
	if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;
	if (at.typing || at.modal) return null;
	return KEYS[e.key] ?? null;
}

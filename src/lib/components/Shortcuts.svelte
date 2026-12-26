<script lang="ts">
import { SHORTCUTS, shortcutFor } from "#lib/shortcuts.ts";
import { goto, invalidateAll } from "$app/navigation";

// キーボードでの操作（決め事は shortcuts.ts）と、その一覧の窓
// onsearch: 探す欄を開いて、そこへ移る（欄を持っている +layout.svelte がする）
let { onsearch }: { onsearch: () => void } = $props();

let help = $state<HTMLDialogElement>();
// 奥付の「キー操作」からも開く
export const open = () => help?.showModal();

// j / k で渡り歩く物: 一覧の行、壁のビラ、ハコの看板と行
const ITEMS = "main :is(a.row, a.flyer-pin, a.sign, a[data-item])";
function step(by: 1 | -1) {
	const items = [...document.querySelectorAll<HTMLElement>(ITEMS)].filter(
		(el) => el.offsetParent,
	);
	const at = items.indexOf(document.activeElement as HTMLElement);
	// まだどれも選んでいなければ、いま画面に見えている最初の 1 つから
	const to =
		at >= 0
			? items[at + by]
			: items.find((el) => el.getBoundingClientRect().bottom > 80);
	if (!to) return;
	to.focus({ preventScroll: true });
	// ナビの下に隠れない位置へ（html の scroll-padding-top が効く）
	to.scrollIntoView({ block: "nearest" });
}
// タブを替える。することは、隣のタブのリンクを押すのと同じ（指で横に送るのと同じ。swipe-tabs.ts）
function turn(by: 1 | -1) {
	const current = document.querySelector("nav.tabs > a[aria-current]");
	const to =
		by > 0 ? current?.nextElementSibling : current?.previousElementSibling;
	if (to instanceof HTMLAnchorElement) to.click();
}

function onkeydown(e: KeyboardEvent) {
	if (e.defaultPrevented) return;
	const target = e.target as Element;
	const shortcut = shortcutFor(e, {
		// 字を打つ欄と、矢印を自分で使う物（選ぶ欄、間取りの図、横に送れる並び）
		typing: !!target.closest?.(
			'input, textarea, select, [contenteditable], [role="slider"], svg, canvas',
		),
		modal: !!document.querySelector("dialog[open]"),
	});
	if (!shortcut) return;
	e.preventDefault();
	if (shortcut === "next") step(1);
	else if (shortcut === "prev") step(-1);
	else if (shortcut === "tab-next") turn(1);
	else if (shortcut === "tab-prev") turn(-1);
	else if (shortcut === "search") onsearch();
	else if (shortcut === "refresh") invalidateAll();
	else if (shortcut === "new") goto("/new");
	else open();
}
</script>

<svelte:window {onkeydown} />

<!-- 一覧の窓。枠の外を押すか、Esc で閉じる -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions （キーでは Esc で閉じる） -->
<dialog bind:this={help} class="keys panel m-auto w-[min(26rem,calc(100vw-2rem))] p-5 text-text backdrop:bg-black/60" aria-labelledby="keys-title" onclick={(e) => e.target === help && help?.close()}>
	<div class="flex items-center justify-between gap-4">
		<h2 id="keys-title" class="section-sub">キー操作</h2>
		<button type="button" class="-m-2 p-2 text-lg leading-none text-muted hover:text-text" aria-label="閉じる" onclick={() => help?.close()}>×</button>
	</div>
	<dl class="mt-4 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2.5 text-sm">
		{#each SHORTCUTS as s (s.label)}
			<dt class="flex gap-1">{#each s.keys as k (k)}<kbd>{k}</kbd>{/each}</dt>
			<dd>{s.label}</dd>
		{/each}
	</dl>
	<p class="mt-4 text-xs text-muted">大きく見せたフライヤーやポスターでは、<kbd>←</kbd> <kbd>→</kbd> でめくり、<kbd>+</kbd> <kbd>-</kbd> で拡大・縮小、<kbd>0</kbd> で元の大きさ、<kbd>Esc</kbd> で閉じます。</p>
</dialog>

<style>
	/* キーの札。枠 1 本の小さな面（打ち込む字なので等幅） */
	kbd {
		display: inline-block;
		min-width: 1.6rem;
		border: 1px solid var(--color-line-strong);
		border-radius: 4px;
		padding: 0.05rem 0.4rem;
		font-family: var(--font-mono, ui-monospace, monospace);
		font-size: 0.75rem;
		text-align: center;
	}
</style>

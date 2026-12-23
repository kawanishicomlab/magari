<script lang="ts">
// 日付を選んで、その日へ移る欄（カレンダーの「‹ 今日 ›」の右）。
// 狭い画面では暦の印だけのボタンにして、同じ行に収める（欄のままだと、これだけ次の行に落ちる）。
// 欄は透かしてボタンに重ねてあり、押すと端末の日付選びが開く
let { value, onpick }: { value: string; onpick: (day: string) => void } =
	$props();

// 透かしてあるとき（狭い画面）は、マウスで押しても日付選びを開く
function open(e: MouseEvent & { currentTarget: HTMLInputElement }) {
	if (getComputedStyle(e.currentTarget).opacity !== "0") return;
	try {
		e.currentTarget.showPicker();
	} catch {
		// 開けないブラウザでは、欄を押したときの既定の動きに任せる
	}
}
</script>

<label class="btn btn-sm date-jump">
	<svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2" /></svg>
	<input type="date" {value} onchange={(e) => onpick(e.currentTarget.value)} onclick={open} class="input w-auto" aria-label="日付を選んで移動" />
</label>

<style>
	@media (max-width: 39.99rem) {
		.date-jump {
			position: relative;
		}
		.date-jump input {
			position: absolute;
			inset: 0;
			width: 100%;
			height: 100%;
			padding: 0;
			opacity: 0;
			cursor: pointer;
		}
		.date-jump:has(:focus-visible) {
			border-color: var(--color-accent-border);
		}
	}
	/* 広い画面では、ボタンの枠を消して欄をそのまま出す */
	@media (min-width: 40rem) {
		.date-jump {
			display: contents;
		}
		.date-jump svg {
			display: none;
		}
	}
</style>

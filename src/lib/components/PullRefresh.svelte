<script lang="ts">
import { awayLong, PULL_READY, pullBy } from "#lib/pull-refresh.ts";
import { invalidateAll } from "$app/navigation";

// 引っぱって更新。ページの一番上で下へ引いて離すと、いまのページの中身を読み直す（ページごとは読み込み直さない）。
// ホーム画面に入れて開くと更新ボタンが無く、iOS ではブラウザの引っぱって更新も効かないので、自前で持つ。
// ブラウザのもの（Android）は layout.css の overscroll-behavior で止めてある

// 印が降りている深さ（px）
let pull = $state(0);
let refreshing = $state(false);
// 指が触れたときの位置。横に送った・上へ送ったと分かったら null（この指では引かない）
let from: { x: number; y: number } | null = null;
let pulling = $state(false);

function start(e: TouchEvent) {
	from = null;
	if (e.touches.length !== 1 || refreshing || scrollY > 0) return;
	const target = e.target as Element;
	// 開いている窓、指で触って使う物（立体の間取り、落書きの面）、中を送れる入力欄の上では始めない
	if (
		target.closest("dialog, canvas, textarea") ||
		getComputedStyle(target).touchAction === "none"
	)
		return;
	from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}

function move(e: TouchEvent) {
	if (!from) return;
	const dx = e.touches[0].clientX - from.x;
	const dy = e.touches[0].clientY - from.y;
	if (!pulling) {
		if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
		if (dy < Math.abs(dx) || scrollY > 0) {
			from = null;
			return;
		}
		pulling = true;
	}
	pull = pullBy(dy);
}

async function end() {
	if (!pulling) return;
	from = null;
	pulling = false;
	if (pull < PULL_READY) {
		pull = 0;
		return;
	}
	refreshing = true;
	pull = PULL_READY;
	// すぐ終わっても、読み直したと分かる間だけ印を残す
	await Promise.all([
		invalidateAll().catch(() => {}),
		new Promise((r) => setTimeout(r, 400)),
	]);
	refreshing = false;
	pull = 0;
}

// 戻ってきたら読み直す。ほかのアプリやタブへ行って、しばらくして戻ると、開いたままの中身は古い（中止や変更を、古いまま見せない）。
// 印は出さず、静かに取り直す。回線が切れているあいだと、書きかけのフォームがあるページでは読み直さない（打った中身を消さない）
let left: number | null = null;
function seen() {
	if (document.hidden) {
		left = Date.now();
		return;
	}
	const long = awayLong(left, Date.now());
	left = null;
	if (!long || refreshing || !navigator.onLine) return;
	const writing = [
		...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
			'form[method="post" i] :is(input:not([type="hidden"]), textarea)',
		),
	].some((el) =>
		el instanceof HTMLInputElement && ["checkbox", "radio"].includes(el.type)
			? el.checked !== el.defaultChecked
			: el.value !== el.defaultValue,
	);
	if (!writing) invalidateAll().catch(() => {});
}
</script>

<svelte:document onvisibilitychange={seen} />
<svelte:window ontouchstart={start} ontouchmove={move} ontouchend={end} ontouchcancel={end} />

<!-- ナビの下から降りてくる丸い印。引いている間は指について降り、離すと戻る。読み直している間は回る -->
<div class="pull" class:settling={!pulling} class:ready={pull >= PULL_READY} style:--pull="{pull}px" aria-hidden={!refreshing}>
	<svg viewBox="0 0 24 24" class="h-4 w-4 {refreshing ? 'spin' : ''}" style:rotate="{pull * 4}deg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4" /></svg>
	{#if refreshing}<span class="sr-only" role="status">読み直しています</span>{/if}
</div>

<style>
	.pull {
		position: fixed;
		/* ナビの下端のすぐ上に隠れていて、引いたぶんだけ降りる */
		top: calc(var(--spacing-header) - 3rem);
		left: 50%;
		z-index: 40;
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		margin-left: -1.125rem;
		border: 1px solid var(--color-line);
		border-radius: 999px;
		background: var(--color-surface);
		color: var(--color-muted);
		translate: 0 var(--pull);
		opacity: min(1, calc(var(--pull) / 24px));
		pointer-events: none;
	}
	/* 色は、引いている途中でも変わり目を見せる。位置は、指を離してから動かす（引いているあいだは指に付ける） */
	.pull {
		transition:
			border-color 0.15s,
			color 0.15s;
	}
	.pull svg {
		transition: scale 0.2s cubic-bezier(0.2, 0.8, 0.3, 1);
	}
	.pull.settling {
		transition:
			translate 0.25s cubic-bezier(0.2, 0.8, 0.3, 1),
			opacity 0.25s,
			border-color 0.15s,
			color 0.15s;
	}
	/* 離せば読み直す深さまで来た。色のほかに、矢印がひと回り大きくなって、手応えとして伝える */
	.pull.ready {
		border-color: var(--color-accent-border);
		color: var(--color-accent-ink);
	}
	.pull.ready svg {
		scale: 1.2;
	}
	/* 回すのは transform で。引いた角度（rotate）に足されるので、離した向きからそのまま回り出す */
	.spin {
		animation: pull-spin 0.7s linear infinite;
	}
	@keyframes pull-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>

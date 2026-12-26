<script lang="ts">
import { onMount } from "svelte";
import { INSTALL_KEY, installHint, VISITS_KEY } from "#lib/install-hint.ts";

// ホーム画面に入れる案内。何度か来た人に、一覧の上で一度だけ出す（決め事は install-hint.ts）。閉じるか入れたら、もう出さない。
// show: 出してよいページ（一覧）にいる。ブラウザの知らせ（beforeinstallprompt）はどのページでも来るので、置くのはいつも
let { show }: { show: boolean } = $props();

type InstallEvent = Event & { prompt: () => Promise<unknown> };
let ask = $state<InstallEvent | null>(null);
// 端末のこと。ブラウザで読むまでは出さない（HTML は全員に同じものを配る）
let device = $state<{
	standalone: boolean;
	touch: boolean;
	visits: number;
	iosSafari: boolean;
} | null>(null);
let dismissed = $state(false);

onMount(() => {
	let visits = 0;
	try {
		dismissed = !!localStorage[INSTALL_KEY];
		visits = Number(localStorage[VISITS_KEY]) || 0;
		// 来た回数は、開き直すたびに 1 回（タブを閉じるまでは数え直さない）
		if (!sessionStorage[VISITS_KEY]) {
			sessionStorage[VISITS_KEY] = "1";
			localStorage[VISITS_KEY] = String(++visits);
		}
	} catch {
		// 覚えられない端末では、回数が足りないままなので出ない
	}
	const ua = navigator.userAgent;
	device = {
		standalone:
			matchMedia("(display-mode: standalone)").matches ||
			("standalone" in navigator && !!navigator.standalone),
		touch: matchMedia("(pointer: coarse)").matches,
		visits,
		// アプリの中のブラウザ（X など）からは入れられない。Safari そのものだけ
		iosSafari:
			/iPhone|iPad|iPod/.test(ua) &&
			/Safari\//.test(ua) &&
			!/CriOS|FxiOS|EdgiOS/.test(ua),
	};
	// ブラウザが「入れられる」と知らせてきたら、ブラウザ自身の案内は止めて、こちらのボタンから開く
	const ready = (e: Event) => {
		e.preventDefault();
		ask = e as InstallEvent;
	};
	addEventListener("beforeinstallprompt", ready);
	addEventListener("appinstalled", close);
	return () => {
		removeEventListener("beforeinstallprompt", ready);
		removeEventListener("appinstalled", close);
	};
});

const kind = $derived(
	device && installHint({ ...device, dismissed, canPrompt: !!ask }),
);

function close() {
	dismissed = true;
	try {
		localStorage[INSTALL_KEY] = "1";
	} catch {
		// 覚えられなくても、開いているあいだは閉じたまま
	}
}
// 入れるかどうかは、ブラウザの窓で決めてもらう。断られても、もう一度は出さない
async function install() {
	await ask?.prompt();
	close();
}
</script>

{#if show && kind}
	<div class="mt-4 notice notice-done flex items-center gap-3" role="status">
		<p class="min-w-0 flex-1">{kind === 'prompt' ? 'ホーム画面に入れると、アプリのように開けます。' : '共有のボタンから「ホーム画面に追加」を選ぶと、アプリのように開けます。'}</p>
		{#if kind === 'prompt'}<button type="button" class="btn btn-sm btn-primary shrink-0" onclick={install}>入れる</button>{/if}
		<button type="button" class="-m-2 shrink-0 p-2 text-lg leading-none text-muted hover:text-text" aria-label="案内を閉じる" onclick={close}>×</button>
	</div>
{/if}

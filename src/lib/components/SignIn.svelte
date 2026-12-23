<script lang="ts">
// ログインの入口。どの画面でも同じ並び（X、畳んだ中に Misskey とパスキー）で出す。
// ログインの画面（/login）と、書いてからログインする画面（GuestSubmit.svelte）で使う
import { authClient } from "#lib/auth-client.ts";
import MisskeyForm from "#lib/components/MisskeyForm.svelte";
import { SNS_ICON } from "#lib/sns.ts";

let {
	next,
	xEnabled,
	verb = "ログイン",
	back,
	open = false,
	nested = false,
	before,
}: {
	// ログインのあとに着く先
	next: string;
	xEnabled: boolean;
	// ボタンの言葉（「ログイン」「開ける」「作る」）
	verb?: string;
	// X の許可画面でやめたときに戻す先（指定が無いと、英語のエラー画面で行き止まる）。無ければ今の画面
	back?: string;
	// Misskey とパスキーを、はじめから開いておく
	open?: boolean;
	// ほかのフォームの中に置くとき（form を入れ子にしない）
	nested?: boolean;
	// ログインへ進む前にすること（書きかけを持っておく）。false を返したら進まない
	before?: () => Promise<boolean>;
} = $props();
let busy = $state(false);
let error = $state<string | null>(null);

async function x() {
	if (before && !(await before())) return;
	busy = true;
	await authClient.signIn.social({
		provider: "twitter",
		callbackURL: next,
		errorCallbackURL: back ?? location.pathname + location.search,
	});
}
async function passkey() {
	error = null;
	if (before && !(await before())) return;
	busy = true;
	const res = await authClient.signIn.passkey();
	if (res?.error) {
		busy = false;
		error =
			"パスキーでのログインに失敗しました。まだ作っていなければ、X か Misskey で入ってから作ってください。";
		return;
	}
	location.assign(next);
}
</script>

<!-- 許可画面から「戻る」で帰ってきたときに、押せないままにしない -->
<svelte:window onpageshow={() => (busy = false)} />

<div class="space-y-4">
	{#if xEnabled}
		<button type="button" class="btn btn-primary" onclick={x} disabled={busy} aria-label="X で{verb}"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON.x} /></svg>で{verb}</button>
	{/if}
	<details open={open || !xEnabled}>
		<summary class="cursor-pointer text-sm text-muted hover:text-accent-ink">Misskey・パスキーで{verb}</summary>
		<div class="mt-3 max-w-md space-y-4">
			<MisskeyForm callbackURL={next} action={verb} disabled={busy} {nested} {before} />
			<button type="button" class="btn" onclick={passkey} disabled={busy}>パスキーで{verb}</button>
		</div>
	</details>
	{#if error}<p class="notice" role="alert">{error}</p>{/if}
</div>

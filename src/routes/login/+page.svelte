<script lang="ts">
import SignIn from "#lib/components/SignIn.svelte";
import { withNext } from "#lib/next.ts";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();

const ERRORS: Record<string, string> = {
	access_denied: "X 側で許可されませんでした。許可するとログインできます。",

	miauth_state:
		"Misskey からの戻りが確認できませんでした。もう一度お試しください。",
	miauth_denied:
		"Misskey 側で許可されませんでした。許可するとログインできます。",
	miauth_user: "Misskey のアカウント情報を取れませんでした。",
	miauth_unlinked:
		"その Misskey アカウントは、前につないでいた ID から外されています。別の方法でログインして、「自分」のページからつなぎ直してください。",
};
</script>

<svelte:head><title>ログイン | イベントカレンダー◱</title></svelte:head>

<section class="mt-6 max-w-md">
	<p class="label">ログイン</p>
	<h1 class="mt-2 text-2xl">開ける人はこちら</h1>
	<p class="mt-3 text-sm text-muted">見るだけならログインは要りません。メールアドレスは使いません。</p>

	<div class="mt-8 space-y-4 border-t border-line pt-6">
		{#if data.error}<p class="notice" role="alert">{ERRORS[data.error] ?? 'ログインできませんでした。もう一度お試しください。'}</p>{/if}
		<SignIn next={data.next} xEnabled={data.xEnabled} back={withNext('/login', data.next)} open />
	</div>
	<p class="mt-4 text-xs text-dim">X と Misskey のアカウントは、入ったあと「自分」のページでいくつでもつなげます。つないだものは、どれで入っても同じ ID になります。</p>
</section>

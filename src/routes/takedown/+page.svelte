<script lang="ts">
import { authClient } from "#lib/auth-client.ts";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
let busy = $state(false);

// ログインの画面を挟まず、ここからそのまま X へ。決められるのは X の本人だけ
async function x() {
	busy = true;
	await authClient.signIn.social({
		provider: "twitter",
		callbackURL: "/takedown",
		errorCallbackURL: "/takedown",
	});
}
</script>

<!-- X の許可画面から「戻る」で帰ってきたときに、押せないままにしない -->
<svelte:window onpageshow={() => (busy = false)} />

<svelte:head>
	<title>自分の会を載せない | イベントカレンダー◱</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mt-6 max-w-md">
	<h1 class="text-2xl">自分の会を載せない</h1>
	<p class="mt-3 text-sm text-muted">
		店の予定表から写された、あなたが主催の会を、イベントカレンダー◱に載せないようにできます。X でログインして決めるだけで、運営者とのやり取りは要りません。
	</p>
	<ul class="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
		<li>あなたの X の ID が、題・説明・告知のリンクに書かれている会が消えます（済んだ会も）。これからも写しません。</li>
		<li>自分で載せた会と、引き取った会は、そのままです（会の編集画面から消せます）。</li>
		<li>いつでも、ここから元に戻せます。</li>
	</ul>

	<div class="mt-8 space-y-4 border-t border-line pt-6">
		{#if form?.error}<p class="notice" role="alert">{form.error}</p>{/if}
		{#if form?.stopped !== undefined}<p class="notice" role="status">載せないようにしました（消した会: {form.stopped} 件）。</p>{/if}
		{#if form?.resumed}<p class="notice" role="status">元に戻しました。会は、次の取り込み（1 時間ほど）で戻ります。</p>{/if}
		{#if !data.loggedIn}
			{#if data.xEnabled}
				<button type="button" class="btn btn-primary" onclick={x} disabled={busy}>X でログインする</button>
			{:else}
				<p class="text-sm"><a href="/login?next=%2Ftakedown" class="btn btn-primary" rel="nofollow">X でログインする</a></p>
			{/if}
		{:else if !data.x}
			<p class="text-sm text-muted">X をつないでいません。<a href="/me" class="underline underline-offset-2 hover:text-accent-ink">「自分」のページ</a>で X をつないでください。</p>
		{:else if data.out}
			<p class="text-sm">いま、@{data.x} の会は載せていません。</p>
			<form method="POST" action="?/resume"><button type="submit" class="btn">また載せる</button></form>
		{:else}
			<p class="text-sm">X の @{data.x} としてログインしています。</p>
			<form method="POST" action="?/stop"><button type="submit" class="btn btn-primary">@{data.x} の会を載せない</button></form>
		{/if}
	</div>
	<p class="mt-8 text-xs leading-relaxed text-dim">X の ID が書かれていない会や、X を使っていないときは、<a href="/contact?kind=takedown" class="underline underline-offset-2 hover:text-accent-ink">運営に連絡</a>してください。</p>
</section>

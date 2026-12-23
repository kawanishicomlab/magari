<script lang="ts">
import { authClient, startMiAuth } from "#lib/auth-client.ts";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
// 確かめに使うアカウントの呼び名
const who = $derived(
	[data.x && `X の @${data.x}`, data.misskey && `Misskey の @${data.misskey}`]
		.filter(Boolean)
		.join("か、"),
);
let busy = $state(false);
let error = $state<string | null>(null);
const here = $derived(`/takedown/${data.handle}`);

// ログインの画面を挟まず、ここからそのまま X か Misskey へ（引き取りの画面と同じ）
async function x() {
	busy = true;
	await authClient.signIn.social({
		provider: "twitter",
		callbackURL: here,
		errorCallbackURL: here,
	});
}
async function misskey() {
	if (!data.misskey) return;
	busy = true;
	error = null;
	const res = await startMiAuth(data.misskey.split("@")[1], here);
	if ("error" in res) {
		busy = false;
		error = res.error;
		return;
	}
	location.href = res.url;
}
</script>

<!-- 許可画面から「戻る」で帰ってきたときに、押せないままにしない -->
<svelte:window onpageshow={() => (busy = false)} />

<svelte:head>
	<title>{data.name} を非公開にする・取り下げる | イベントカレンダー◱</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mt-6 max-w-md">
	<p class="label"><a href="/@{data.handle}" class="hover:text-accent-ink">‹ {data.name} · @{data.handle}</a></p>
	<h1 class="mt-2 text-2xl">非公開にする・取り下げる</h1>
	<p class="mt-3 text-sm text-muted">
		このページを、店・団体の方が自分で止められます。運営者とのやり取りは要りません。どちらも、いつでもここから元に戻せます。
	</p>
	<ul class="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
		<li><strong>非公開にする</strong>: ページと、ここで開かれる会を、イベントカレンダー◱に出さなくなります。</li>
		<li><strong>取り下げる</strong>: 非公開にしたうえで、予定表から写した会を消し、以後は予定表も読みません。</li>
	</ul>
	{#if !data.manager && who}<p class="mt-3 text-sm text-muted">決められるのは、このページの管理者か、{who} でログインした人です。</p>{/if}

	<div class="mt-8 space-y-4 border-t border-line pt-6">
		{#if form?.error ?? error}<p class="notice" role="alert">{form?.error ?? error}</p>{/if}
		{#if form?.done === 'private'}<p class="notice" role="status">非公開にしました。</p>{/if}
		{#if form?.done === 'withdraw'}<p class="notice" role="status">取り下げました。写した会を消し、以後は予定表を読みません。</p>{/if}
		{#if form?.done === 'reopen'}<p class="notice" role="status">元に戻しました。取り下げていたときは、会は次の取り込み（1 時間ほど）で戻ります。</p>{/if}

		{#if !data.loggedIn}
			{#if data.x && data.xEnabled}<button type="button" class="btn btn-primary" onclick={x} disabled={busy}>@{data.x} でログインする</button>{/if}
			{#if data.misskey}<button type="button" class="btn {data.x && data.xEnabled ? '' : 'btn-primary'}" onclick={misskey} disabled={busy}>@{data.misskey} でログインする</button>{/if}
			<p class="text-xs text-dim">このページの管理者の方は、<a href="/login?next={encodeURIComponent(here)}" class="underline underline-offset-2 hover:text-accent-ink" rel="nofollow">ほかの方法でもログイン</a>できます。</p>
		{:else if data.byOperator}
			<p class="text-sm text-muted">運営がこのページを非表示にしています。ここからは変えられません。<a href="/contact?kind=other&about=@{data.handle}" class="underline underline-offset-2 hover:text-accent-ink">運営に連絡</a>してください。</p>
		{:else}
			{#if data.closed}
				<p class="text-sm">いま、このページは{data.closed === 'withdrawn' ? '取り下げて' : '非公開にして'}あります。</p>
				<form method="POST" action="?/reopen"><button type="submit" class="btn">元に戻す</button></form>
			{:else}
				<form method="POST" action="?/private"><button type="submit" class="btn btn-primary">非公開にする</button></form>
			{/if}
			{#if data.closed !== 'withdrawn'}
				<form method="POST" action="?/withdraw"><button type="submit" class="btn">取り下げる</button></form>
			{/if}
		{/if}
	</div>
</section>

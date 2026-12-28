<script lang="ts">
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.title} の告知を知らせる | イベントカレンダー◱</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mt-6 max-w-md">
	<p class="label"><a href="/e/{data.id}" class="hover:text-accent-ink">‹ {data.title}</a></p>
	<h1 class="mt-2 text-2xl">告知のポストを知らせる</h1>
	<p class="mt-3 text-sm text-muted">
		この会の告知のポスト（X のポストか Misskey のノート）を知っていたら、URL を教えてください。ログインは要りません。誰が知らせたかは残しません。
	</p>
	{#if data.byHost}<p class="notice mt-3">この会の主催としてログインしています。入れたポストが、そのまま告知になります（いま載っている告知も替わります）。</p>{/if}
	<ul class="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
		<li>入れたポストは、すぐに会のページに載ります。画像が付いていれば、フライヤーになります。</li>
		<li>入れるのは、主催かお店が、この会について出しているポストだけにしてください。</li>
	</ul>

	{#if data.unverified}
		<div class="mt-8 border-t border-line pt-6">
			<h2 class="text-sm">いま載っている告知</h2>
			<p class="mt-1 text-xs text-muted">誰かが知らせてくれたポストで、主催やお店のものとは確かめられていません。この会の告知でなければ、外してください（誰でも外せます）。主催かお店が、この会の日付か名前を書いているポストを下に入れると、置き換わります。</p>
			<p class="mt-3 break-all text-sm"><a href={data.unverified} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener nofollow" target="_blank">{data.unverified}</a></p>
			<form method="POST" action="?/remove" class="mt-3"><button type="submit" class="btn text-xs">この告知を外す</button></form>
		</div>
	{/if}

	{#if data.hints.length}
		<div class="mt-8 border-t border-line pt-6">
			<h2 class="text-sm">告知かもしれないポスト</h2>
			<p class="mt-1 text-xs text-muted">主催かお店のポストから、機械が見つけたものです。開いて確かめて、この会の告知なら知らせてください。</p>
			{#each data.hints as url (url)}
				<form method="POST" action="?/set" class="mt-3 flex items-center gap-3">
					<input type="hidden" name="url" value={url} />
					<a href={url} class="min-w-0 flex-1 truncate text-sm underline underline-offset-2 hover:text-accent-ink" rel="noopener nofollow" target="_blank">{url}</a>
					<button type="submit" class="btn shrink-0 text-xs">これが告知</button>
				</form>
			{/each}
		</div>
	{/if}

	<form method="POST" action="?/set" class="mt-8 space-y-4 border-t border-line pt-6">
		{#if form?.error}<p class="notice" role="alert">{form.error}</p>{/if}
		<div class="text-sm text-muted">
			<p>ポストを X で探す（上から順に、絞り込みが強い）:</p>
			<ol class="mt-1 list-decimal space-y-1 pl-5">
				{#if data.search.byDate}<li><a href={data.search.byDate} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener" target="_blank">日付から</a> <span class="text-xs text-dim">主催とお店のポストで、この日を書いたもの</span></li>{/if}
				<li><a href={data.search.byTitle} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener" target="_blank">会の名前から</a> <span class="text-xs text-dim">誰のポストでも</span></li>
				{#if data.search.byMedia}<li><a href={data.search.byMedia} class="underline underline-offset-2 hover:text-accent-ink" rel="noopener" target="_blank">画像から</a> <span class="text-xs text-dim">主催とお店の、画像の付いたポストをぜんぶ</span></li>{/if}
			</ol>
			<p class="mt-1 text-xs text-dim">X の検索が開きます（X にログインしていると使えます）。見つけたポストの URL を、下に貼ってください。</p>
		</div>
		<label class="block text-sm">
			<span class="text-muted">告知のポストの URL</span>
			<input name="url" value={form?.url ?? data.prefill} required class="input mt-1" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://x.com/…/status/…" />
		</label>
		<button type="submit" class="btn btn-primary">知らせる</button>
	</form>
</section>

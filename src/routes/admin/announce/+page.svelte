<script lang="ts">
import { formatDay } from "#lib/date.ts";
import { enhance } from "$app/forms";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>告知 | イベントカレンダー◱</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mt-6">
	<div class="section-head"><h1 class="section-title">機械が載せた告知</h1></div>
	<p class="mb-6 text-sm text-muted">X の検索で見つけて載せた告知です。告知だと読んだ確率の低い順に並びます。違うものを外すと、そのポストは二度と載せません。</p>
	{#if form?.error}<p class="notice mb-4" role="alert">{form.error}</p>{/if}
	{#each data.found as e (e.id)}
		<div class="panel mb-3 flex items-start gap-4 p-4">
			{#if e.flyer}<img src="{e.flyer}?w=480" alt="" class="w-24 shrink-0" loading="lazy" />{/if}
			<div class="min-w-0 flex-1">
				<p class="text-sm text-muted">{formatDay(e.startsAt)}・{e.score?.toFixed(2)}{e.flyer ? '' : '・画像なし'}</p>
				<p><a href="/e/{e.id}">{e.title}</a></p>
				<p class="truncate text-sm"><a href={e.url} target="_blank" rel="noreferrer">{e.url}</a></p>
				<form method="POST" use:enhance class="mt-3 flex gap-2">
					<input type="hidden" name="id" value={e.id} />
					<button type="submit" formaction="?/keep" class="btn">合っている</button>
					<button type="submit" formaction="?/remove" class="btn text-accent-ink">違うので外す</button>
				</form>
			</div>
		</div>
	{:else}
		<p class="text-sm text-muted">見直す告知はありません。</p>
	{/each}
	<h2 class="mt-10 mb-2 text-sm">告知かもしれないポストのある会</h2>
	<p class="mb-3 text-sm text-muted">機械が言い切れなかった候補があります。会の「告知を知らせる」ページで選べます。</p>
	{#each data.hinted as e (e.id)}
		<p class="text-sm"><a href="/e/{e.id}/announce">{formatDay(e.startsAt)}・{e.title}</a></p>
	{:else}
		<p class="text-sm text-muted">ありません。</p>
	{/each}

	<h2 class="mt-10 mb-2 text-sm">読んだポスト</h2>
	{#each data.reads as r (r.day)}
		<p class="text-sm">{r.day}・{r.posts} 件（${(r.posts * 0.005).toFixed(2)}）{r.stopped ? '・X に断られて止めた' : ''}</p>
	{:else}
		<p class="text-sm text-muted">まだ読んでいません。</p>
	{/each}
</section>

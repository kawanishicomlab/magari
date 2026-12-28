<script lang="ts">
import { formatDay, formatTime } from "#lib/date.ts";
import { enhance } from "$app/forms";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();

// 開いている会（1 つだけ）
let opened = $state<string | null>(null);
let hintedOnly = $state(false);
// お店ごとにまとめるか（お店の X を 1 度開けば、その店の会をまとめて埋められる）
let bySpace = $state(false);
let space = $state<string | null>(null);
// 会の名前で絞る（全角と半角、大文字と小文字は区別しない。空白で区切ると、どれも含むもの）
let query = $state("");
const plain = (text: string) => text.normalize("NFKC").toLowerCase();
const words = $derived(plain(query).split(/\s+/).filter(Boolean));
const NO_SPACE = "お店なし";
// お店の名前と、告知の無い会の数。多い順
const spaces = $derived.by(() => {
	const count = new Map<string, number>();
	for (const e of data.wanted)
		count.set(e.space ?? NO_SPACE, (count.get(e.space ?? NO_SPACE) ?? 0) + 1);
	return [...count].sort((a, b) => b[1] - a[1]);
});
const shown = $derived(
	data.wanted.filter((e) => {
		const text = plain(`${e.title} ${e.space ?? ""}`);
		return (
			(!hintedOnly || e.hints.length) &&
			(!space || (e.space ?? NO_SPACE) === space) &&
			words.every((w) => text.includes(w))
		);
	}),
);
// 日ごとか、お店ごとにまとめる
const groups = $derived.by(() => {
	const map = new Map<string, typeof data.wanted>();
	for (const e of shown) {
		const key = bySpace ? (e.space ?? NO_SPACE) : formatDay(e.startsAt);
		map.set(key, [...(map.get(key) ?? []), e]);
	}
	return bySpace
		? [...map].sort((a, b) => b[1].length - a[1].length)
		: [...map];
});
const hinted = $derived(data.wanted.filter((e) => e.hints.length).length);
const today = $derived(data.reads[0]);
</script>

<svelte:head>
	<title>告知 | イベントカレンダー◱</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mt-6">
	<div class="section-head"><h1 class="section-title">告知</h1></div>

	<dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
		<a href="#review" class="panel p-4"><dt class="text-xs text-muted">見直しを待つ告知</dt><dd class="mt-1 text-2xl tabular-nums">{data.found.length}</dd></a>
		<a href="#wanted" class="panel p-4"><dt class="text-xs text-muted">告知の無い会（2 週間）</dt><dd class="mt-1 text-2xl tabular-nums">{data.wanted.length}</dd></a>
		<a href="#wanted" class="panel p-4"><dt class="text-xs text-muted">うち、候補のある会</dt><dd class="mt-1 text-2xl tabular-nums">{hinted}</dd></a>
		<a href="#reads" class="panel p-4"><dt class="text-xs text-muted">きょう読んだポスト</dt><dd class="mt-1 text-2xl tabular-nums">{today?.posts ?? 0}<span class="text-sm text-muted"> / {data.dailyReads}</span></dd></a>
	</dl>

	{#if form?.error}<p class="notice mt-6" role="alert">{form.error}</p>{/if}
	{#if form?.done}<p class="notice notice-done mt-6" role="status">{form.done}</p>{/if}

	<div id="review" class="mt-10 flex items-baseline justify-between gap-4">
		<h2>機械が載せた告知</h2>
		{#if data.found.length > 1}
			<form method="POST" action="?/keepAll" use:enhance onsubmit={(e) => { if (!confirm(`並んでいる ${data.found.length} 件を、ぜんぶ合っているとしますか？`)) e.preventDefault(); }}>
				<button type="submit" class="btn btn-sm">残りはぜんぶ合っている</button>
			</form>
		{/if}
	</div>
	<p class="mt-1 text-sm text-muted">X の検索で見つけて載せたものです。告知だと読んだ確率の低い順。違うものを外すと、そのポストは二度と載せません。</p>
	<div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each data.found as e (e.id)}
			<article class="panel flex flex-col overflow-hidden">
				<a href={e.url} target="_blank" rel="noreferrer" class="flex h-56 items-center justify-center bg-black/20" title="ポストを開く">
					{#if e.flyer}
						<img src="{e.flyer}?w=480" alt="" class="h-full w-full object-contain" loading="lazy" />
					{:else}
						<span class="text-sm text-dim">画像なし（ポストを開く）</span>
					{/if}
				</a>
				<div class="flex flex-1 flex-col p-4">
					<p class="flex items-baseline justify-between gap-2 text-xs text-muted">
						<span class="truncate">{formatDay(e.startsAt)}{#if e.space}・{e.space}{/if}</span>
						<span class="shrink-0 tabular-nums" class:text-accent-ink={(e.score ?? 0) < 0.7} title="告知だと読んだ確率">{Math.round((e.score ?? 0) * 100)}%</span>
					</p>
					<p class="mt-1 line-clamp-2 text-sm"><a href="/e/{e.id}" class="hover:text-accent-ink">{e.title}</a></p>
					<form method="POST" use:enhance class="mt-auto flex gap-2 pt-4">
						<input type="hidden" name="id" value={e.id} />
						<button type="submit" formaction="?/keep" class="btn btn-sm flex-1">合っている</button>
						<button type="submit" formaction="?/remove" class="btn btn-sm flex-1 text-accent-ink">違うので外す</button>
					</form>
				</div>
			</article>
		{:else}
			<p class="text-sm text-muted sm:col-span-2 lg:col-span-3">見直す告知はありません。</p>
		{/each}
	</div>

	<h2 class="mt-12">見かけたポストを載せる</h2>
	<p class="mt-1 text-sm text-muted">告知のポストの URL を貼ると、どの会の告知かを探します。</p>
	<form method="POST" action="?/find" use:enhance={() => ({ update }) => update({ reset: false })} class="mt-4 flex gap-2">
		<input name="url" value={form?.url ?? ''} required class="input min-w-0 flex-1" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://x.com/…/status/…" aria-label="告知のポストの URL" />
		<button type="submit" class="btn shrink-0">会を探す</button>
	</form>
	{#if form?.matches}
		<div class="panel mt-3 divide-y divide-line">
			{#if form.guessed && form.matches.length}<p class="p-3 text-xs text-muted">ポストに日付や会の名前が見つからなかったので、同じ主催かお店の会を並べています。</p>{/if}
			{#each form.matches as e (e.id)}
				<form method="POST" action="?/attach" use:enhance class="flex items-center gap-3 p-3">
					<input type="hidden" name="id" value={e.id} />
					<input type="hidden" name="url" value={form.url} />
					<p class="min-w-0 flex-1 text-sm"><span class="text-muted">{formatDay(e.startsAt)}</span> <a href="/e/{e.id}" class="hover:text-accent-ink">{e.title}</a>{#if e.space}<span class="ml-2 text-xs text-dim">{e.space}</span>{/if}</p>
					<button type="submit" class="btn btn-sm shrink-0">この会に載せる</button>
				</form>
			{:else}
				<p class="p-3 text-sm text-muted">このポストを出した主催かお店の会は、告知の無い会の中に見つかりませんでした。</p>
			{/each}
		</div>
	{/if}

	<h2 id="wanted" class="mt-12">告知がまだ無い会</h2>
	<p class="mt-1 text-sm text-muted">この先 2 週間。会を押すと、X で探すリンクと、URL を貼る欄が開きます。</p>

	<div class="mt-4 flex gap-2">
		<input type="search" bind:value={query} class="input min-w-0 flex-1" autocapitalize="off" spellcheck="false" placeholder="会の名前で絞る" aria-label="告知がまだ無い会を、名前で絞る" />
		<div class="flex shrink-0 overflow-hidden rounded-sm border border-line text-xs" role="group" aria-label="まとめ方">
			<button type="button" class="px-3 {bySpace ? 'text-muted' : 'bg-accent-soft text-accent-ink'}" aria-pressed={!bySpace} onclick={() => (bySpace = false)}>日ごと</button>
			<button type="button" class="border-l border-line px-3 {bySpace ? 'bg-accent-soft text-accent-ink' : 'text-muted'}" aria-pressed={bySpace} onclick={() => (bySpace = true)}>お店ごと</button>
		</div>
	</div>
	<div class="mt-3 flex gap-2 overflow-x-auto pb-1">
		{#if hinted}<button type="button" class="chip {hintedOnly ? 'chip-tape' : 'chip-plain'}" aria-pressed={hintedOnly} onclick={() => (hintedOnly = !hintedOnly)}>候補あり {hinted}</button>{/if}
		{#each spaces as [name, count] (name)}
			<button type="button" class="chip {space === name ? 'chip-tape' : 'chip-plain'}" aria-pressed={space === name} onclick={() => (space = space === name ? null : name)}>{name} {count}</button>
		{/each}
	</div>
	<p class="mt-2 text-xs text-muted">{shown.length} 件{#if shown.length !== data.wanted.length}（{data.wanted.length} 件中）{/if}</p>

	{#each groups as [label, list] (label)}
		<section class="mt-5">
			<h3 class="sticky top-0 z-10 flex items-baseline gap-2 border-b border-line bg-[var(--color-bg)] py-2 text-sm">
				<span>{label}</span><span class="text-xs text-muted tabular-nums">{list.length}</span>
			</h3>
			<ul>
				{#each list as e (e.id)}
					{@const on = opened === e.id}
					<li class="border-b border-line/50 {on ? 'bg-white/[0.03]' : ''}">
						<button type="button" class="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-white/[0.03]" aria-expanded={on} onclick={() => (opened = on ? null : e.id)}>
							<span class="{bySpace ? 'w-20' : 'w-11'} shrink-0 text-xs text-muted tabular-nums">{bySpace ? formatDay(e.startsAt) : formatTime(e.startsAt)}</span>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-sm">{e.title}</span>
								{#if !bySpace && e.space}<span class="block truncate text-xs text-dim">{e.space}</span>{/if}
							</span>
							{#if e.hints.length}<span class="chip shrink-0">候補 {e.hints.length}</span>{/if}
							<span class="shrink-0 text-xs text-dim" aria-hidden="true">{on ? '▴' : '▾'}</span>
						</button>
						{#if on}
							<div class="space-y-3 px-1 pb-4 {bySpace ? 'sm:pl-24' : 'sm:pl-15'}">
								{#each e.hints as url (url)}
									<form method="POST" action="?/attach" use:enhance class="flex items-center gap-2">
										<input type="hidden" name="id" value={e.id} />
										<input type="hidden" name="url" value={url} />
										<a href={url} target="_blank" rel="noreferrer" class="min-w-0 flex-1 truncate text-sm underline underline-offset-2">{url.replace('https://x.com/', '@').replace(/\/status\/.*/, ' のポスト（候補）')}</a>
										<button type="submit" class="btn btn-sm shrink-0">これを載せる</button>
									</form>
								{/each}
								<p class="flex flex-wrap items-center gap-2 text-xs text-muted">
									<span>X で探す</span>
									{#if e.search.byDate}<a href={e.search.byDate} target="_blank" rel="noreferrer" class="chip chip-plain">日付から</a>{/if}
									<a href={e.search.byTitle} target="_blank" rel="noreferrer" class="chip chip-plain">会の名前から</a>
									{#if e.search.byMedia}<a href={e.search.byMedia} target="_blank" rel="noreferrer" class="chip chip-plain">画像から</a>{/if}
									<a href="/e/{e.id}" class="ml-auto underline underline-offset-2 hover:text-accent-ink">会のページ</a>
								</p>
								<form method="POST" action="?/attach" use:enhance class="flex gap-2">
									<input type="hidden" name="id" value={e.id} />
									<!-- svelte-ignore a11y_autofocus -->
									<input name="url" required autofocus class="input min-w-0 flex-1 text-sm" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="見つけたポストの URL を貼る" aria-label="{e.title} の告知のポストの URL" />
									<button type="submit" class="btn btn-primary shrink-0">載せる</button>
								</form>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<p class="mt-4 text-sm text-muted">{shown.length === data.wanted.length ? 'ありません。' : '当てはまる会はありません。'}</p>
	{/each}

	<h2 id="reads" class="mt-12">読んだポスト</h2>
	<p class="mt-1 text-sm text-muted">X の検索で読んだ数。1 件 $0.005、1 日 {data.dailyReads} 件まで。</p>
	<table class="mt-3 text-sm tabular-nums">
		<tbody>
			{#each data.reads as r (r.day)}
				<tr><td class="pr-6 text-muted">{r.day}</td><td class="pr-6 text-right">{r.posts} 件</td><td class="pr-6 text-right">${(r.posts * 0.005).toFixed(2)}</td><td class="text-accent-ink">{r.stopped ? 'X に断られて止めた' : ''}</td></tr>
			{:else}
				<tr><td class="text-muted">まだ読んでいません。</td></tr>
			{/each}
		</tbody>
	</table>
</section>

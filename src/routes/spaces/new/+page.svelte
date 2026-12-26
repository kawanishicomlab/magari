<script lang="ts">
import { onMount } from "svelte";
import Field from "#lib/components/Field.svelte";
import GuestSubmit from "#lib/components/GuestSubmit.svelte";
import { resumeStash } from "#lib/guest.ts";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
let formEl = $state<HTMLFormElement>();
// svelte-ignore state_referenced_locally -- 戻ってきた直後だけ。送り終えたら、いつもの画面
let resuming = $state(data.resume);

onMount(async () => {
	if (!data.resume) return;
	// ログインから戻った。書いておいた中身を、そのまま送る。通らなかったら、エラーと打った中身でフォームを出す
	const sent = await resumeStash("/spaces/new", "/spaces/new");
	if (!sent?.done) resuming = false;
});
// 予定表の欄は場のときだけ出す。送り直しで戻ってきたら、選んでいた種類から
let kind = $derived(form?.kind ?? "space");
</script>

<svelte:head><title>ハコを登録する | イベントカレンダー◱</title></svelte:head>

<section class="mt-6 max-w-md">
	<p class="label">ハコを登録する</p>
	<h1 class="mt-2 text-2xl">場所を貸す側のページを作る</h1>
	<p class="mt-3 text-sm text-muted">
		店や会場（ハコ）、団体のページを作ります。<code>/@ID</code> がそのページになり、紹介とアクセスを載せられ、そこで開かれる間が並びます。
		そのハコで開かれる間は自動でカレンダーに並びます。
		いま使っている予定表があれば、URL を貼るだけで、あとは何もしなくても載り続けます。
	</p>

	{#if resuming}
		<p class="mt-8 text-sm text-muted" role="status">作っています…</p>
	{:else}
	<form method="POST" bind:this={formEl} class="mt-8 space-y-5 border-t border-line pt-6">
		{#if form?.error}<p class="notice" role="alert">{form.error}</p>{/if}
		<Field label="種類">
			<select name="kind" class="input" bind:value={kind}>
				<option value="space">場（店・会場・スペース）</option>
				<option value="group">団体（自助会・サークルなど）</option>
			</select>
		</Field>
		<Field label="ID" hint="小文字の英数字と _ で 3〜20 文字。あとから変えられません">
			<div class="flex items-center gap-1"><span class="text-muted">@</span><input name="handle" value={form?.handle ?? ''} required pattern={'[a-z0-9_]{3,20}'} class="input" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="curry_shop" /></div>
		</Field>
		<Field label="名前">
			<input name="name" value={form?.name ?? ''} required maxlength="50" class="input" placeholder="例: カレー屋○○" />
		</Field>
		<Field label="都道府県" hint="無くても作れます。入れると、エリアで絞った一覧にも出ます">
			<input name="region" value={form?.region ?? ''} maxlength="10" class="input" placeholder="東京都" />
		</Field>
		{#if kind === 'space'}
			<Field label="予定表の URL" hint="無くても作れます。Google カレンダー（共有や埋め込みの URL、カレンダー ID、iCal の URL のどれでも）、iCloud や Outlook などの公開 iCal、フリカレ、TimeTree の公開カレンダー。だれでも見られる設定（一般公開）にしてください。写すのは題・日時・場所・説明の冒頭 120 字と、元の告知へのリンクだけ">
				<input name="calendar" value={form?.calendar ?? ''} maxlength="2000" class="input" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://calendar.google.com/…" />
			</Field>
		{/if}
		{#if data.guest}
			<GuestSubmit form={formEl} key="/spaces/new" verb="作る" xEnabled={data.guest.xEnabled} />
		{:else}
			<button type="submit" class="btn btn-primary">作る</button>
		{/if}
	</form>
	{/if}
</section>

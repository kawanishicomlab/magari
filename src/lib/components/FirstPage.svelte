<script lang="ts">
// はじめての人が、間を開ける（引き取る）その画面で、自分のページの ID と名前も決める。
// 別の画面を挟まないため。欄の名前は ensureActor（me.ts）が読む
import Field from "#lib/components/Field.svelte";

let {
	handle,
	name,
	guest = false,
}: {
	handle: string;
	name: string;
	// まだログインしていない人。だれか分からないので、欄は畳んでおき、空のままでも送れる
	// （空欄は、ログインしたアカウントのもので埋める）
	guest?: boolean;
} = $props();
</script>

{#snippet fields()}
	<div class="grid gap-4 sm:grid-cols-2">
		<Field label="ID" hint="小文字の英数字と _ で 3〜20 文字。あとから変えられません{guest ? '。空のままなら X の ID' : ''}">
			<div class="flex items-center gap-1"><span class="text-muted">@</span><input name="pageHandle" value={handle} required={!guest} pattern={'[a-z0-9_]{3,20}'} class="input" autocapitalize="off" autocorrect="off" spellcheck="false" /></div>
		</Field>
		<Field label="表示名" hint={guest ? '空のままなら、アカウントの名前' : undefined}>
			<input name="pageName" value={name} required={!guest} maxlength="50" class="input" />
		</Field>
	</div>
{/snippet}

{#if guest}
	<details class="border-t border-line pt-4" open={!!(handle || name)}>
		<summary class="cursor-pointer text-sm text-muted hover:text-accent-ink">はじめての方: 自分のページの ID と名前を決める（決めなければ、X の ID とアカウントの名前）</summary>
		<div class="mt-4">{@render fields()}</div>
	</details>
{:else}
	<div class="space-y-4 border-t border-line pt-4">
		<p class="text-sm text-muted">はじめての方へ。<code>/@ID</code> があなたのページになり、開けた間が並びます。</p>
		{@render fields()}
		<p class="text-xs text-dim">ログインした X や Misskey のアカウントは、あなたのページの名前の下に出ます。始めると、<a href="/terms" class="underline underline-offset-2 hover:text-accent-ink">利用規約</a>と<a href="/privacy" class="underline underline-offset-2 hover:text-accent-ink">プライバシーポリシー</a>に同意したことになります。</p>
	</div>
{/if}

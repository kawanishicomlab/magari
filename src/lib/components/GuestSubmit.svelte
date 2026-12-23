<script lang="ts">
// ログインしていない人の「開ける」「作る」。書いた中身を端末に持っておき（stash.ts）、
// ログインから戻ったところで、そのまま送る（guest.ts）。ログインの画面は挟まない。
// フォームの中に置くので、Misskey の欄は nested（form を入れ子にしない）
import SignIn from "#lib/components/SignIn.svelte";
import { resumeUrl } from "#lib/resume.ts";
import { saveStash } from "#lib/stash.ts";

let {
	form,
	key,
	verb,
	xEnabled,
}: {
	form: HTMLFormElement | undefined;
	// フォームのページのパス（/new、/spaces/new）
	key: string;
	// 「開ける」「作る」
	verb: string;
	xEnabled: boolean;
} = $props();
let error = $state<string | null>(null);

// 足りない欄があれば、ログインへ進む前にその場で知らせる
async function keep(): Promise<boolean> {
	error = null;
	if (!form?.reportValidity()) return false;
	try {
		await saveStash(key, new FormData(form));
		return true;
	} catch {
		error =
			"このブラウザでは、書いた内容を持ち越せません。先にログインしてから、書いてください。";
		return false;
	}
}
</script>

<div class="space-y-4 pt-2">
	<SignIn next={resumeUrl(key)} {verb} {xEnabled} nested before={keep} />
	{#if error}<p class="notice" role="alert">{error}</p>{/if}
	<p class="text-xs text-dim">ログインすると、書いた内容でそのまま{verb}ところまで進みます。メールアドレスは使いません。はじめての方は、始めると<a href="/terms" class="underline underline-offset-2 hover:text-accent-ink">利用規約</a>と<a href="/privacy" class="underline underline-offset-2 hover:text-accent-ink">プライバシーポリシー</a>に同意したことになります。</p>
</div>

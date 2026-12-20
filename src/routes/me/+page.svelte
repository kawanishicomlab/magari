<script lang="ts">
import { authClient } from "#lib/auth-client.ts";
import MisskeyForm from "#lib/components/MisskeyForm.svelte";
import Picture from "#lib/components/Picture.svelte";
import PushToggle from "#lib/components/PushToggle.svelte";
import { formatWhen } from "#lib/date.ts";
import { MISSKEY_ICON, SNS_ICON } from "#lib/sns.ts";
import { invalidateAll } from "$app/navigation";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const name = $derived(data.actor?.name ?? data.account.name);
const face = $derived(data.actor ? data.actor.avatarUrl : data.account.image);
let passkeyMsg = $state<string | null>(null);
let linkMsg = $state<string | null>(null);

const LINK_ERRORS: Record<string, string> = {
	miauth_state:
		"Misskey からの戻りが確認できませんでした。もう一度お試しください。",
	miauth_denied: "Misskey 側で許可されませんでした。",
	miauth_user: "Misskey のアカウント情報を取れませんでした。",
	account_already_linked_to_different_user:
		"その X アカウントは、すでに別の ID で使われています。まとめたいときは運営に連絡してください。",
	miauth_linked_elsewhere:
		"その Misskey アカウントは、すでに別の ID で使われています。まとめたいときは運営に連絡してください。",
};

async function addPasskey() {
	const res = await authClient.passkey.addPasskey({
		name: "イベントカレンダー◱",
	});
	passkeyMsg = res?.error
		? "パスキーの登録に失敗しました"
		: "パスキーを登録しました。次回からパスキーでログインできます。";
}
async function linkX() {
	await authClient.linkSocial({
		provider: "twitter",
		callbackURL: "/me?linked",
		errorCallbackURL: "/me",
	});
}
async function unlink(id: string) {
	if (!confirm("このログイン方法を外しますか？")) return;
	const res = await authClient.unlinkAccount({ accountId: id });
	linkMsg = res?.error
		? "外せませんでした。最後のログイン方法は外せません。"
		: null;
	await invalidateAll();
}
</script>

<svelte:head><title>自分 | イベントカレンダー◱</title></svelte:head>

<!-- 自分のページ（/@handle）と同じ名刺のカード（.profile-card）: 上辺にバナー、その下端に重ねて左に丸い顔、右にボタン、下に名前と @ID -->
<header class="profile-card mt-6 mb-8 p-5 sm:p-6">
	<div class="kraft relative -mx-5 -mt-5 aspect-[3/1] overflow-hidden rounded-t-(--radius-lg) sm:-mx-6 sm:-mt-6">
		{#if data.headerUrl}<Picture src={data.headerUrl} alt="" sizes="(min-width: 64rem) 60rem, 100vw" class="h-full w-full object-cover" /><span class="profile-fade"></span>{/if}
	</div>
	<div class="flex items-start justify-between gap-3">
		<div class="kraft relative -mt-10 shrink-0 rounded-full p-1 sm:-mt-14">
			{#if face}
				<img src={face} alt="" class="h-20 w-20 rounded-full object-cover sm:h-28 sm:w-28" />
			{:else}
				<span class="grid h-20 w-20 place-items-center rounded-full bg-surface font-serif text-4xl text-accent-ink sm:h-28 sm:w-28" aria-hidden="true">{[...name][0] ?? ''}</span>
			{/if}
		</div>
		<div class="mt-3 flex flex-wrap justify-end gap-2">
			<!-- 開ける入口はナビの「まがり」だけ。ログインにまつわるもの（パスキー）は下の「ログイン方法」にまとめる -->
			{#if data.actor}
				<a href="/@{data.actor.handle}" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">自分のページ ›</a>
				<a href="/@{data.actor.handle}/edit" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">ページを編集</a>
			{/if}
			{#if data.isAdmin}<a href="/admin" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">運営の画面 ›</a>{/if}
			<form method="POST" action="/logout"><button type="submit" class="btn px-2 py-2 text-xs sm:px-3 sm:text-sm">ログアウト</button></form>
		</div>
	</div>
	<h1 class="mt-3 text-[clamp(1.5rem,3vw,2rem)] leading-tight">{name}</h1>
	<p class="mt-1 text-sm text-muted">{#if data.actor}@{data.actor.handle} · {/if}自分</p>
	{#if !data.actor}<p class="mt-4 text-xs text-dim">ハコや団体のページは、このまま下から編集できます。自分の名前で間を開けるときに、<a href="/welcome?next=/me" class="underline underline-offset-2 hover:text-accent-ink">自分のページ</a>を作ります。</p>{/if}
</header>

{#snippet list(title: string, items: typeof data.drafts)}
	<section class="mb-10">
		<div class="section-head"><h2 class="section-sub">{title}</h2><span class="chip">{items.length} 間</span></div>
			<!-- みんなの一覧やプロフィールと同じ、半透明の 1 枚に罫線で区切った流れ。行はつぶやきの形で、上に日時、その下に題、さらに下に札と操作 -->
			<div class="rule-list times">
				{#each items as e (e.id)}
					<div class="row">
						<span class="block text-sm tabular-nums leading-snug text-muted">{formatWhen(e)}</span>
						<span class="block min-w-0">
							<a href="/e/{e.id}/edit" class="mt-0.5 block font-serif text-md font-bold leading-snug hover:text-accent-ink">{e.title}</a>
							<span class="mt-1 flex flex-wrap gap-2 text-xs text-muted">
								<!-- 下書きは見出しで分かり、公開は既定なので、札は中止だけ -->
								{#if e.status === 'cancelled'}<span class="chip chip-plain">中止</span>{/if}
								{#if e.visibility === 'unlisted'}<span class="chip chip-plain">URL 限定</span>{:else if e.visibility === 'login'}<span class="chip chip-plain">ログイン限定</span>{:else if e.visibility === 'home'}<span class="chip chip-plain">ページだけ</span>{/if}
								{#if e.postedBySpace}<span class="chip chip-plain">ほかの人の会</span>{/if}
								<a href="/e/{e.id}" class="hover:text-accent-ink">見る ›</a>
								<a href="/new?from={e.id}" class="hover:text-accent-ink">複製 ›</a>
							</span>
						</span>
					</div>
				{/each}
			</div>
	</section>
{/snippet}

<!-- 自分が主催の公開の会は、自分のページ（上の「自分のページ ›」）に並ぶので、ここでは繰り返さない。
     出すのは、そこに並ばない会だけ: 下書き、URL 限定、管理しているハコ・団体の会。自分のページの無い人には、ぜんぶ出る -->
{#if data.drafts.length}{@render list('下書き', data.drafts)}{/if}
{#if data.upcoming.length}{@render list(data.actor ? '自分のページに出ていない間' : 'これからの間', data.upcoming)}{/if}
{#if data.past.length}{@render list(data.actor ? '自分のページに出ていない、これまでの間' : 'これまでの間', data.past)}{/if}

<section class="mb-10">
	<div class="section-head">
		<h2 class="section-sub">管理しているハコ・団体</h2>
		<a href="/spaces/new" class="btn">ハコを登録する</a>
	</div>
	{#if data.managed.length === 0}
		<p class="text-sm text-muted">店や会場のページを作ると、紹介・出店プラン・アクセス・お知らせを載せられます。</p>
	{:else}
		<div class="rule-list">
			{#each data.managed as a (a.id)}
				<div class="row items-center">
					<span class="text-xs text-muted">{a.kind === 'space' ? 'ハコ' : '団体'}</span>
					<span class="flex flex-wrap items-center gap-3">
						<a href="/@{a.handle}/edit" class="text-md font-bold hover:text-accent-ink">{a.name}</a>
						<span class="text-xs text-muted">@{a.handle}</span>
						<a href="/@{a.handle}" class="text-xs text-muted hover:text-accent-ink">見る ›</a>
					</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

<!-- いま知らせるのはハコの出来事だけなので、ハコを管理している人にだけ出す -->
{#if data.vapidKey && data.managed.some((a) => a.kind === 'space')}
	<section id="notifications" class="mb-10">
		<div class="section-head"><h2 class="section-sub">通知</h2></div>
		<p class="mb-3 text-sm text-muted">管理しているハコに、ほかの人が間を開けたとき、このブラウザに知らせます。受け取りたい端末ごとに入れてください。</p>
		<PushToggle vapidKey={data.vapidKey} />
	</section>
{/if}

<section class="mb-10">
	<div class="section-head"><h2 class="section-sub">ログイン方法</h2></div>
	<p class="mb-3 text-sm text-muted">X と Misskey のアカウントをいくつでもつなげます。{#if data.actor}どれで入っても同じ ID（@{data.actor.handle}）です。つないだアカウントは、自分のページの名前の下にも出ます。{:else}どれで入っても、同じハコ・団体を管理できます。{/if}</p>
	{#if data.linked}<p class="mb-3 notice notice-done" role="status">つなぎました。次からはそのアカウントでも入れます。</p>{/if}
	{#if data.linkError && LINK_ERRORS[data.linkError]}<p class="mb-3 notice" role="alert">{LINK_ERRORS[data.linkError]}</p>{/if}
	<div class="rule-list">
		{#each data.accounts as a (a.id)}
			<div class="row items-center">
				{#if a.providerId === 'twitter' || a.providerId === 'miauth'}
				<span class="text-muted" role="img" aria-label={a.label}><svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d={a.providerId === 'twitter' ? SNS_ICON.x : MISSKEY_ICON} /></svg></span>
			{:else}
				<span class="text-xs text-muted">{a.label}</span>
			{/if}
				<span class="flex flex-wrap items-center gap-3 text-sm">
					<span class="break-all">{a.detail ?? 'つながっています'}</span>
					{#if data.accounts.length > 1}
						<button type="button" class="text-xs text-muted hover:text-accent-ink" onclick={() => unlink(a.id)}>外す</button>
					{/if}
				</span>
			</div>
		{/each}
	</div>
	<div class="mt-4 max-w-md space-y-4">
		{#if data.xEnabled && !data.accounts.some((a) => a.providerId === 'twitter')}
			<button type="button" class="btn" onclick={linkX} aria-label="X をつなぐ"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={SNS_ICON.x} /></svg>をつなぐ</button>
		{/if}
		<div>
			<p class="label mb-2 flex items-center gap-1.5"><svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true"><path d={MISSKEY_ICON} /></svg><span class="sr-only">Misskey </span>をつなぐ</p>
			<MisskeyForm callbackURL="/me?linked" action="つなぐ" />
		</div>
		<div>
			<button type="button" class="btn" onclick={addPasskey}>パスキーを登録</button>
			<p class="mt-2 text-xs text-dim">登録しておくと、X や Misskey を経由せず、指紋や顔で入れます。</p>
			{#if passkeyMsg}<p class="mt-2 notice" role="status">{passkeyMsg}</p>{/if}
		</div>
	</div>
	{#if linkMsg}<p class="mt-3 text-sm text-accent-ink">{linkMsg}</p>{/if}
</section>

<section class="mt-16 border-t border-line pt-8">
	<p class="label">データの書き出し</p>
	<p class="mt-2 text-sm text-muted">自分のページ、管理しているハコ・団体、自分で開いた間、ログイン方法を、1 つの JSON にして持ち出せます。</p>
	<a href="/me/export.json" download class="btn mt-3">JSON で書き出す</a>
</section>

<section class="mt-8 border-t border-line pt-8">
	<p class="label">アカウントの削除</p>
	<p class="mt-2 text-sm text-muted">自分で開いた間、自分のページ、ログイン方法をすべて消します。取り込み元（エデンなど）のデータには影響しません。元に戻せません。</p>
	<form
		method="POST"
		action="?/deleteAccount"
		class="mt-3"
		onsubmit={(e) => {
			if (!confirm('本当にアカウントを削除しますか？開いた間もすべて消えます。')) e.preventDefault();
		}}
	>
		<button type="submit" class="btn text-accent-ink">アカウントを削除する</button>
	</form>
</section>

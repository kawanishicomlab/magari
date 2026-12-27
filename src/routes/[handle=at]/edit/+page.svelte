<script lang="ts">
import Field from "#lib/components/Field.svelte";
import PlanField from "#lib/components/PlanField.svelte";
import WallControl from "#lib/components/WallControl.svelte";
import { type EmbedOptions, embedCode } from "#lib/embed.ts";
import { SNS_ICON, SNS_NAME } from "#lib/sns.ts";
import { VACANCY_DAYS } from "#lib/vacancy.ts";
import { page } from "$app/state";
import type { PageProps } from "./$types";

let { data, form }: PageProps = $props();
const v = $derived(
	form?.section === "profile" && form.values ? form.values : data.values,
);
const err = (section: string) =>
	form?.section === section && "error" in form ? form.error : null;
const person = $derived(data.kind === "person");
// 空きを出す曜日（"0123456" の一部）。押して選び、隠した欄で送る
let openDays = $derived(v.openDays);
// サイトに貼る一覧の見せ方。選ぶと、貼り付けるコードと見え方のリンクが変わる
let embed = $state<EmbedOptions>({ theme: "auto", flyers: true });
const code = $derived(embedCode(page.url.origin, data.handle, embed));
const EMBED_THEMES = [
	{ theme: "auto", label: "見る人の端末に合わせる" },
	{ theme: "light", label: "明るい" },
	{ theme: "dark", label: "暗い" },
] as const;
const KIND_WORD: Record<string, string> = {
	space: "ハコ",
	group: "団体",
	person: "自分",
};
</script>

<svelte:head><title>{data.values.name} を編集 | イベントカレンダー◱</title></svelte:head>

<div class="mt-4 mb-8">
	<div>
		<p class="label"><a href="/@{data.handle}" class="hover:text-accent-ink">‹ {data.values.name} · @{data.handle}</a></p>
		<h1 class="mt-2 text-2xl">{KIND_WORD[data.kind]}のページを編集</h1>
		{#if data.posterOnly}<p class="mt-4 notice">運営者として、管理者のいないハコのポスターを替えています。替えるのは、店の許しを得たときだけ。紹介と写真は取り込み元（sources.ts）で直します。</p>{:else if data.asOperator}<p class="mt-4 notice">運営者として、引き取られたページを直しています。直すのは、店に頼まれたときと、明らかな誤りだけ。管理者・予定表・壁は、店の管理者だけが変えられます。</p>{/if}
		{#if data.closedBySelf}<p class="mt-4 notice">このページは{data.closedBySelf === 'withdrawn' ? '取り下げて' : '非公開にして'}あります。公開のページと、ここで開かれる会は出ていません。<a href="/takedown/{data.handle}" class="ml-1">元に戻す</a></p>{:else if data.hidden}<p class="mt-4 notice">運営がこのページを非表示にしています。公開のページと、ここで開かれる会は出ていません。心当たりが無ければ<a href="/contact?kind=other&about=@{data.handle}" class="ml-1">運営に連絡</a>してください。</p>{/if}
	</div>
</div>

{#snippet error(section: string)}
	{@const e = err(section)}
	{#if e}<p class="notice">{e}</p>{/if}
{/snippet}

{#if !data.posterOnly}
<section class="mb-12">
	<div class="section-head"><h2 class="section-sub">見られた数</h2></div>
	<dl class="defs">
		<dt>このページ</dt>
		<dd class="tabular-nums">この 7 日に {data.views.page.week} 回、30 日に {data.views.page.month} 回</dd>
		<dt>{person ? '主催する間' : 'ここの間'}</dt>
		<dd class="tabular-nums">この 7 日に {data.views.events.week} 回、30 日に {data.views.events.month} 回</dd>
	</dl>
	<p class="mt-3 text-xs text-dim">見えるのは管理者だけです。数えるのは回数だけで、誰が見たかは残しません。ログインしている人が見たぶんは入りません。</p>
</section>

<section class="mb-12">
	<div class="section-head"><h2 class="section-sub">写真</h2></div>
	{@render error('header')}
	{#if data.headerUrl}
		<img src={data.headerUrl} alt="" class="mb-3 aspect-[3/1] w-full max-w-xl rounded-lg border border-line object-cover" />
	{/if}
	<!-- 選んだらそのまま送る（選ぶ → 押すの 2 手にしない）。スクリプトの無いときだけ、送るボタンを出す -->
	<div class="flex flex-wrap items-center gap-3">
		<form method="POST" action="?/header" enctype="multipart/form-data" class="flex flex-wrap items-center gap-2">
			<input type="file" name="header" accept="image/jpeg,image/png,image/webp" required class="input max-w-xs" onchange={(e) => e.currentTarget.form?.requestSubmit()} />
			<noscript><button type="submit" class="btn">{data.headerUrl ? '差し替える' : 'アップロード'}</button></noscript>
		</form>
		{#if data.headerUrl}
			<form method="POST" action="?/removeHeader"><button type="submit" class="btn">外す</button></form>
		{/if}
	</div>
	<p class="mt-2 text-xs text-dim">
		{#if data.kind === 'space'}店のロゴや外観の写真。ハコ一覧のバナーと、ページの丸いアイコン（下でアイコンを上げていないとき。中央を丸く切り抜く）と、X で共有したときの画像になります。{:else}ページの上と、X で共有したときの画像になります。{/if}
		JPEG / PNG / WebP、5MB まで。
	</p>
</section>

{#if !person}
<section class="mb-12">
	<div class="section-head"><h2 class="section-sub">アイコン</h2></div>
	{@render error('avatar')}
	{#if data.avatarUrl}
		<img src={data.avatarUrl} alt="" class="mb-3 h-20 w-20 rounded-full border border-line object-cover" />
	{/if}
	<div class="flex flex-wrap items-center gap-3">
		<form method="POST" action="?/avatar" enctype="multipart/form-data" class="flex flex-wrap items-center gap-2">
			<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" required class="input max-w-xs" onchange={(e) => e.currentTarget.form?.requestSubmit()} />
			<noscript><button type="submit" class="btn">{data.avatarUrl ? '差し替える' : 'アップロード'}</button></noscript>
		</form>
		{#if data.avatarUrl}
			<form method="POST" action="?/removeAvatar"><button type="submit" class="btn">外す</button></form>
		{/if}
	</div>
	<p class="mt-2 text-xs text-dim">
		名前の左と、会の一覧に出る丸いアイコン。{#if data.kind === 'space'}外すと、写真の中央を丸く切り抜いて出します。{:else}外すと、名前の頭文字になります。{/if}
		JPEG / PNG / WebP、5MB まで。
	</p>
</section>
{/if}

{/if}

<!-- ポスターは、人・団体・ハコのどのページにも貼れる -->
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">ポスター</h2></div>
		{@render error('poster')}
		{#if data.posters.length}
			<ul class="mb-3 flex flex-wrap items-end gap-4">
				{#each data.posters as p, i (p.key)}
					<li class="w-[10rem]">
						<img src={p.url} alt="今のポスター {i + 1} 枚目" class="mb-2 w-full border border-line" />
						<div class="flex flex-wrap items-center gap-1">
							{#if data.posters.length > 1}
								<form method="POST" action="?/movePoster"><input type="hidden" name="key" value={p.key} /><button type="submit" class="btn" disabled={i === 0} aria-label="{i + 1} 枚目を前へ">←</button></form>
								<form method="POST" action="?/movePoster"><input type="hidden" name="key" value={p.key} /><input type="hidden" name="to" value="back" /><button type="submit" class="btn" disabled={i === data.posters.length - 1} aria-label="{i + 1} 枚目を後ろへ">→</button></form>
							{/if}
							<form method="POST" action="?/removePoster"><input type="hidden" name="key" value={p.key} /><button type="submit" class="btn">外す</button></form>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
		{#if data.posters.length < data.maxPosters}
			<form method="POST" action="?/poster" enctype="multipart/form-data" class="flex flex-wrap items-center gap-2">
				<input type="file" name="poster" accept="image/jpeg,image/png,image/webp" required class="input max-w-xs" onchange={(e) => e.currentTarget.form?.requestSubmit()} />
				<noscript><button type="submit" class="btn">{data.posters.length ? '足す' : 'アップロード'}</button></noscript>
			</form>
		{/if}
		<p class="mt-2 text-xs text-dim">{data.kind === 'space' ? '店のポスターやチラシ、メニュー表、LINE の QR コードなど' : 'ポスターやチラシ、メニュー表、名刺、QR コードなど'}。{data.maxPosters} 枚まで、ここに並んだ順に、ページの名刺のカードの下に切り抜かずにそのまま貼ります（← → で並べ替え）。JPEG / PNG / WebP、1 枚 10MB まで。</p>
	</section>

{#if !data.posterOnly}
<section class="mb-12">
	<div class="section-head"><h2 class="section-sub">紹介</h2></div>
	<form method="POST" action="?/profile" class="space-y-6">
		{@render error('profile')}
		<!-- 人のページは、名前・紹介・リンクだけ。ハコ向けの欄（キャッチコピー・設備・アクセス）は出さない -->
		{#if person}
			<Field label="名前"><input name="name" value={v.name} required maxlength="50" class="input" /></Field>
			<Field label="紹介" hint="名前の下に出る自己紹介。何をしている人か、どんな会を開けるか。長く書くときは「## 見出し」「- 箇条書き」が使えます"><textarea name="summary" rows="5" maxlength="10000" class="input" placeholder="例: 月に一度、間借りでカレー屋をやっています。">{v.summary}</textarea></Field>
		{:else}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field label="名前"><input name="name" value={v.name} required maxlength="50" class="input" /></Field>
			<Field label="キャッチコピー" hint="見出しの下に大きく出ます"><input name="catch" value={v.catch} maxlength="100" class="input" placeholder="例: 出会い、つながる、みんなのスタンド。" /></Field>
		</div>
		<Field label="紹介" hint="名前の下に出ます。最初の段落は、一覧や検索結果の短い説明にもなります。「## 見出し」「- 箇条書き」が使えます。コンセプト、使い方、利用の流れなど">
			<textarea name="summary" rows="12" maxlength="10000" class="input">{v.summary}</textarea>
		</Field>
		<Field label="設備" hint="カンマ区切り。例: 厨房, 客席 8 席, Wi-Fi, 電源, 食器・調理器具, お酒あり">
			<input name="facilities" value={v.facilities} class="input" />
		</Field>
		{#if data.kind === 'space'}
			<PlanField value={v.floorPlan} />
		{/if}

		<h3 class="pt-4 text-base">アクセス</h3>
		<div class="grid gap-4 sm:grid-cols-[1fr_8rem]">
			<Field label="住所"><input name="address" value={v.address} maxlength="200" class="input" /></Field>
			<Field label="都道府県"><input name="region" value={v.region} maxlength="10" class="input" placeholder="東京都" /></Field>
		</div>
		<Field label="行き方" hint="最寄り駅と徒歩分、建物の目印など"><textarea name="access" rows="2" maxlength="300" class="input">{v.access}</textarea></Field>
		<div class="grid gap-4 sm:grid-cols-2">
			<Field label="営業時間"><textarea name="hours" rows="2" maxlength="300" class="input">{v.hours}</textarea></Field>
			<Field label="定休日"><textarea name="closedDays" rows="2" maxlength="200" class="input">{v.closedDays}</textarea></Field>
		</div>
		<Field label="運営" hint="会社名・個人名など"><input name="operator" value={v.operator} maxlength="100" class="input" /></Field>

		{#if data.kind === 'group'}
		<h3 class="pt-4 text-base">誰に見せるか</h3>
		<Field label="団体の公開範囲" hint="決まるのは、このページがグループの一覧に並ぶかどうかです。入っている会とハコは、それぞれの公開範囲どおりに出ます。">
			<select name="visibility" class="input">
				<option value="public" selected={v.visibility === 'public'}>公開（グループの一覧に出る）</option>
				<option value="home" selected={v.visibility === 'home'}>ページだけ（一覧には出さない）</option>
				<option value="unlisted" selected={v.visibility === 'unlisted'}>URL を知っている人だけ（検索にも載せない）</option>
			</select>
		</Field>
		{/if}
		{#if data.kind === 'space'}
		<h3 class="pt-4 text-base">誰に見せるか</h3>
		<Field label="ハコの公開範囲" hint="決まるのは、このページがどこに並ぶかだけです。ここで開かれる会は、会の公開範囲どおりに出ます（会の行には、ハコの名前とこのページへのリンクが出ます）">
			<select name="visibility" class="input">
				<option value="public" selected={v.visibility === 'public'}>公開（ハコの一覧に出る）</option>
				<option value="home" selected={v.visibility === 'home'}>ページだけ（一覧には出さない）</option>
				<option value="unlisted" selected={v.visibility === 'unlisted'}>URL を知っている人だけ（検索にも載せない）</option>
			</select>
		</Field>
		<h3 class="pt-4 text-base">ここで開けるには</h3>
		<Field label="開け方の案内" hint="料金、持ち物、声のかけ方など。ページの「ここで開けたい人は」の下に出ます"><textarea name="hostGuide" rows="3" maxlength="1000" class="input">{v.hostGuide}</textarea></Field>
		<div>
			<p class="label mb-2">空いている日を出す曜日</p>
			<div class="flex flex-wrap items-center gap-2">
				{#each ['日', '月', '火', '水', '木', '金', '土'] as w, i (w)}
					{@const on = openDays.includes(String(i))}
					<button type="button" class="chip {on ? 'chip-tape' : 'chip-plain'}" aria-pressed={on} onclick={() => (openDays = on ? openDays.replace(String(i), '') : openDays + i)}>{w}</button>
				{/each}
			</div>
			<input type="hidden" name="openDays" value={openDays} />
			<p class="mt-2 text-xs text-dim">選んだ曜日のうち、ここで開かれる間がまだ無い日（{VACANCY_DAYS} 日先まで）を、カレンダーと「まとめて告知する」の画像に「空き」と出します。押すと店の X へ飛ぶだけで、応募は預かりません。予定をイベントカレンダー◱に載せきっていない店は、選ばないでください。</p>
		</div>
		{/if}
		{/if}

		<h3 class="pt-4 text-base">リンク</h3>
		{#if person}
			<!-- 人の X と Misskey は書く欄を置かず、ログインでつないだアカウントをそのまま出す -->
			<div>
				<p class="label">X・Misskey</p>
				<div class="mt-2 flex flex-wrap gap-2">
					{#each data.linked as s (s.url)}
						<span class="chip gap-1.5"><svg viewBox="0 0 24 24" class="h-3.5 w-3.5 shrink-0" fill="currentColor" role="img" aria-label={SNS_NAME[s.kind]}><path d={SNS_ICON[s.kind]} /></svg>{s.label}</span>
					{/each}
				</div>
				<p class="mt-2 text-xs text-dim">ログインでつないだアカウントが、名前の下に出ます。増やす・外すは<a href="/me" class="underline underline-offset-2 hover:text-accent-ink">「自分」のページのログイン方法</a>から。</p>
			</div>
			<Field label="ウェブサイト"><input name="url" value={v.url} class="input" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" /></Field>
		{:else}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field label="ウェブサイト"><input name="url" value={v.url} class="input" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" /></Field>
			<Field label="X"><input name="xHandle" value={v.xHandle} class="input" placeholder="@ユーザー名" autocapitalize="off" autocorrect="off" spellcheck="false" /></Field>
			<Field label="Instagram"><input name="instagram" value={v.instagram} class="input" placeholder="@ユーザー名" autocapitalize="off" autocorrect="off" spellcheck="false" /></Field>
			<Field label="Misskey"><input name="misskey" value={v.misskey} class="input" placeholder="@ユーザー名@misskey.io" autocapitalize="off" autocorrect="off" spellcheck="false" /></Field>
		</div>
		{/if}
		<Field label={person ? 'ほかの SNS・リンク' : '関連リンク'} hint={person ? '1 行に 1 つ、URL だけでも「名前 https://...」でも。Instagram・Bluesky・Threads・Mastodon・YouTube・TikTok・GitHub・note・Twitch のプロフィールは、アイコン付きで名前の下に出ます' : '1 行に 1 つ、「名前 https://...」の形で。系列店や関連サイトなど。SNS のプロフィールの URL は、アイコン付きでページの上に出ます'}>
			<textarea name="links" rows="4" class="input">{v.links}</textarea>
		</Field>

		<button type="submit" class="btn btn-primary">保存する</button>
	</form>
</section>

{#if data.kind === 'space' && !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">予定表</h2></div>
		<p class="mb-4 text-sm text-muted">いま使っている予定表をつなぐと、イベントカレンダー◱が 1 時間ごとに会を写します。変更や中止も、そのまま反映されます。</p>
		{@render error('calendar')}
		{#if data.calendarTried && form?.section !== 'calendar'}
			<p class="mb-3 notice" role="alert">ページは出来ましたが、予定表を読めませんでした。だれでも見られる設定（一般公開）になっているか確かめて、もう一度つないでください。</p>
		{/if}
		{#if form?.section === 'calendar' && 'ok' in form}
			<p class="mb-3 notice notice-done">{form.count === null ? '写すのをやめました。この先の写した会は消しました。' : `この先の ${form.count} 件の会を写しました。`}</p>
		{/if}
		<form method="POST" action="?/calendar" class="flex max-w-xl items-end gap-2">
			<div class="min-w-0 flex-1"><Field label="予定表の URL" hint="Google カレンダー（共有や埋め込みの URL、カレンダー ID、iCal の URL のどれでも）、iCloud や Outlook などの公開 iCal（webcal:// も）、フリカレ、TimeTree の公開カレンダー。だれでも見られる設定（一般公開）にしてください"><input name="calendar" value={form?.section === 'calendar' && 'calendar' in form ? form.calendar : (data.calendarTried ?? data.calendarUrl)} maxlength="2000" class="input" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://calendar.google.com/…" /></Field></div>
			<button type="submit" class="btn mb-6 shrink-0">{data.calendarUrl ? '保存する' : 'つなぐ'}</button>
		</form>
		<p class="text-xs text-dim">写すのは題・日時・場所・説明と、元の告知へのリンクだけ。写した会は、元の予定表で直します。空にして保存すると写すのをやめ、この先の写した会を消します。</p>
	</section>
{/if}

{#if data.kind === 'space' && !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">界隈</h2></div>
		<p class="mb-4 text-sm text-muted">系列や界隈の団体のページに入ると、そのページにこのハコと、ここで開かれる会が並びます。いくつでも入れます。</p>
		{@render error('group')}
		<form method="POST" action="?/group" class="flex max-w-md items-end gap-2">
			<div class="min-w-0 flex-1"><Field label="入る団体" hint="団体のページの @ID。いくつも入るなら、空白で区切って並べます。消して保存すると抜けます"><input name="group" value={form?.section === 'group' && 'group' in form ? form.group : data.groups.map((g) => `@${g.handle}`).join(' ')} class="input" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="@example @example2" /></Field></div>
			<button type="submit" class="btn mb-6 shrink-0">保存する</button>
		</form>
		{#if data.groups.length}<p class="text-xs text-dim">いまは {#each data.groups as g, i (g.handle)}{i ? '、' : ''}<a href="/@{g.handle}" class="underline underline-offset-2 hover:text-accent-ink">{g.name}</a>{/each} に入っています。</p>{/if}
	</section>
{/if}

{#if data.kind === 'group' && !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">ハコ</h2></div>
		<p class="mb-4 text-sm text-muted">この団体に入っているハコです。ハコの管理者が、ハコの編集画面からこのページの @{data.handle} を入れると並びます。心当たりのないハコは外せます。</p>
		<div class="rule-list">
			{#each data.spaces as s (s.handle)}
				<div class="row items-center">
					<span class="text-xs text-muted">{s.region ?? ''}</span>
					<span class="flex flex-wrap items-center gap-3">
						<a href="/@{s.handle}" class="text-md font-bold hover:text-accent-ink">{s.name}</a>
						<span class="text-xs text-muted">@{s.handle}</span>
						{#if s.pinned}
							<!-- 運営の控えで入っているハコ。ここで外しても次の取り込みで戻る -->
							<a href="/contact?about=/@{s.handle}" class="text-xs text-muted underline underline-offset-2 hover:text-accent-ink">運営が入れたハコです。外すときは連絡してください</a>
						{:else}
							<form method="POST" action="?/dropSpace" onsubmit={(e) => { if (!confirm(`${s.name} をこの団体から外しますか？`)) e.preventDefault(); }}>
								<input type="hidden" name="space" value={s.handle} />
								<button type="submit" class="text-xs text-muted hover:text-accent-ink">外す</button>
							</form>
						{/if}
					</span>
				</div>
			{/each}
		</div>
		{#if data.spaces.length === 0}<p class="text-sm text-muted">まだありません。</p>{/if}
	</section>
{/if}

{#if !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">まとめて告知する</h2></div>
		<p class="mb-4 text-sm text-muted">これからの予定を 1 枚の画像と告知文にして、X や Misskey に貼れます。</p>
		<a href="/@{data.handle}/schedule" class="btn">予定を画像にする ›</a>
	</section>
{/if}

{#if !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">サイトに貼る</h2></div>
		<p class="mb-4 text-sm text-muted">これからの間の一覧を、自分のサイトやブログに貼れます。下のコードを、出したい所に貼ってください。予定が変われば、貼った先も変わります。</p>
		<div class="mb-4 flex flex-wrap items-center gap-2">
			{#each EMBED_THEMES as t (t.theme)}
				<button type="button" class="chip {embed.theme === t.theme ? 'chip-tape' : 'chip-plain'}" aria-pressed={embed.theme === t.theme} onclick={() => (embed.theme = t.theme)}>{t.label}</button>
			{/each}
			<button type="button" class="chip {embed.flyers ? 'chip-tape' : 'chip-plain'}" aria-pressed={embed.flyers} onclick={() => (embed.flyers = !embed.flyers)}>フライヤーを出す</button>
		</div>
		<Field label="貼り付けるコード">
			<textarea readonly rows="3" class="input font-mono text-xs" onfocus={(e) => e.currentTarget.select()}>{code}</textarea>
		</Field>
		<p class="text-xs text-dim"><a href={/src="([^"]+)"/.exec(code)?.[1]} target="_blank" rel="noopener" class="underline underline-offset-2 hover:text-accent-ink">貼ったときの見え方 ›</a></p>
	</section>
{/if}

{#if !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">壁</h2></div>
		<WallControl open={data.wallOpen} painted={form?.section === 'wall' && 'painted' in form} what="このページ" />
	</section>
{/if}

{#if data.kind !== 'person' && !data.asOperator}
	<section class="mb-12">
		<div class="section-head"><h2 class="section-sub">管理者</h2></div>
		<p class="mb-4 text-sm text-muted">管理者は全員、このページを編集できます。</p>
		{@render error('members')}
		<div class="rule-list">
			{#each data.members as m (m.userId)}
				<div class="row items-center">
					<span class="text-xs text-muted">{m.role === 'owner' ? '作った人' : '管理者'}</span>
					<span class="flex flex-wrap items-center gap-3">
						{#if m.handle}
							<a href="/@{m.handle}" class="text-md font-bold hover:text-accent-ink">{m.name}</a>
							<span class="text-xs text-muted">@{m.handle}</span>
						{:else}
							<!-- 店の X で引き取っただけの人。自分のページ（人）は持たない -->
							<span class="text-md font-bold">{m.name}</span>
						{/if}
						{#if data.members.length > 1}
							{@const self = m.userId === data.myUserId}
							<form method="POST" action="?/removeMember" onsubmit={(e) => { if (!confirm(self ? '自分を管理者から外しますか？このページを編集できなくなります。' : `${m.name} を管理者から外しますか？`)) e.preventDefault(); }}>
								<input type="hidden" name="userId" value={m.userId} />
								<button type="submit" class="text-xs text-muted hover:text-accent-ink">{self ? '自分を外す' : '外す'}</button>
							</form>
						{/if}
					</span>
				</div>
			{/each}
		</div>
		<form method="POST" action="?/addMember" class="mt-4 flex max-w-md items-end gap-2">
			<div class="min-w-0 flex-1"><Field label="管理者を加える" hint="一緒に営む人の、イベントカレンダー◱の @ID"><input name="person" required class="input" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="@example" /></Field></div>
			<button type="submit" class="btn mb-6 shrink-0">加える</button>
		</form>
		<!-- 引き取ったあとも、自分で止められる。入口は公開ページに無いので、ここに置く -->
		{#if !data.closedBySelf}<p class="mt-8 text-sm text-muted">このページを止めたいときは、<a href="/takedown/{data.handle}" class="underline underline-offset-2 hover:text-accent-ink">非公開にする・取り下げる ›</a></p>{/if}
	</section>
{/if}
{/if}

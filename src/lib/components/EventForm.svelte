<script lang="ts">
import { onMount } from "svelte";
import Field from "#lib/components/Field.svelte";
import FirstPage from "#lib/components/FirstPage.svelte";
import FloorPlan from "#lib/components/FloorPlan.svelte";
import Flyer from "#lib/components/Flyer.svelte";
import FlyerDraw from "#lib/components/FlyerDraw.svelte";
import FlyerPicker from "#lib/components/FlyerPicker.svelte";
import GuestSubmit from "#lib/components/GuestSubmit.svelte";
import { dayKey } from "#lib/date.ts";
import type { EventFormValues } from "#lib/event-form.ts";
import type { Room } from "#lib/floor-plan.ts";
import { type FlyerLook, flyerStyle } from "#lib/flyer.ts";
import { hand } from "#lib/graffiti-hand.svelte.ts";
import { REPEATS, type Repeat, repeatRule, ruleLabel } from "#lib/repeat.ts";
import { page } from "$app/state";

let {
	values,
	error,
	submitLabel = "開ける",
	flyerId,
	look = null,
	host = null,
	repeat = null,
	repeatUntil = "",
	repeatable = true,
	series = null,
	rooms = [],
	spaces = null,
	proxySpaces = null,
	first = null,
	guest = null,
	file = null,
}: {
	// ログインしていない人にだけ渡す。「開ける」の代わりに、ログインしてそのまま開けるボタンを出す
	guest?: { xEnabled: boolean } | null;
	// ログインの前に選んでいたフライヤーの画像（持ち越したもの）。欄に戻す
	file?: File | null;
	// はじめての人にだけ渡す。自分のページの ID と名前を、この画面で決める
	first?: { handle: string; name: string } | null;
	values: EventFormValues;
	error?: string;
	submitLabel?: string;
	// 新しく開けるときだけ渡す。会の ID を先に決め、打った内容でビラをその場で刷って左に出す
	flyerId?: string;
	// ビラの型と差し色の初期値（複製元、送り直し）。無ければ ID から決まる組を最初に出す
	look?: FlyerLook | null;
	host?: string | null;
	// 繰り返しと、その終わりの日の初期値（送り直し）
	repeat?: Repeat | null;
	repeatUntil?: string;
	// 繰り返しを選べるか。もう繰り返しの中の回と、中止した間では選べない
	repeatable?: boolean;
	// 繰り返しの中の回を直すとき、その決まりの言い方（「毎週火曜」）。この先の回もまとめて直すかを聞く
	series?: string | null;
	// はじめに入っているハコの間取り（区画の候補）。ハコを書き換えたあとは、保存時に照らす
	rooms?: Room[];
	// 作るときだけ渡す、管理しているハコの handle。ここを「ハコ」に書くと、ほかの人の会として載せられる。
	// 直すときは null（ほかの人の会かどうかは、作ったときのまま）
	spaces?: string[] | null;
	// 運営者にだけ渡す、管理者のいないハコの handle（直すときは空）。店の許しを得て代わりに載せるので、
	// ここを「ハコ」に書いたら「ほかの人の会」に印を付けておき、元の告知の URL は空けられる
	proxySpaces?: string[] | null;
} = $props();
const urlOptional = $derived(proxySpaces !== null);
function pickLook(id: string): FlyerLook {
	const { variant, color } = flyerStyle(id);
	return { variant, color };
}
// svelte-ignore state_referenced_locally -- 初期値だけ props から取り、以後は利用者の操作で変える
let chosen = $state(look ?? pickLook(flyerId ?? ""));
// svelte-ignore state_referenced_locally -- 同上
let v = $state({
	id: flyerId ?? "",
	title: values.title,
	date: values.date,
	endDate: values.endDate,
	startTime: values.startTime,
	endTime: values.endTime,
	allDay: values.allDay,
	locationName: values.locationName,
	space: values.space,
	url: values.url,
});
// svelte-ignore state_referenced_locally -- 同上
let others = $state(values.postedBySpace);
// svelte-ignore state_referenced_locally -- 同上
let visibility = $state(values.visibility);
// svelte-ignore state_referenced_locally -- 同上
let inPost = $state(values.detailsInPost);
// ほかの人の会として載せるか。作るときは、管理しているハコを書いて印を付けたとき
const canChoose = $derived(
	!!spaces?.includes(v.space.replace(/^@/, "").toLowerCase()),
);
const posting = $derived(
	spaces === null ? values.postedBySpace : canChoose && others,
);
// ほかの人の会は、最初は「ページだけ」（主催を持たないので、ハコのページにだけ出る）。
// 当事者会などを、本人の知らない所へ広げない
function pickOthers(on: boolean) {
	others = on;
	visibility = on ? "home" : "public";
}
// 要るのは「ひとこと・日時・場所」と、どこまで広げるか（誰に見せるか）。
// 残りの補足は畳んでおき、何か書いてあるとき（編集・複製）だけ開く
const more = $derived(
	!!(
		values.endDate ||
		values.locationAddress ||
		values.onlineUrl ||
		values.description ||
		values.feeText ||
		values.url
	) || values.locationVisibility !== "public",
);
// svelte-ignore state_referenced_locally -- 同上
let repeatKind = $state(repeat ?? "");

// ビラ用の日時。まだ打っていない所は今日・開始時刻で埋める（保存時の解釈は parseEventForm）
const iso = (time: string, date = v.date) => {
	const d = new Date(`${date || dayKey(new Date())}T${time}:00+09:00`);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const startsAt = $derived(
	iso(v.allDay ? "00:00" : v.startTime || "19:00") ?? new Date().toISOString(),
);
const endsAt = $derived.by(() => {
	// 何日も続く会の終わりの日
	const until = v.date && v.endDate > v.date ? v.endDate : undefined;
	if (!v.allDay) return v.endTime ? iso(v.endTime, until) : null;
	const last = until && iso("00:00", until);
	return last ? new Date(Date.parse(last) + 86_400_000).toISOString() : null;
});
// 繰り返しの言い方は選んだ日で変わる（毎週火曜、毎月 第2火曜）
const repeats = $derived.by(() => {
	const day = new Date(`${v.date || dayKey(new Date())}T12:00:00+09:00`);
	if (Number.isNaN(day.getTime())) return [];
	return REPEATS.map((kind) => ({
		kind,
		label: ruleLabel(repeatRule(kind, day), day),
	}));
});
// svelte-ignore state_referenced_locally -- 同上
let room = $state(values.room);
// 見取り図は、開いたときに入っていたハコのもの。ハコを書き換えたら図は出さず、名前を打ってもらう（保存時に照らす）
const planShown = $derived(rooms.length > 0 && v.space === values.space);
const stale = $derived(
	!!values.room && !rooms.some((r) => r.name === values.room),
);
const roomUp = $derived(rooms.length > 0 || !!values.room);
const place = $derived(
	(!posting && v.locationName) || (v.space ? `@${v.space}` : null),
);

// 自分のフライヤーを選んだら、自動のビラの代わりにその画像を見せる
let fileInput = $state<HTMLInputElement>();
let preview = $state<string | null>(null);
function pickFile() {
	if (preview) URL.revokeObjectURL(preview);
	const file = fileInput?.files?.[0];
	preview = file ? URL.createObjectURL(file) : null;
}
// 描いた絵は、選んだ画像と同じ欄に入れる
function drawn(file: File) {
	if (!fileInput) return;
	const files = new DataTransfer();
	files.items.add(file);
	fileInput.files = files.files;
	pickFile();
}
let formEl = $state<HTMLFormElement>();
onMount(() => {
	if (file) drawn(file);
});
function clearFile() {
	if (fileInput) fileInput.value = "";
	pickFile();
}
</script>

{#snippet roomField()}
	{#if planShown}
		<!-- 見取り図の上で、どこで開けるかを選ぶ。いまの間取りに無い区画（ハコが直す前のもの）は、そのまま持っておける -->
		<div>
			<p class="label">区画</p>
			<div class="mt-1"><FloorPlan {rooms} highlight={room} onpick={(name) => (room = name ?? '')} /></div>
			<select name="room" bind:value={room} class="input mt-2" aria-label="区画">
				<option value="">決めない</option>
				{#each rooms as r (r.name)}<option value={r.name}>{r.name}</option>{/each}
				{#if stale}<option value={values.room}>{values.room}（前の間取り）</option>{/if}
			</select>
			<p class="mt-1 text-xs text-dim">{stale && room === values.room ? 'ハコのいまの間取りに無い名前です。このままでも保存できます' : '見取り図を押すか、ここから選ぶ。ハコのどこで開けるか'}</p>
		</div>
	{:else}
		<Field label="区画" hint="ハコが間取りを分けているとき、その中のどこで開けるか。カウンター、2階など">
			<input name="room" bind:value={room} maxlength="30" class="input" />
		</Field>
	{/if}
{/snippet}

{#snippet urlField()}
	{#if posting}
		<Field label="元の告知の URL" hint={urlOptional ? '無ければ空欄で' : 'もう告知が出ている会だけ載せられます'}>
			<input name="url" bind:value={v.url} required={!urlOptional} class="input" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" />
		</Field>
	{:else}
		<Field label="告知ページの URL" hint="こくちーず、自分のサイトなど。X のポストか Misskey のノートなら、会のページに埋め込み、画像が付いていればフライヤーにします"><input name="url" bind:value={v.url} class="input" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" /></Field>
	{/if}
{/snippet}

<!-- 載る所と共有の可否を決めるので畳まず、SNS の投稿と同じく「開ける」の手前に出す -->
{#snippet visibilityField()}
	<div class="grid gap-4 sm:grid-cols-2">
		<Field label="誰に見せるか">
			<select name="visibility" bind:value={visibility} class="input">
				<option value="public">公開（一覧に出る）</option>
				<option value="home">ページだけ</option>
				<option value="unlisted">URL を知っている人だけ</option>
			</select>
		</Field>
	</div>
	<!-- フォロワーにだけ見せたい中身は、ここで預からず、告知のポストの公開範囲に任せる -->
	{#if !posting}
		<div class="space-y-4">
			<label class="flex items-start gap-2 text-sm"><input type="checkbox" name="detailsInPost" bind:checked={inPost} class="mt-1 accent-accent" /><span>くわしくは告知のポストで（住所・説明・料金は、ここに載せない）</span></label>
			{#if inPost}
				<p class="text-xs leading-relaxed text-dim">ここに載るのは、ひとこと・日時・場所の名前・告知へのリンクだけです。鍵のアカウントのポストや、フォロワー限定のノートなら、くわしい中身を読めるのはフォロワーだけになります。</p>
				{@render urlField()}
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet endDateField()}
	<Field label="終わりの日" hint="何日も続くときだけ。空欄ならその日だけ"><input type="date" name="endDate" bind:value={v.endDate} min={v.date} class="input" /></Field>
{/snippet}

{#snippet fields()}
	{#if error}<p class="notice" role="alert">{error}</p>{/if}

	<Field label="ひとこと">
		<input name="title" bind:value={v.title} required maxlength="200" class="input font-serif text-[1.4rem] font-bold" placeholder="18時から店にいます" />
	</Field>

	<!-- 終わりの日（何日も続く会）は使う人が少ないので、「もっと書く」の中。空いた右に「終日」を置く -->
	<div class="grid grid-cols-2 gap-4">
		<Field label="日付"><input type="date" name="date" bind:value={v.date} required class="input" /></Field>
		<label class="flex items-center gap-2 self-end pt-2.5 pb-2.5 text-sm"><input type="checkbox" name="allDay" bind:checked={v.allDay} class="accent-accent" /> 終日（時刻を決めない）</label>
		<Field label="開始"><input type="time" name="startTime" bind:value={v.startTime} class="input" disabled={v.allDay} /></Field>
		<Field label="終了"><input type="time" name="endTime" bind:value={v.endTime} class="input" disabled={v.allDay} /></Field>
	</div>

	{#if repeatable}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field label="繰り返し">
				<select name="repeat" bind:value={repeatKind} class="input">
					<option value="">この日だけ</option>
					{#each repeats as r (r.kind)}<option value={r.kind}>{r.label}</option>{/each}
				</select>
			</Field>
			<!-- 終わりの日は、繰り返すときだけ要る -->
			{#if repeatKind}
				<Field label="いつまで">
					<input type="date" name="repeatUntil" value={repeatUntil} class="input" />
				</Field>
			{/if}
		</div>
	{/if}

	<div class="grid gap-4 sm:grid-cols-2">
		{#if !posting}<Field label="場所"><input name="locationName" bind:value={v.locationName} class="input" /></Field>{/if}
		<Field label="ハコ">
			<!-- ほかの人の会は、載せたハコから移さない -->
			<div class="flex items-center gap-1"><span class="text-muted">@</span><input name="space" bind:value={v.space} oninput={(e) => { if (proxySpaces?.includes(e.currentTarget.value.replace(/^@/, '').toLowerCase())) pickOthers(true); }} readonly={posting && spaces === null} class="input" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="curry_shop" /></div>
		</Field>
	</div>
	{#if canChoose}
		<div>
			<label class="flex items-start gap-2 text-sm"><input type="checkbox" name="postedBySpace" checked={others} onchange={(e) => pickOthers(e.currentTarget.checked)} class="mt-1 accent-accent" /><span>ほかの人の会として載せる（主催は自分ではない）</span></label>
			{#if others}<p class="mt-2 text-xs leading-relaxed text-dim">主催なしで載せます。載るのは題・日時・区画・告知のリンクだけです。告知のポストに画像があれば、フライヤーになります。</p>{/if}
		</div>
	{:else if posting}
		<p class="text-xs leading-relaxed text-dim">主催なしで載せた会です。載るのは題・日時・区画・告知のリンクだけです。告知のポストに画像があれば、フライヤーになります。</p>
	{/if}
	<!-- 区画は、ハコが間取りを分けているときだけ要る。候補が分かっていれば上に、無ければ「もっと書く」の中に置く -->
	{#if roomUp || posting}{@render roomField()}{/if}

	{#if posting}
		{@render endDateField()}
		{@render urlField()}
	{:else}
	<details open={more} class="border-t border-line pt-4">
		<summary class="cursor-pointer text-sm text-muted hover:text-accent-ink">{inPost ? 'もっと書く（終わりの日など）' : 'もっと書く（終わりの日・住所・説明・料金など）'}</summary>
		<div class="mt-6 space-y-6">
			{#if !roomUp}{@render roomField()}{/if}
			{@render endDateField()}
			{#if !inPost}
			<Field label="住所"><input name="locationAddress" value={values.locationAddress} class="input" /></Field>
			<Field label="場所の見せ方">
				<select name="locationVisibility" class="input">
					<option value="public" selected={values.locationVisibility === 'public'}>誰にでも見せる</option>
					<option value="attendees" selected={values.locationVisibility === 'attendees'}>住所は載せず、主催に聞いてもらう（自助会・オフ会向け）</option>
				</select>
			</Field>
			<Field label="オンラインの URL" hint="Zoom や Discord など。オンライン開催なら"><input name="onlineUrl" value={values.onlineUrl} class="input" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" /></Field>

			<Field label="説明"><textarea name="description" rows="8" class="input">{values.description}</textarea></Field>

			<Field label="料金"><input name="feeText" value={values.feeText} class="input" placeholder="無料 / 500円 / 投げ銭" /></Field>
			{@render urlField()}
			{/if}
		</div>
	</details>
	{/if}

	{#if series}
		<div class="border-t border-line pt-4">
			<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="following" class="accent-accent" /> この先の回もまとめて直す（{series}）</label>
			<p class="mt-2 text-xs text-dim">印を付けなければ、この回だけを直して、繰り返しから外します。日付を変えられるのは、この回だけを直すときです。</p>
		</div>
	{/if}

	{@render visibilityField()}

	<!-- ほかの人の会は主催を持たないので、載せる人のページは要らない -->
	{#if first && !posting}<FirstPage handle={first.handle} name={first.name} guest={!!guest} />{/if}

	{#if guest}
		<input type="hidden" name="status" value="published" />
		<GuestSubmit form={formEl} key="/new" verb="開ける" xEnabled={guest.xEnabled} />
	{:else}
	<div class="flex flex-wrap gap-3 pt-2">
		<button type="submit" name="status" value="published" class="btn btn-primary">{posting && spaces !== null ? '載せる' : submitLabel}</button>
		<button type="submit" name="status" value="draft" class="btn">下書きで保存</button>
	</div>
	{/if}
	<p class="text-xs text-dim">載せる内容（題・説明・画像）は、自分に権利があるか、載せてよいものだけにしてください。<a href="/terms" class="underline underline-offset-2 hover:text-accent-ink">利用規約</a></p>
{/snippet}

{#if flyerId}
	{@const flyer = { id: v.id, title: v.title || 'ひとこと', startsAt, endsAt, allDay: v.allDay, place, host: posting ? null : host, url: `${page.url.origin}/e/${v.id}` }}
	<!-- 会のページと同じ組み。左のビラは打つそばから刷り上がり、保存後もこの見た目のまま。
	     打つ欄を 1 画面に収めたいので、ビラの列は会のページ（25rem）より細くする -->
	<form method="POST" action="?/save" enctype="multipart/form-data" bind:this={formEl} class="detail-cols md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
		<input type="hidden" name="id" value={v.id} />
		<div class="detail-flyer">
			<!-- スマホでは大きいビラを出さず、型の見本だけにして、打つ欄を最初の画面に入れる（選んだ画像と、描いている紙は出す） -->
			<div class="flyer-pin mx-auto mb-5 w-full {(preview && !posting) || hand.holding ? 'max-w-[20rem] md:max-w-none' : 'hidden md:block'}">
				<FlyerDraw ondone={drawn}>
					{#if preview && !posting}
						<img src={preview} alt="選んだフライヤー" />
					{:else}
						<Flyer {...flyer} look={chosen} />
					{/if}
				</FlyerDraw>
			</div>
			<!-- 画像を選んでも型と差し色は送る（あとで自動のビラに戻したときに使う） -->
			<div hidden={!!preview && !posting}><FlyerPicker bind:look={chosen} {...flyer} /></div>
			<!-- ほかの人の会には、画像を上げられない（フライヤーになるのは、告知のポストに付いた画像だけ）。選んだ画像は送らずに持っておく -->
			<div class="mt-4" hidden={posting}>
				<label for="flyer-file" class="label mb-1 block">画像のフライヤーを使う</label>
				<div class="flex items-center gap-2">
					<input id="flyer-file" type="file" name="flyer" accept="image/jpeg,image/png,image/webp" bind:this={fileInput} onchange={pickFile} disabled={posting} class="input min-w-0 flex-1 text-sm" />
					{#if preview}<button type="button" class="btn btn-sm shrink-0" onclick={clearFile}>やめる</button>{/if}
				</div>
			</div>
		</div>
		<div class="tight min-w-0 space-y-4">{@render fields()}</div>
	</form>
{:else}
	<form method="POST" action="?/save" bind:this={formEl} class="space-y-6">{@render fields()}</form>
{/if}

<style>
	/* 新しく開ける画面は、打つ欄を 1 画面に収めたいので詰めて組む */
	.tight :global(.label) {
		display: block;
		line-height: 1.2;
	}
	.tight :global(.input) {
		padding: 0.42rem 0.7rem;
	}
	.tight > :global(.grid) {
		row-gap: 0.75rem;
	}
	.tight :global(.btn) {
		padding: 0.5rem 1.2rem;
	}
	.tight :global(input[name="title"]) {
		font-size: 1.2rem;
	}
	/* 字を小さくするのは広い画面だけ。スマホで 16px を切ると、iOS が欄に触れたとき拡大する */
	@media (min-width: 48rem) {
		.tight :global(.input) {
			font-size: 0.9rem;
		}
	}
</style>

<script lang="ts">
import ActorFace from "#lib/components/ActorFace.svelte";
import { formatRowTime } from "#lib/date.ts";
import { flyerTitleChunks } from "#lib/flyer.ts";
import { ownedBy, primaryActor } from "#lib/group.ts";
import type { EventSummary } from "#lib/types.ts";

// page: この一覧が載っているページ（/@handle）の handle。そのページ自身の会は、名前と顔を省く
// day: この行が並んでいる日（複数日にまたがる会は、日ごとに時刻の書き方が変わる）
// bare: 並んでいるのがどれもそのページ自身の会のとき（DayList の詰めた並び）。行の頭は日付が揃えるので、主催のいない会にもハコの顔を出さない
let {
	event,
	page,
	day,
	bare = false,
}: {
	event: EventSummary;
	page?: string;
	day?: string;
	bare?: boolean;
} = $props();
const time = $derived(formatRowTime(event, day));
const own = $derived(ownedBy(event, page));
// ハコのページでも、主催のいない会にはハコの顔を出す（名前は繰り返さない）。
// 顔を省くと、ほかの人がそこで開く会（顔つき）と並んだときに、行の頭が揃わない
const faced = $derived(!own || (!bare && event.hosts.length === 0));
const hostNames = $derived(event.hosts.map((h) => h.name));
// 顔と @ は先頭の主催（無ければ場）のもの。主催に画像が無ければハコのアイコンを出す
const actor = $derived(primaryActor(event));
const who = $derived(hostNames.length ? hostNames.join("、") : actor?.name);
// 主催と場が同じ（場が自分で開く会）なら場所は繰り返さない
const place = $derived.by(() => {
	const name =
		event.space?.name ??
		event.locationName ??
		(event.onlineUrl ? "オンライン" : null);
	// 主催と場が同じでも、区画があればそれだけは出す
	const shown =
		name && (hostNames.includes(name) || name === who) ? null : name;
	return [shown, event.space && event.room].filter(Boolean).join(" · ") || null;
});
</script>

<!-- つぶやきの形。左に顔、上の行に時刻と「誰が」と @、その下にひとこと（会の名前）を大きく、場所はさらに下 -->
<a href="/e/{event.id}" class="row group">
	<span class="relative block min-w-0 {faced ? 'min-h-9 pl-12' : ''}">
		{#if faced}<ActorFace {actor} seed={event.id} fallbackUrl={event.space?.avatarUrl} />{/if}
		<!-- 時刻・名前・@ は、入りきらなければ折り返す。時刻はいつも行の頭（何時からかで拾えるように）。区切りの点は名前の左の余白に置き、行の頭に来たときは枠の外へ出して切る（.meta） -->
		<span class="meta text-sm leading-snug text-muted">
			<span>
				<span class="whitespace-nowrap tabular-nums"><span class="font-bold text-text">{time[0]}</span>{time[1] ?? ''}</span>
				{#if actor && !own}
					<!-- 名前と @ はひとまとまりで折り返し、@ だけが次の行に落ちない（入りきらない @ は切る。狭い画面では切れた @ しか残らないので、名前だけにする） -->
					<span class="meta-dot flex max-w-full min-w-0 items-baseline gap-3">
						<span class="max-w-full shrink-0 font-bold text-text">{who}</span>
						<span class="truncate text-dim max-sm:hidden">@{actor.handle}</span>
					</span>
				{/if}
			</span>
		</span>
		<span class="title-chunks mt-0.5 block font-serif text-md font-bold leading-snug group-hover:text-accent-ink">{#each flyerTitleChunks(event.title) as c, i (i)}{#if i}<wbr />{/if}{c}{/each}</span>
		{#if place}<span class="mt-0.5 block text-sm text-muted">{place}</span>{/if}
	</span>
</a>

<script lang="ts">
import { areaFilter } from "#lib/area-filter.svelte.ts";
import EventRow from "#lib/components/EventRow.svelte";
import HeroLogo from "#lib/components/HeroLogo.svelte";
import { dayKey, formatDay, formatTime } from "#lib/date.ts";
import { sortSpaces } from "#lib/space-sort.ts";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const follow = $derived(data.follow);
// 次に開く間（data.events には、もう始まっている複数日の会も入っている）
const soon = $derived.by(() => {
	const now = Date.now();
	return data.events.find((e) => new Date(e.startsAt).getTime() >= now);
});
// 一覧（/events）と同じ並びで、今日これから開くもの
const todayKey = $derived(dayKey(new Date()));
const today = $derived.by(() => {
	const now = Date.now();
	return data.events.filter(
		(e) =>
			new Date(e.startsAt).getTime() >= now && dayKey(e.startsAt) === todayKey,
	);
});
// いま開いている間も、今日これから開く間も無いときに添える、次に開く時刻。「今日 17:00」「11月30日(月) 12:00」
const next = $derived.by(() => {
	const e = soon;
	if (!e) return null;
	const day = dayKey(e.startsAt) === todayKey ? "今日" : formatDay(e.startsAt);
	return e.allDay ? day : `${day} ${formatTime(e.startsAt)}`;
});
// 間の多いハコを 5 つ
const topSpaces = $derived(sortSpaces(data.spaces, "many").slice(0, 5));
// この 7 日に間のあるエリアを、多い順に
const areas = $derived.by(() => {
	const counts = new Map<string, number>();
	for (const e of data.events)
		if (e.area) counts.set(e.area, (counts.get(e.area) ?? 0) + 1);
	return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
});
// いまの規模。数表にして見せる
const stats = $derived([
	{ label: "この7日の間", value: data.events.length },
	{ label: "ハコ", value: data.spaces.length },
	{
		label: "エリア",
		value: new Set(data.spaces.map((s) => s.area).filter(Boolean)).size,
	},
]);
// エリアを選んだ状態で一覧へ。選択は一覧の絞り込み（AreaFilter）と同じ場所に残す
function pickArea(area: string) {
	areaFilter.value = [area];
}
// 上を流れる帯。どんな間が開いているか
const WORDS = [
	"間借り店舗",
	"日替わり店長",
	"レンタル○○",
	"プロ○○ヤー",
	"○○界隈",
	"オフ会",
	"自助会",
	"ライブ",
	"たまり場",
	"シェアハウス",
	"レンタルスペース",
];
</script>

<svelte:head>
	<title>イベントカレンダー◱</title>
	<meta name="description" content="今日も、誰かが開けている。行ってもいい。ひとこと書けば、開けられる。間借り店舗・日替わり店長・ライブ・自助会・オフ会を一箇所で。" />
</svelte:head>

<!-- 最初の画面は、左に一文・ボタン・いまの規模、右にロゴ。その下に実物（間・ハコ・エリア）を続ける -->
<div class="ticker mt-2" aria-hidden="true">
	<span class="chip chip-tape ticker-label">こんな間</span>
	<span class="ticker-items">
		<span class="ticker-track">
			{#each [...WORDS, ...WORDS] as word, i (i)}<span>{word}</span>{/each}
		</span>
	</span>
</div>
<p class="sr-only">{WORDS.join('、')}。</p>

<section class="landing">
	<div>
		<h1 class="headline text-[clamp(2.1rem,6vw,3.5rem)] leading-[1.3] whitespace-nowrap">
			今日も、<br /><span class="tape tape-stick mr-1 px-3 leading-[1.15]">誰か</span>が開けている。
		</h1>
		<p class="mt-6 text-md leading-loose text-muted">
			行ってもいい。ひとこと書けば、開けられる。
		</p>
		<div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
			<a href="/new" class="btn btn-primary">とりあえず開ける</a>
			<a href="/events" class="more">開いている所を見る ›</a>
		</div>
		<dl class="stats">
			{#each stats as st (st.label)}
				<div><dt>{st.label}</dt><dd>{st.value}</dd></div>
			{/each}
		</dl>
	</div>
	<HeroLogo />
</section>

<!-- 説明より先に実物を見せる。一覧（/events）と同じ並びで、いま開いている間と、今日これから開く間。
     どちらも無い時間帯も節は消さず、次にいつ開くかを一行で言う。
     節には id を付け、URL で指せるようにする（/#events。運営の X のプロフィールから、ここへ直に着かせる） -->
{#if data.open.length || next}
	<section class="sect" id="events">
		<div class="section-head">
			<h2 class="section-title">これからの間</h2>
			<a href="/events" class="more">ぜんぶ見る ›</a>
		</div>
		{#if data.open.length}
			<section class="day mb-10">
				<h3 class="day-rule day-now mb-3">今開いている<span class="day-dash" aria-hidden="true"></span></h3>
				<div class="rule-list times">
					{#each data.open as event (event.id)}
						<EventRow {event} />
					{/each}
				</div>
			</section>
		{/if}
		{#if today.length}
			<!-- 日付ではなく「今日これから」と言う（トップに出すのは今日のぶんだけ） -->
			<section class="day mb-10">
				<h3 class="day-rule mb-3">今日これから<span class="day-dash" aria-hidden="true"></span></h3>
				<div class="rule-list times">
					{#each today as event (event.id)}
						<EventRow {event} />
					{/each}
				</div>
			</section>
		{/if}
		{#if !data.open.length && !today.length}
			<p class="text-muted">いまはどこも開いていません。次は {next} から。</p>
		{/if}
		<!-- 毎日ここを見に来なくても、受け取れるように -->
		{#if follow.x || follow.misskey}
			<p class="text-sm text-muted">毎日昼に、きょうの間をお知らせしています。フォローする:
				{#if follow.x}<a href={follow.x.url} class="text-accent-ink hover:underline" rel="noopener">X ›</a>{/if}
				{#if follow.misskey}<a href={follow.misskey.url} class="ml-2 text-accent-ink hover:underline" rel="noopener">Misskey ›</a>{/if}
			</p>
		{/if}
	</section>
{/if}

<div class="sect two-col">
	<section id="spaces">
		<div class="section-head">
			<h2 class="section-title">ハコ</h2>
			<a href="/spaces" class="more">一覧 ›</a>
		</div>
		<div class="rule-list">
			{#each topSpaces as sp (sp.handle)}
				<a href="/@{sp.handle}" class="space-row group">
					<span class="min-w-0 truncate text-md font-bold group-hover:text-accent-ink">{sp.name}</span>
					{#if sp.area}<span class="text-sm text-muted">{sp.area}</span>{/if}
					<span class="ml-auto text-sm whitespace-nowrap text-muted tabular-nums">{sp.upcoming} 件</span>
				</a>
			{/each}
		</div>
	</section>
	<section id="areas">
		<div class="section-head">
			<h2 class="section-title">エリア</h2>
			<a href="/events" class="more">この7日の間 ›</a>
		</div>
		<div class="rule-list">
			{#each areas as [area, n] (area)}
				<a href="/events" class="space-row group" onclick={() => pickArea(area)}>
					<span class="text-md font-bold group-hover:text-accent-ink">{area}</span>
					<span class="ml-auto text-sm whitespace-nowrap text-muted tabular-nums">{n} 件</span>
				</a>
			{/each}
		</div>
	</section>
</div>

<style>
	.landing {
		display: grid;
		gap: 2rem;
		align-items: center;
		padding-block: 2.5rem 3rem;
	}
	@media (min-width: 48rem) {
		.landing {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 3rem;
			padding-block: 4rem 3.5rem;
		}
	}
	/* いまの規模。罫線で区切った数表 */
	.stats {
		display: flex;
		flex-wrap: wrap;
		margin-top: 2.5rem;
		border-top: 1px solid var(--color-line);
	}
	.stats > div {
		display: flex;
		flex-direction: column-reverse;
		padding: 0.75rem 1.5rem 0 0;
		margin-right: 1.5rem;
		border-right: 1px solid var(--color-line);
	}
	.stats > div:last-child {
		border-right: none;
		margin-right: 0;
		padding-right: 0;
	}
	/* 狭い画面では、幅いっぱいに 3 等分する（左に寄せると、右が空いて見える） */
	@media (max-width: 47.99rem) {
		.stats > div {
			flex: 1;
		}
	}
	.stats dt {
		margin-top: 0.15rem;
		font-size: var(--text-xs);
		letter-spacing: 0.08em;
		color: var(--color-muted);
	}
	/* 数は見出しと同じマジックの太さで、ラベルとの大きさの差をはっきり付ける */
	.stats dd {
		font-size: 2.5rem;
		font-weight: 800;
		line-height: 1.15;
		letter-spacing: -0.01em;
		font-variant-numeric: tabular-nums;
	}
	.two-col {
		display: grid;
		gap: 3.5rem;
	}
	@media (min-width: 48rem) {
		.two-col {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 3rem;
		}
	}
	.space-row {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		border-bottom: 1px solid var(--color-line);
		transition: background-color 0.15s;
	}
	.space-row:last-child {
		border-bottom: 0;
	}
	.space-row:hover {
		background: color-mix(in srgb, var(--color-text) 5%, transparent);
	}
	.sect {
		padding-block: 3.5rem;
	}
</style>

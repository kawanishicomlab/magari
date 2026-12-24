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
// 行の下に引くチョークの線の長さ（いちばん多い所を 1 とした割合）
const spaceMax = $derived(Math.max(1, ...topSpaces.map((s) => s.upcoming)));
// この 7 日に間のあるエリアを、多い順に
const areas = $derived.by(() => {
	const counts = new Map<string, number>();
	for (const e of data.events)
		if (e.area) counts.set(e.area, (counts.get(e.area) ?? 0) + 1);
	return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
});
const areaMax = $derived(Math.max(1, ...areas.map(([, n]) => n)));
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
		<h1 class="headline text-[clamp(2.1rem,6vw,3.5rem)] leading-[1.28] whitespace-nowrap lg:text-[3.875rem]">
			今日も、<br /><span class="tape tape-stick mr-1 px-3 leading-[1.15] [animation-delay:0.3s]">誰か</span>が開けている。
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
				<a href="/@{sp.handle}" class="space-row group" style:--w={sp.upcoming / spaceMax}>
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
				<a href="/events" class="space-row group" style:--w={n / areaMax} onclick={() => pickArea(area)}>
					<span class="text-md font-bold group-hover:text-accent-ink">{area}</span>
					<span class="ml-auto text-sm whitespace-nowrap text-muted tabular-nums">{n} 件</span>
				</a>
			{/each}
		</div>
	</section>
</div>

<style>
	.landing {
		position: relative;
		isolation: isolate;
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
	/* 街灯: ロゴの真上から、暖色の明かりを路面に落とす（地の全体にかけた薄い明かりとは別に、ここだけ溜まりを作る）。
	   壊れかけの街灯。開いた拍子に二、三度またたいて点き、そのあとも、しばらく点いていては、ときどき不規則にちらつく
	   （短く 2 回、1 回だけ、いったん消えかけてから戻る、の 3 つを 11 秒でひと回り）。
	   明かりが落ちる間は、ロゴも暗くなり、足もとの影も薄くなる（3 つとも同じ刻みで動かす）。
	   明かりは薄く、ちらつきも浅くする（気づく人が気づく程度。強いと、一文より先に目を取る） */
	.landing::before {
		content: "";
		position: absolute;
		z-index: -1;
		top: -7rem;
		left: -9rem;
		width: 26rem;
		height: 24rem;
		pointer-events: none;
		background: radial-gradient(
			closest-side,
			rgb(232 184 122 / 0.11),
			rgb(232 184 122 / 0.035) 55%,
			transparent
		);
	}
	@media (min-width: 48rem) {
		.landing::before {
			top: -5rem;
			right: -11rem;
			left: auto;
			width: 44rem;
			height: 38rem;
		}
	}
	/* 街灯の下に置いた物として、ロゴの足もとに影を落とす */
	.landing :global(.hero-logo)::after {
		content: "";
		position: absolute;
		z-index: -1;
		inset: auto 6% -4%;
		height: 16%;
		background: radial-gradient(closest-side, rgb(0 0 0 / 0.5), transparent);
		pointer-events: none;
	}
	.landing::before,
	.landing :global(.hero-logo)::after {
		animation:
			lamp-on 1.3s linear backwards,
			lamp-flicker 11s linear 1.3s infinite;
	}
	.landing :global(.hero-logo) {
		animation:
			lit-on 1.3s linear backwards,
			lit-flicker 11s linear 1.3s infinite;
	}
	@keyframes lamp-on {
		0% {
			opacity: 0;
		}
		10% {
			opacity: 0.7;
		}
		16% {
			opacity: 0.1;
		}
		30% {
			opacity: 0.85;
		}
		38% {
			opacity: 0.35;
		}
		60% {
			opacity: 1;
		}
	}
	@keyframes lit-on {
		0% {
			filter: brightness(0.84);
		}
		10% {
			filter: brightness(0.96);
		}
		16% {
			filter: brightness(0.86);
		}
		30% {
			filter: brightness(0.98);
		}
		38% {
			filter: brightness(0.9);
		}
		60% {
			filter: brightness(1);
		}
	}
	@keyframes lamp-flicker {
		0%,
		41%,
		42.4%,
		44.6%,
		70%,
		71%,
		88%,
		93.4%,
		100% {
			opacity: 1;
		}
		41.5%,
		43.6% {
			opacity: 0.65;
		}
		42.9% {
			opacity: 0.88;
		}
		70.4% {
			opacity: 0.75;
		}
		88.5%,
		90.6% {
			opacity: 0.56;
		}
		89.3% {
			opacity: 0.7;
		}
		91.2% {
			opacity: 0.93;
		}
		92% {
			opacity: 0.65;
		}
	}
	@keyframes lit-flicker {
		0%,
		41%,
		42.4%,
		44.6%,
		70%,
		71%,
		88%,
		93.4%,
		100% {
			filter: brightness(1);
		}
		41.5%,
		43.6% {
			filter: brightness(0.89);
		}
		42.9% {
			filter: brightness(0.96);
		}
		70.4% {
			filter: brightness(0.92);
		}
		88.5%,
		90.6% {
			filter: brightness(0.86);
		}
		89.3% {
			filter: brightness(0.9);
		}
		91.2% {
			filter: brightness(0.98);
		}
		92% {
			filter: brightness(0.89);
		}
	}
	/* 一文・ボタン・数表は、上から順に少しずつ遅れて浮かび上がる。テープ（誰か）は、字が出そろってから貼る */
	.landing > div > * {
		animation: rise 0.7s cubic-bezier(0.2, 0.8, 0.3, 1) backwards;
	}
	.landing > div > :nth-child(2) {
		animation-delay: 0.1s;
	}
	.landing > div > :nth-child(3) {
		animation-delay: 0.18s;
	}
	.landing > div > :nth-child(4) {
		animation-delay: 0.28s;
	}
	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 14px;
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
		position: relative;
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
	/* 件数を、行の下にチョークで引いた線の長さでも見せる（いちばん多い所が端まで）。右へ向けてかすれる */
	.space-row::after {
		content: "";
		position: absolute;
		bottom: -1px;
		left: 0;
		width: calc(var(--w, 0) * 100%);
		height: 2px;
		background: linear-gradient(
			90deg,
			rgb(241 239 233 / 0.55),
			rgb(241 239 233 / 0.16)
		);
	}
	.sect {
		padding-block: 3.5rem;
	}
</style>

<script lang="ts">
import { page } from "$app/state";

let { children } = $props();
// URL は Misskey のコントロールパネルに合わせる（/admin が概要、/admin/abuses が通報、/admin/moderation、/admin/users）
const PAGES = [
	{ href: "/admin", label: "概要" },
	{ href: "/admin/abuses", label: "連絡" },
	{ href: "/admin/moderation", label: "掲載の制限" },
	{ href: "/admin/users", label: "ページ" },
	{ href: "/admin/graffiti", label: "落書き" },
	{ href: "/admin/bot", label: "投稿" },
	{ href: "/admin/announce", label: "告知" },
];
</script>

<nav class="views mb-6 max-w-full overflow-x-auto whitespace-nowrap" aria-label="運営の画面">
	{#each PAGES as p (p.href)}
		<a href={p.href} aria-current={page.url.pathname === p.href ? 'page' : undefined}>{p.label}</a>
	{/each}
</nav>

{@render children()}

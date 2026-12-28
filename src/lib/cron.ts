// Cron の回ごとに走らせる、管理用の POST（worker.ts の scheduled）。式は wrangler.jsonc の triggers.crons と合わせる
export const cronPaths = (cron: string, importEnabled: boolean): string[] =>
	// 02:50 UTC = 11:50 JST に、X と Misskey を続けて出す（片方がこけても、worker.ts がもう片方を走らせる）
	cron === "50 2 * * *"
		? ["/api/admin/digest", "/api/admin/digest?channel=misskey"]
		: // 毎時 35 分は、告知のポストを探す（取り込みと別の回にして、外への要求の数を分ける）
			cron === "35 * * * *"
			? ["/api/admin/announce"]
			: ["/api/admin/series", ...(importEnabled ? ["/api/admin/import"] : [])];

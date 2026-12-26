// ホーム画面に入れる案内（InstallHint.svelte）の決め事。
// 入れて開くと、アプリのように使える（引っぱって更新、最後に見ていた見せ方から始まる、共有先に出る）。入れ方を知らない人に、一度だけ静かに伝える

// 案内を閉じた（入れた）印と、来た回数。どちらもこの端末にだけ置く
export const INSTALL_KEY = "magari-install";
export const VISITS_KEY = "magari-visits";
// はじめて来た人には出さない。何度か来て、使うと決めた人にだけ
const MIN_VISITS = 3;

// 出す案内。prompt: 押せば入れられるボタン（Android の Chrome など）。ios: 手順を言葉で（iOS の Safari は、ページから入れる窓を開けない）
export function installHint(at: {
	// もうホーム画面から開いている
	standalone: boolean;
	// 指で使う端末
	touch: boolean;
	visits: number;
	dismissed: boolean;
	// ブラウザが、入れる窓を開ける用意ができたと知らせてきた（beforeinstallprompt）
	canPrompt: boolean;
	iosSafari: boolean;
}): "prompt" | "ios" | null {
	if (at.standalone || !at.touch || at.dismissed || at.visits < MIN_VISITS)
		return null;
	return at.canPrompt ? "prompt" : at.iosSafari ? "ios" : null;
}

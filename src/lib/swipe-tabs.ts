import { preloadData } from "$app/navigation";

// 指で横に送って、見せ方のタブ（.tabs）を隣へ替える。X や Misskey のタブと同じ。
// タブより下の中身が指について動き、離した所で隣へ替わるか、元に戻る。
// 替えるのはタブのリンクを押すのと同じ（履歴や送り位置の扱いは、リンクに書いてあるとおり）

// 離したときにどちらへ替えるか。1 は次（左へ送った）、-1 は前、0 は替えない。
// 幅の 3 割を超えて動かしたか、短くてもはじいたとき（0.5px/ms より速い）に替える
export function swipeStep(
	dx: number,
	ms: number,
	width: number,
	has: { prev: boolean; next: boolean },
): -1 | 0 | 1 {
	const far = Math.abs(dx) > width * 0.3;
	const flick = Math.abs(dx) > 30 && Math.abs(dx) / Math.max(ms, 1) > 0.5;
	if (!far && !flick) return 0;
	if (dx < 0) return has.next ? 1 : 0;
	return has.prev ? -1 : 0;
}

// 画面の端から始めた指は、ブラウザの「戻る」に譲る
const EDGE = 24;
export const EASE = "cubic-bezier(0.2, 0.8, 0.3, 1)";

// 送って替えている途中の向き。着いたページの中身を、その向きから入れる
let entering: -1 | 0 | 1 = 0;
let leaving: Animation[] = [];
let giveUp: ReturnType<typeof setTimeout> | undefined;

// 送って替えている途中か。この間は、ページ遷移の差し替え（+layout.svelte の onNavigate）を挟まない
export const swiping = () => entering !== 0;

export const still = () =>
	matchMedia("(prefers-reduced-motion: reduce)").matches;

// タブより下の中身（指について動かすもの）
function panes(main: HTMLElement) {
	const list: HTMLElement[] = [];
	let el = main.querySelector("nav.tabs")?.nextElementSibling;
	for (; el; el = el.nextElementSibling)
		if (el instanceof HTMLElement) list.push(el);
	return list;
}

function settle() {
	clearTimeout(giveUp);
	for (const a of leaving) a.cancel();
	leaving = [];
	entering = 0;
}

// ページが替わった（+layout.svelte の afterNavigate）。送って替えたのなら、中身を送った向きから入れる
export function swipeArrived(main: HTMLElement | undefined) {
	if (!entering || !main) return;
	const from = entering;
	settle();
	if (still()) return;
	for (const p of panes(main)) {
		p.animate(
			[{ transform: `translateX(${from * 100}%)` }, { transform: "none" }],
			{ duration: 200, easing: EASE },
		);
	}
}

// 横に送れる物（チップの行、ポスターの並び）と、指で触って使う物（入力欄、立体の間取り）の上では始めない
function busy(target: EventTarget | null, main: HTMLElement) {
	for (
		let el = target as HTMLElement | null;
		el && el !== main;
		el = el.parentElement
	) {
		if (el.matches("input, textarea, select, canvas, dialog")) return true;
		const style = getComputedStyle(el);
		if (style.touchAction === "none") return true;
		if (
			el.scrollWidth > el.clientWidth &&
			["auto", "scroll"].includes(style.overflowX)
		)
			return true;
	}
	return false;
}

export function swipeTabs(main: HTMLElement) {
	type Drag = {
		x: number;
		y: number;
		at: number;
		prev: HTMLAnchorElement | null;
		next: HTMLAnchorElement | null;
		// 横に送っていると決まるまでは null
		panes: HTMLElement[] | null;
	};
	let drag: Drag | null = null;

	const reset = () => {
		for (const p of drag?.panes ?? []) p.style.transform = "";
		drag = null;
	};
	const tab = (el: Element | null | undefined) =>
		el instanceof HTMLAnchorElement ? el : null;

	function start(e: TouchEvent) {
		reset();
		if (e.touches.length !== 1 || entering) return;
		const current = main.querySelector("nav.tabs > a[aria-current]");
		if (!current) return;
		const { clientX: x, clientY: y } = e.touches[0];
		if (x < EDGE || x > innerWidth - EDGE || busy(e.target, main)) return;
		drag = {
			x,
			y,
			at: e.timeStamp,
			prev: tab(current.previousElementSibling),
			next: tab(current.nextElementSibling),
			panes: null,
		};
	}

	function move(e: TouchEvent) {
		if (!drag) return;
		const dx = e.touches[0].clientX - drag.x;
		const dy = e.touches[0].clientY - drag.y;
		if (!drag.panes) {
			if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
			// 縦に送り始めたら、この指では替えない
			if (Math.abs(dx) <= Math.abs(dy)) {
				drag = null;
				return;
			}
			drag.panes = panes(main);
			// 離す前に、行き先の中身を読み始めておく
			const to = dx < 0 ? drag.next : drag.prev;
			if (to) preloadData(to.href).catch(() => {});
		}
		if (still()) return;
		// その先にタブが無いほうへは、少しだけ動いて止まる
		const open = dx < 0 ? drag.next : drag.prev;
		const shift = open ? dx : dx * 0.2;
		for (const p of drag.panes) p.style.transform = `translateX(${shift}px)`;
	}

	function end(e: TouchEvent) {
		if (!drag?.panes) return reset();
		const { panes: moved, prev, next } = drag;
		const dx = e.changedTouches[0].clientX - drag.x;
		const step = swipeStep(dx, e.timeStamp - drag.at, main.clientWidth, {
			prev: !!prev,
			next: !!next,
		});
		drag = null;
		const from = moved.map((p) => p.style.transform || "none");
		for (const p of moved) p.style.transform = "";
		const to = step === 1 ? next : prev;
		if (!step || !to) {
			if (still()) return;
			for (const [i, p] of moved.entries())
				p.animate([{ transform: from[i] }, { transform: "none" }], {
					duration: 200,
					easing: EASE,
				});
			return;
		}
		entering = step;
		// 替わらなかった（回線が切れた、など）ときは、中身を元の位置に戻す
		giveUp = setTimeout(settle, 5000);
		if (still()) return to.click();
		// 中身を画面の外へ送り出してから替える
		leaving = moved.map((p, i) =>
			p.animate(
				[{ transform: from[i] }, { transform: `translateX(${-step * 100}%)` }],
				{ duration: 150, easing: "ease-out", fill: "forwards" },
			),
		);
		leaving[0]?.finished.then(
			() => to.click(),
			() => {},
		);
		if (!leaving.length) to.click();
	}

	const passive = { passive: true };
	main.addEventListener("touchstart", start, passive);
	main.addEventListener("touchmove", move, passive);
	main.addEventListener("touchend", end);
	main.addEventListener("touchcancel", reset);
	return {
		destroy() {
			main.removeEventListener("touchstart", start);
			main.removeEventListener("touchmove", move);
			main.removeEventListener("touchend", end);
			main.removeEventListener("touchcancel", reset);
		},
	};
}

import { tick } from "svelte";
import {
	band,
	EASE,
	glideMs,
	LEAVE,
	type Sample,
	still,
	swipeStep,
	track,
	velocity,
} from "./swipe-tabs.ts";

// フライヤーとポスターを大きく見せる窓（.poster-viewer の <dialog>）を、指で扱う。写真のアプリと同じ:
// 横に送ると画像が指について動いて、めくれる。下へ引くと閉じる。つまむと拡大し、拡大している間は 1 本指で動かせる。2 度押すと拡大・戻す

// 画像の見せ方。scale は元の大きさの何倍か、x と y は元の位置からのずれ（px）
export type View = { scale: number; x: number; y: number };
type Point = { x: number; y: number };
// 2 本の指のあいだの点と、指どうしの距離
type Grip = { mid: Point; dist: number };

const REST: View = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 4;
// 2 度押しで拡大する倍率（ビラの細かい字が読める大きさ）
const TAP_SCALE = 2.5;

// つまんで拡大する。指のあいだにあった画像の点が、指のあいだに残るように動かす。
// center: 画像の中心が、拡大もずれも無いときにある位置
export function pinch(at: View, center: Point, from: Grip, to: Grip): View {
	const scale = Math.min(
		Math.max((at.scale * to.dist) / from.dist, 1),
		MAX_SCALE,
	);
	const by = scale / at.scale;
	return {
		scale,
		x: to.mid.x - center.x - by * (from.mid.x - center.x - at.x),
		y: to.mid.y - center.y - by * (from.mid.y - center.y - at.y),
	};
}

// 拡大した画像を動かせるのは、画面からはみ出したぶんだけ（画像の端より先を見せない）
export function clampPan(
	at: View,
	size: { w: number; h: number },
	screen: { w: number; h: number },
): View {
	const maxX = Math.max(0, (size.w * at.scale - screen.w) / 2);
	const maxY = Math.max(0, (size.h * at.scale - screen.h) / 2);
	return {
		scale: at.scale,
		x: Math.min(Math.max(at.x, -maxX), maxX),
		y: Math.min(Math.max(at.y, -maxY), maxY),
	};
}

// 下へ引いて離したとき、閉じるか。大きく引いたか、短くても下へはじいたとき
export const pulledShut = (dy: number, ms: number) =>
	dy > 120 || (dy > 30 && dy / Math.max(ms, 1) > 0.5);

// turn: 左右へ 1 枚めくる（1 枚しか無ければ渡さない）
type Options = { turn?: (by: number) => void };

export function photoTouch(dialog: HTMLDialogElement, options: Options) {
	let opts = options;
	let img: HTMLImageElement | null = null;
	let view = REST;
	let center: Point = { x: 0, y: 0 };
	let size = { w: 0, h: 0 };
	// wait: 指を置いただけ。turn: 横に送っている。pull: 縦に引いている。pan: 拡大した画像を動かしている。pinch: つまんでいる
	let mode: "wait" | "turn" | "pull" | "pan" | "pinch" | null = null;
	let from = { x: 0, y: 0, at: 0 };
	let base = REST;
	let grip: Grip = { mid: { x: 0, y: 0 }, dist: 1 };
	let tapped = 0;
	let trail: Sample[] = [];
	// 下へ引いているあいだ、後ろの暗さを引いたぶんだけ薄くする（閉じかけていると分かる。layout.css の --dim）
	const dim = (to: number | null) =>
		to === null
			? dialog.style.removeProperty("--dim")
			: dialog.style.setProperty("--dim", String(to));

	const transformOf = (v: View) =>
		v.scale === 1 && !v.x && !v.y
			? "none"
			: `translate(${v.x}px, ${v.y}px) scale(${v.scale})`;
	const paint = () => {
		if (img) img.style.transform = transformOf(view);
	};
	// 離したあと、いまの見え方から落ち着く先へ滑らせる
	const glide = (
		to: string,
		last = img?.style.transform || "none",
		duration = 240,
	) => {
		if (!img) return;
		img.style.transform = to === "none" ? "" : to;
		if (!still())
			img.animate([{ transform: last }, { transform: to }], {
				duration,
				easing: EASE,
			});
	};
	const gripOf = (t: TouchList): Grip => ({
		mid: {
			x: (t[0].clientX + t[1].clientX) / 2,
			y: (t[0].clientY + t[1].clientY) / 2,
		},
		dist: Math.max(
			Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
			1,
		),
	});
	const hold = (t: Touch, at: number) => {
		from = { x: t.clientX, y: t.clientY, at };
		trail = [];
		base = view;
		mode = view.scale > 1 ? "pan" : "wait";
	};

	// いま出ている画像の、元の大きさと位置を測る。画像が無ければ false
	function measure() {
		const now = dialog.querySelector("img");
		// めくって替わった画像は、元の大きさから
		if (now !== img) view = REST;
		img = now;
		if (!img) return false;
		const r = img.getBoundingClientRect();
		size = { w: r.width / view.scale, h: r.height / view.scale };
		center = {
			x: r.left + r.width / 2 - view.x,
			y: r.top + r.height / 2 - view.y,
		};
		return true;
	}

	function start(e: TouchEvent) {
		mode = null;
		// 閉じる・めくるのボタンは、今までどおり押すだけ
		if ((e.target as Element).closest("button")) return;
		if (!measure()) return;
		if (e.touches.length === 1) return hold(e.touches[0], e.timeStamp);
		mode = "pinch";
		base = view;
		grip = gripOf(e.touches);
	}

	function move(e: TouchEvent) {
		if (!mode || !img) return;
		if (mode === "pinch") {
			if (e.touches.length < 2) return;
			view = pinch(base, center, grip, gripOf(e.touches));
			return paint();
		}
		const dx = e.touches[0].clientX - from.x;
		const dy = e.touches[0].clientY - from.y;
		track(trail, { x: dx, y: dy, t: e.timeStamp });
		if (mode === "pan") {
			view = clampPan(
				{ scale: base.scale, x: base.x + dx, y: base.y + dy },
				size,
				{ w: innerWidth, h: innerHeight },
			);
			return paint();
		}
		if (mode === "wait") {
			if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
			mode = Math.abs(dx) > Math.abs(dy) ? "turn" : "pull";
		}
		if (still()) return;
		// めくる先が無いほうへ、また上へは、引くほど重くなって止まる
		if (mode === "turn") {
			img.style.transform = `translateX(${opts.turn ? dx : band(dx, innerWidth)}px)`;
			return;
		}
		const down = Math.max(dy, 0);
		img.style.transform = `translateY(${dy > 0 ? dy : band(dy, innerHeight)}px) scale(${1 - Math.min(down / 1500, 0.2)})`;
		dim(1 - Math.min(down / 500, 0.6));
	}

	async function end(e: TouchEvent) {
		if (!mode || !img) return;
		const was = mode;
		mode = null;
		const t = e.changedTouches[0];
		const dx = t.clientX - from.x;
		const dy = t.clientY - from.y;
		const ms = e.timeStamp - from.at;
		const speed = velocity(trail);
		if (was === "pinch") {
			// ほぼ元の大きさまで戻したら、元の位置に収める
			if (view.scale < 1.05) {
				view = REST;
				glide("none");
			} else {
				const last = transformOf(view);
				view = clampPan(view, size, { w: innerWidth, h: innerHeight });
				glide(transformOf(view), last);
			}
			// 指を 1 本残したら、そのまま動かせる
			if (e.touches.length === 1 && view.scale > 1)
				hold(e.touches[0], e.timeStamp);
			return;
		}
		if (was === "turn") {
			const step = swipeStep(dx, ms, dialog.clientWidth, {
				prev: !!opts.turn,
				next: !!opts.turn,
			});
			if (!step || !opts.turn) return glide("none");
			if (!still()) {
				// いまの 1 枚を送り出してから、次の 1 枚を送った向きから入れる
				await img.animate(
					[
						{ transform: img.style.transform },
						{ transform: `translateX(${-step * 100}vw)` },
					],
					{
						// 残りの幅を、離したときの速さのまま滑りきる
						duration: glideMs(innerWidth - Math.abs(dx), Math.abs(speed.x)),
						easing: LEAVE,
						fill: "forwards",
					},
				).finished;
			}
			opts.turn(step);
			await tick();
			if (!still())
				dialog
					.querySelector("img")
					?.animate(
						[
							{ transform: `translateX(${step * 100}vw)` },
							{ transform: "none" },
						],
						{ duration: 260, easing: EASE },
					);
			return;
		}
		if (was === "pull") {
			if (!pulledShut(dy, ms)) {
				dim(null);
				return glide("none");
			}
			// 引いた向きのまま画面の下へ送り出し、後ろを明るく戻してから閉じる（指を離した所で、ふっと消さない）
			if (!still()) {
				dim(0);
				await img.animate(
					[
						{ transform: img.style.transform },
						{ transform: `translateY(${innerHeight}px) scale(0.8)` },
					],
					{
						duration: glideMs(innerHeight - dy, Math.abs(speed.y)),
						easing: LEAVE,
						fill: "forwards",
					},
				).finished;
			}
			dialog.close();
			return;
		}
		// 拡大した画像を払って離したら、その速さのぶん少し滑って止まる（指を離した所で、ぴたりと止めない）
		if (Math.hypot(dx, dy) >= 8) {
			if (was !== "pan" || Math.hypot(speed.x, speed.y) < 0.2) return;
			const last = transformOf(view);
			view = clampPan(
				{
					scale: view.scale,
					x: view.x + speed.x * 160,
					y: view.y + speed.y * 160,
				},
				size,
				{ w: innerWidth, h: innerHeight },
			);
			return glide(transformOf(view), last, 380);
		}
		// 動かさずに離した。画像を続けて 2 度押したら、押した所を拡大する。拡大していれば戻す
		if (e.timeStamp - tapped > 300 || e.target !== img) {
			tapped = e.timeStamp;
			return;
		}
		tapped = 0;
		const last = transformOf(view);
		const at = { x: t.clientX, y: t.clientY };
		view =
			view.scale > 1
				? REST
				: clampPan(
						pinch(
							view,
							center,
							{ mid: at, dist: 1 },
							{ mid: at, dist: TAP_SCALE },
						),
						size,
						{ w: innerWidth, h: innerHeight },
					);
		glide(transformOf(view), last);
	}

	// キーでも拡大できる。+ と - で拡大・縮小（画面の中心から）、0 で元の大きさ。
	// 拡大している間の矢印は、めくらずに画像を動かす（めくるのは、元の大きさのとき。窓を置いているページがする）
	const PAN: Record<string, [number, number]> = {
		ArrowLeft: [1, 0],
		ArrowRight: [-1, 0],
		ArrowUp: [0, 1],
		ArrowDown: [0, -1],
	};
	function key(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || !measure()) return;
		const screen = { w: innerWidth, h: innerHeight };
		const last = transformOf(view);
		const zoom = { "+": 1.5, "=": 1.5, "-": 1 / 1.5 }[e.key];
		if (zoom) {
			const mid = { x: innerWidth / 2, y: innerHeight / 2 };
			const to = pinch(view, center, { mid, dist: 1 }, { mid, dist: zoom });
			view = to.scale < 1.05 ? REST : clampPan(to, size, screen);
		} else if (e.key === "0") view = REST;
		else if (PAN[e.key] && view.scale > 1)
			view = clampPan(
				{
					scale: view.scale,
					x: view.x + PAN[e.key][0] * 120,
					y: view.y + PAN[e.key][1] * 120,
				},
				size,
				screen,
			);
		else return;
		e.preventDefault();
		e.stopPropagation();
		glide(transformOf(view), last);
	}

	// 閉じたら、次に開くときは元の大きさから
	const closed = () => {
		dim(null);
		view = REST;
		img = null;
		mode = null;
	};
	const cancel = () => {
		if (mode === "turn" || mode === "pull") glide("none");
		dim(null);
		mode = null;
	};

	const passive = { passive: true };
	dialog.addEventListener("touchstart", start, passive);
	dialog.addEventListener("touchmove", move, passive);
	dialog.addEventListener("touchend", end);
	dialog.addEventListener("touchcancel", cancel);
	dialog.addEventListener("close", closed);
	dialog.addEventListener("keydown", key);
	return {
		update(next: Options) {
			opts = next;
		},
		destroy() {
			dialog.removeEventListener("touchstart", start);
			dialog.removeEventListener("touchmove", move);
			dialog.removeEventListener("touchend", end);
			dialog.removeEventListener("touchcancel", cancel);
			dialog.removeEventListener("close", closed);
			dialog.removeEventListener("keydown", key);
		},
	};
}

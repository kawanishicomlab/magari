<script lang="ts">
import { onMount } from "svelte";
import {
	inPoly,
	PLAN,
	type Pt,
	type Room,
	SEAT_R,
	type Solid,
} from "#lib/floor-plan.ts";

// 実寸の間取りを立体に描く（three.js）。平面図（FloorPlan.svelte）と同じ区画の並びから、床・壁・家具を箱と板で置く。
// three.js は重い（gzip 140KB）ので、この部品が画面に出たときに初めて読み込む。WebGL が使えなければ onfail を呼ぶ
let {
	rooms,
	onfail,
	onready,
	maxHeight = 28,
}: {
	rooms: Room[];
	onfail?: () => void;
	// 最初の 1 枚を描き終えたら呼ぶ
	onready?: () => void;
	// 図の高さの上限（rem）。平面図（FloorPlan.svelte）と同じ値を渡す
	maxHeight?: number;
} = $props();

// 平面図と同じ余白・同じ大きさの枠に出す（真上から見たとき、平面図とぴったり重なる）
const PAD = 0.04;
const w = $derived((rooms[0].site?.w ?? 0) + PAD * 2);
const h = $derived((rooms[0].site?.h ?? 1) + PAD * 2);

let box: HTMLDivElement;
let ready = $state(false);

// 高さを書いていない家具の背丈（cm）と、壁の高さ
const HEIGHT: Record<Solid["kind"], number> = {
	counter: 100,
	table: 70,
	sofa: 42,
	seat: 45,
	shelf: 200,
};
const WALL = 240;
const LINE = 0xf1efe9;

// path（"M0 0L1 0L1 2M3 3L4 3"）を折れ線の並びに戻す
const lines = (d: string): Pt[][] =>
	d
		.split("M")
		.filter(Boolean)
		.map((l) => l.split("L").map((p) => p.split(" ").map(Number) as Pt));

onMount(() => {
	let stop = () => {};
	// 読み込みが済む前に画面を離れたら、何も作らない
	let gone = false;
	(async () => {
		const site = rooms[0].site;
		if (!site) return;
		const THREE = await import("#lib/three-kit.ts");
		const { OrbitControls } = THREE;
		if (gone) return;
		let renderer: import("three").WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		} catch {
			onfail?.();
			return;
		}
		renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
		box.appendChild(renderer.domElement);

		// 図の単位（30cm）をそのまま長さにする。図の x・y が床の x・z、高さ（cm）は y
		const up = (cm: number) => cm / PLAN.unit;
		const X = (x: number) => x - site.w / 2;
		const Z = (y: number) => y - site.h / 2;
		const scene = new THREE.Scene();
		scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2a2a, 2.2));
		const sun = new THREE.DirectionalLight(0xffffff, 1.6);
		sun.position.set(-site.w, site.w, site.h);
		scene.add(sun);

		const edge = new THREE.LineBasicMaterial({
			color: LINE,
			transparent: true,
			opacity: 0.55,
		});
		const paint = (color: number, o: object = {}) =>
			new THREE.MeshLambertMaterial({
				color,
				// 面を少し奥へ送り、輪郭線とのちらつきを防ぐ
				polygonOffset: true,
				polygonOffsetFactor: 2,
				polygonOffsetUnits: 2,
				...o,
			});
		const add = (
			geo: import("three").BufferGeometry,
			mat: import("three").Material,
			outline = true,
		) => {
			const mesh = new THREE.Mesh(geo, mat);
			if (outline)
				mesh.add(
					new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edge),
				);
			scene.add(mesh);
			return mesh;
		};
		// 多角形を、床からの高さの範囲（cm）で立てた柱
		const prism = (pts: Pt[], bottom: number, top: number) => {
			const shape = new THREE.Shape(
				pts.map(([x, y]) => new THREE.Vector2(X(x), -Z(y))),
			);
			const geo = new THREE.ExtrudeGeometry(shape, {
				depth: up(top - bottom),
				bevelEnabled: false,
			});
			geo.rotateX(-Math.PI / 2);
			geo.translate(0, up(bottom), 0);
			return geo;
		};
		// 2 点のあいだに立てた板。flip で表の向きを裏返す
		const panel = ([ax, ay]: Pt, [bx, by]: Pt, flip: boolean) => {
			const [p, q] = flip
				? [
						[bx, by],
						[ax, ay],
					]
				: [
						[ax, ay],
						[bx, by],
					];
			const geo = new THREE.BufferGeometry();
			const h = up(WALL);
			geo.setAttribute(
				"position",
				new THREE.Float32BufferAttribute(
					[
						[X(p[0]), 0, Z(p[1])],
						[X(q[0]), 0, Z(q[1])],
						[X(q[0]), h, Z(q[1])],
						[X(p[0]), h, Z(p[1])],
					].flat(),
					3,
				),
			);
			geo.setIndex([0, 1, 2, 0, 2, 3]);
			geo.computeVertexNormals();
			return geo;
		};

		// 床は区画ごとの薄い板
		const floor = paint(0x18191b);
		for (const r of rooms) if (r.poly) add(prism(r.poly, -6, 0), floor);

		// 外枠の壁は、中を向いた片面の板。手前の壁は裏から見ることになるので透けて、中が見える
		const outer = lines(site.frame);
		const shell = outer.flat();
		const wall = paint(0x2b2c2f);
		for (const l of outer)
			for (let i = 0; i + 1 < l.length; i++) {
				const [a, b] = [l[i], l[i + 1]];
				// 板の表は、a→b の左手の側。そちらが外なら裏返す
				const mid: Pt = [
					(a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.01,
					(a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.01,
				];
				add(panel(a, b, !inPoly(mid, shell)), wall);
			}
		// 中の仕切りは、向こうが透ける薄い板（背の高い仕切りが、奥の区画を隠さないように）
		const screen = paint(0x6a6b6e, {
			side: THREE.DoubleSide,
			transparent: true,
			opacity: 0.28,
			depthWrite: false,
		});
		for (const l of lines(site.walls))
			for (let i = 0; i + 1 < l.length; i++)
				add(panel(l[i], l[i + 1], false), screen);

		// 家具
		const mats: Record<Solid["kind"], import("three").Material> = {
			counter: paint(0x8a8985),
			shelf: paint(0x8a8985, { transparent: true, opacity: 0.35 }),
			table: paint(0x4a4a49),
			sofa: paint(0x3a3a3b),
			seat: paint(0x2c2c2e),
		};
		for (const s of rooms.flatMap((r) => r.solids ?? [])) {
			const [bottom, top] = s.z ?? [0, HEIGHT[s.kind]];
			if (s.kind !== "seat") {
				add(prism(s.pts, bottom, top), mats[s.kind]);
				continue;
			}
			// 椅子は、丸い座面と 1 本の脚
			const [x, y] = s.pts[0];
			const seat = new THREE.CylinderGeometry(SEAT_R, SEAT_R, up(8), 24);
			seat.translate(X(x), up(top - 4), Z(y));
			add(seat, mats.seat);
			const leg = new THREE.CylinderGeometry(0.08, 0.08, up(top - 8), 8);
			leg.translate(X(x), up(top - 8) / 2, Z(y));
			add(leg, mats.seat, false);
		}

		// はじめは真上から、平面図と同じ画角で見せる（遠近の付かない平行投影なので、平面図とぴったり重なる）。指で傾けて回せる
		const size = Math.max(site.w, site.h);
		const camera = new THREE.OrthographicCamera(
			-site.w / 2 - PAD,
			site.w / 2 + PAD,
			site.h / 2 + PAD,
			-site.h / 2 - PAD,
			0.1,
			size * 8,
		);
		camera.position.set(0, size * 4, 0);
		const controls = new OrbitControls(camera, renderer.domElement);
		// 壁の高さの真ん中を軸に回す（傾けたとき、床と壁の上が画面の上下に同じだけ収まる）
		controls.target.set(0, up(WALL) / 2, 0);
		controls.enablePan = false;
		controls.enableZoom = false;
		controls.maxPolarAngle = Math.PI / 3;
		controls.update();
		// 傾けても回しても、部屋ぜんたい（壁の上の角まで）が収まるように縮尺を合わせる。真上では平面図と同じ大きさになる
		const corners = [-1, 1].flatMap((i) =>
			[-1, 1].flatMap((j) =>
				[0, up(WALL)].map(
					(y) => new THREE.Vector3((i * site.w) / 2, y, (j * site.h) / 2),
				),
			),
		);
		const frame = () => {
			camera.updateMatrixWorld();
			let zoom = 1;
			for (const c of corners) {
				const v = c.clone().applyMatrix4(camera.matrixWorldInverse);
				zoom = Math.min(
					zoom,
					site.w / 2 / Math.abs(v.x),
					site.h / 2 / Math.abs(v.y),
				);
			}
			camera.zoom = zoom;
			camera.updateProjectionMatrix();
		};

		// 動かしたときだけ描く（止まっているあいだは電池を使わない）
		const draw = () => {
			frame();
			renderer.render(scene, camera);
		};
		controls.addEventListener("change", draw);
		const resize = () => {
			const w = box.clientWidth;
			const h = box.clientHeight;
			renderer.setSize(w, h);
			draw();
		};
		const watch = new ResizeObserver(resize);
		watch.observe(box);
		resize();
		ready = true;
		onready?.();

		stop = () => {
			watch.disconnect();
			controls.dispose();
			scene.traverse((o) => {
				const m = o as import("three").Mesh;
				m.geometry?.dispose();
			});
			for (const m of [edge, floor, wall, screen, ...Object.values(mats)])
				m.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			renderer.domElement.remove();
		};
	})();
	return () => {
		gone = true;
		stop();
	};
});
</script>

<div
	bind:this={box}
	class="model"
	class:ready
	style="max-width: {Math.min(w * 3.2, (w / h) * maxHeight)}rem; aspect-ratio: {w} / {h}"
	role="img"
	aria-label="間取りの立体: {rooms.map((r) => r.name).join('、')}"
></div>

<style>
	/* 平面図と同じ場所・同じ大きさに出す。読み込みが済むまでは見せない */
	.model {
		width: 100%;
		opacity: 0;
		/* 図の上では、指は図を回す（ページは送らない） */
		touch-action: none;
		cursor: grab;
	}
	.model.ready {
		opacity: 1;
	}
</style>

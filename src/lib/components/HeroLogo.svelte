<script lang="ts">
import { onMount } from "svelte";
import logo from "#lib/assets/logo.svg";

// トップのロゴを立体に描く（three.js）。ロゴ（logo.svg）と同じ寸法から、ハコと仕切りを 1 枚の厚い板に、テープを薄い板にして表と裏に貼る。
// 板は間取りの立体（FloorModel.svelte）の仕切りのように少し透かして、輪郭に線を引く。
// 読み込みが済むまで、また WebGL が使えないときは、絵のロゴのまま。指で回せる
let box: HTMLDivElement;
let ready = $state(false);

// 奥行き（logo.svg の 1 = 1）。ハコの外枠の一辺の半分。それとテープの厚み
const DEPTH = 162;
const TAPE = 3;

onMount(() => {
	let stop = () => {};
	// 読み込みが済む前に画面を離れたら、何も作らない
	let gone = false;
	(async () => {
		const THREE = await import("#lib/three-kit.ts");
		const { OrbitControls } = THREE;
		if (gone) return;
		let renderer: import("three").WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		} catch {
			return;
		}
		renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
		box.appendChild(renderer.domElement);

		const scene = new THREE.Scene();
		scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.5));
		const sun = new THREE.DirectionalLight(0xffffff, 1.2);
		sun.position.set(-300, 500, 800);
		scene.add(sun);

		// logo.svg の座標（y は下向き）を、真ん中（256, 256）を原点にした y 上向きに直して使う。
		// ハコ: 外枠（線の太さ 40）の外側は 94〜418、内側は 134〜378。外の角だけ丸い
		const R = 162;
		const r = 26;
		const frame = new THREE.Shape();
		frame.moveTo(-R + r, -R);
		frame.lineTo(R - r, -R);
		frame.quadraticCurveTo(R, -R, R, -R + r);
		frame.lineTo(R, R - r);
		frame.quadraticCurveTo(R, R, R - r, R);
		frame.lineTo(-R + r, R);
		frame.quadraticCurveTo(-R, R, -R, R - r);
		frame.lineTo(-R, -R + r);
		frame.quadraticCurveTo(-R, -R, -R + r, -R);
		// 仕切り（線の太さ 28）が残るように、左下の一角と、残りの L 字をくり抜く
		const corner = new THREE.Path();
		corner.moveTo(-122, -122);
		corner.lineTo(-14, -122);
		corner.lineTo(-14, -14);
		corner.lineTo(-122, -14);
		const rest = new THREE.Path();
		rest.moveTo(-122, 122);
		rest.lineTo(122, 122);
		rest.lineTo(122, -122);
		rest.lineTo(14, -122);
		rest.lineTo(14, 0);
		rest.quadraticCurveTo(14, 14, 0, 14);
		rest.lineTo(-122, 14);
		frame.holes.push(corner, rest);
		const frameGeo = new THREE.ExtrudeGeometry(frame, {
			depth: DEPTH,
			bevelEnabled: false,
		});
		frameGeo.translate(0, 0, -DEPTH / 2);
		// 少し透かして、奥の面と裏のテープがうっすら見えるようにする
		const frameMat = new THREE.MeshLambertMaterial({
			color: 0xf1efe9,
			side: THREE.DoubleSide,
			transparent: true,
			opacity: 0.8,
			depthWrite: false,
			// 面を少し奥へ送り、輪郭線とのちらつきを防ぐ
			polygonOffset: true,
			polygonOffsetFactor: 2,
			polygonOffsetUnits: 2,
		});
		const frameMesh = new THREE.Mesh(frameGeo, frameMat);
		const edgeGeo = new THREE.EdgesGeometry(frameGeo, 30);
		const edgeMat = new THREE.LineBasicMaterial({
			color: 0xf1efe9,
			transparent: true,
			opacity: 0.55,
		});
		frameMesh.add(new THREE.LineSegments(edgeGeo, edgeMat));
		scene.add(frameMesh);

		// ガムテープ。貼る向き（-8°）の軸（197, 322）を原点にして形を作り、板の表に置いてから回す
		const tape = new THREE.Shape(
			[
				[146.4, 293],
				[247.2, 293],
				[249, 303.4],
				[246.7, 312.7],
				[249, 323.2],
				[246.9, 333.6],
				[249, 342.9],
				[247.4, 351],
				[146.8, 351],
				[145, 341.7],
				[147.3, 331.3],
				[145, 320.8],
				[147.1, 310.4],
				[145, 301.1],
			].map(([x, y]) => new THREE.Vector2(x - 197, 322 - y)),
		);
		const tapeGeo = new THREE.ExtrudeGeometry(tape, {
			depth: TAPE,
			bevelEnabled: false,
		});
		const tapeMat = new THREE.MeshLambertMaterial({ color: 0xc4874a });
		// 表と裏の同じ一角に 1 枚ずつ
		for (const z of [DEPTH / 2, -DEPTH / 2 - TAPE]) {
			const tapeMesh = new THREE.Mesh(tapeGeo, tapeMat);
			tapeMesh.position.set(197 - 256, 256 - 322, z);
			tapeMesh.rotation.z = (8 * Math.PI) / 180;
			scene.add(tapeMesh);
		}

		// どう回しても枠からはみ出ない距離に置く。はじめは正面から、絵のロゴと同じ向きで見せる
		const FOV = 30;
		const reach = Math.hypot(R, R, DEPTH / 2 + TAPE);
		const camera = new THREE.PerspectiveCamera(FOV, 1, 10, reach * 10);
		camera.position.z = reach / Math.sin((FOV * Math.PI) / 360);
		const controls = new OrbitControls(camera, renderer.domElement);
		controls.enablePan = false;
		controls.enableZoom = false;
		controls.update();

		// 動かしたときだけ描く（止まっているあいだは電池を使わない）
		const draw = () => renderer.render(scene, camera);
		controls.addEventListener("change", draw);
		const resize = () => {
			renderer.setSize(box.clientWidth, box.clientHeight);
			draw();
		};
		const watch = new ResizeObserver(resize);
		watch.observe(box);
		resize();
		ready = true;

		stop = () => {
			watch.disconnect();
			controls.dispose();
			for (const x of [frameGeo, edgeGeo, tapeGeo, frameMat, edgeMat, tapeMat])
				x.dispose();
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

<div bind:this={box} class="hero-logo" class:ready>
	<img src={logo} alt="" width="512" height="512" />
</div>

<style>
	.hero-logo {
		position: relative;
		order: -1;
		width: 6.5rem;
		aspect-ratio: 1;
	}
	@media (min-width: 48rem) {
		.hero-logo {
			order: 0;
			width: 15rem;
		}
	}
	/* 街灯の下に置いた物として、足もとに影を落とす */
	.hero-logo::after {
		content: "";
		position: absolute;
		z-index: -1;
		inset: auto 6% -4%;
		height: 16%;
		background: radial-gradient(closest-side, rgb(0 0 0 / 0.7), transparent);
		pointer-events: none;
	}
	img {
		width: 100%;
		height: auto;
	}
	/* 立体が描けたら、絵のロゴと入れ替える */
	.ready img {
		visibility: hidden;
	}
	.hero-logo :global(canvas) {
		position: absolute;
		inset: 0;
		cursor: grab;
	}
</style>

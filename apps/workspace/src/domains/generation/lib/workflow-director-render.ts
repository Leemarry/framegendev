import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";
import {
	directorFramePair,
	directorJoints,
	type DirectorCamera,
	type DirectorDocument,
	type DirectorObject,
	type DirectorJoint,
	type DirectorTransform,
	type DirectorVector,
} from "./workflow-director";

const vec = (v: DirectorVector) => new THREE.Vector3(...v);
const rotation = (v: DirectorVector) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...v));

/** Independently built joint rig from standard Three geometries; no external meshes/scripts. */
export function createDirectorRig(object: DirectorObject) {
	const root = new THREE.Group();
	const material = new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.75 });
	const joint = (
		parent: THREE.Group,
		name: DirectorJoint,
		offset: DirectorVector,
		size: DirectorVector,
		center: DirectorVector,
	) => {
		const pivot = new THREE.Group();
		pivot.name = name;
		pivot.position.set(...offset);
		pivot.visible = !object.hiddenParts.includes(name);
		const part = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), material);
		part.scale.set(...size);
		part.position.set(...center);
		part.castShadow = part.receiveShadow = true;
		pivot.add(part);
		parent.add(pivot);
		return pivot;
	};
	const hips = joint(root, "hips", [0, 0.95, 0], [0.17, 0.14, 0.11], [0, 0, 0]);
	const spine = joint(hips, "spine", [0, 0.12, 0], [0.2, 0.23, 0.11], [0, 0.18, 0]);
	const neck = joint(spine, "neck", [0, 0.43, 0], [0.05, 0.06, 0.05], [0, 0, 0]);
	joint(neck, "head", [0, 0.08, 0], [0.1, 0.15, 0.1], [0, 0.08, 0]);
	for (const side of ["left", "right"] as const) {
		const sign = side === "left" ? 1 : -1;
		const shoulder = joint(
			spine,
			`${side}Shoulder`,
			[sign * 0.23, 0.3, 0],
			[0.065, 0.17, 0.065],
			[0, -0.14, 0],
		);
		const elbow = joint(
			shoulder,
			`${side}Elbow`,
			[0, -0.3, 0],
			[0.045, 0.15, 0.045],
			[0, -0.12, 0],
		);
		joint(elbow, `${side}Wrist`, [0, -0.26, 0], [0.04, 0.08, 0.025], [0, -0.05, 0]);
		const hip = joint(
			hips,
			`${side}Hip`,
			[sign * 0.1, -0.04, 0],
			[0.085, 0.22, 0.085],
			[0, -0.18, 0],
		);
		const knee = joint(hip, `${side}Knee`, [0, -0.41, 0], [0.06, 0.21, 0.06], [0, -0.18, 0]);
		joint(knee, `${side}Ankle`, [0, -0.4, 0], [0.06, 0.06, 0.13], [0, -0.04, 0.05]);
	}
	return root;
}

function geometry(shape: DirectorObject["shape"]): THREE.BufferGeometry {
	switch (shape) {
		case "sphere":
			return new THREE.SphereGeometry(0.5, 24, 16);
		case "cylinder":
			return new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
		case "cone":
			return new THREE.ConeGeometry(0.5, 1, 24);
		case "ring":
			return new THREE.RingGeometry(0.25, 0.5, 24);
		case "torus":
			return new THREE.TorusGeometry(0.4, 0.12, 12, 24);
		case "capsule":
			return new THREE.CapsuleGeometry(0.25, 0.5, 4, 12);
		case "plane":
			return new THREE.PlaneGeometry(1, 1);
		default:
			return new THREE.BoxGeometry(1, 1, 1);
	}
}

function disposeObjects(root: THREE.Object3D) {
	const materials = new Set<THREE.Material>();
	root.traverse((object) => {
		if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
			object.geometry.dispose();
			for (const material of Array.isArray(object.material) ? object.material : [object.material])
				materials.add(material);
		}
	});
	materials.forEach((material) => material.dispose());
}

export function createDirectorStage(
	canvas: HTMLCanvasElement,
	document: DirectorDocument,
	interactive = true,
) {
	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		preserveDrawingBuffer: true,
	});
	renderer.setPixelRatio(1);
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	const scene = new THREE.Scene();
	scene.background = new THREE.Color(getComputedStyle(canvas).backgroundColor || "white");
	const camera = new THREE.PerspectiveCamera(50, document.settings.aspect, 0.01, 10000);
	const controls = interactive ? new OrbitControls(camera, canvas) : undefined;
	const { lighting } = document.settings;
	// 全局光只铺底不投影，太阳光负责方向和阴影；两套都能单独关掉。
	const ambient = new THREE.HemisphereLight(
		"white",
		"gray",
		lighting.globalEnabled ? lighting.globalIntensity : 0,
	);
	scene.add(ambient);
	const sun = new THREE.DirectionalLight(
		lighting.sunColor,
		lighting.sunEnabled ? lighting.sunIntensity : 0,
	);
	const az = (lighting.sunAzimuth * Math.PI) / 180;
	const el = (lighting.sunElevation * Math.PI) / 180;
	sun.position
		.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
		.multiplyScalar(20);
	sun.castShadow = lighting.sunEnabled;
	sun.visible = lighting.sunEnabled;
	sun.shadow.mapSize.set(1024, 1024);
	Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, far: 80 });
	scene.add(sun);
	if (document.settings.sky) {
		const sky = new Sky();
		sky.scale.setScalar(1000);
		sky.material.uniforms.sunPosition.value.copy(sun.position);
		scene.add(sky);
	}
	const ground = new THREE.Mesh(
		new THREE.PlaneGeometry(200, 200),
		new THREE.ShadowMaterial({ opacity: 0.25 }),
	);
	ground.rotation.x = -Math.PI / 2;
	ground.position.y = -0.01;
	ground.receiveShadow = true;
	scene.add(ground);
	if (document.settings.grid) scene.add(new THREE.GridHelper(40, 40));
	const roots = new Map<string, THREE.Object3D>();
	for (const object of document.objects) {
		const root =
			object.shape === "mannequin"
				? createDirectorRig(object)
				: new THREE.Mesh(
						geometry(object.shape),
						new THREE.MeshStandardMaterial({ color: object.color, side: THREE.DoubleSide }),
					);
		root.castShadow = root.receiveShadow = true;
		roots.set(object.id, root);
		scene.add(root);
	}
	let target = vec(document.camera.target);
	const draw = () => renderer.render(scene, camera);
	const setCamera = (value: DirectorCamera) => {
		camera.position.set(...value.position);
		target = vec(value.target);
		camera.fov = value.fov;
		camera.lookAt(target);
		camera.updateProjectionMatrix();
		controls?.target.copy(target);
		controls?.update();
	};
	const setTransform = (root: THREE.Object3D, a: DirectorTransform, b = a, alpha = 1) => {
		root.position.lerpVectors(vec(a.position), vec(b.position), alpha);
		root.scale.lerpVectors(vec(a.scale), vec(b.scale), alpha);
		root.quaternion.slerpQuaternions(rotation(a.rotation), rotation(b.rotation), alpha);
		for (const name of directorJoints) {
			const joint = root.getObjectByName(name);
			if (joint)
				joint.quaternion.slerpQuaternions(
					rotation(a.pose[name as DirectorJoint] ?? [0, 0, 0]),
					rotation(b.pose[name as DirectorJoint] ?? [0, 0, 0]),
					alpha,
				);
		}
	};
	const sample = (time: number, planId = document.selectedPlanId) => {
		const plan = document.plans.find((p) => p.id === planId);
		if (!plan) {
			setCamera(document.camera);
			for (const object of document.objects) setTransform(roots.get(object.id)!, object);
		} else {
			const { a, b, alpha } = directorFramePair(plan, time);
			setCamera({
				position: vec(a.camera.position).lerp(vec(b.camera.position), alpha).toArray(),
				target: vec(a.camera.target).lerp(vec(b.camera.target), alpha).toArray(),
				fov: a.camera.fov + (b.camera.fov - a.camera.fov) * alpha,
			});
			const from = new THREE.PerspectiveCamera();
			from.position.set(...a.camera.position);
			from.lookAt(vec(a.camera.target));
			const to = new THREE.PerspectiveCamera();
			to.position.set(...b.camera.position);
			to.lookAt(vec(b.camera.target));
			camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, alpha);
			for (const object of document.objects)
				setTransform(
					roots.get(object.id)!,
					a.objects[object.id] ?? object,
					b.objects[object.id] ?? object,
					alpha,
				);
		}
		draw();
	};
	const resize = (width: number) => {
		renderer.setSize(
			Math.max(2, Math.round(width / 2) * 2),
			Math.max(2, Math.round(width / document.settings.aspect / 2) * 2),
			false,
		);
		camera.aspect = document.settings.aspect;
		camera.updateProjectionMatrix();
		draw();
	};
	controls?.addEventListener("change", draw);
	sample(0, "");
	return {
		canvas,
		camera,
		controls,
		scene,
		draw,
		sample,
		resize,
		setCamera,
		view: (): DirectorCamera => ({
			position: camera.position.toArray(),
			target: (controls?.target ?? target).toArray(),
			fov: camera.fov,
		}),
		snapshot: (): DirectorObject[] =>
			document.objects.map((object) => {
				const root = roots.get(object.id)!;
				const pose: DirectorObject["pose"] = {};
				if (object.shape === "mannequin")
					root.traverse((part) => {
						if (part instanceof THREE.Group && part !== root)
							pose[part.name as DirectorJoint] = [
								part.rotation.x,
								part.rotation.y,
								part.rotation.z,
							];
					});
				return {
					...object,
					position: root.position.toArray(),
					rotation: [root.rotation.x, root.rotation.y, root.rotation.z],
					scale: root.scale.toArray(),
					pose,
				};
			}),
		capture: async () => {
			draw();
			return await new Promise<Blob>((resolve, reject) =>
				canvas.toBlob(
					(blob) => (blob ? resolve(blob) : reject(new Error("关键帧渲染失败"))),
					"image/png",
				),
			);
		},
		dispose: () => {
			controls?.dispose();
			disposeObjects(scene);
			sun.shadow.dispose();
			renderer.dispose();
			// React StrictMode and scene edits reuse the same visible canvas. Losing its
			// context here prevents the next renderer from initializing on that canvas.
			if (!interactive) renderer.forceContextLoss();
		},
	};
}
export type DirectorStage = ReturnType<typeof createDirectorStage>;

/** Native recording takes real playback time; abort/visibility loss discards partial files. */
export async function renderDirectorVideo(
	document: DirectorDocument,
	signal: AbortSignal,
	onProgress: (value: number) => void,
): Promise<File> {
	const plan = document.plans.find((p) => p.id === document.selectedPlanId);
	if (!plan) throw new Error("请先创建镜头方案");
	const mime =
		typeof MediaRecorder !== "undefined" &&
		["video/mp4;codecs=avc1.420028", "video/mp4"].find((mime) =>
			MediaRecorder.isTypeSupported(mime),
		);
	if (!mime) throw new Error("当前浏览器不支持 MP4 录制，请使用新版 Chrome 或 Edge");
	if (globalThis.document.hidden) throw new Error("请保持导演台窗口可见");
	signal.throwIfAborted();
	const stage = createDirectorStage(globalThis.document.createElement("canvas"), document, false);
	stage.resize(1280);
	stage.sample(0);
	const stream = stage.canvas.captureStream(0);
	const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
	const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
	const chunks: Blob[] = [];
	let timer = 0;
	let abort = () => {};
	let hidden = () => {};
	try {
		await new Promise<void>((resolve, reject) => {
			let failure: unknown;
			let bytes = 0;
			const stop = (error?: unknown) => {
				failure ??= error;
				clearTimeout(timer);
				if (recorder.state !== "inactive") recorder.stop();
				else if (error) reject(error);
			};
			abort = () => stop(signal.reason ?? new Error("已取消导出"));
			hidden = () => {
				if (globalThis.document.hidden) stop(new Error("窗口已隐藏，导出已停止"));
			};
			signal.addEventListener("abort", abort, { once: true });
			globalThis.document.addEventListener("visibilitychange", hidden);
			recorder.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
				bytes += event.data.size;
				if (bytes > 100 * 1024 * 1024) stop(new Error("视频超过 100 MB，请缩短时长"));
			};
			recorder.onerror = () => stop(new Error("视频编码失败"));
			recorder.onstop = () => (failure ? reject(failure) : resolve());
			recorder.start(250);
			const start = performance.now();
			const tick = () => {
				try {
					signal.throwIfAborted();
					const time = Math.min(plan.duration, (performance.now() - start) / 1000);
					stage.sample(time);
					track.requestFrame();
					onProgress(Math.floor((time / plan.duration) * 99));
					if (time >= plan.duration) timer = window.setTimeout(() => stop(), 1000 / 30);
					else timer = window.setTimeout(tick, 1000 / 30);
				} catch (error) {
					stop(error);
				}
			};
			tick();
		});
		signal.throwIfAborted();
		const file = new File(chunks, `${plan.name}.mp4`, { type: "video/mp4" });
		if (!file.size) throw new Error("视频为空");
		return file;
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", abort);
		globalThis.document.removeEventListener("visibilitychange", hidden);
		if (recorder.state !== "inactive") recorder.stop();
		stream.getTracks().forEach((track) => track.stop());
		stage.dispose();
	}
}

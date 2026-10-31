/**
 * 导演台视口 —— 唯一与 three.js 渲染器打交道的地方。
 *
 * 职责刻意压到最小：建渲染器、按数据同步场景、跑动画循环、处理点选、出图。
 * 面板、工具栏、时间轴都不在这里，它们只改数据。
 *
 * 视图两种：
 * - `director`：轨道相机自由观察，可旋转/平移/缩放；
 * - `camera`：用当前机位的真实取景，所见即导出。
 */

import {
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { modelFileKind } from "../model/asset-store";
import {
	createTransformGizmo,
	gizmoTransformOf,
	type GizmoTransform,
	type TransformGizmo,
} from "../stage/transform-gizmo";
import type { DirectorProject } from "../model/document";
import { capturePoses } from "../spec/capture";
import { sceneLimits, type CapturePreset } from "../spec/scene";
import { clampToRange, type Vec3 } from "../spec/types";
import {
	createDirectorStage,
	objectFocusPoint,
	objectIdFromHit,
	type DirectorStage,
} from "../stage/scene-builder";
import { directorVideoExport } from "../spec/scene";
import { sampleProject, sampleTrack, timelineTrackOf } from "../state/timeline-operations";
import { recordStageVideo } from "../stage/video-export";
import { disposeObject3D, loadModelFromBufferAsync } from "../stage/model-loader";
import type { DirectorStageView } from "./stage-view";

/** 视口内的画幅位置（CSS 像素），来自呈现层实测。 */
export interface DirectorCaptureFrame {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** 视口对外暴露的命令式能力。 */
export interface DirectorStageHandle {
	/** 立即渲染一帧并把当前画面导出为 PNG dataURL；渲染器未就绪时返回 `null`。 */
	capture: (frame?: DirectorCaptureFrame) => string | null;
	/** 把导演视角切到某个轴向的正/反向视图（上游六向坐标切换）。 */
	setAxisView: (axis: "x" | "y" | "z", sign: 1 | -1) => void;
	/** 绕注视点转一小段（度）；供坐标球拖动使用，手感与 OrbitControls 一致。 */
	orbitBy: (deltaXDeg: number, deltaYDeg: number) => void;
	/**
	 * 按截图预设连拍：`current` 一张，`four`/`twelve` 绕当前注视点转一圈。
	 * 拍完会把相机恢复原位，所以连拍不会改变用户的观察角度。
	 */
	capturePreset: (
		preset: CapturePreset,
		size?: Pick<DirectorCaptureFrame, "width" | "height">,
	) => string[];
	/** 录制当前机位的一段动画；渲染尺寸固定 1280×720，录完恢复可视尺寸。 */
	recordVideo: (options: {
		durationSeconds: number;
		signal: AbortSignal;
		onProgress?: (percent: number) => void;
	}) => Promise<Blob>;
}

export interface DirectorStageViewportProps {
	transformMode?: "translate" | "rotate" | "scale";
	project: DirectorProject;
	view: DirectorStageView;
	/** 当前选中对象；高亮由选择框组件负责，这里只用于点选同步。 */
	selectedId: string | null;
	onSelect: (objectId: string | null) => void;
	/** 父组件用它调用截图；不需要截图时可以不传。 */
	handleRef?: RefObject<DirectorStageHandle | null>;
	/** 播放头时间（秒）；`null` 表示不看动画，只显示数据里的当前值。 */
	animationTime?: number | null;
	/** 读取模型素材的二进制；不传则不加载外部模型，只显示占位。 */
	loadAsset?: (assetId: string) => Promise<ArrayBuffer | null>;
	/** 素材读不出来时回调，让界面显式提示，而不是留个空模型。 */
	onModelError?: (assetId: string) => void;
	/** 全景图贴图地址；`null` 表示不放全景图。 */
	panoramaUrl?: string | null;
	/** 全景图加载失败时回调。 */
	onPanoramaError?: () => void;
	/** 视口里拖坐标控件松手后的结果，写回项目数据。 */
	onTransformCommit?: (objectId: string, transform: GizmoTransform) => void;
	/** 导演视角朝向变化（度）；坐标球据此跟着转，不会和真实相机脱节。 */
	onOrientationChange?: (orientation: { azimuthDeg: number; polarDeg: number }) => void;
	className?: string;
}

/** 相机正好贴在注视点上时的兜底距离（米）。 */
const defaultOrbitDistance = 6;

/** 指针移动超过这个像素数就当成拖动（轨道旋转），不算点选。 */
const clickTolerance = 4;

/**
 * 读取主题强调色，供 3D 选中描边使用。
 *
 * 主题可能随时切换，所以每次现读不缓存；自定义属性可能只是 `var(--x)` 的转发，
 * 这里最多解三层引用。取不到时退回白色，避免描边在深色地面上看不见。
 */
const themeAccentColor = (): number => {
	const styles = getComputedStyle(document.documentElement);
	let raw = styles.getPropertyValue("--primary").trim();
	for (let hop = 0; hop < 3; hop += 1) {
		const reference = /^var\(\s*(--[\w-]+)\s*\)$/.exec(raw);
		if (!reference) break;
		raw = styles.getPropertyValue(reference[1]).trim();
	}
	const rgb = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(raw);
	if (rgb) {
		return new THREE.Color(
			Number(rgb[1]) / 255,
			Number(rgb[2]) / 255,
			Number(rgb[3]) / 255,
		).getHex();
	}
	const hex = /^#([\da-f]{6})$/i.exec(raw);
	return hex ? Number.parseInt(hex[1], 16) : 0xffffff;
};

/**
 * 渲染像素预算（设备像素）。
 *
 * 导演台是整屏画布：1920×1080 在 dpr=2 下就是 830 万像素，再叠抗锯齿和软阴影，
 * 集显/中端独显都会掉帧。按面积反推像素比，把总量压在预算内；小窗口仍然用满 dpr，
 * 大屏优先保帧率——画面几乎看不出差别，但填充率能降一半以上。
 */
const renderPixelBudget = 4_200_000;

const renderPixelRatio = (width: number, height: number): number => {
	const dpr = window.devicePixelRatio || 1;
	const area = Math.max(1, width * height);
	const budget = Math.sqrt(renderPixelBudget / area);
	// 不低于 1：低于 1 会明显发糊，那还不如让用户缩小窗口。
	return Math.max(1, Math.min(dpr, budget));
};

export const DirectorStageViewport = ({
	transformMode = "translate",
	project,
	view,
	selectedId,
	onSelect,
	handleRef,
	animationTime = null,
	panoramaUrl = null,
	onPanoramaError,
	loadAsset,
	onModelError,
	onTransformCommit,
	onOrientationChange,
	className,
}: DirectorStageViewportProps) => {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
	/** 建不出渲染器时的提示；非空表示当前设备跑不了三维场景。 */
	const [graphicsError, setGraphicsError] = useState<string | null>(null);
	const stageRef = useRef<DirectorStage | null>(null);
	const controlsRef = useRef<OrbitControls | null>(null);
	const gizmoRef = useRef<TransformGizmo | null>(null);
	/**
	 * 阴影贴图要不要重算。
	 *
	 * 主光是固定的，阴影相机挂在光上，所以**转视角不影响阴影**——只有对象/场景数据变了才需要重算。
	 * 关掉 `shadowMap.autoUpdate` 后，环绕观察时能省掉一整遍场景绘制（群众几十人时尤其明显）。
	 */
	const shadowDirtyRef = useRef(true);
	const markShadowDirty = useCallback(() => {
		shadowDirtyRef.current = true;
	}, []);
	/** 拖拽中不能把 gizmo 重新挂载，否则正在拖的手柄会跳回原点。 */
	const draggingRef = useRef(false);
	const selectedIdRef = useRef<string | null>(selectedId);
	selectedIdRef.current = selectedId;
	const onSelectRef = useRef(onSelect);
	onSelectRef.current = onSelect;
	const onTransformCommitRef = useRef(onTransformCommit);
	onTransformCommitRef.current = onTransformCommit;
	const onOrientationChangeRef = useRef(onOrientationChange);
	onOrientationChangeRef.current = onOrientationChange;
	/**
	 * 把当前相机朝向报给外面（坐标球用）。
	 *
	 * 方位角/俯仰角从相机相对注视点的球坐标算，所以拖视口、切轴、坐标球拖动
	 * 三条路径报出来的角度是同一套定义，球体和画面不会对不上。
	 */
	const reportOrientation = useCallback(() => {
		const stage = stageRef.current;
		const controls = controlsRef.current;
		const report = onOrientationChangeRef.current;
		if (!stage || !controls || !report) return;
		const offset = stage.directorCamera.position.clone().sub(controls.target);
		const spherical = new THREE.Spherical().setFromVector3(offset);
		report({
			azimuthDeg: THREE.MathUtils.radToDeg(spherical.theta),
			polarDeg: THREE.MathUtils.radToDeg(spherical.phi),
		});
	}, []);
	const viewRef = useRef<DirectorStageView>(view);
	const pointerStart = useRef<{ x: number; y: number } | null>(null);
	const selectionRef = useRef<THREE.BoxHelper | null>(null);
	// 连拍需要用最新的项目数据算机位，而 handle 只在一开始创建一次，所以走 ref。
	const projectRef = useRef(project);
	// 已经尝试加载过的模型对象，避免每次渲染都重读一遍 IndexedDB。
	const attemptedModels = useRef(new Set<string>());
	const loadAssetRef = useRef(loadAsset);
	const onModelErrorRef = useRef(onModelError);

	viewRef.current = view;
	projectRef.current = project;
	loadAssetRef.current = loadAsset;
	onModelErrorRef.current = onModelError;

	/** 所有出图共用同一渲染边界，编辑辅助物不会混入截图或录像。 */
	const renderScene = useCallback((camera: THREE.Camera, showHelpers: boolean) => {
		const renderer = rendererRef.current;
		const stage = stageRef.current;
		if (!renderer || !stage) return;
		stage.prepareRender(camera, showHelpers);
		const gizmo = gizmoRef.current;
		gizmo?.setVisible(showHelpers && Boolean(gizmo.controls.object));
		if (selectionRef.current) {
			selectionRef.current.update();
			selectionRef.current.visible = showHelpers;
		}
		// 阴影只在场景数据变过之后重算一次；纯转视角不必重算（见 `shadowDirtyRef`）。
		if (shadowDirtyRef.current) {
			renderer.shadowMap.needsUpdate = true;
			shadowDirtyRef.current = false;
		}
		renderer.render(stage.scene, camera);
	}, []);

	/** 渲染一帧当前视图。 */
	const renderFrame = useCallback(() => {
		const stage = stageRef.current;
		if (!stage) return;
		renderScene(
			viewRef.current === "camera" ? stage.camera : stage.directorCamera,
			viewRef.current === "director",
		);
	}, [renderScene]);

	useImperativeHandle(
		handleRef,
		() => ({
			capture: (frame) => {
				const renderer = rendererRef.current;
				const stage = stageRef.current;
				if (!renderer || !stage) return null;
				try {
					renderScene(viewRef.current === "camera" ? stage.camera : stage.directorCamera, false);
					if (!frame) return renderer.domElement.toDataURL("image/png");
					const source = renderer.domElement;
					const size = renderer.getSize(new THREE.Vector2());
					const scaleX = source.width / size.x;
					const scaleY = source.height / size.y;
					const output = document.createElement("canvas");
					output.width = Math.max(1, Math.round(frame.width * scaleX));
					output.height = Math.max(1, Math.round(frame.height * scaleY));
					const context = output.getContext("2d");
					if (!context) throw new Error("无法创建截图画布");
					context.drawImage(
						source,
						frame.left * scaleX,
						frame.top * scaleY,
						frame.width * scaleX,
						frame.height * scaleY,
						0,
						0,
						output.width,
						output.height,
					);
					return output.toDataURL("image/png");
				} finally {
					renderFrame();
				}
			},
			capturePreset: (preset, size) => {
				const renderer = rendererRef.current;
				const stage = stageRef.current;
				if (!renderer || !stage) return [];
				const current = projectRef.current;
				const data = current.cameras.find((camera) => camera.id === current.activeCameraId);
				if (!data) return [];

				// 注视点：对准对象时取对象重心，否则用机位存的目标点。
				const targetObject = data.targetObjectId
					? current.objects.find((object) => object.id === data.targetObjectId)
					: undefined;
				const target: Vec3 =
					data.targetMode === "object" && targetObject
						? objectFocusPoint(targetObject)
						: ([...data.target] as Vec3);

				const posts = capturePoses(data.transform.position, target, preset);
				const camera = stage.camera;
				const savedPosition = camera.position.clone();
				const savedQuaternion = camera.quaternion.clone();
				const savedFov = camera.fov;
				const savedAspect = camera.aspect;
				const savedSize = renderer.getSize(new THREE.Vector2());
				const shots: string[] = [];
				try {
					if (size && size.width > 0 && size.height > 0) {
						const width = Math.max(1, Math.round(size.width));
						const height = Math.max(1, Math.round(size.height));
						renderer.setSize(width, height, false);
						camera.aspect = width / height;
					}
					camera.fov = clampToRange(data.fov, sceneLimits.cameraFov, data.fov);
					camera.updateProjectionMatrix();
					for (const pose of posts) {
						camera.position.set(...pose.position);
						camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
						renderScene(camera, false);
						shots.push(renderer.domElement.toDataURL("image/png"));
					}
				} finally {
					// 连拍只是临时借相机，拍完必须还原，否则用户视角会被带走。
					camera.position.copy(savedPosition);
					camera.quaternion.copy(savedQuaternion);
					camera.fov = savedFov;
					camera.aspect = savedAspect;
					renderer.setSize(savedSize.x, savedSize.y, false);
					camera.updateProjectionMatrix();
					renderFrame();
				}
				return shots;
			},
			setAxisView: (axis, sign) => {
				const stage = stageRef.current;
				const controls = controlsRef.current;
				if (!stage || !controls) return;
				const camera = stage.directorCamera;
				const target = controls.target.clone();
				// 保持当前观察距离，切轴只换方向，画面不会突然推近或拉远。
				const distance = camera.position.distanceTo(target) || defaultOrbitDistance;
				const direction = new THREE.Vector3(
					axis === "x" ? sign : 0,
					axis === "y" ? sign : 0,
					axis === "z" ? sign : 0,
				);
				camera.position.copy(target.clone().addScaledVector(direction, distance));
				// 正上/正下视角时 up 不能与视线平行，否则 lookAt 退化成一团。
				camera.up.set(0, axis === "y" ? 0 : 1, axis === "y" ? (sign > 0 ? -1 : 1) : 0);
				camera.lookAt(target);
				controls.target.copy(target);
				controls.update();
				reportOrientation();
				renderFrame();
			},
			orbitBy: (deltaXDeg, deltaYDeg) => {
				const stage = stageRef.current;
				const controls = controlsRef.current;
				if (!stage || !controls) return;
				const camera = stage.directorCamera;
				// 用球坐标绕注视点转，和 OrbitControls 拖拽的手感一致：横向改方位角、纵向改俯仰角。
				const offset = camera.position.clone().sub(controls.target);
				const radius = offset.length() || defaultOrbitDistance;
				const spherical = new THREE.Spherical().setFromVector3(offset);
				spherical.theta -= (deltaXDeg * Math.PI) / 180;
				spherical.phi = THREE.MathUtils.clamp(
					spherical.phi - (deltaYDeg * Math.PI) / 180,
					0.05,
					Math.PI * 0.495,
				);
				camera.position.copy(
					controls.target.clone().add(offset.setFromSpherical(spherical).setLength(radius)),
				);
				camera.up.set(0, 1, 0);
				camera.lookAt(controls.target);
				controls.update();
				reportOrientation();
				renderFrame();
			},
			recordVideo: async (options) => {
				const renderer = rendererRef.current;
				const stage = stageRef.current;
				if (!renderer || !stage) throw new Error("导演台还没准备好");

				/*
				 * 用一个离屏画布专门录制，不借可见画布。
				 *
				 * 两个原因，都是必需的：
				 * 1. 可见渲染器为了性能关掉了 `preserveDrawingBuffer`。WebGL 在合成后会清空绘制缓冲，
				 *    而 `captureStream(0)` 的 `requestFrame()` 抓的是抓取时刻的缓冲内容 ——
				 *    抓晚了就是空帧，录出来的视频会一闪一闪。离屏画布自己保留缓冲，帧帧都有内容。
				 * 2. 原来是把可见画布临时改成 1280×720 再录，导出过程中用户看到的是被拉伸重画的画面，
				 *    这就是「导出时一直在闪」的观感。离屏录制不碰可见画布，尺寸和内容全程不变。
				 */
				const exportCanvas = document.createElement("canvas");
				exportCanvas.width = directorVideoExport.width;
				exportCanvas.height = directorVideoExport.height;
				const exportRenderer = new THREE.WebGLRenderer({
					canvas: exportCanvas,
					antialias: true,
					// 录制必须保留缓冲，帧才能被抓到；只在导出期间存在，不影响平时的渲染开销。
					preserveDrawingBuffer: true,
					powerPreference: "high-performance",
				});
				exportRenderer.setPixelRatio(1);
				exportRenderer.setSize(directorVideoExport.width, directorVideoExport.height, false);
				exportRenderer.toneMapping = renderer.toneMapping;
				exportRenderer.outputColorSpace = renderer.outputColorSpace;
				// 机位相机按导出比例单独取一份，改它不影响视口里那台。
				const camera = stage.camera.clone();
				camera.aspect = directorVideoExport.width / directorVideoExport.height;
				camera.updateProjectionMatrix();
				if (controlsRef.current) controlsRef.current.enabled = false;
				try {
					return await recordStageVideo({
						canvas: exportCanvas,
						durationSeconds: options.durationSeconds,
						signal: options.signal,
						onProgress: options.onProgress,
						sample: (time) => {
							const current = projectRef.current;
							stage.sync(current);
							stage.applyAnimation(sampleProject(current, time));
							// 采样会改 `stage.camera`（机位位置/朝向/FOV 轨道），而录制用的是
							// 按导出比例克隆出来的那台相机 —— 不把状态抄过去，画面就会一直是首帧机位。
							camera.position.copy(stage.camera.position);
							camera.quaternion.copy(stage.camera.quaternion);
							camera.fov = stage.camera.fov;
							camera.aspect = directorVideoExport.width / directorVideoExport.height;
							camera.updateProjectionMatrix();
							// 录制帧同样排除编辑辅助物，和截图保持一致。
							stage.prepareRender(camera, false);
							exportRenderer.render(stage.scene, camera);
						},
					});
				} finally {
					// 释放离屏上下文（浏览器有并发上下文上限），再让主画布回到数据里的当前值。
					exportRenderer.dispose();
					if (controlsRef.current) controlsRef.current.enabled = viewRef.current === "director";
					// 录完回到数据里的当前值，别把最后一帧留在屏幕上。
					stage.sync(projectRef.current);
					renderFrame();
				}
			},
		}),
		[renderFrame, renderScene],
	);

	// 渲染器与场景只创建一次；尺寸变化靠 ResizeObserver 跟随。
	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		/*
		 * 显卡被禁用（远程桌面、虚拟机、老驱动）或 WebGL 被策略关掉时，
		 * 构造这一步就会抛错。不接住整个导演台就白屏，用户完全不知道发生了什么。
		 */
		let renderer: THREE.WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({
				antialias: true,
				// 截图与录制都是「渲染完立刻取」，同一帧内完成，所以不需要常驻绘制缓冲。
				// 打开它会让浏览器无法丢弃后台缓冲，整屏 100vw×100dvh 时开销非常明显。
				preserveDrawingBuffer: false,
				// 双显卡笔记本默认可能落到核显上，整屏 3D 会明显掉帧；这句让浏览器优先用独显。
				powerPreference: "high-performance",
			});
		} catch {
			setGraphicsError(
				"当前设备不支持 WebGL，无法显示三维场景。请开启系统硬件加速后重新打开导演台。",
			);
			return;
		}
		renderer.setPixelRatio(renderPixelRatio(container.clientWidth, container.clientHeight));
		// 阴影贴图不再自动重算：主光固定，转视角不影响阴影，只有数据变化才需要（见 `shadowDirtyRef`）。
		renderer.shadowMap.autoUpdate = false;
		container.appendChild(renderer.domElement);
		renderer.domElement.style.display = "block";
		renderer.domElement.style.width = "100%";
		renderer.domElement.style.height = "100%";
		rendererRef.current = renderer;

		const stage = createDirectorStage(renderFrame);
		stageRef.current = stage;

		const controls = new OrbitControls(stage.directorCamera, renderer.domElement);
		controls.target.set(0, 1.05, 0);
		controls.enableDamping = true;
		controls.dampingFactor = 0.08;
		controls.minDistance = 0.5;
		controls.maxDistance = 60;
		controls.maxPolarAngle = Math.PI * 0.495;
		controls.mouseButtons = {
			LEFT: THREE.MOUSE.ROTATE,
			MIDDLE: THREE.MOUSE.DOLLY,
			RIGHT: THREE.MOUSE.PAN,
		};
		controls.update();
		controlsRef.current = controls;
		// 用户自己拖视口时也要更新坐标球，否则球体和画面会各转各的。
		controls.addEventListener("change", reportOrientation);
		reportOrientation();

		// 视口原生坐标控件：拖拽时关掉轨道相机，松手把结果写回数据。
		const gizmo = createTransformGizmo({
			camera: stage.directorCamera,
			domElement: renderer.domElement,
			onCommit: (root) => {
				const id = selectedIdRef.current;
				if (!id) return;
				onTransformCommitRef.current?.(id, gizmoTransformOf(root));
			},
			onDraggingChange: (dragging) => {
				draggingRef.current = dragging;
				controls.enabled = !dragging;
			},
			// 拖动坐标控件时对象在动，阴影必须逐帧重算。
			onChange: () => {
				markShadowDirty();
				renderFrame();
			},
		});
		stage.scene.add(gizmo.helper);
		gizmoRef.current = gizmo;

		const resize = () => {
			const width = container.clientWidth;
			const height = container.clientHeight;
			if (width === 0 || height === 0) return;
			// 像素比跟尺寸一起算：窗口拉满时自动降采样，缩小回来再恢复清晰度。
			renderer.setPixelRatio(renderPixelRatio(width, height));
			renderer.setSize(width, height, false);
			const aspect = width / height;
			stage.directorCamera.aspect = aspect;
			stage.directorCamera.updateProjectionMatrix();
			stage.camera.aspect = aspect;
			stage.camera.updateProjectionMatrix();
			renderFrame();
		};
		const observer = new ResizeObserver(resize);
		observer.observe(container);
		resize();

		/**
		 * 按需重绘：只有「真的变了」才出一帧，而且**静止时彻底停掉 rAF**。
		 *
		 * 之前是每帧无条件 `renderFrame()`（空转 60fps），后来改成每帧醒来判标志位——
		 * 画是省了，但浏览器仍在满帧唤醒，叠加整屏画布的抗锯齿/软阴影，笔记本上既掉电又发烫。
		 * 现在只有三种情况会排程：外部要求刷新（`invalidate`）、轨道相机真的动了（含阻尼）、
		 * 标签页重新可见。其余时间 `frame` 不挂着，一帧都不跑。
		 *
		 * 注意：外部一律用 `renderFrame()` 直接出图（同步、选中、尺寸变化），本循环只兜住
		 * 「相机自己还在动」这种没有外部事件可依赖的情况。
		 */
		let needsRender = true;
		let frame = 0;

		const schedule = () => {
			if (frame === 0) frame = requestAnimationFrame(loop);
		};

		const invalidate = () => {
			needsRender = true;
			schedule();
		};

		const loop = () => {
			frame = 0;
			if (document.hidden) return;
			// 阻尼需要逐帧推进；`update()` 在没有变化时返回 false，据此判断是否还要继续。
			const controls = controlsRef.current;
			const moved = controls?.enabled ? controls.update() : false;
			if (!needsRender && !moved) return;
			needsRender = false;
			renderFrame();
			// 阻尼还没收敛（`moved` 为真）就继续排下一帧，否则就此停下。
			if (moved) schedule();
		};

		const onControlsChange = () => invalidate();
		controls.addEventListener("change", onControlsChange);

		const onVisibilityChange = () => {
			if (!document.hidden) invalidate();
		};
		document.addEventListener("visibilitychange", onVisibilityChange);

		schedule();

		const raycaster = new THREE.Raycaster();
		const pointer = new THREE.Vector2();

		const onPointerDown = (event: PointerEvent) => {
			pointerStart.current = { x: event.clientX, y: event.clientY };
		};

		const onPointerUp = (event: PointerEvent) => {
			const start = pointerStart.current;
			pointerStart.current = null;
			if (!start) return;
			const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
			if (moved > clickTolerance) return;

			const rect = renderer.domElement.getBoundingClientRect();
			pointer.set(
				((event.clientX - rect.left) / rect.width) * 2 - 1,
				-((event.clientY - rect.top) / rect.height) * 2 + 1,
			);
			const cameraObject = viewRef.current === "camera" ? stage.camera : stage.directorCamera;
			raycaster.setFromCamera(pointer, cameraObject);
			const targets = [...stage.objects.values()]
				.map((item) => item.root)
				.filter((root) => root.visible);
			const hit = raycaster.intersectObjects(targets, true)[0];
			onSelectRef.current(objectIdFromHit(hit));
		};

		renderer.domElement.addEventListener("pointerdown", onPointerDown);
		renderer.domElement.addEventListener("pointerup", onPointerUp);

		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			controls.removeEventListener("change", onControlsChange);
			renderer.domElement.removeEventListener("pointerdown", onPointerDown);
			renderer.domElement.removeEventListener("pointerup", onPointerUp);
			gizmo.dispose();
			controls.dispose();
			stage.dispose();
			renderer.dispose();
			if (renderer.domElement.parentNode === container) {
				container.removeChild(renderer.domElement);
			}
			gizmoRef.current = null;
			controlsRef.current = null;
			stageRef.current = null;
			rendererRef.current = null;
		};
	}, [renderFrame]);

	// 数据变就同步场景；同步是增量的，不会重建网格。
	// 播放时 `animationTime` 每帧都在变，所以这里**只依赖 project**：把全量 sync 绑在播放头上
	// 会变成每秒 60 次遍历对象、换材质、刷名字牌，是播放卡顿的主要来源之一。
	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		stage.sync(project);
		markShadowDirty();
		renderFrame();
	}, [project, renderFrame, markShadowDirty]);

	/**
	 * 播放头变了只做「采样覆盖」，不动场景结构。
	 *
	 * 顺序要紧：上面那个 effect 先把数据同步成底稿，这里再用采样值覆盖显示，
	 * 所以本 effect 必须排在其后（同组件内 effects 按声明顺序执行）。
	 */
	useEffect(() => {
		const stage = stageRef.current;
		if (!stage || animationTime === null) return;
		stage.applyAnimation(sampleProject(project, animationTime));
		// 关键帧会移动对象，阴影必须跟着重算。
		markShadowDirty();
		renderFrame();
	}, [project, animationTime, renderFrame, markShadowDirty]);

	useEffect(() => {
		gizmoRef.current?.controls.setMode(transformMode);
		renderFrame();
	}, [transformMode, renderFrame]);

	// 选中谁就把坐标控件挂到谁身上；拖拽过程中不重挂，否则手柄会跳回原点。
	useEffect(() => {
		const stage = stageRef.current;
		const gizmo = gizmoRef.current;
		if (!stage || !gizmo || draggingRef.current) return;
		gizmo.attach(selectedId ? (stage.objects.get(selectedId)?.root ?? null) : null);
		renderFrame();
	}, [selectedId, project, renderFrame]);

	/**
	 * 模型道具按素材加载真实网格。
	 *
	 * 每个对象只尝试一次：读 IndexedDB 是异步的，放进渲染循环会反复触发。
	 * 失败时把它从"已尝试"里删掉，用户重新导入后还能再试一次。
	 */
	useEffect(() => {
		const stage = stageRef.current;
		const load = loadAssetRef.current;
		if (!stage || !load) return;
		let cancelled = false;

		for (const object of project.objects) {
			if (object.kind !== "prop" || !object.assetRefId) continue;
			if (attemptedModels.current.has(object.id)) continue;
			const asset = project.assets.find((item) => item.id === object.assetRefId);
			const kind = asset ? modelFileKind(asset.fileName) : null;
			if (!asset || !kind) {
				onModelErrorRef.current?.(object.assetRefId);
				continue;
			}
			attemptedModels.current.add(object.id);
			void (async () => {
				try {
					const buffer = await load(asset.id);
					if (cancelled) return;
					if (!buffer) {
						attemptedModels.current.delete(object.id);
						onModelErrorRef.current?.(asset.id);
						return;
					}
					const model = await loadModelFromBufferAsync(kind, buffer);
					if (cancelled) {
						disposeObject3D(model);
						return;
					}
					stageRef.current?.attachPropModel(object.id, model);
					renderFrame();
				} catch (error) {
					attemptedModels.current.delete(object.id);
					console.error("导演台模型加载失败", error);
					onModelErrorRef.current?.(asset.id);
				}
			})();
		}

		return () => {
			cancelled = true;
		};
	}, [project, renderFrame]);

	/**
	 * 选中对象的运动轨迹。
	 *
	 * 只有存在位置轨道时才画：没有动画的对象画一条静止的点没有意义。
	 * 采样步长取 1/15 秒，够平滑又不至于把线段铺得太密。
	 */
	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		if (!selectedId) {
			stage.setTrajectory(null, []);
			renderFrame();
			return;
		}
		const track = timelineTrackOf(project, {
			targetType: "object",
			targetId: selectedId,
			property: "position",
		});
		const points: Vec3[] = [];
		if (track) {
			const step = 1 / 15;
			for (let time = 0; time <= project.timeline.durationSeconds; time += step) {
				const value = sampleTrack(track, time);
				if (Array.isArray(value) && value.length === 3) points.push([...value] as Vec3);
			}
		}
		stage.setTrajectory(selectedId, points);
		renderFrame();
	}, [project, selectedId, renderFrame]);
	/**
	 * 全景图贴图。
	 *
	 * 只跟着 URL 变：换图、清空都重新加载一次。加载失败就把球体隐藏，
	 * 留一个明确的状态给上层提示，而不是黑屏。
	 */
	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		const url = panoramaUrl;
		if (!url) {
			stage.setPanoramaTexture(null);
			renderFrame();
			return;
		}
		let disposed = false;
		const loader = new THREE.TextureLoader();
		loader.setCrossOrigin("anonymous");
		loader.load(
			url,
			(texture) => {
				if (disposed) {
					texture.dispose();
					return;
				}
				texture.colorSpace = THREE.SRGBColorSpace;
				stage.setPanoramaTexture(texture);
				renderFrame();
			},
			undefined,
			() => {
				if (disposed) return;
				stage.setPanoramaTexture(null);
				onPanoramaError?.();
				renderFrame();
			},
		);
		return () => {
			disposed = true;
		};
	}, [panoramaUrl, onPanoramaError, renderFrame]);
	// 切视图只换渲染用的相机，轨道交互在机位视图下关掉，避免误改取景。
	useEffect(() => {
		const controls = controlsRef.current;
		if (controls) controls.enabled = view === "director";
		renderFrame();
	}, [view, renderFrame]);

	// 选中框跟着主题强调色走：主题一切换，描边颜色就变，不需要额外配置。
	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		selectionRef.current?.removeFromParent();
		selectionRef.current?.geometry.dispose();
		selectionRef.current?.material.dispose();
		selectionRef.current = null;

		const target = selectedId ? stage.objects.get(selectedId) : undefined;
		if (target) {
			const helper = new THREE.BoxHelper(target.root, themeAccentColor());
			helper.material.depthTest = false;
			helper.renderOrder = 1;
			stage.world.add(helper);
			selectionRef.current = helper;
		}
		renderFrame();
		return () => {
			selectionRef.current?.removeFromParent();
			selectionRef.current?.geometry.dispose();
			selectionRef.current?.material.dispose();
			selectionRef.current = null;
		};
	}, [selectedId, project, renderFrame]);

	return (
		<div ref={containerRef} className={className}>
			{graphicsError ? (
				<div className="ds-graphics-error" role="status" aria-label="图形不可用">
					{graphicsError}
				</div>
			) : null}
		</div>
	);
};

/**
 * 导演台场景构建与同步 —— 把 `DirectorProject` 变成一棵 three 场景树。
 *
 * 设计原则：
 * - **同步而非重建**：`sync(project)` 按 id 对齐已有对象，只做必要更新；
 *   移动/旋转/换色/摆姿势都不会重建网格，避免拖拽时掉帧。
 * - **重建有明确条件**：只有换素体（比例变了）或换几何体种类才重建网格。
 * - **不持有业务状态**：这里不认识 React，也不写回数据；状态归属调用方。
 * - **一切可释放**：删除对象、关闭导演台都走 `dispose()`，不留 GPU 资源。
 *
 * 单位与朝向沿用上游：米、Y 轴向上、角色面朝 +Z。
 */

import * as THREE from "three";

import type {
	DirectorCamera,
	DirectorCharacterObject,
	DirectorObject,
	DirectorProject,
	DirectorPropObject,
} from "../model/document";
import { defaultGeometryColor } from "../model/document";
import { createMannequin, type CharacterRenderer } from "../rig/mannequin";
import { createUeMannequin, preloadUeMannequin } from "./ue-mannequin";
import { labelAnchorGap } from "../spec/rig-bones";
import { gridSnapStep, sceneDefaults, sceneLimits, defaultCamera } from "../spec/scene";
import { clampToRange } from "../spec/types";
import type { Vec3 } from "../spec/types";
import type { DirectorKeyframeValue, DirectorTrackProperty } from "../model/document";
import { bodyTypeOf } from "../spec/body-types";
import type { PoseControls } from "../spec/poses";

/** 标签底色与文字色（不跟主题走：它贴在 3D 场景里，属于用户画面）。 */
const labelBackground = "#111827cc";
const labelForeground = "#f8fafc";

/**
 * 画一块名字牌。
 *
 * 用 CanvasTexture 而不是 DOM 覆盖层：标签要跟着对象旋转/遮挡关系走，
 * DOM 层做不到，而且截图与录制时会漏掉。
 */
const createLabelSprite = (name: string): THREE.Sprite => {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	const text = name.trim() === "" ? "未命名" : name.trim();
	const fontSize = 32;
	const padding = 16;

	let width = 128;
	let height = fontSize + padding * 2;
	if (context) {
		context.font = `600 ${fontSize}px system-ui, sans-serif`;
		width = Math.max(64, Math.ceil(context.measureText(text).width) + padding * 2);
	}
	canvas.width = width;
	canvas.height = height;

	const painter = canvas.getContext("2d");
	if (painter) {
		painter.font = `600 ${fontSize}px system-ui, sans-serif`;
		painter.textAlign = "center";
		painter.textBaseline = "middle";
		painter.fillStyle = labelBackground;
		painter.beginPath();
		painter.roundRect(0, 0, width, height, height / 2);
		painter.fill();
		painter.fillStyle = labelForeground;
		painter.fillText(text, width / 2, height / 2);
	}

	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	const sprite = new THREE.Sprite(
		new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }),
	);
	// 统一高度约 0.2 米，宽度按文字比例走，避免长名字被拉成一条。
	const pixelHeight = 0.2;
	sprite.scale.set((width / height) * pixelHeight, pixelHeight, 1);
	sprite.renderOrder = 2;
	return sprite;
};

/** 重画标签贴图（改名时用）。 */
const redrawLabelSprite = (sprite: THREE.Sprite, name: string) => {
	const material = sprite.material as THREE.SpriteMaterial;
	material.map?.dispose();
	material.dispose();
	const fresh = createLabelSprite(name);
	sprite.material = fresh.material;
	sprite.scale.copy(fresh.scale);
};

/** 名字牌的兜底高度（米）：没有角色身高的对象用它。 */
const defaultLabelHeight = 2.05;

/**
 * 名字牌跟着对象走；开关在场景设置里。
 *
 * 高度优先按角色实际头高算（二头身 1.18 米、儿童 1.46 米），否则名字牌会飘在
 * 半空里，看起来像没对上。每次同步都重算，换素体后能立刻贴回头顶。
 */
const syncLabel = (view: StageObjectView, name: string, visible: boolean) => {
	const height = view.mannequin?.heightOf?.();
	const labelY = height === undefined ? defaultLabelHeight : height + labelAnchorGap;
	if (!view.label) {
		const sprite = createLabelSprite(name);
		sprite.position.y = labelY;
		view.root.add(sprite);
		view.label = sprite;
		view.labelName = name;
	} else {
		view.label.position.y = labelY;
		if (view.labelName !== name) {
			redrawLabelSprite(view.label, name);
			view.labelName = name;
		}
	}
	view.label.visible = visible;
};
/** 释放标签贴图；不释放会随每次改名泄漏一张 canvas 纹理。 */
const disposeLabel = (view: StageObjectView) => {
	if (!view.label) return;
	const material = view.label.material as THREE.SpriteMaterial;
	material.map?.dispose();
	material.dispose();
	view.label.removeFromParent();
	view.label = undefined;
	view.labelName = undefined;
};

const DEG = Math.PI / 180;

/** 地面与网格的半边长（米）。 */
export const stageHalfSize = 20;

/** 一个场景对象在 three 里的表现。 */
interface StageObjectView {
	root: THREE.Group;
	/** 角色专用：可能是 UE 人偶网格，也可能是胶囊后备。 */
	mannequin?: CharacterRenderer;
	/** 角色当前素体，用于判断是否需要重建。 */
	bodyType?: string;
	/** 异步网格到达时读取最近一次同步的角色状态。 */
	characterState?: DirectorCharacterObject;
	/** 道具当前几何体种类，用于判断是否需要重建。 */
	geometryType?: string;
	/** 道具当前颜色，用于判断是否需要换材质。 */
	color?: string;
	/** 机位替身的朝向标识，便于在视口里认出镜头方向。 */
	cameraProxy?: THREE.Object3D;
	/** 机位替身的醒目外扩取景线；仅编辑视口显示，出图时统一隐藏。 */
	cameraHelper?: THREE.CameraHelper;
	cameraHelperCamera?: THREE.PerspectiveCamera;
	/** 用户的可见状态，与临时隐藏编辑辅助模型分开。 */
	visible?: boolean;
	/** 名称标签（Sprite）。 */
	label?: THREE.Sprite;
	/** 标签上当前写着的名字，用于判断要不要重画贴图。 */
	labelName?: string;
}

/** 场景句柄：调用方只需要 `sync` 与 `dispose`。 */
/** 回放时的一条采样值：哪个对象的哪条属性、此刻是多少。 */
export interface AnimationSample {
	targetId: string;
	property: DirectorTrackProperty;
	value: DirectorKeyframeValue;
}

export interface DirectorStage {
	/** 场景根。 */
	scene: THREE.Scene;
	/** 场景内容挂载点（承载整体位移/旋转/缩放）。 */
	world: THREE.Group;
	/** 导演视角相机（轨道相机）。 */
	directorCamera: THREE.PerspectiveCamera;
	/** 当前机位相机。 */
	camera: THREE.PerspectiveCamera;
	/** 已构建对象的索引。 */
	objects: Map<string, StageObjectView>;
	/** 地面、网格、全景球，用于同步可见性与材质。 */
	ground: THREE.Mesh;
	grid: THREE.GridHelper;
	panorama: THREE.Mesh;
	/** 按项目数据同步整棵树。 */
	sync: (project: DirectorProject) => void;
	/** 统一准备编辑辅助显示：机位视角、截图与录像隐藏机位模型和轨迹。 */
	prepareRender: (camera: THREE.Camera, showHelpers: boolean) => void;
	/** 换全景贴图；`null` 表示没有全景图。 */
	setPanoramaTexture: (texture: THREE.Texture | null) => void;
	/**
	 * 把装载好的导入模型挂到某个道具上，替换掉线框占位。
	 * 素材装载（FBX/OBJ 解析）由模型层负责，这里只接收现成的对象。
	 */
	attachPropModel: (objectId: string, model: THREE.Object3D) => void;
	/**
	 * 回放：把某一时刻的采样值覆盖到显示上。
	 *
	 * 只改 three 对象，绝不写回 `project`。回放结束再 `sync(project)`，
	 * 显示会自动回到数据里的值 —— 用户拖进度条不该改动他的关键帧。
	 */
	applyAnimation: (samples: readonly AnimationSample[]) => void;
	/**
	 * 显示/清除某个对象的运动轨迹（`null` 清除）。
	 *
	 * 轨迹是辅助线，不参与渲染结果，也不进导出截图。
	 */
	setTrajectory: (objectId: string | null, points: readonly Vec3[]) => void;
	/** 释放全部几何与材质。 */
	dispose: () => void;
}

/**
 * 网格吸附：关闭时返回原值，开启时贴到 `gridSnapStep` 的整数倍。
 *
 * `Math.round(-0.2)` 会得到 `-0`，这里归一成 `0` —— 吸附结果要写回节点数据，
 * 不该把负零带进持久化结构。
 */
export const snapVector = (value: Vec3, enabled: boolean): Vec3 =>
	enabled
		? (value.map((item) => {
				const snapped = Math.round(item / gridSnapStep) * gridSnapStep;
				return snapped === 0 ? 0 : snapped;
			}) as Vec3)
		: value;

/**
 * 对象的注视点：角色取胸口高度，其余取原点上方一点，
 * 让「注视某对象」的机位不会把地平线压在画面正中。
 */
export const objectFocusPoint = (object: DirectorObject): Vec3 => {
	const height =
		object.kind === "character"
			? bodyTypeOf((object as DirectorCharacterObject).bodyType).proportions.hipY + 0.35
			: 0.5;
	const [x, y, z] = object.transform.position;
	return [x, y + height, z];
};

/** 基础几何体的网格；未知种类退回立方体，避免对象凭空消失。 */
const geometryForKind = (kind: string): THREE.BufferGeometry => {
	switch (kind) {
		case "sphere":
			return new THREE.SphereGeometry(0.5, 20, 16);
		case "cylinder":
			return new THREE.CylinderGeometry(0.4, 0.4, 1, 20);
		case "torus":
			return new THREE.TorusGeometry(0.4, 0.15, 14, 28);
		case "cone":
			return new THREE.ConeGeometry(0.5, 1, 20);
		case "pyramid":
			return new THREE.ConeGeometry(0.55, 1, 4);
		default:
			return new THREE.BoxGeometry(1, 1, 1);
	}
};

/** 导入模型尚未装载时的占位标记，`geometryType` 用这个值区分。 */
const pendingModelPlaceholder = "__pending-model__";

/** 导入模型已装载的标记：再同步时不要用占位覆盖真实网格。 */
const importedModelMarker = "__imported-model__";

/**
 * 从射线命中结果回溯出导演台对象 id。
 *
 * 网格在 `root` 之下、`root` 才带 id，所以要从命中网格往上找最近带 id 的祖先。
 */
export const objectIdFromHit = (hit: THREE.Intersection | undefined): string | null => {
	let node: THREE.Object3D | null = hit?.object ?? null;
	while (node) {
		const id: unknown = node.userData.directorObjectId;
		if (typeof id === "string") return id;
		node = node.parent;
	}
	return null;
};

/** 造一个导演台场景。 */
export const createDirectorStage = (onInvalidate?: () => void): DirectorStage => {
	const scene = new THREE.Scene();
	scene.background = new THREE.Color(sceneDefaults.backgroundColor);

	const world = new THREE.Group();
	world.name = "world";
	scene.add(world);

	// 光：环境 + 半球 + 主光（带阴影），保证无贴图也有体积感。
	scene.add(new THREE.AmbientLight(0xffffff, 0.35));
	const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.75);
	scene.add(hemi);
	const sun = new THREE.DirectionalLight(0xffffff, 1.6);
	sun.position.set(6, 12, 8);
	sun.castShadow = true;
	sun.shadow.mapSize.set(1024, 1024);
	sun.shadow.camera.near = 0.5;
	sun.shadow.camera.far = 60;
	scene.add(sun);

	// 地面与网格：地面接收阴影，网格只做参考不参与拾取。
	const ground = new THREE.Mesh(
		new THREE.PlaneGeometry(stageHalfSize * 2, stageHalfSize * 2),
		new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 1, transparent: true }),
	);
	ground.name = "ground";
	ground.rotation.x = -Math.PI / 2;
	ground.receiveShadow = true;
	world.add(ground);

	const grid = new THREE.GridHelper(
		stageHalfSize * 2,
		(stageHalfSize * 2) / gridSnapStep,
		0x6b7280,
		0x3f4653,
	);
	grid.name = "grid";
	world.add(grid);

	// 全景球：内表面贴等距柱状图，默认不可见（没有贴图时）。
	let trajectory: THREE.Line | null = null;
	let gridVisible = sceneDefaults.showGrid;
	let labelsVisible = sceneDefaults.showLabels;
	const panorama = new THREE.Mesh(
		new THREE.SphereGeometry(sceneDefaults.panoramaRadius, 48, 32),
		new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true }),
	);
	panorama.name = "panorama";
	panorama.visible = false;
	world.add(panorama);

	const directorCamera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 500);
	directorCamera.position.set(0, 1.55, 5.4);
	directorCamera.lookAt(0, 1.05, 0);

	const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 500);
	/** 当前机位的注视点：位置关键帧移动相机后，用它重新对准主体。 */
	const cameraLookAt = new THREE.Vector3(0, 1.05, 0);
	let activeCameraId: string | null = null;
	let activeCameraObjectId: string | null = null;

	const objects = new Map<string, StageObjectView>();
	const disposables: { dispose: () => void }[] = [];

	// 角色网格约 700KB：建场景时就开拉，避免第一次添加角色时才等。
	preloadUeMannequin();

	/**
	 * 换掉对象的内容物，但**保留名字牌**。
	 *
	 * 直接 `root.clear()` 会把标签 Sprite 一起摘掉，而 `view.label` 仍然记着它，
	 * `syncLabel` 就再也不会补回来 —— 表现是「换素体/换几何体之后名字牌消失」。
	 */
	const clearContent = (view: StageObjectView) => {
		// 先挑出要摘的子节点再删：`remove` 会改动 `children`，边遍历边删会漏掉元素。
		const stale = view.root.children.filter((child) => child !== view.label);
		for (const child of stale) view.root.remove(child);
	};

	/** 角色：只有换素体才重建。 */
	const syncCharacter = (view: StageObjectView, object: DirectorCharacterObject) => {
		view.characterState = object;
		const needsRebuild = !view.mannequin || view.bodyType !== object.bodyType;
		if (needsRebuild) {
			view.mannequin?.dispose();
			const provisional = createMannequin({
				bodyType: object.bodyType,
				color: object.color,
				controls: object.characterRig.controls,
			});
			// 人偶自带根高度（髋高），这里再包一层只为统一变换结构。
			clearContent(view);
			view.root.add(provisional.root);
			view.mannequin = provisional;
			view.bodyType = object.bodyType;
			// 网格模型是异步加载的：先挂胶囊人偶顶上，加载完成后再原地替换。
			void upgradeCharacter(view, object, provisional);
		} else {
			view.mannequin?.applyPose(object.characterRig.controls);
			view.mannequin?.setColor(object.color);
		}
		view.mannequin?.setVisible(object.visible);
	};

	/**
	 * 模型加载完成后，把临时胶囊人偶换成 UE 人偶网格。
	 *
	 * 加载是异步的，这期间对象可能被删除、素体被改、或者已经替换过一次。所以只在
	 * 「当前挂着的仍然是那个临时胶囊」时才替换；否则把加载好的网格直接释放，不留孤儿。
	 */
	const upgradeCharacter = async (
		view: StageObjectView,
		object: DirectorCharacterObject,
		provisional: CharacterRenderer,
	) => {
		const model = await createUeMannequin({
			bodyType: object.bodyType,
			color: object.color,
			controls: object.characterRig.controls,
		});
		if (!model) return;
		if (objects.get(object.id) !== view || view.mannequin !== provisional) {
			model.dispose();
			return;
		}
		view.root.remove(provisional.root);
		provisional.dispose();
		view.root.add(model.root);
		view.mannequin = model;
		// 换上新网格后补齐当前状态，别让加载期间的用户操作丢在这一帧上。
		const current = view.characterState ?? object;
		model.applyPose(current.characterRig.controls);
		model.setColor(current.color);
		model.setVisible(current.visible);
		syncLabel(view, current.name, view.label?.visible ?? false);
		onInvalidate?.();
	};

	/**
	 * 道具：几何体种类变了才重建，颜色只换材质。
	 *
	 * 导入模型（有 `assetRefId` 但还没有 `geometryType`）在二进制装载完成前用线框占位，
	 * 避免对象"凭空消失"；装载完成后由 `attachPropModel` 换成真实网格。
	 */
	const syncProp = (view: StageObjectView, object: DirectorPropObject) => {
		const isPendingModel = !object.geometryType && Boolean(object.assetRefId);
		const geometryType = object.geometryType ?? "box";
		const color = object.color ?? defaultGeometryColor;
		const key = isPendingModel ? pendingModelPlaceholder : geometryType;
		if (isPendingModel && view.geometryType === importedModelMarker) {
			// 模型已经装载好了：只更新颜色与可见性，不要退回线框占位。
			view.root.visible = object.visible;
			return;
		}
		if (view.geometryType !== key) {
			const geometry = isPendingModel
				? new THREE.BoxGeometry(1, 1, 1)
				: geometryForKind(geometryType);
			const material = isPendingModel
				? new THREE.MeshBasicMaterial({ color, wireframe: true })
				: new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05 });
			const mesh = new THREE.Mesh(geometry, material);
			mesh.name = `prop:${key}`;
			mesh.castShadow = !isPendingModel;
			mesh.receiveShadow = !isPendingModel;
			clearContent(view);
			view.root.add(mesh);
			view.geometryType = key;
			view.color = color;
			disposables.push({
				dispose: () => {
					geometry.dispose();
					material.dispose();
				},
			});
		} else if (view.color !== color) {
			const mesh = view.root.children[0];
			if (mesh instanceof THREE.Mesh) {
				(mesh.material as THREE.MeshStandardMaterial).color.set(color);
			}
			view.color = color;
		}
		view.root.visible = object.visible;
	};

	/** 机位替身视觉参数：让相机在深色场景里醒目，同时避免取景线占满整个视口。 */
	const syncCameraProxy = (view: StageObjectView, data?: DirectorCamera) => {
		if (view.cameraProxy) {
			if (data && view.cameraHelperCamera) {
				view.cameraHelperCamera.fov = clampToRange(
					data.fov,
					sceneLimits.cameraFov,
					defaultCamera.fov,
				);
				view.cameraHelperCamera.aspect = 16 / 9;
				view.cameraHelperCamera.far = 1.8;
				view.cameraHelperCamera.updateProjectionMatrix();
				view.cameraHelper?.update();
			}
			return;
		}
		const body = new THREE.Mesh(
			new THREE.BoxGeometry(0.28, 0.2, 0.4),
			new THREE.MeshStandardMaterial({
				color: 0xf59e0b,
				emissive: 0x5b2b00,
				emissiveIntensity: 0.35,
				roughness: 0.45,
				metalness: 0.1,
			}),
		);
		body.name = "camera-body";
		const lens = new THREE.Mesh(
			new THREE.ConeGeometry(0.12, 0.24, 12),
			new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 }),
		);
		lens.name = "camera-lens";
		lens.rotation.x = Math.PI / 2;
		lens.position.z = -0.3;
		body.castShadow = true;
		const proxy = new THREE.Group();
		proxy.add(body, lens);
		// CameraHelper 自带 near/far 平面和四条射线，正是导演台里用户需要的
		// “相机朝哪里拍、能拍多宽”的空间提示。用亮青色与橙色机身区分角色模型。
		const helperCamera = new THREE.PerspectiveCamera(
			data ? clampToRange(data.fov, sceneLimits.cameraFov, defaultCamera.fov) : defaultCamera.fov,
			16 / 9,
			0.12,
			1.8,
		);
		helperCamera.updateProjectionMatrix();
		const helper = new THREE.CameraHelper(helperCamera);
		const cyan = new THREE.Color(0x38bdf8);
		helper.setColors(cyan, cyan, cyan, cyan, cyan);
		const helperMaterial = helper.material as THREE.LineBasicMaterial;
		helperMaterial.depthTest = false;
		helperMaterial.transparent = true;
		helperMaterial.opacity = 0.78;
		helper.renderOrder = 3;
		proxy.add(helper);
		view.root.add(proxy);
		view.cameraProxy = proxy;
		view.cameraHelper = helper;
		view.cameraHelperCamera = helperCamera;
		disposables.push({
			dispose: () => {
				body.geometry.dispose();
				(body.material as THREE.Material).dispose();
				lens.geometry.dispose();
				(lens.material as THREE.Material).dispose();
				helper.geometry.dispose();
				helperMaterial.dispose();
			},
		});
	};

	const createView = (object: DirectorObject): StageObjectView => {
		const root = new THREE.Group();
		root.name = `object:${object.id}`;
		// 点选靠这条标识回溯：射线打到网格后往上找最近的带 id 的节点。
		root.userData.directorObjectId = object.id;
		world.add(root);
		const view: StageObjectView = { root };
		if (object.kind === "character") syncCharacter(view, object);
		else if (object.kind === "camera") syncCameraProxy(view);
		else syncProp(view, object);
		return view;
	};

	const applyTransform = (root: THREE.Object3D, object: DirectorObject) => {
		const { position, rotation, scale } = object.transform;
		root.position.set(...position);
		root.rotation.set(rotation[0] * DEG, rotation[1] * DEG, rotation[2] * DEG, "XYZ");
		root.scale.set(...scale);
	};

	/**
	 * 机位：把 `DirectorCamera` 数据写到 three 相机上。
	 *
	 * 只用于渲染，不回写数据 —— FOV 越界时按限位渲染，用户存的数值保持不变。
	 */
	const applyCamera = (
		view: THREE.PerspectiveCamera,
		data: DirectorCamera,
		project: DirectorProject,
	) => {
		activeCameraId = data.id;
		view.fov = clampToRange(data.fov, sceneLimits.cameraFov, defaultCamera.fov);
		view.updateProjectionMatrix();
		view.position.set(...data.transform.position);
		const targetObject =
			data.targetMode === "object" && data.targetObjectId
				? project.objects.find((object) => object.id === data.targetObjectId)
				: undefined;
		if (targetObject) {
			const focus = objectFocusPoint(targetObject);
			cameraLookAt.set(...focus);
			view.lookAt(cameraLookAt);
			return;
		}
		if (data.targetMode === "manual") {
			const target = new THREE.Vector3(...data.target);
			if (target.distanceToSquared(view.position) > 1e-8) {
				cameraLookAt.copy(target);
				view.lookAt(target);
				return;
			}
		}
		view.rotation.set(
			data.transform.rotation[0] * DEG,
			data.transform.rotation[1] * DEG,
			data.transform.rotation[2] * DEG,
			"XYZ",
		);
	};

	const sync: DirectorStage["sync"] = (project) => {
		const { scene: settings } = project;
		(scene.background as THREE.Color).set(settings.backgroundColor);
		world.position.set(...settings.position);
		world.rotation.set(
			settings.rotation[0] * DEG,
			settings.rotation[1] * DEG,
			settings.rotation[2] * DEG,
			"XYZ",
		);
		world.scale.setScalar(settings.scale);

		ground.visible = settings.showGround;
		ground.position.y = settings.groundHeight;
		(ground.material as THREE.MeshStandardMaterial).opacity = settings.groundOpacity;
		(ground.material as THREE.MeshStandardMaterial).transparent = settings.groundOpacity < 1;

		gridVisible = settings.showGrid;
		labelsVisible = settings.showLabels;
		grid.visible = gridVisible;
		grid.position.y = settings.groundHeight + 0.001;

		panorama.scale.setScalar(settings.panoramaRadius / sceneDefaults.panoramaRadius);
		panorama.rotation.y = settings.panoramaYaw * DEG;

		const seen = new Set<string>();
		for (const object of project.objects) {
			seen.add(object.id);
			let view = objects.get(object.id);
			if (!view) {
				view = createView(object);
				objects.set(object.id, view);
			} else if (object.kind === "character") {
				syncCharacter(view, object);
			} else if (object.kind === "prop") {
				syncProp(view, object);
			} else {
				syncCameraProxy(
					view,
					project.cameras.find((camera) => camera.id === object.linkedCameraId),
				);
				view.root.visible = object.visible;
			}
			applyTransform(view.root, object);
			view.visible = object.visible;
			view.root.visible = object.visible;
			syncLabel(view, object.name, labelsVisible);
		}

		for (const [id, view] of objects) {
			if (seen.has(id)) continue;
			disposeLabel(view);
			if (view.mannequin) view.mannequin.dispose();
			world.remove(view.root);
			objects.delete(id);
		}

		const activeCamera = project.cameras.find((item) => item.id === project.activeCameraId);
		activeCameraObjectId =
			project.objects.find(
				(object) => object.kind === "camera" && object.linkedCameraId === project.activeCameraId,
			)?.id ?? null;
		if (activeCamera) applyCamera(camera, activeCamera, project);
	};

	const applyAnimation: DirectorStage["applyAnimation"] = (samples) => {
		let cameraRotation: Vec3 | null = null;
		for (const sample of samples) {
			if (sample.targetId === activeCameraId || sample.targetId === activeCameraObjectId) {
				if (sample.property === "fov" && typeof sample.value === "number") {
					camera.fov = clampToRange(sample.value, sceneLimits.cameraFov, camera.fov);
					camera.updateProjectionMatrix();
				}
				if (
					sample.property === "position" &&
					Array.isArray(sample.value) &&
					sample.value.length === 3
				) {
					camera.position.set(...(sample.value as Vec3));
					camera.lookAt(cameraLookAt);
				}
				if (
					sample.property === "rotation" &&
					Array.isArray(sample.value) &&
					sample.value.length === 3
				) {
					cameraRotation = sample.value as Vec3;
				}
				continue;
			}
			const view = objects.get(sample.targetId);
			if (!view) continue;
			if (Array.isArray(sample.value) && sample.value.length === 3) {
				const [x, y, z] = sample.value as Vec3;
				if (sample.property === "position") view.root.position.set(x, y, z);
				if (sample.property === "rotation")
					view.root.rotation.set(x * DEG, y * DEG, z * DEG, "XYZ");
				if (sample.property === "scale") view.root.scale.set(x, y, z);
				continue;
			}
			if (sample.property === "pose" && view.mannequin && typeof sample.value === "object") {
				view.mannequin.applyPose(sample.value as PoseControls);
			}
		}
		if (cameraRotation) {
			const [x, y, z] = cameraRotation;
			camera.rotation.set(x * DEG, y * DEG, z * DEG, "XYZ");
		}
	};

	/**
	 * 轨迹线：把采样出来的位置连成一条线。
	 * 少于两个点没意义，直接清掉。
	 */
	const setTrajectory: DirectorStage["setTrajectory"] = (objectId, points) => {
		if (trajectory) {
			trajectory.removeFromParent();
			trajectory.geometry.dispose();
			(trajectory.material as THREE.Material).dispose();
			trajectory = null;
		}
		if (!objectId || points.length < 2) return;
		const geometry = new THREE.BufferGeometry().setFromPoints(
			points.map((point) => new THREE.Vector3(point[0], point[1], point[2])),
		);
		trajectory = new THREE.Line(
			geometry,
			new THREE.LineBasicMaterial({ color: 0x9aa4b2, transparent: true, opacity: 0.85 }),
		);
		trajectory.userData.directorTrajectory = true;
		world.add(trajectory);
	};
	const setPanoramaTexture: DirectorStage["setPanoramaTexture"] = (texture) => {
		const material = panorama.material as THREE.MeshBasicMaterial;
		material.map = texture;
		material.needsUpdate = true;
		panorama.visible = texture !== null;
	};

	/**
	 * 挂上装载好的导入模型，替换线框占位。
	 *
	 * 只替换 `root` 的子节点，不动变换 —— 变换始终由 `sync` 从数据里写入，
	 * 这样「模型晚到」不会让对象跳位置，也不会把用户刚拖好的位置冲掉。
	 */
	const attachPropModel: DirectorStage["attachPropModel"] = (objectId, model) => {
		const view = objects.get(objectId);
		if (!view) return;
		clearContent(view);
		model.traverse((child) => {
			if (child instanceof THREE.Mesh) {
				child.castShadow = true;
				child.receiveShadow = true;
			}
		});
		view.root.add(model);
		view.geometryType = importedModelMarker;
		if (typeof model.userData.disposeModel === "function") {
			disposables.push({ dispose: model.userData.disposeModel as () => void });
		}
	};

	const helperBounds = new THREE.Box3();
	const viewPosition = new THREE.Vector3();
	const prepareRender = (camera: THREE.Camera, showHelpers: boolean) => {
		grid.visible = gridVisible && showHelpers;
		if (trajectory) trajectory.visible = showHelpers;
		camera.getWorldPosition(viewPosition);
		for (const view of objects.values()) {
			// 名字牌是编辑辅助，录制/截图时不能进画面；视口恢复时再按设置显示。
			if (view.label) view.label.visible = showHelpers && labelsVisible;
			if (!view.cameraProxy) continue;
			view.root.updateWorldMatrix(true, true);
			helperBounds.setFromObject(view.cameraProxy);
			view.root.visible =
				view.visible !== false && showHelpers && !helperBounds.containsPoint(viewPosition);
		}
	};

	const dispose = () => {
		for (const view of objects.values()) {
			view.mannequin?.dispose();
		}
		objects.clear();
		for (const item of disposables) item.dispose();
		disposables.length = 0;
		ground.geometry.dispose();
		(ground.material as THREE.Material).dispose();
		grid.geometry.dispose();
		(grid.material as THREE.Material).dispose();
		panorama.geometry.dispose();
		(panorama.material as THREE.Material).dispose();
		scene.clear();
	};

	return {
		scene,
		world,
		directorCamera,
		camera,
		objects,
		ground,
		grid,
		panorama,
		sync,
		prepareRender,
		setPanoramaTexture,
		attachPropModel,
		applyAnimation,
		setTrajectory,
		dispose,
	};
};

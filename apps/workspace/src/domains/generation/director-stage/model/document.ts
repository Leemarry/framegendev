/**
 * 导演台数据模型 —— 新建、读取、校验的唯一入口。
 *
 * 落库位置：`node.data.config.params.directorStage`。
 * **只增不改**：这里只识别已知字段，未知字段原样保留（解析时先展开原始对象），
 * 因此旧版本写下的字段不会因为这里的改动被抹掉。
 *
 * 旧的 `node.data.config.params.director`（`DirectorDocument version:1`）与本模型
 * 互不相干，本模块既不读也不写它。
 */

import { defaultBodyTypeId, defaultCharacterColor, nextCharacterColor } from "../spec/body-types";
import type { BodyTypeId } from "../spec/body-types";
import { defaultCamera, directorTimeline, geometryKinds, sceneDefaults } from "../spec/scene";
import type { GeometryKind, SceneSettings } from "../spec/scene";
import type { Vec3 } from "../spec/types";
import type { DirectorCrowd } from "./crowd";
import { normalizeCrowdSize } from "./crowd";

/** 场景对象的种类。 */
export type DirectorObjectKind = "character" | "prop" | "camera";

/** 对象变换：位置（米）、欧拉角（度）、缩放。 */
export interface DirectorTransform {
	position: Vec3;
	rotation: Vec3;
	scale: Vec3;
}

/** 角色骨架与姿势状态。`controls` 与 `spec/poses.ts` 的通道键一一对应。 */
export interface DirectorCharacterRig {
	rigType: "ue4-mannequin";
	/** 最近一次应用的整身姿势 id；逐关节改过之后仍保留，用于高亮预设。 */
	posePresetId: string;
	controls: Record<string, number>;
}

interface DirectorObjectBase {
	id: string;
	name: string;
	kind: DirectorObjectKind;
	visible: boolean;
	locked: boolean;
	transform: DirectorTransform;
	/** 所属群众阵列 id；有值表示它是阵列中的一个成员，整体移动。 */
	crowdId?: string;
	/** 群众阵列的显示名，如「群众（3x3）」。 */
	crowdLabel?: string;
	/** 引用的素材 id（本地导入的模型、全景图）。 */
	assetRefId?: string;
	/** 机位物体绑定的机位 id；机位是数据，物体是它的可视化替身。 */
	linkedCameraId?: string;
}

/** 角色对象：素体 + 配色 + 姿势。 */
export interface DirectorCharacterObject extends DirectorObjectBase {
	kind: "character";
	bodyType: BodyTypeId;
	color: string;
	characterRig: DirectorCharacterRig;
}

/**
 * 道具对象：两种来源。
 * - 基础几何体：带 `geometryType` 与 `color`，几何体由代码生成；
 * - 导入的模型：带 `assetRefId` 指向素材，二进制在 IndexedDB。
 */
export interface DirectorPropObject extends DirectorObjectBase {
	kind: "prop";
	/** 基础几何体种类；导入模型的物体会留空。 */
	geometryType?: string;
	/** 基础几何体的颜色。 */
	color?: string;
}

/** 机位物体：机位在场景里的可见替身，本身不决定取景。 */
export interface DirectorCameraObject extends DirectorObjectBase {
	kind: "camera";
}

export type DirectorObject = DirectorCharacterObject | DirectorPropObject | DirectorCameraObject;

/** 机位朝向：手动旋转，或始终注视某个对象。 */
export type CameraTargetMode = "manual" | "object";

/** 机位：取景的唯一事实源。 */
export interface DirectorCamera {
	id: string;
	name: string;
	/** 垂直视野角度，10…120。 */
	fov: number;
	targetMode: CameraTargetMode;
	/** 注视点；`targetMode === "object"` 时由目标对象推导。 */
	target: Vec3;
	/** `targetMode === "object"` 时的目标对象 id。 */
	targetObjectId?: string;
	transform: DirectorTransform;
}

/** 轨道作用的对象类型。 */
export type DirectorTrackTarget = "object" | "crowd" | "camera";

/** 可被 K 帧的属性；`pose` 只对角色/群众生效，`fov` 只对机位生效。 */
export type DirectorTrackProperty = "position" | "rotation" | "scale" | "pose" | "fov";

/** 关键帧取值：标量（FOV）、三维向量（位移/旋转/缩放）、姿势控制表。 */
export type DirectorKeyframeValue = number | Vec3 | Record<string, number>;

export interface DirectorKeyframe {
	/** 时间（秒），已按 30fps 吸附。 */
	time: number;
	value: DirectorKeyframeValue;
}

export interface DirectorTrack {
	targetType: DirectorTrackTarget;
	targetId: string;
	property: DirectorTrackProperty;
	/** 按时间升序。 */
	keyframes: DirectorKeyframe[];
}

export interface DirectorTimeline {
	durationSeconds: number;
	tracks: DirectorTrack[];
}

/** 素材种类：导入的模型（挂到道具上），或全景图（挂到场景）。 */
export type DirectorAssetKind = "prop" | "panorama";

/** 素材来源：本地模型文件，或来自画布节点的图片。 */
export type DirectorAssetSource = "model" | "image";

/**
 * 素材登记项；二进制本体存在 IndexedDB 或来自画布节点，不进节点 JSON。
 *
 * 字段沿用上游命名（`kind` 是它挂载的对象种类，`sourceType` 才是文件类别），
 * 这样旧数据读进来不会因为改名丢字段。
 */
export interface DirectorAsset {
	id: string;
	name: string;
	fileName: string;
	kind: DirectorAssetKind;
	sourceType: DirectorAssetSource;
	/** 素材地址；本地导入的模型落库时为空串，运行时由 IndexedDB / objectURL 补齐。 */
	url: string;
	/** 素材来源，本地上传固定为 `local`。 */
	assetSource?: string;
	/** 全景图的投影方式。 */
	projectionMode?: string;
	/** 来自画布节点时为该连线 id。 */
	edgeId?: string;
	/** 来自画布节点时的来源节点 id。 */
	sourceNodeId?: string;
}

/** 一个导演台场景的全部数据。 */
export interface DirectorProject {
	version: 1;
	scene: SceneSettings;
	assets: DirectorAsset[];
	objects: DirectorObject[];
	cameras: DirectorCamera[];
	/**
	 * 群众阵列的编排参数。
	 *
	 * 只增字段：旧数据没有这个键时按空数组读，成员的 `crowdId` 关系仍然有效，
	 * 用户再调整一次阵列规模就会补回记录，不需要迁移旧文件。
	 */
	crowds: DirectorCrowd[];
	activeCameraId: string | null;
	panoramaAssetId: string | null;
	/**
	 * 当前全景图来源。只增字段：旧数据没有这个键时按 `null` 读。
	 *
	 * `workflow` 是画布连过来的图片（记住 `edgeId`，导演台里断开要能删掉那条连线）；
	 * `local` 是本机导入的图片。两种都只存 URL，不复制图片本体。
	 */
	panorama: PanoramaSource | null;
	timeline: DirectorTimeline;
}

/** 全景图的来源与投影方式。 */
export type PanoramaSource = {
	kind: "workflow" | "local";
	url: string;
	fileName: string;
	/** 等距柱状全景；`backdrop` 表示当普通背景板用。 */
	projection: "equirectangular" | "backdrop";
	/** 画布连线来源，仅 `workflow` 有。 */
	edgeId?: string;
	sourceNodeId?: string;
};

/** 落进节点配置的导演台文档。 */
export interface DirectorStageDocument {
	version: 1;
	project: DirectorProject;
	/** 最后写入时间（ISO 字符串），仅用于排查，不参与渲染。 */
	updatedAt: string;
}

export const directorStageVersion = 1;

/** 单位变换。 */
export const identityTransform = (position: Vec3 = [0, 0, 0]): DirectorTransform => ({
	position: [...position] as Vec3,
	rotation: [0, 0, 0],
	scale: [1, 1, 1],
});

export const emptyTimeline = (): DirectorTimeline => ({
	durationSeconds: directorTimeline.defaultDurationSeconds,
	tracks: [],
});

/**
 * 生成一个没被占用的 id：`prefix` + 两位以上序号，取现有同前缀 id 的最大值 +1。
 * 与上游命名一致，因此旧数据的 id 不会被覆盖。
 */
export const nextObjectId = (existingIds: readonly string[], prefix: string, start = 1): string => {
	let max = start - 1;
	for (const id of existingIds) {
		if (!id.startsWith(prefix)) continue;
		const suffix = id.slice(prefix.length);
		if (!/^\d+$/.test(suffix)) continue;
		max = Math.max(max, Number.parseInt(suffix, 10));
	}
	return `${prefix}${String(max + 1).padStart(2, "0")}`;
};

/** 新建导演台：1 个站立角色 + 1 个机位 + 1 个机位替身，相机默认取景对准角色。 */
/**
 * 读全景图来源。
 *
 * 读不出来就返回 `null` 而不是让整份文档失败：全景图只是背景，
 * 一张图有问题不该把用户辛苦摆的场景判成损坏。
 */
const parsePanoramaSource = (raw: unknown): PanoramaSource | null => {
	if (typeof raw !== "object" || raw === null) return null;
	const value = raw as Record<string, unknown>;
	const url = typeof value.url === "string" ? value.url.trim() : "";
	if (url === "") return null;
	const kind = value.kind === "workflow" ? "workflow" : "local";
	const source: PanoramaSource = {
		...value,
		kind,
		url,
		fileName:
			typeof value.fileName === "string" && value.fileName.trim() !== ""
				? value.fileName
				: "全景图",
		projection: value.projection === "backdrop" ? "backdrop" : "equirectangular",
	};
	if (kind === "workflow") {
		if (typeof value.edgeId === "string") source.edgeId = value.edgeId;
		if (typeof value.sourceNodeId === "string") source.sourceNodeId = value.sourceNodeId;
	}
	return source;
};
export const createDefaultProject = (): DirectorProject => {
	const character: DirectorCharacterObject = {
		id: "char_default_a",
		name: "角色1",
		kind: "character",
		visible: true,
		locked: false,
		bodyType: defaultBodyTypeId,
		color: defaultCharacterColor,
		transform: identityTransform(),
		characterRig: { rigType: "ue4-mannequin", posePresetId: "stand", controls: {} },
	};
	const camera: DirectorCamera = {
		id: "cam_1",
		name: "机位1",
		fov: defaultCamera.fov,
		targetMode: "manual",
		target: [...defaultCamera.target] as Vec3,
		transform: {
			position: [...defaultCamera.position] as Vec3,
			rotation: [0, 0, 0],
			scale: [1, 1, 1],
		},
	};
	const cameraObject: DirectorCameraObject = {
		id: "cam_object_1",
		name: camera.name,
		kind: "camera",
		visible: true,
		locked: false,
		linkedCameraId: camera.id,
		transform: {
			position: [...camera.transform.position] as Vec3,
			rotation: [...camera.transform.rotation] as Vec3,
			scale: [1, 1, 1],
		},
	};
	return {
		version: directorStageVersion,
		scene: { ...sceneDefaults },
		assets: [],
		objects: [character, cameraObject],
		cameras: [camera],
		crowds: [],
		activeCameraId: camera.id,
		panoramaAssetId: null,
		panorama: null,
		timeline: emptyTimeline(),
	};
};

/** 新建文档（首次打开导演台时写入）。 */
export const createDefaultStageDocument = (now: number = Date.now()): DirectorStageDocument => ({
	version: directorStageVersion,
	project: createDefaultProject(),
	updatedAt: new Date(now).toISOString(),
});

/** 基础几何体道具的默认颜色（与上游一致）。 */
export const defaultGeometryColor = "#d7e7ff";

/**
 * 新道具：基础几何体。
 *
 * 只写 `geometryType` 与 `color`，不写 `assetRefId` —— 几何体由代码生成，
 * 不占素材、不落 IndexedDB。
 */
export const createGeometryProp = (
	project: DirectorProject,
	geometryType: GeometryKind,
	position: Vec3 = [0, 0, 0],
): DirectorPropObject => {
	const count = project.objects.filter((object) => object.kind === "prop").length + 1;
	const label = geometryKinds.find((item) => item.kind === geometryType)?.label ?? "几何模型";
	return {
		id: nextObjectId(
			project.objects.map((object) => object.id),
			"obj_",
			count,
		),
		name: `${label}${count}`,
		kind: "prop",
		visible: true,
		locked: false,
		geometryType,
		color: defaultGeometryColor,
		transform: identityTransform(position),
	};
};

/** 新角色：名字、配色、素体按现有角色顺延。 */
export const createCharacter = (
	project: DirectorProject,
	bodyType: BodyTypeId = defaultBodyTypeId,
	position: Vec3 = [0, 0, 0],
	crowd?: { crowdId: string; crowdLabel: string },
): DirectorCharacterObject => {
	const count = project.objects.filter((object) => object.kind === "character").length + 1;
	return {
		id: nextObjectId(
			project.objects.map((object) => object.id),
			"char_preset_",
			count,
		),
		name: `角色${count}`,
		kind: "character",
		visible: true,
		locked: false,
		bodyType,
		color: nextCharacterColor(
			project.objects.flatMap((object) => (object.kind === "character" ? [object.color] : [])),
		),
		crowdId: crowd?.crowdId,
		crowdLabel: crowd?.crowdLabel,
		transform: identityTransform(position),
		characterRig: { rigType: "ue4-mannequin", posePresetId: "stand", controls: {} },
	};
};

/** 解析结果：成功时给出规范化文档，失败时给出原因（调用方必须保留原始 JSON）。 */
export type DirectorStageParseResult =
	| { ok: true; document: DirectorStageDocument }
	| { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const numberOr = (value: unknown, fallback: number): number =>
	typeof value === "number" && Number.isFinite(value) ? value : fallback;

const booleanOr = (value: unknown, fallback: boolean): boolean =>
	typeof value === "boolean" ? value : fallback;

const stringOr = (value: unknown, fallback: string): string =>
	typeof value === "string" && value.length > 0 ? value : fallback;

const vec3Or = (value: unknown, fallback: Vec3): Vec3 => {
	if (!Array.isArray(value) || value.length !== 3) return [...fallback] as Vec3;
	const [x, y, z] = value;
	if (![x, y, z].every((item) => typeof item === "number" && Number.isFinite(item))) {
		return [...fallback] as Vec3;
	}
	return [x as number, y as number, z as number];
};

const invalidOptionalVec3 = (value: unknown): boolean =>
	value !== undefined &&
	(!Array.isArray(value) ||
		value.length !== 3 ||
		value.some((item) => typeof item !== "number" || !Number.isFinite(item)));

const transformOr = (value: unknown, fallbackPosition: Vec3 = [0, 0, 0]): DirectorTransform => {
	const raw = isRecord(value) ? value : {};
	return {
		...raw,
		position: vec3Or(raw.position, fallbackPosition),
		rotation: vec3Or(raw.rotation, [0, 0, 0]),
		scale: vec3Or(raw.scale, [1, 1, 1]),
	};
};

/**
 * 读取并校验文档。
 *
 * 允许多余字段：返回对象在原对象上覆盖已知字段，未知键原样带回，
 * 保证「只增不改」。缺字段用默认值补齐，但**不会**因为读不懂就丢弃整个场景 ——
 * 结构性问题返回 `ok:false`，由调用方保留原始 JSON 并提示用户。
 */
export const parseDirectorStage = (input: unknown): DirectorStageParseResult => {
	if (input === null || input === undefined) return { ok: false, error: "导演台数据为空" };
	if (!isRecord(input)) return { ok: false, error: "导演台数据不是对象" };
	const version = input.version;
	if (version !== undefined && version !== directorStageVersion) {
		return { ok: false, error: `不支持的导演台版本：${String(version)}` };
	}
	const rawProject = input.project;
	if (!isRecord(rawProject)) return { ok: false, error: "导演台数据缺少 project" };
	if (rawProject.objects !== undefined && !Array.isArray(rawProject.objects)) {
		return { ok: false, error: "导演台场景对象不是数组" };
	}
	if (rawProject.cameras !== undefined && !Array.isArray(rawProject.cameras)) {
		return { ok: false, error: "导演台机位不是数组" };
	}
	for (const key of ["assets", "crowds"] as const) {
		if (rawProject[key] !== undefined && !Array.isArray(rawProject[key])) {
			return { ok: false, error: `导演台 ${key} 不是数组，已保留原始数据` };
		}
	}
	if (rawProject.scene !== undefined && !isRecord(rawProject.scene)) {
		return { ok: false, error: "导演台场景设置不是对象，已保留原始数据" };
	}
	if (rawProject.timeline !== undefined && !isRecord(rawProject.timeline)) {
		return { ok: false, error: "导演台时间轴不是对象，已保留原始数据" };
	}
	if (
		Array.isArray(rawProject.objects) &&
		rawProject.objects.some(
			(object) =>
				!isRecord(object) ||
				(object.kind !== "character" && object.kind !== "prop" && object.kind !== "camera"),
		)
	) {
		return { ok: false, error: "导演台包含无法识别的对象，已保留原始数据" };
	}
	for (const key of ["cameras", "assets", "crowds"] as const) {
		const items = rawProject[key];
		if (Array.isArray(items) && items.some((item) => !isRecord(item))) {
			return { ok: false, error: `导演台 ${key} 包含无法识别的数据，已保留原始数据` };
		}
	}
	const rawTimeline = isRecord(rawProject.timeline) ? rawProject.timeline : {};
	if (
		rawTimeline.tracks !== undefined &&
		(!Array.isArray(rawTimeline.tracks) ||
			rawTimeline.tracks.some(
				(track) =>
					!isRecord(track) ||
					typeof track.targetId !== "string" ||
					!track.targetId ||
					(track.keyframes !== undefined &&
						(!Array.isArray(track.keyframes) || track.keyframes.some((frame) => !isRecord(frame)))),
			))
	) {
		return { ok: false, error: "导演台时间轴包含无法识别的轨道或关键帧，已保留原始数据" };
	}
	if (rawProject.panorama != null && !parsePanoramaSource(rawProject.panorama)) {
		return { ok: false, error: "导演台全景图数据无法读取，已保留原始数据" };
	}

	const rawScene = isRecord(rawProject.scene) ? rawProject.scene : {};
	if (invalidOptionalVec3(rawScene.position) || invalidOptionalVec3(rawScene.rotation)) {
		return { ok: false, error: "导演台场景坐标无法读取，已保留原始数据" };
	}
	for (const items of [rawProject.objects, rawProject.cameras]) {
		if (!Array.isArray(items)) continue;
		for (const item of items) {
			if (!isRecord(item)) continue;
			if (item.transform !== undefined && !isRecord(item.transform))
				return { ok: false, error: "导演台对象变换无法读取，已保留原始数据" };
			const transform = isRecord(item.transform) ? item.transform : {};
			if ([transform.position, transform.rotation, transform.scale].some(invalidOptionalVec3))
				return { ok: false, error: "导演台对象坐标无法读取，已保留原始数据" };
		}
	}
	const scene: SceneSettings = {
		...sceneDefaults,
		...Object.fromEntries(
			Object.entries(rawScene).filter(
				([key, value]) =>
					!(key in sceneDefaults) || ["string", "number", "boolean"].includes(typeof value),
			),
		),
		position: vec3Or(rawScene.position, sceneDefaults.position),
		rotation: vec3Or(rawScene.rotation, sceneDefaults.rotation),
	};

	const objects = (Array.isArray(rawProject.objects) ? rawProject.objects : [])
		.filter(isRecord)
		.map((raw) => {
			const kind = raw.kind;
			if (kind !== "character" && kind !== "prop" && kind !== "camera") return null;
			const base = {
				...raw,
				id: stringOr(raw.id, nextObjectId([], "obj_")),
				name: stringOr(raw.name, "对象"),
				kind,
				visible: booleanOr(raw.visible, true),
				locked: booleanOr(raw.locked, false),
				transform: transformOr(raw.transform),
			};
			if (kind !== "character") return base as DirectorPropObject | DirectorCameraObject;
			const rig = isRecord(raw.characterRig) ? raw.characterRig : {};
			return {
				...base,
				bodyType: stringOr(raw.bodyType, defaultBodyTypeId) as BodyTypeId,
				color: stringOr(raw.color, defaultCharacterColor),
				characterRig: {
					...rig,
					rigType: "ue4-mannequin" as const,
					posePresetId: stringOr(rig.posePresetId, "stand"),
					controls: isRecord(rig.controls)
						? (Object.fromEntries(
								Object.entries(rig.controls).filter(([, value]) => typeof value === "number"),
							) as Record<string, number>)
						: {},
				},
			} as DirectorCharacterObject;
		})
		.filter((object): object is DirectorObject => object !== null);

	const cameras = (Array.isArray(rawProject.cameras) ? rawProject.cameras : [])
		.filter(isRecord)
		.map((raw, index) => {
			const targetMode = raw.targetMode === "object" ? "object" : "manual";
			return {
				...raw,
				id: stringOr(raw.id, `cam_${index + 1}`),
				name: stringOr(raw.name, `机位${index + 1}`),
				fov: numberOr(raw.fov, defaultCamera.fov),
				targetMode,
				target: vec3Or(raw.target, defaultCamera.target),
				transform: transformOr(raw.transform, defaultCamera.position),
			} as DirectorCamera;
		});

	const timeline = rawTimeline;
	const tracks = (Array.isArray(timeline.tracks) ? timeline.tracks : [])
		.filter(isRecord)
		.map((raw) => ({
			...raw,
			targetType: raw.targetType as DirectorTrackTarget,
			targetId: stringOr(raw.targetId, ""),
			property: raw.property as DirectorTrackProperty,
			keyframes: (Array.isArray(raw.keyframes) ? raw.keyframes : [])
				.filter(isRecord)
				.map((keyframe) => ({
					...keyframe,
					time: numberOr(keyframe.time, 0),
					value: keyframe.value as DirectorKeyframeValue,
				}))
				.sort((left, right) => left.time - right.time),
		}))
		.filter((track) => track.targetId !== "");

	const assets = (Array.isArray(rawProject.assets) ? rawProject.assets : [])
		.filter(isRecord)
		.map((raw, index) => {
			// `kind` 是它挂载的对象种类，`sourceType` 才是文件类别，两者不可互换。
			const kind: DirectorAssetKind = raw.kind === "panorama" ? "panorama" : "prop";
			const sourceType: DirectorAssetSource =
				raw.sourceType === "image" || kind === "panorama" ? "image" : "model";
			return {
				...raw,
				id: stringOr(raw.id, `asset_${index + 1}`),
				name: stringOr(raw.name, "素材"),
				fileName: stringOr(raw.fileName, ""),
				kind,
				sourceType,
				url: typeof raw.url === "string" ? raw.url : "",
			} as DirectorAsset;
		});

	// 群众阵列的编排参数。旧数据没这个键时按空数组读：成员的 `crowdId` 关系仍然有效，
	// 用户下次调整规模时会补回记录，所以不需要迁移。
	const crowds: DirectorCrowd[] = (Array.isArray(rawProject.crowds) ? rawProject.crowds : [])
		.filter(isRecord)
		.map((raw, index) => {
			const size = normalizeCrowdSize(
				numberOr(raw.rows, 1),
				numberOr(raw.columns, 1),
				numberOr(raw.spacing, 1),
			);
			const position = Array.isArray(raw.position)
				? (raw.position.slice(0, 3).map((item) => numberOr(item, 0)) as Vec3)
				: ([0, 0, 0] as Vec3);
			return {
				...raw,
				id: stringOr(raw.id, `crowd_${index + 1}`),
				label: stringOr(raw.label, `群众（${size.rows}x${size.columns}）`),
				rows: size.rows,
				columns: size.columns,
				spacing: size.spacing,
				position,
				bodyType: (typeof raw.bodyType === "string"
					? raw.bodyType
					: defaultBodyTypeId) as BodyTypeId,
			} as DirectorCrowd;
		});

	// 空场景是合法状态（用户可能把对象全删了），不能当成"读不出来"。
	// 只有连一个导演台字段都没有的东西才算外来数据，那种一律报错保留原文。
	const looksLikeStage =
		rawProject.objects !== undefined ||
		rawProject.cameras !== undefined ||
		rawProject.timeline !== undefined ||
		rawProject.scene !== undefined;
	if (!looksLikeStage) {
		return { ok: false, error: "导演台数据里没有场景内容，已保留原始数据" };
	}

	const project: DirectorProject = {
		...rawProject,
		version: directorStageVersion,
		scene,
		assets,
		objects,
		cameras,
		crowds,
		activeCameraId:
			typeof rawProject.activeCameraId === "string"
				? rawProject.activeCameraId
				: (cameras[0]?.id ?? null),
		panoramaAssetId:
			typeof rawProject.panoramaAssetId === "string" ? rawProject.panoramaAssetId : null,
		panorama: parsePanoramaSource(rawProject.panorama),
		timeline: {
			...timeline,
			durationSeconds: numberOr(timeline.durationSeconds, directorTimeline.defaultDurationSeconds),
			tracks,
		},
	};

	return {
		ok: true,
		document: {
			...input,
			version: directorStageVersion,
			project,
			updatedAt: stringOr(input.updatedAt, new Date().toISOString()),
		} as DirectorStageDocument,
	};
};

/** 把时间吸附到最近的关键帧栅格（30fps）。 */
export const snapTimeToFrame = (time: number, fps: number = directorTimeline.fps): number =>
	Math.round(time * fps) / fps;

/** 去掉文件扩展名，用作素材显示名。 */
export const stripFileExtension = (fileName: string): string =>
	fileName.replace(/\.(fbx|obj|jpe?g|png|webp)$/i, "");

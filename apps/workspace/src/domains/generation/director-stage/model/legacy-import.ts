/**
 * 老引擎文档 → 新导演台文档的只读转换。
 *
 * 老引擎把场景存在 `config.params.director`，形状是 `{ objects, camera, settings, plans }`；
 * 新导演台存 `config.params.directorStage`。用户升级后旧场景不该凭空消失，
 * 所以打开时若能认出老文档，就转一份进来。
 *
 * 转换是**单向、只读**的：只读老键、只写新键，老键原样留在配置里。
 * 老文档里的分镜（`plans`，逐帧关键帧）与灯光参数没有等价结构，不硬塞，
 * 由界面明确告知用户只还原了静态场景。
 */

import { defaultBodyTypeId } from "../spec/body-types";
import { defaultCamera, sceneDefaults, sceneLimits } from "../spec/scene";
import {
	directorStageVersion,
	emptyTimeline,
	identityTransform,
	type DirectorCamera,
	type DirectorObject,
	type DirectorPropObject,
	type DirectorProject,
	type DirectorStageDocument,
	type DirectorTransform,
} from "./document";
import type { Vec3 } from "../spec/types";

/** 老文档里的单个对象。角度单位是弧度，与新版（度）不同。 */
interface LegacyObject {
	id?: unknown;
	name?: unknown;
	shape?: unknown;
	color?: unknown;
	position?: unknown;
	rotation?: unknown;
	scale?: unknown;
}

/** 老文档里的机位。 */
interface LegacyCamera {
	position?: unknown;
	target?: unknown;
	fov?: unknown;
}

/** 老文档的形状名 → 新几何体名。老版的 ring/capsule/plane 新版没有对应实现。 */
const shapeToGeometry: Record<string, string> = {
	box: "box",
	sphere: "sphere",
	cylinder: "cylinder",
	cone: "cone",
	torus: "torus",
	ring: "torus",
	capsule: "cylinder",
	plane: "box",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const toVec3 = (value: unknown, fallback: Vec3): Vec3 =>
	Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === "number")
		? [value[0] as number, value[1] as number, value[2] as number]
		: ([...fallback] as Vec3);

const toRadians = Math.PI / 180;
const radiansToDegrees = (value: Vec3): Vec3 =>
	[value[0] / toRadians, value[1] / toRadians, value[2] / toRadians] as Vec3;

const clampTo = (value: number, range: { min: number; max: number }): number =>
	Math.min(Math.max(value, range.min), range.max);

/**
 * 判断一份数据是不是老引擎的导演台文档。
 *
 * 只认形状，不看版本号：老数据里 `version` 也是 1，和新的撞了。
 * 关键是老文档有 `objects`/`camera`/`plans`，且**没有**新版的 `project` 包装。
 */
export const looksLikeLegacyDirector = (raw: unknown): boolean => {
	if (!isRecord(raw)) return false;
	if (raw.project !== undefined) return false;
	return raw.objects !== undefined || raw.camera !== undefined || raw.plans !== undefined;
};

const legacyTransformOf = (object: LegacyObject): DirectorTransform => ({
	position: toVec3(object.position, [0, 0, 0]),
	rotation: radiansToDegrees(toVec3(object.rotation, [0, 0, 0])),
	scale: toVec3(object.scale, [1, 1, 1]),
});

const legacyObjectOf = (object: LegacyObject, index: number): DirectorObject | null => {
	const rawName = typeof object.name === "string" ? object.name.trim() : "";
	const shape = typeof object.shape === "string" ? object.shape : "box";
	const id = typeof object.id === "string" && object.id !== "" ? object.id : `legacy_${index + 1}`;
	const transform = legacyTransformOf(object);

	if (shape === "mannequin") {
		return {
			id,
			kind: "character",
			name: rawName === "" ? `人物 ${index + 1}` : rawName,
			visible: true,
			locked: false,
			transform,
			bodyType: defaultBodyTypeId,
			color: typeof object.color === "string" ? object.color : sceneDefaults.backgroundColor,
			// 老版的逐关节弧度姿势与新版通道语义不同，不硬映射，统一回到站立预设。
			characterRig: { rigType: "ue4-mannequin", posePresetId: "stand", controls: {} },
		};
	}

	const geometryType = shapeToGeometry[shape];
	if (!geometryType) return null;
	const prop: DirectorPropObject = {
		id,
		kind: "prop",
		name: rawName === "" ? `${shape} ${index + 1}` : rawName,
		visible: true,
		locked: false,
		transform,
		geometryType,
		color: typeof object.color === "string" ? object.color : undefined,
	};
	return prop;
};

const legacyCameraOf = (camera: LegacyCamera): DirectorCamera => {
	const position = toVec3(camera.position, defaultCamera.position);
	const target = toVec3(camera.target, defaultCamera.target);
	const fov = typeof camera.fov === "number" ? camera.fov : defaultCamera.fov;
	return {
		id: "cam_1",
		name: "机位1",
		fov: clampTo(fov, sceneLimits.cameraFov),
		targetMode: "manual",
		target,
		transform: {
			// 新版的机位朝向由位置与注视点推导，老版只存了这两个，旋转按单位读。
			...identityTransform(position),
		},
	};
};

/**
 * 把老文档转成新文档；认不出来返回 `null`。
 *
 * 调用方拿到 `null` 就当没有老数据，不要把它当成解析失败。
 */
export const convertLegacyDirector = (
	raw: unknown,
	now: number = Date.now(),
): DirectorStageDocument | null => {
	if (!looksLikeLegacyDirector(raw)) return null;
	const source = raw as Record<string, unknown>;

	const rawObjects = Array.isArray(source.objects) ? source.objects : [];
	const objects: DirectorObject[] = [];
	rawObjects.forEach((item, index) => {
		if (!isRecord(item)) return;
		const converted = legacyObjectOf(item as LegacyObject, index);
		if (converted) objects.push(converted);
	});

	const camera = legacyCameraOf(isRecord(source.camera) ? (source.camera as LegacyCamera) : {});
	const settings = isRecord(source.settings) ? source.settings : {};

	const project: DirectorProject = {
		version: 1,
		scene: {
			...sceneDefaults,
			showGrid: typeof settings.grid === "boolean" ? settings.grid : sceneDefaults.showGrid,
		},
		assets: [],
		panorama: null,
		objects,
		cameras: [camera],
		crowds: [],
		activeCameraId: camera.id,
		panoramaAssetId: null,
		timeline: emptyTimeline(),
	};

	return {
		version: directorStageVersion,
		project,
		updatedAt: new Date(now).toISOString(),
	};
};

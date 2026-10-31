/**
 * 导演台 AI 场景计划的应用层。
 *
 * 服务端负责“把分镜变成计划”，这里负责“把计划安全地变成场景”：
 * - 首次在默认空舞台上生成时清掉默认角色/机位；
 * - 已有场景按名称增量更新，未提到的对象一律保留；
 * - 所有数值再走 `project-operations` 的限位，和时间轴共享同一套约束。
 */

import {
	createDefaultProject,
	type DirectorCharacterObject,
	type DirectorProject,
	type DirectorPropObject,
} from "../model/document";
import type { DirectorScenePlan } from "../model/scene-plan";
import {
	bodyTypes,
	defaultBodyTypeId,
	defaultCharacterColor,
	type BodyTypeId,
} from "../spec/body-types";
import { posePresetOf } from "../spec/poses";
import { directorTimeline, geometryKinds, sceneDefaults } from "../spec/scene";
import type { GeometryKind, SceneSettings } from "../spec/scene";
import type { Vec3 } from "../spec/types";
import {
	addCamera,
	addCharacter,
	addGeometry,
	renameObject,
	setActiveCamera,
	setCharacterBodyType,
	setCharacterColor,
	setCharacterPose,
	setObjectTransform,
	setPropColor,
	setPropGeometry,
	setScene,
	updateCamera,
} from "./project-operations";
import {
	clampTimelineTime,
	setTimelineDuration,
	upsertKeyframe,
	type TrackRef,
} from "./timeline-operations";

const maxDescribedObjects = 80;

const isVec3 = (value: unknown): value is Vec3 =>
	Array.isArray(value) &&
	value.length === 3 &&
	value.every((item) => typeof item === "number" && Number.isFinite(item));

const sameVec3 = (left: readonly number[], right: readonly number[]) =>
	left.length === right.length && left.every((value, index) => value === right[index]);

// Unknown fields may belong to newer versions or user extensions; their presence
// makes it unsafe to replace the default objects, even if visible values match.
const hasExtraFields = (value: unknown, defaults: unknown): boolean => {
	if (!value || typeof value !== "object") return false;
	if (!defaults || typeof defaults !== "object") return true;
	if (Array.isArray(value)) {
		if (!Array.isArray(defaults)) return true;
		return value.some(
			(item, index) => index >= defaults.length || hasExtraFields(item, defaults[index]),
		);
	}
	if (Array.isArray(defaults)) return true;
	const expected = defaults as Record<string, unknown>;
	return Object.entries(value).some(
		([key, item]) => !(key in expected) || hasExtraFields(item, expected[key]),
	);
};

const sameScene = (project: DirectorProject) =>
	project.scene.scale === sceneDefaults.scale &&
	sameVec3(project.scene.position, sceneDefaults.position) &&
	sameVec3(project.scene.rotation, sceneDefaults.rotation) &&
	project.scene.backgroundColor === sceneDefaults.backgroundColor &&
	project.scene.panoramaYaw === sceneDefaults.panoramaYaw &&
	project.scene.panoramaRadius === sceneDefaults.panoramaRadius &&
	project.scene.showLabels === sceneDefaults.showLabels &&
	project.scene.showGrid === sceneDefaults.showGrid &&
	project.scene.snapToGrid === sceneDefaults.snapToGrid &&
	project.scene.showGround === sceneDefaults.showGround &&
	project.scene.groundOpacity === sceneDefaults.groundOpacity &&
	project.scene.groundHeight === sceneDefaults.groundHeight;

/**
 * 是否是刚创建、用户还没动过的默认舞台。
 *
 * 只在“真 pristine”时清掉默认角色/机位；用户改过任何可见项都按增量处理，
 * 避免 AI 第一次生成时把用户刚调过的场景覆盖掉。
 */
export const isPristineDirectorProject = (project: DirectorProject): boolean => {
	const created = createDefaultProject();
	if (hasExtraFields(project, created)) return false;
	if (
		project.objects.length !== created.objects.length ||
		project.cameras.length !== created.cameras.length
	) {
		return false;
	}
	if (
		project.assets.length > 0 ||
		project.crowds.length > 0 ||
		project.panorama !== null ||
		project.panoramaAssetId !== null ||
		project.timeline.tracks.length > 0 ||
		project.timeline.durationSeconds !== directorTimeline.defaultDurationSeconds ||
		!sameScene(project)
	) {
		return false;
	}
	const character = project.objects.find((object) => object.id === "char_default_a");
	const cameraObject = project.objects.find((object) => object.id === "cam_object_1");
	const camera = project.cameras.find((item) => item.id === "cam_1");
	return (
		character?.kind === "character" &&
		cameraObject?.kind === "camera" &&
		camera !== undefined &&
		character.name === "角色1" &&
		character.bodyType === defaultBodyTypeId &&
		character.color === defaultCharacterColor &&
		character.visible &&
		!character.locked &&
		!character.crowdId &&
		!character.assetRefId &&
		character.characterRig.posePresetId === "stand" &&
		Object.keys(character.characterRig.controls ?? {}).length === 0 &&
		sameVec3(character.transform.position, [0, 0, 0]) &&
		sameVec3(character.transform.rotation, [0, 0, 0]) &&
		sameVec3(character.transform.scale, [1, 1, 1]) &&
		cameraObject.name === "机位1" &&
		cameraObject.visible &&
		!cameraObject.locked &&
		!cameraObject.crowdId &&
		!cameraObject.assetRefId &&
		cameraObject.linkedCameraId === "cam_1" &&
		sameVec3(cameraObject.transform.position, [0, 1.55, 5.4]) &&
		sameVec3(cameraObject.transform.rotation, [0, 0, 0]) &&
		sameVec3(cameraObject.transform.scale, [1, 1, 1]) &&
		camera.name === "机位1" &&
		camera.fov === 50 &&
		camera.targetMode === "manual" &&
		sameVec3(camera.target, [0, 1.05, 0]) &&
		sameVec3(camera.transform.position, [0, 1.55, 5.4]) &&
		sameVec3(camera.transform.rotation, [0, 0, 0]) &&
		sameVec3(camera.transform.scale, [1, 1, 1]) &&
		project.activeCameraId === "cam_1"
	);
};

const blankStage = (project: DirectorProject): DirectorProject => ({
	...project,
	objects: [],
	cameras: [],
	crowds: [],
	activeCameraId: null,
	timeline: { ...project.timeline, tracks: [] },
});

const normalizedName = (value: string) => value.trim().toLocaleLowerCase();

const findObject = (project: DirectorProject, kind: "character" | "prop", name: string) =>
	project.objects.find(
		(object) => object.kind === kind && normalizedName(object.name) === normalizedName(name),
	);

const findCamera = (project: DirectorProject, name: string) =>
	project.cameras.find((camera) => normalizedName(camera.name) === normalizedName(name));

const normalizedBodyType = (value: string | undefined): BodyTypeId | undefined => {
	if (!value) return undefined;
	return bodyTypes.find((bodyType) => bodyType.id === value)?.id;
};

const normalizedPose = (value: string | undefined): string | undefined =>
	value && posePresetOf(value) ? value : undefined;

const normalizedGeometry = (value: string | undefined): GeometryKind | undefined => {
	if (!value) return undefined;
	return geometryKinds.find((geometry) => geometry.kind === value)?.kind;
};

const normalizedColor = (value: string | undefined): string | undefined =>
	value && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;

const applyCharacter = (
	project: DirectorProject,
	plan: NonNullable<DirectorScenePlan["characters"]>[number],
): DirectorProject => {
	const name = plan.name.trim();
	if (!name) return project;
	const existing = findObject(project, "character", name);
	const bodyType = normalizedBodyType(plan.bodyType);
	const pose = normalizedPose(plan.pose);
	const color = normalizedColor(plan.color);
	const position = isVec3(plan.position) ? plan.position : undefined;
	const rotation = isVec3(plan.rotation) ? plan.rotation : undefined;
	const scale =
		typeof plan.scale === "number" && Number.isFinite(plan.scale) ? plan.scale : undefined;

	if (existing && existing.kind === "character") {
		let next = project;
		if (bodyType) next = setCharacterBodyType(next, existing.id, bodyType);
		if (color) next = setCharacterColor(next, existing.id, color);
		if (pose) next = setCharacterPose(next, existing.id, pose);
		const transform: { position?: Vec3; rotation?: Vec3; scale?: Vec3 } = {};
		if (position) transform.position = position;
		if (rotation) transform.rotation = rotation;
		if (scale !== undefined) transform.scale = [scale, scale, scale] as Vec3;
		if (Object.keys(transform).length > 0) next = setObjectTransform(next, existing.id, transform);
		return next;
	}

	let next = addCharacter(project, { bodyType, position });
	const created = next.objects.at(-1);
	if (!created || created.kind !== "character") return next;
	next = renameObject(next, created.id, name);
	if (color) next = setCharacterColor(next, created.id, color);
	if (pose) next = setCharacterPose(next, created.id, pose);
	if (rotation || scale !== undefined) {
		next = setObjectTransform(next, created.id, {
			...(rotation ? { rotation } : {}),
			...(scale !== undefined ? { scale: [scale, scale, scale] as Vec3 } : {}),
		});
	}
	return next;
};

const applyProp = (
	project: DirectorProject,
	plan: NonNullable<DirectorScenePlan["props"]>[number],
): DirectorProject => {
	const name = plan.name.trim();
	if (!name) return project;
	const existing = findObject(project, "prop", name);
	const geometry = normalizedGeometry(plan.geometry);
	const color = normalizedColor(plan.color);
	const position = isVec3(plan.position) ? plan.position : undefined;
	const rotation = isVec3(plan.rotation) ? plan.rotation : undefined;
	const scale = isVec3(plan.scale) ? plan.scale : undefined;

	if (existing && existing.kind === "prop") {
		let next = project;
		if (geometry) next = setPropGeometry(next, existing.id, geometry);
		if (color) next = setPropColor(next, existing.id, color);
		const transform: { position?: Vec3; rotation?: Vec3; scale?: Vec3 } = {};
		if (position) transform.position = position;
		if (rotation) transform.rotation = rotation;
		if (scale) transform.scale = scale;
		if (Object.keys(transform).length > 0) next = setObjectTransform(next, existing.id, transform);
		return next;
	}

	let next = addGeometry(project, geometry ?? "box", position);
	const created = next.objects.at(-1);
	if (!created || created.kind !== "prop") return next;
	next = renameObject(next, created.id, name);
	if (color) next = setPropColor(next, created.id, color);
	if (rotation || scale) {
		next = setObjectTransform(next, created.id, {
			...(rotation ? { rotation } : {}),
			...(scale ? { scale } : {}),
		});
	}
	return next;
};

const applyCamera = (
	project: DirectorProject,
	plan: NonNullable<DirectorScenePlan["cameras"]>[number],
): DirectorProject => {
	const name = plan.name.trim();
	if (!name) return project;
	const position = isVec3(plan.position) ? plan.position : undefined;
	const target = isVec3(plan.target) ? plan.target : undefined;
	const fov = typeof plan.fov === "number" && Number.isFinite(plan.fov) ? plan.fov : undefined;
	const existing = findCamera(project, name);

	if (existing) {
		return updateCamera(project, existing.id, {
			name,
			fov: fov ?? existing.fov,
			...(target ? { targetMode: "manual" as const, target } : {}),
			transform: {
				...existing.transform,
				...(position ? { position } : {}),
			},
		});
	}

	const added = addCamera(project, { position, fov });
	const created = added.cameras.at(-1);
	if (!created) return added;
	return updateCamera(added, created.id, {
		name,
		fov: fov ?? created.fov,
		targetMode: "manual",
		target: target ?? [0, 1.05, 0],
	});
};

const applyScene = (
	project: DirectorProject,
	scene: NonNullable<DirectorScenePlan["scene"]>,
): DirectorProject => {
	const patch: Partial<SceneSettings> = {};
	const color = normalizedColor(scene.backgroundColor);
	if (color) patch.backgroundColor = color;
	if (typeof scene.groundOpacity === "number" && Number.isFinite(scene.groundOpacity)) {
		patch.groundOpacity = scene.groundOpacity;
	}
	if (typeof scene.showGround === "boolean") patch.showGround = scene.showGround;
	if (typeof scene.showGrid === "boolean") patch.showGrid = scene.showGrid;
	return Object.keys(patch).length > 0 ? setScene(project, patch) : project;
};

/**
 * 把服务端计划应用到当前导演台。
 *
 * 关键约束：没有删除动作。唯一会“移除”的是 pristine 默认舞台上的占位
 * 角色/机位，且这一步发生在用户从未改过任何场景设置的前提下。
 */
export const applyDirectorScenePlan = (
	project: DirectorProject,
	plan: DirectorScenePlan,
): DirectorProject => {
	const pristine = isPristineDirectorProject(project);
	const initialActiveCameraId = project.activeCameraId;
	const characters = Array.isArray(plan.characters) ? plan.characters : [];
	const props = Array.isArray(plan.props) ? plan.props : [];
	const cameras = Array.isArray(plan.cameras) ? plan.cameras : [];
	const ensureUnique = (
		items: readonly { name: string }[],
		existing: readonly { name: string }[],
		kind: string,
	) => {
		const names = new Set<string>();
		for (const item of items) {
			const name = normalizedName(item.name);
			if (!name) continue;
			if (
				names.has(name) ||
				existing.filter((candidate) => normalizedName(candidate.name) === name).length > 1
			) {
				throw new Error(`${kind}「${item.name}」名称重复，请先在导演台或计划中改名。`);
			}
			names.add(name);
		}
	};
	ensureUnique(
		characters,
		project.objects.filter((object) => object.kind === "character"),
		"角色",
	);
	ensureUnique(
		props,
		project.objects.filter((object) => object.kind === "prop"),
		"道具",
	);
	ensureUnique(cameras, project.cameras, "机位");
	let next = pristine ? blankStage(project) : project;

	for (const character of characters) next = applyCharacter(next, character);
	for (const prop of props) next = applyProp(next, prop);
	for (const camera of cameras) next = applyCamera(next, camera);

	if (next.cameras.length === 0) next = addCamera(next);
	const activePlanCamera = cameras.find((camera) => camera.active);
	if (activePlanCamera) {
		const active = findCamera(next, activePlanCamera.name);
		if (active) next = setActiveCamera(next, active.id);
	} else if (!pristine && initialActiveCameraId) {
		next = setActiveCamera(next, initialActiveCameraId);
	} else if (pristine && next.cameras[0]) {
		next = setActiveCamera(next, next.cameras[0].id);
	}

	if (plan.scene && typeof plan.scene === "object") next = applyScene(next, plan.scene);

	const duration = plan.durationSeconds;
	const canSetDuration =
		typeof duration === "number" &&
		Number.isFinite(duration) &&
		(pristine ||
			(project.timeline.tracks.length === 0 &&
				project.timeline.durationSeconds === directorTimeline.defaultDurationSeconds));
	if (canSetDuration && duration !== undefined) next = setTimelineDuration(next, duration);

	// Extend only: shortening would discard existing user keyframes.
	const frames = [...characters, ...cameras].flatMap((item) =>
		Array.isArray(item.keyframes) ? item.keyframes : [],
	);
	const lastTime = Math.max(
		0,
		...frames.map((frame) =>
			typeof frame.time === "number" && Number.isFinite(frame.time) && frame.time <= 600
				? frame.time
				: 0,
		),
	);
	if (lastTime > next.timeline.durationSeconds) {
		// Extending the timeline must preserve even empty or unknown user tracks.
		next = {
			...next,
			timeline: {
				...next.timeline,
				durationSeconds: Math.ceil(lastTime * directorTimeline.fps) / directorTimeline.fps,
			},
		};
	}
	const addFrame = (
		ref: TrackRef,
		time: number,
		value: import("../model/document").DirectorKeyframeValue,
		alternateTargetId?: string,
	) => {
		const at = clampTimelineTime(time, next.timeline.durationSeconds);
		const conflict = next.timeline.tracks.some(
			(track) =>
				(track.targetId === ref.targetId ||
					(alternateTargetId && track.targetId === alternateTargetId)) &&
				track.property === ref.property &&
				track.keyframes.some((keyframe) => keyframe.time === at),
		);
		if (!conflict) next = upsertKeyframe(next, ref, time, value);
	};
	for (const [items, kind] of [
		[characters, "character"],
		[cameras, "camera"],
	] as const) {
		for (const item of items) {
			const target =
				kind === "character"
					? findObject(next, "character", item.name)
					: findCamera(next, item.name);
			if (!target || !Array.isArray(item.keyframes)) continue;
			for (const frame of item.keyframes) {
				if (
					!frame ||
					typeof frame.time !== "number" ||
					!Number.isFinite(frame.time) ||
					frame.time < 0 ||
					frame.time > next.timeline.durationSeconds
				)
					continue;
				const cameraObject =
					kind === "camera"
						? next.objects.find(
								(object) => object.kind === "camera" && object.linkedCameraId === target.id,
							)
						: undefined;
				const ref = { targetType: "object" as const, targetId: cameraObject?.id ?? target.id };
				if (isVec3(frame.position))
					addFrame(
						{ ...ref, property: "position" },
						frame.time,
						frame.position,
						kind === "camera" ? target.id : undefined,
					);
				if (isVec3(frame.rotation))
					addFrame(
						{ ...ref, property: "rotation" },
						frame.time,
						frame.rotation,
						kind === "camera" ? target.id : undefined,
					);
				if (kind === "character" && typeof frame.pose === "string") {
					const preset = posePresetOf(frame.pose);
					if (preset) addFrame({ ...ref, property: "pose" }, frame.time, { ...preset.controls });
				}
				if (kind === "camera" && typeof frame.fov === "number" && Number.isFinite(frame.fov))
					addFrame(
						{ targetType: "camera", targetId: target.id, property: "fov" },
						frame.time,
						Math.min(120, Math.max(10, frame.fov)),
					);
			}
		}
	}
	return next;
};

const formatVec3 = (value: readonly number[]) =>
	value.map((item) => Number(item.toFixed(2))).join(",");

/**
 * 当前场景的紧凑摘要。只给模型“已有什么”，不发送完整项目 JSON：
 * 降低 token，也避免把素材 URL、用户私有路径带进提示词。
 */
export const describeDirectorProjectForAssistant = (project: DirectorProject): string => {
	if (isPristineDirectorProject(project)) return "";
	const objects = project.objects.filter(
		(object): object is DirectorCharacterObject | DirectorPropObject => object.kind !== "camera",
	);
	const lines = [
		`时长：${project.timeline.durationSeconds}s`,
		`场景：背景 ${project.scene.backgroundColor}，地面 ${project.scene.showGround ? "显示" : "隐藏"}，位置 (${formatVec3(project.scene.position)})，旋转 (${formatVec3(project.scene.rotation)})`,
	];
	const visible = objects.slice(0, maxDescribedObjects);
	// Keep a conservative margin under the server request limit and report any
	// omissions instead of cutting an object name or inventing a partial object.
	const maxSummaryLength = 10000;
	let omitted = Math.max(0, objects.length - visible.length);
	let length = lines.join("\n").length;
	const addLine = (line: string) => {
		if (length + line.length + 1 > maxSummaryLength) {
			omitted += 1;
			return;
		}
		lines.push(line);
		length += line.length + 1;
	};
	for (const object of visible) {
		const type =
			object.kind === "character"
				? `角色 [${object.bodyType}/${object.characterRig.posePresetId || "自定义"}]`
				: `道具 [${object.geometryType ?? "模型"}]`;
		addLine(
			`${type} ${object.name}：位置 (${formatVec3(object.transform.position)})，旋转 (${formatVec3(object.transform.rotation)})，缩放 (${formatVec3(object.transform.scale)})${object.visible ? "" : "，隐藏"}${object.locked ? "，锁定" : ""}`,
		);
	}
	for (const camera of project.cameras) {
		const target =
			camera.targetMode === "object"
				? `注视对象 ${project.objects.find((object) => object.id === camera.targetObjectId)?.name ?? "未找到"}`
				: `注视点 (${formatVec3(camera.target)})`;
		addLine(
			`机位 ${camera.name}：位置 (${formatVec3(camera.transform.position)})，${target}，fov=${camera.fov}${camera.id === project.activeCameraId ? "，当前" : ""}`,
		);
	}
	for (const track of project.timeline.tracks) {
		const target =
			project.objects.find((object) => object.id === track.targetId) ??
			project.cameras.find((camera) => camera.id === track.targetId);
		if (!target) continue;
		const times = track.keyframes
			.slice(0, 16)
			.map((frame) => Number(frame.time.toFixed(2)))
			.join(",");
		addLine(
			`已有轨道 ${target.name}/${track.property}：${times} 秒${track.keyframes.length > 16 ? "（其余帧省略）" : ""}`,
		);
	}
	if (omitted > 0) lines.push(`另有 ${omitted} 项未列出，不能假设它们不存在。`);
	return lines.join("\n");
};

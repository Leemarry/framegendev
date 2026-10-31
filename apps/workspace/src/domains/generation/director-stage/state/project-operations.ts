/**
 * 导演台的数据操作 —— 所有对 `DirectorProject` 的修改都走这里。
 *
 * 为什么单独一层：
 * - UI 只负责"点了什么"，怎么写、写哪、越界怎么办，全在这一个文件里定死，
 *   不会出现两个面板各写一套（唯一事实源）。
 * - 全部是纯函数，输入旧项目、输出新项目，方便单测，也方便做撤销栈。
 * - 写数据时按限位夹紧（用户的滑杆不会把 FOV 存成 500），
 *   而渲染时的夹紧只是兜底，两者不混。
 */

import {
	createCharacter,
	createGeometryProp,
	identityTransform,
	nextObjectId,
	stripFileExtension,
	type DirectorAsset,
	type DirectorCamera,
	type DirectorCameraObject,
	type DirectorCharacterObject,
	type DirectorObject,
	type DirectorProject,
	type DirectorPropObject,
	type DirectorTransform,
} from "../model/document";
import { clampToRange, type Vec3 } from "../spec/types";
import { poseFromPreset, posePresetOf, type PoseControls } from "../spec/poses";
import {
	crowdLabel,
	crowdMemberPositions,
	createCrowdRecord,
	type DirectorCrowd,
} from "../model/crowd";
import { sceneLimits, type GeometryKind, type SceneSettings } from "../spec/scene";

/** 按 id 就地替换一个对象；不存在时原样返回，调用方不必自己判空。 */
const mapObject = (
	project: DirectorProject,
	objectId: string,
	update: (object: DirectorObject) => DirectorObject,
): DirectorProject => {
	let changed = false;
	const objects = project.objects.map((object) => {
		if (object.id !== objectId) return object;
		const next = update(object);
		if (next !== object) changed = true;
		return next;
	});
	return changed ? { ...project, objects } : project;
};

/** 取角色对象；不是角色或不存在时返回 `undefined`。 */
export const characterOf = (
	project: DirectorProject,
	objectId: string,
): DirectorCharacterObject | undefined => {
	const object = project.objects.find((item) => item.id === objectId);
	return object?.kind === "character" ? object : undefined;
};

/** 取道具对象；不是道具或不存在时返回 `undefined`。 */
export const propOf = (
	project: DirectorProject,
	objectId: string,
): DirectorPropObject | undefined => {
	const object = project.objects.find((item) => item.id === objectId);
	return object?.kind === "prop" ? object : undefined;
};

/** 新对象沿 X 轴每次让开的距离（米）。 */
const placementStep = 1.5;

/** 两个对象中心距小于这个值就算“占了同一个位置”（素体肩宽约 0.5m）。 */
const occupiedRadius = 0.6;

/**
 * 新对象的落位：从原点起步，沿 +X 每隔 1.5m 试一个点，被占了就继续往右。
 *
 * 以前新增角色、几何体一律落在 `[0,0,0]`，而默认场景的主角也在原点：新对象其实
 * 已经加进去了，只是和主角完全重合，看上去就是“点了没反应”。落位只在这里算一次，
 * 各 `add*` 都走它，避免每个新增入口各写一套错开规则。
 */
export const nextFreePosition = (project: DirectorProject): Vec3 => {
	const taken = project.objects.map((object) => object.transform.position);
	for (let index = 0; index < 200; index += 1) {
		const x = index * placementStep;
		const clash = taken.some(([tx, ty, tz]) => Math.hypot(tx - x, ty, tz) < occupiedRadius);
		if (!clash) return [x, 0, 0];
	}
	return [0, 0, 0];
};

/** 新增角色：自动顺延名字、素体与配色。 */
export const addCharacter = (
	project: DirectorProject,
	options: { bodyType?: DirectorCharacterObject["bodyType"]; position?: Vec3 } = {},
): DirectorProject => {
	const character = createCharacter(
		project,
		options.bodyType,
		options.position ?? nextFreePosition(project),
	);
	return { ...project, objects: [...project.objects, character] };
};

/** 新增基础几何体道具。 */
export const addGeometry = (
	project: DirectorProject,
	geometryType: GeometryKind,
	position?: Vec3,
): DirectorProject => {
	const prop = createGeometryProp(project, geometryType, position ?? nextFreePosition(project));
	return { ...project, objects: [...project.objects, prop] };
};

/**
 * 删除对象，并清理所有指向它的引用。
 *
 * 必须一起清：时间轴上针对它的轨道、机位的注视目标。
 * 留着就会变成指向不存在对象的死轨道 —— 用户看到的是"时间轴里有个动不了的条"。
 */
export const removeObject = (project: DirectorProject, objectId: string): DirectorProject => {
	if (!project.objects.some((object) => object.id === objectId)) return project;
	return {
		...project,
		objects: project.objects.filter((object) => object.id !== objectId),
		cameras: project.cameras.map((camera) =>
			camera.targetObjectId === objectId
				? { ...camera, targetMode: "manual", targetObjectId: undefined }
				: camera,
		),
		timeline: {
			...project.timeline,
			tracks: project.timeline.tracks.filter((track) => track.targetId !== objectId),
		},
	};
};

/** 改名。 */
export const renameObject = (
	project: DirectorProject,
	objectId: string,
	name: string,
): DirectorProject => {
	const trimmed = name.trim();
	if (trimmed === "") return project;
	return mapObject(project, objectId, (object) =>
		object.name === trimmed ? object : { ...object, name: trimmed },
	);
};

/** 显示/隐藏。 */
export const setObjectVisible = (
	project: DirectorProject,
	objectId: string,
	visible: boolean,
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.visible === visible ? object : { ...object, visible },
	);

/** 锁定/解锁。锁定只影响交互，不影响渲染。 */
export const setObjectLocked = (
	project: DirectorProject,
	objectId: string,
	locked: boolean,
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.locked === locked ? object : { ...object, locked },
	);

/** 合法化变换：位置不动，欧拉角归一，缩放按类型夹紧。 */
const normalizeTransform = (
	transform: DirectorTransform,
	object: DirectorObject,
): DirectorTransform => {
	const scaleRange = object.kind === "character" ? sceneLimits.characterScale : null;
	const scale = transform.scale.map((item) =>
		scaleRange ? clampToRange(item, scaleRange, 1) : item,
	) as Vec3;
	return {
		...transform,
		position: transform.position,
		rotation: transform.rotation,
		scale,
	};
};

/** 更新变换；只有真正变化才产生新对象。 */
export const setObjectTransform = (
	project: DirectorProject,
	objectId: string,
	patch: Partial<DirectorTransform>,
): DirectorProject =>
	mapObject(project, objectId, (object) => {
		const merged: DirectorTransform = {
			...object.transform,
			...patch,
		};
		const next = normalizeTransform(merged, object);
		const same =
			next.position.every((item, index) => item === object.transform.position[index]) &&
			next.rotation.every((item, index) => item === object.transform.rotation[index]) &&
			next.scale.every((item, index) => item === object.transform.scale[index]);
		return same ? object : { ...object, transform: next };
	});

/** 平移。`snap` 为真时把结果贴到 1 米网格（与场景的 `snapToGrid` 一致）。 */
export const translateObject = (
	project: DirectorProject,
	objectId: string,
	delta: Vec3,
): DirectorProject => {
	const object = project.objects.find((item) => item.id === objectId);
	if (!object) return project;
	const snap = project.scene.snapToGrid;
	const position = object.transform.position.map((value, index) => {
		const moved = value + delta[index];
		const next = snap ? Math.round(moved) : moved;
		return next === 0 ? 0 : next;
	}) as Vec3;
	return setObjectTransform(project, objectId, { position });
};

/** 重置变换到原点（保留名字与姿势）。 */
export const resetObjectTransform = (project: DirectorProject, objectId: string): DirectorProject =>
	setObjectTransform(project, objectId, identityTransform());

/** 换素体：姿势保留，关节越界由求值层按新素体的限位夹紧。 */
export const setCharacterBodyType = (
	project: DirectorProject,
	objectId: string,
	bodyType: DirectorCharacterObject["bodyType"],
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.kind !== "character" || object.bodyType === bodyType ? object : { ...object, bodyType },
	);

/** 换配色。 */
export const setCharacterColor = (
	project: DirectorProject,
	objectId: string,
	color: string,
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.kind !== "character" || object.color === color ? object : { ...object, color },
	);

/** 切到某个姿势预设；`posePresetId` 同步写回，便于面板高亮。 */
export const setCharacterPose = (
	project: DirectorProject,
	objectId: string,
	posePresetId: string,
): DirectorProject => {
	const preset = posePresetOf(posePresetId);
	if (!preset) return project;
	return mapObject(project, objectId, (object) =>
		object.kind !== "character"
			? object
			: {
					...object,
					characterRig: {
						...object.characterRig,
						posePresetId,
						controls: poseFromPreset(preset),
					},
				},
	);
};

/** 手动调关节：写入后预设判定转为自定义。 */
export const setCharacterControls = (
	project: DirectorProject,
	objectId: string,
	controls: PoseControls,
): DirectorProject =>
	mapObject(project, objectId, (object) => {
		if (object.kind !== "character") return object;
		const merged = { ...object.characterRig.controls, ...controls };
		return {
			...object,
			characterRig: { ...object.characterRig, posePresetId: "", controls: merged },
		};
	});

/** 改单个姿势通道的值；值原样写入（求值层负责限位），便于滑杆实时跟手。 */
export const setCharacterChannel = (
	project: DirectorProject,
	objectId: string,
	channel: string,
	value: number,
): DirectorProject => setCharacterControls(project, objectId, { [channel]: value });

/** 道具换几何体。 */
export const setPropGeometry = (
	project: DirectorProject,
	objectId: string,
	geometryType: GeometryKind,
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.kind !== "prop" || object.geometryType === geometryType
			? object
			: { ...object, geometryType },
	);

/** 道具换颜色。 */
export const setPropColor = (
	project: DirectorProject,
	objectId: string,
	color: string,
): DirectorProject =>
	mapObject(project, objectId, (object) =>
		object.kind !== "prop" || object.color === color ? object : { ...object, color },
	);

/** 改场景设置，逐项按限位夹紧。 */
/**
 * 设置或清除当前全景图。
 *
 * 只改这一个键：素材表、对象、机位都不动——清掉全景图不该顺手删素材。
 */
export const setPanorama = (
	project: DirectorProject,
	panorama: DirectorProject["panorama"],
): DirectorProject => ({ ...project, panorama });
export const setScene = (
	project: DirectorProject,
	patch: Partial<SceneSettings>,
): DirectorProject => {
	const next: SceneSettings = { ...project.scene, ...patch };
	const clamped: SceneSettings = {
		...next,
		groundHeight: clampToRange(next.groundHeight, sceneLimits.groundHeight, 0),
		groundOpacity: clampToRange(next.groundOpacity, sceneLimits.groundOpacity, 1),
		panoramaYaw: clampToRange(next.panoramaYaw, sceneLimits.panoramaYaw, 0),
		panoramaRadius: clampToRange(next.panoramaRadius, sceneLimits.panoramaRadius, 60),
		scale: clampToRange(next.scale, sceneLimits.characterScale, 1),
	};
	return { ...project, scene: clamped };
};

/**
 * 机位在场景里的替身对象。
 *
 * 机位的真实位置只存在 `project.cameras[].transform` 一处；这个替身只是
 * 让它能在场景树里被看见、被点选。凡是改机位的地方都要同步它，
 * 否则场景里会留下一个停在旧位置的空壳。
 */
const cameraProxyOf = (project: DirectorProject, cameraId: string) =>
	project.objects.find(
		(object): object is DirectorCameraObject =>
			object.kind === "camera" && object.linkedCameraId === cameraId,
	);

/** 把机位的当前位置/名称同步到替身对象。 */
const syncCameraProxy = (objects: DirectorObject[], camera: DirectorCamera): DirectorObject[] =>
	objects.map((object) =>
		object.kind === "camera" && object.linkedCameraId === camera.id
			? {
					...object,
					name: camera.name,
					transform: {
						...object.transform,
						position: [...camera.transform.position] as Vec3,
						rotation: [...camera.transform.rotation] as Vec3,
					},
				}
			: object,
	);

/** 新增机位：位置在当前机位旁边错开，避免两台机位完全重叠看不出来。 */
export const addCamera = (
	project: DirectorProject,
	options: { position?: Vec3; fov?: number } = {},
): DirectorProject => {
	const count = project.cameras.length + 1;
	const camera: DirectorCamera = {
		id: nextObjectId(
			project.cameras.map((item) => item.id),
			"cam_",
			count,
		),
		name: `机位${count}`,
		fov: clampToRange(options.fov ?? 50, sceneLimits.cameraFov, 50),
		targetMode: "manual",
		target: [0, 1.05, 0],
		transform: identityTransform(options.position ?? [count * 1.2, 1.55, 5.4]),
	};
	// 生成场景替身：没有它，新机位在场景树里根本看不见。
	const proxy: DirectorCameraObject = {
		id: nextObjectId(
			project.objects.map((object) => object.id),
			"cam_object_",
			project.objects.filter((object) => object.kind === "camera").length + 1,
		),
		name: camera.name,
		kind: "camera",
		visible: true,
		locked: false,
		linkedCameraId: camera.id,
		transform: identityTransform([...camera.transform.position] as Vec3),
	};
	return {
		...project,
		cameras: [...project.cameras, camera],
		objects: [...project.objects, proxy],
		activeCameraId: camera.id,
	};
};

/** 复制一个场景对象，供导演台的 Ctrl/Cmd+C、V 使用。 */
export const duplicateObject = (project: DirectorProject, objectId: string): DirectorProject => {
	const source = project.objects.find((object) => object.id === objectId);
	if (!source) return project;
	const position: Vec3 = [
		source.transform.position[0] + placementStep,
		source.transform.position[1],
		source.transform.position[2],
	];
	const name = `${source.name} 副本`;

	if (source.kind === "camera") {
		const sourceCamera = project.cameras.find((camera) => camera.id === source.linkedCameraId);
		if (!sourceCamera) return project;
		const cameraId = nextObjectId(
			project.cameras.map((camera) => camera.id),
			"cam_",
			project.cameras.length + 1,
		);
		const cameraObjectId = nextObjectId(
			project.objects.map((object) => object.id),
			"cam_object_",
			project.objects.filter((object) => object.kind === "camera").length + 1,
		);
		const camera: DirectorCamera = {
			...sourceCamera,
			id: cameraId,
			name,
			transform: { ...sourceCamera.transform, position },
		};
		const cameraObject: DirectorCameraObject = {
			...source,
			id: cameraObjectId,
			name,
			linkedCameraId: cameraId,
			transform: { ...source.transform, position },
		};
		return {
			...project,
			cameras: [...project.cameras, camera],
			objects: [...project.objects, cameraObject],
			activeCameraId: cameraId,
		};
	}

	const prefix = source.kind === "character" ? "char_copy_" : "obj_copy_";
	const clone: DirectorObject = {
		...source,
		id: nextObjectId(
			project.objects.map((object) => object.id),
			prefix,
			project.objects.filter((object) => object.kind === source.kind).length + 1,
		),
		name,
		transform: { ...source.transform, position },
	};
	return { ...project, objects: [...project.objects, clone] };
};

/** 改机位；FOV 按限位夹紧，位置与名称同步到场景替身。 */
export const updateCamera = (
	project: DirectorProject,
	cameraId: string,
	patch: Partial<DirectorCamera>,
): DirectorProject => {
	let changed = false;
	let updated: DirectorCamera | undefined;
	const cameras = project.cameras.map((camera) => {
		if (camera.id !== cameraId) return camera;
		const next: DirectorCamera = {
			...camera,
			...patch,
			fov: clampToRange(patch.fov ?? camera.fov, sceneLimits.cameraFov, camera.fov),
		};
		if (next.targetMode === "manual") next.targetObjectId = undefined;
		changed = true;
		updated = next;
		return next;
	});
	if (!changed || !updated) return project;
	return { ...project, cameras, objects: syncCameraProxy(project.objects, updated) };
};

/** 删除机位；最后一个机位不允许删（没有机位就没法出图）。 */
export const removeCamera = (project: DirectorProject, cameraId: string): DirectorProject => {
	if (project.cameras.length <= 1) return project;
	const cameras = project.cameras.filter((camera) => camera.id !== cameraId);
	if (cameras.length === project.cameras.length) return project;
	const proxy = cameraProxyOf(project, cameraId);
	return {
		...project,
		cameras,
		objects: proxy ? project.objects.filter((object) => object.id !== proxy.id) : project.objects,
		activeCameraId:
			project.activeCameraId === cameraId ? (cameras[0]?.id ?? null) : project.activeCameraId,
	};
};

/** 切当前机位。 */
export const setActiveCamera = (project: DirectorProject, cameraId: string): DirectorProject => {
	if (!project.cameras.some((camera) => camera.id === cameraId)) return project;
	return project.activeCameraId === cameraId ? project : { ...project, activeCameraId: cameraId };
};

/* ------------------------------- 群众阵列 ------------------------------- */

/**
 * 阵列成员 —— 保持 `project.objects` 里的先后顺序。
 *
 * 不按 id 排序：id 只是编号，`char_100` 在字典序里会排到 `char_20` 前面，
 * 那样一调规模成员就会换位。创建顺序才是稳定的行优先顺序。
 */
const crowdMembers = (project: DirectorProject, crowdId: string): DirectorCharacterObject[] =>
	project.objects.filter(
		(object): object is DirectorCharacterObject =>
			object.kind === "character" && object.crowdId === crowdId,
	);

/**
 * 阵列的编排记录。
 *
 * 旧数据可能只有成员的 `crowdId` 而没有记录（那时 `crowds` 这个键还不存在），
 * 这里按成员现况补一条，保证「调规模」不会把人弄丢。
 */
const crowdRecordOf = (project: DirectorProject, crowdId: string): DirectorCrowd | undefined => {
	const existing = project.crowds.find((crowd) => crowd.id === crowdId);
	if (existing) return existing;
	const members = crowdMembers(project, crowdId);
	const first = members[0];
	if (!first) return undefined;
	// 按最接近正方形的方阵还原：行列数不可知，但重排时形状不会突变。
	const columns = Math.max(1, Math.ceil(Math.sqrt(members.length)));
	return createCrowdRecord(crowdId, {
		rows: Math.ceil(members.length / columns),
		columns,
		bodyType: first.bodyType,
		position: [...first.transform.position] as Vec3,
	});
};

/** 所有阵列及其成员，供面板与时间轴使用。 */
export const crowdsOf = (
	project: DirectorProject,
): { crowd: DirectorCrowd; members: DirectorCharacterObject[] }[] => {
	const ids = new Set(project.crowds.map((crowd) => crowd.id));
	for (const object of project.objects) {
		if (object.kind === "character" && object.crowdId) ids.add(object.crowdId);
	}
	return [...ids].map((id) => ({
		crowd: crowdRecordOf(project, id) ?? createCrowdRecord(id),
		members: crowdMembers(project, id),
	}));
};

/** 下一个可用的阵列 id。 */
const nextCrowdId = (project: DirectorProject): string => {
	const used = new Set(project.crowds.map((crowd) => crowd.id));
	for (const object of project.objects) {
		if (object.kind === "character" && object.crowdId) used.add(object.crowdId);
	}
	let index = 1;
	while (used.has(`crowd_${index}`)) index += 1;
	return `crowd_${index}`;
};

/**
 * 新增一个群众阵列。
 *
 * 成员就是普通角色对象，只是多了 `crowdId`：既能单独点选、单独调姿势，
 * 又能在时间轴上用 `targetType: "crowd"` 的一整条轨道一起动。
 */
export const addCrowd = (
	project: DirectorProject,
	options: {
		rows?: number;
		columns?: number;
		spacing?: number;
		position?: Vec3;
		bodyType?: DirectorCharacterObject["bodyType"];
	} = {},
): DirectorProject => {
	const crowd = createCrowdRecord(nextCrowdId(project), {
		rows:
			options.rows === undefined ? undefined : clampToRange(options.rows, sceneLimits.crowdRows, 3),
		columns:
			options.columns === undefined
				? undefined
				: clampToRange(options.columns, sceneLimits.crowdColumns, 3),
		spacing:
			options.spacing === undefined
				? undefined
				: clampToRange(options.spacing, sceneLimits.crowdSpacing, 1.2),
		position: options.position,
		bodyType: options.bodyType,
	});
	// 逐个追加：`createCharacter` 按现有角色数取名与配色，一次算完会重名重色。
	// 阵列位置由 `crowd.position` 决定（「锚点 + 网格偏移」是 crowd.ts 的既有约定），这里不动它。
	let next: DirectorProject = { ...project, crowds: [...project.crowds, crowd] };
	for (const position of crowdMemberPositions(crowd)) {
		const character = createCharacter(next, crowd.bodyType, position, {
			crowdId: crowd.id,
			crowdLabel: crowd.label,
		});
		next = { ...next, objects: [...next.objects, character] };
	}
	return next;
};

/**
 * 调整阵列的行列、间距、素体或锚点。
 *
 * 多退少补成员 → 按新网格整体重排 → 同步标签与素体，三件事必须一起做：
 * 位置和成员数一旦不同步，下一次调整就会把阵列越排越乱。
 */
export const resizeCrowd = (
	project: DirectorProject,
	crowdId: string,
	patch: {
		rows?: number;
		columns?: number;
		spacing?: number;
		position?: Vec3;
		bodyType?: DirectorCharacterObject["bodyType"];
	},
): DirectorProject => {
	const record = crowdRecordOf(project, crowdId);
	if (!record) return project;
	const nextCrowd: DirectorCrowd = {
		...record,
		rows: clampToRange(patch.rows ?? record.rows, sceneLimits.crowdRows, record.rows),
		columns: clampToRange(
			patch.columns ?? record.columns,
			sceneLimits.crowdColumns,
			record.columns,
		),
		spacing: clampToRange(
			patch.spacing ?? record.spacing,
			sceneLimits.crowdSpacing,
			record.spacing,
		),
		position: patch.position ?? record.position,
		bodyType: patch.bodyType ?? record.bodyType,
	};
	nextCrowd.label = crowdLabel(nextCrowd.rows, nextCrowd.columns);

	const positions = crowdMemberPositions(nextCrowd);
	const members = crowdMembers(project, crowdId);
	const kept = members.slice(0, positions.length);
	const dropped = new Set(members.slice(positions.length).map((member) => member.id));

	let next: DirectorProject = {
		...project,
		crowds: project.crowds.some((crowd) => crowd.id === crowdId)
			? project.crowds.map((crowd) => (crowd.id === crowdId ? nextCrowd : crowd))
			: [...project.crowds, nextCrowd],
	};
	if (dropped.size > 0) {
		next = {
			...next,
			objects: next.objects.filter(
				(object) => !(object.kind === "character" && dropped.has(object.id)),
			),
		};
	}

	const assignment = new Map<string, Vec3>();
	kept.forEach((member, index) => {
		const position = positions[index];
		if (position) assignment.set(member.id, position);
	});
	for (let index = kept.length; index < positions.length; index += 1) {
		const position = positions[index];
		if (!position) continue;
		const character = createCharacter(next, nextCrowd.bodyType, position, {
			crowdId,
			crowdLabel: nextCrowd.label,
		});
		next = { ...next, objects: [...next.objects, character] };
		assignment.set(character.id, position);
	}

	return {
		...next,
		objects: next.objects.map((object) => {
			if (object.kind !== "character") return object;
			const position = assignment.get(object.id);
			if (!position) return object;
			return {
				...object,
				crowdLabel: nextCrowd.label,
				bodyType: nextCrowd.bodyType,
				transform: { ...object.transform, position: [...position] as Vec3 },
			};
		}),
	};
};

/**
 * 删除整个阵列及全部成员。
 *
 * 成员和记录一起删：留下孤儿角色会变成「看得见但在阵列面板里消失了」，
 * 比直接删掉更让人困惑。顺带清掉指向它们的机位注视目标与时间轴轨道。
 */
export const removeCrowd = (project: DirectorProject, crowdId: string): DirectorProject => {
	const memberIds = new Set(crowdMembers(project, crowdId).map((member) => member.id));
	const hasRecord = project.crowds.some((crowd) => crowd.id === crowdId);
	if (memberIds.size === 0 && !hasRecord) return project;
	return {
		...project,
		crowds: project.crowds.filter((crowd) => crowd.id !== crowdId),
		objects: project.objects.filter(
			(object) => !(object.kind === "character" && memberIds.has(object.id)),
		),
		cameras: project.cameras.map((camera) =>
			camera.targetObjectId && memberIds.has(camera.targetObjectId)
				? { ...camera, targetMode: "manual", targetObjectId: undefined }
				: camera,
		),
		timeline: {
			...project.timeline,
			tracks: project.timeline.tracks.filter(
				(track) => track.targetId !== crowdId && !memberIds.has(track.targetId),
			),
		},
	};
};

/* ------------------------------- 模型素材 ------------------------------- */

/** 下一个可用的素材 id（`asset_01` 起）。 */
export const nextAssetId = (project: DirectorProject): string =>
	nextObjectId(
		project.assets.map((asset) => asset.id),
		"asset_",
	);

/**
 * 登记一条本地模型素材。
 *
 * 这里只写元数据 —— 二进制由调用方先存进 asset-store。
 * 顺序刻意如此：存储失败就不该留下一条指向空文件的素材记录。
 */
export const addModelAsset = (
	project: DirectorProject,
	options: { fileName: string; name?: string },
): DirectorProject => {
	const asset: DirectorAsset = {
		id: nextAssetId(project),
		name: options.name ?? stripFileExtension(options.fileName),
		fileName: options.fileName,
		kind: "prop",
		sourceType: "model",
		url: "",
		assetSource: "local",
	};
	return { ...project, assets: [...project.assets, asset] };
};

/**
 * 重新导入模型文件：只更新文件名，其他一律继承。
 *
 * 上游的语义是「模型文件只保存在原导入设备，重新导入后继承之前模型数据」：
 * 素材 id 不变，场景里引用它的对象、名字、变换都不用重新摆一遍。
 * 二进制由调用方写进 asset-store 的同一个 id 下。
 */
export const replaceModelAssetFile = (
	project: DirectorProject,
	assetId: string,
	fileName: string,
): DirectorProject => {
	if (!project.assets.some((asset) => asset.id === assetId)) return project;
	return {
		...project,
		assets: project.assets.map((asset) => (asset.id === assetId ? { ...asset, fileName } : asset)),
	};
};

/** 把素材摆进场景，错开摆放避免叠在同一个点上。 */
export const addModelProp = (
	project: DirectorProject,
	assetId: string,
	position?: Vec3,
): DirectorProject => {
	const asset = project.assets.find((item) => item.id === assetId);
	if (!asset) return project;
	const count = project.objects.filter(
		(object) => object.kind === "prop" && object.assetRefId === assetId,
	).length;
	const prop: DirectorPropObject = {
		id: nextObjectId(
			project.objects.map((object) => object.id),
			"prop_",
		),
		name: count === 0 ? asset.name : `${asset.name} ${count + 1}`,
		kind: "prop",
		visible: true,
		locked: false,
		assetRefId: assetId,
		transform: identityTransform(position ?? nextFreePosition(project)),
	};
	return { ...project, objects: [...project.objects, prop] };
};

/**
 * 删除素材，连带删掉引用它的场景对象。
 *
 * 留着引用不存在的对象只会渲染成占位方块，用户还得自己找是哪个。
 */
export const removeAsset = (project: DirectorProject, assetId: string): DirectorProject => {
	if (!project.assets.some((asset) => asset.id === assetId)) return project;
	const objectIds = new Set(
		project.objects
			.filter((object) => object.kind === "prop" && object.assetRefId === assetId)
			.map((object) => object.id),
	);
	return {
		...project,
		assets: project.assets.filter((asset) => asset.id !== assetId),
		objects: project.objects.filter((object) => !objectIds.has(object.id)),
		cameras: project.cameras.map((camera) =>
			camera.targetObjectId && objectIds.has(camera.targetObjectId)
				? { ...camera, targetMode: "manual", targetObjectId: undefined }
				: camera,
		),
		timeline: {
			...project.timeline,
			tracks: project.timeline.tracks.filter((track) => !objectIds.has(track.targetId)),
		},
	};
};

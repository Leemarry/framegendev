import { describe, expect, it } from "vitest";

import { createDefaultProject, createGeometryProp, type DirectorProject } from "../model/document";
import { posePresetOf } from "../spec/poses";
import {
	addCamera,
	addCharacter,
	addGeometry,
	addModelAsset,
	addModelProp,
	characterOf,
	propOf,
	removeCamera,
	removeObject,
	renameObject,
	replaceModelAssetFile,
	resetObjectTransform,
	setActiveCamera,
	setCharacterBodyType,
	setCharacterChannel,
	setCharacterColor,
	setCharacterPose,
	setObjectLocked,
	setObjectTransform,
	setObjectVisible,
	setPropColor,
	setPropGeometry,
	setScene,
	translateObject,
	updateCamera,
} from "./project-operations";

/** 只保留一个角色的空项目，便于断言。 */
const freshProject = (): DirectorProject => {
	const base = createDefaultProject();
	const character = base.objects.find((object) => object.kind === "character");
	if (!character) throw new Error("默认项目缺少角色");
	return { ...base, objects: [character], cameras: base.cameras };
};

const characterId = (project: DirectorProject): string => {
	const character = project.objects.find((object) => object.kind === "character");
	if (!character) throw new Error("项目里没有角色");
	return character.id;
};

describe("角色操作", () => {
	it("新增角色顺延 id、名字与配色", () => {
		const project = addCharacter(freshProject());
		const characters = project.objects.filter((object) => object.kind === "character");
		expect(characters).toHaveLength(2);
		const ids = new Set(characters.map((object) => object.id));
		expect(ids.size).toBe(2);
		const colors = new Set(characters.map((object) => (object as { color: string }).color));
		expect(colors.size).toBe(2);
	});

	it("换素体保留姿势，只换比例", () => {
		const project = setCharacterPose(freshProject(), characterId(freshProject()), "crouch");
		const id = characterId(project);
		const before = characterOf(project, id);
		const next = setCharacterBodyType(project, id, "child");
		const after = characterOf(next, id);
		expect(after?.bodyType).toBe("child");
		expect(after?.characterRig.controls).toEqual(before?.characterRig.controls);
	});

	it("换配色只改颜色", () => {
		const project = freshProject();
		const next = setCharacterColor(project, characterId(project), "#ff0000");
		expect(characterOf(next, characterId(project))?.color).toBe("#ff0000");
	});

	it("选姿势预设会写入预设的关节值", () => {
		const project = freshProject();
		const id = characterId(project);
		const next = setCharacterPose(project, id, "t-pose");
		const rig = characterOf(next, id)?.characterRig;
		expect(rig?.posePresetId).toBe("t-pose");
		expect(rig?.controls).toEqual(posePresetOf("t-pose")?.controls);
	});

	it("手动调通道后预设标记被清空", () => {
		const project = freshProject();
		const id = characterId(project);
		const posed = setCharacterPose(project, id, "stand");
		const tweaked = setCharacterChannel(posed, id, "head.pitch", 15);
		const rig = characterOf(tweaked, id)?.characterRig;
		expect(rig?.posePresetId).toBe("");
		expect(rig?.controls["head.pitch"]).toBe(15);
	});

	it("对非角色调用角色操作是空操作", () => {
		const project = addGeometry(freshProject(), "box");
		const propId = project.objects[project.objects.length - 1]?.id ?? "";
		expect(setCharacterColor(project, propId, "#123456")).toBe(project);
		expect(setCharacterPose(project, propId, "run")).toBe(project);
	});
});

describe("道具操作", () => {
	it("新增几何体带默认颜色与种类", () => {
		const project = addGeometry(freshProject(), "sphere");
		const prop = project.objects.find((object) => object.kind === "prop");
		expect(prop?.kind).toBe("prop");
		expect(propOf(project, prop?.id ?? "")?.geometryType).toBe("sphere");
		expect(propOf(project, prop?.id ?? "")?.color).toBe("#d7e7ff");
	});

	it("换几何体与换颜色互不影响", () => {
		const project = addGeometry(freshProject(), "box");
		const propId = project.objects[project.objects.length - 1]?.id ?? "";
		const sphere = setPropGeometry(project, propId, "sphere");
		expect(propOf(sphere, propId)?.geometryType).toBe("sphere");
		expect(propOf(sphere, propId)?.color).toBe("#d7e7ff");
		const red = setPropColor(sphere, propId, "#ff0000");
		expect(propOf(red, propId)?.color).toBe("#ff0000");
		expect(propOf(red, propId)?.geometryType).toBe("sphere");
	});

	// 上游语义：重新导入后继承之前模型数据 —— 素材 id、名字、场景里的对象都不换。
	it("重新导入模型文件只换文件名，素材与场景对象都继承", () => {
		const withAsset = addModelAsset(freshProject(), { fileName: "chair.fbx", name: "椅子" });
		const assetId = withAsset.assets.find((asset) => asset.kind === "prop")?.id ?? "";
		const placed = addModelProp(withAsset, assetId);
		const reimported = replaceModelAssetFile(placed, assetId, "CHAIR.glb");

		const asset = reimported.assets.find((item) => item.id === assetId);
		expect(asset?.fileName).toBe("CHAIR.glb");
		expect(asset?.name).toBe("椅子");
		expect(reimported.assets).toHaveLength(placed.assets.length);
		expect(reimported.objects).toEqual(placed.objects);
	});

	it("重新导入不存在的素材时原样返回", () => {
		const project = freshProject();
		expect(replaceModelAssetFile(project, "asset_99", "x.obj")).toBe(project);
	});
});

describe("删除与引用清理", () => {
	it("删除对象同时清掉时间轴轨道与机位注视引用", () => {
		const project = freshProject();
		const id = characterId(project);
		const withTrack: DirectorProject = {
			...project,
			cameras: project.cameras.map((camera) => ({
				...camera,
				targetMode: "object" as const,
				targetObjectId: id,
			})),
			timeline: {
				...project.timeline,
				tracks: [
					{
						targetType: "object",
						targetId: id,
						property: "position",
						keyframes: [],
					},
				],
			},
		};
		const next = removeObject(withTrack, id);
		expect(next.objects).toHaveLength(0);
		expect(next.timeline.tracks).toHaveLength(0);
		expect(next.cameras.every((camera) => camera.targetMode === "manual")).toBe(true);
		expect(next.cameras.every((camera) => camera.targetObjectId === undefined)).toBe(true);
	});

	it("删除不存在的对象不改数据", () => {
		const project = freshProject();
		expect(removeObject(project, "missing")).toBe(project);
	});
});

describe("列表与变换", () => {
	it("改名去空格，空名字不写入", () => {
		const project = addGeometry(freshProject(), "box");
		const propId = project.objects[project.objects.length - 1]?.id ?? "";
		expect(renameObject(project, propId, "  桌子  ").objects.at(-1)?.name).toBe("桌子");
		expect(renameObject(project, propId, "   ")).toBe(project);
	});

	it("可见与锁定互相独立", () => {
		const project = freshProject();
		const id = characterId(project);
		const hidden = setObjectVisible(project, id, false);
		expect(hidden.objects[0]?.visible).toBe(false);
		expect(hidden.objects[0]?.locked).toBe(false);
		const locked = setObjectLocked(hidden, id, true);
		expect(locked.objects[0]?.locked).toBe(true);
		expect(locked.objects[0]?.visible).toBe(false);
	});

	it("角色缩放按 0.2–3 夹紧，其他对象不夹紧", () => {
		const project = freshProject();
		const id = characterId(project);
		const scaled = setObjectTransform(project, id, { scale: [10, 10, 10] });
		expect(scaled.objects[0]?.transform.scale).toEqual([3, 3, 3]);

		const withProp = addGeometry(freshProject(), "box");
		const propId = withProp.objects[withProp.objects.length - 1]?.id ?? "";
		const propScaled = setObjectTransform(withProp, propId, { scale: [10, 10, 10] });
		expect(propOf(propScaled, propId)?.transform.scale).toEqual([10, 10, 10]);
	});

	it("平移在开启吸附时贴到 1 米网格，且不产生负零", () => {
		const project = freshProject();
		const id = characterId(project);
		const snapped = translateObject(
			{ ...project, scene: { ...project.scene, snapToGrid: true } },
			id,
			[1.37, 0, -0.2],
		);
		const position = snapped.objects[0]?.transform.position ?? [];
		expect(position).toEqual([1, 0, 0]);
		expect(Object.is(position[1], 0)).toBe(true);
		expect(Object.is(position[2], 0)).toBe(true);
	});

	it("关闭吸附时保留小数", () => {
		const project = freshProject();
		const id = characterId(project);
		const moved = translateObject(project, id, [0.25, 0, 0.5]);
		expect(moved.objects[0]?.transform.position).toEqual([0.25, 0, 0.5]);
	});

	it("重置变换回到原点并保留姿势", () => {
		const project = setCharacterPose(freshProject(), characterId(freshProject()), "walk");
		const id = characterId(project);
		const moved = translateObject(project, id, [3, 0, 4]);
		const reset = resetObjectTransform(moved, id);
		expect(reset.objects[0]?.transform.position).toEqual([0, 0, 0]);
		expect(characterOf(reset, id)?.characterRig.posePresetId).toBe("walk");
	});

	it("相同值的变换不产生新对象（避免无意义重渲染）", () => {
		const project = freshProject();
		const id = characterId(project);
		const same = setObjectTransform(project, id, { position: [0, 0, 0] });
		expect(same).toBe(project);
	});
});

describe("场景设置", () => {
	it("越界值按限位夹紧", () => {
		const project = setScene(freshProject(), {
			groundHeight: 99,
			groundOpacity: -3,
			panoramaRadius: 5,
			scale: 99,
		});
		expect(project.scene.groundHeight).toBe(5);
		expect(project.scene.groundOpacity).toBe(0);
		expect(project.scene.panoramaRadius).toBe(10);
		expect(project.scene.scale).toBe(3);
	});

	it("布尔开关原样写入", () => {
		const project = setScene(freshProject(), { showGrid: false, snapToGrid: true });
		expect(project.scene.showGrid).toBe(false);
		expect(project.scene.snapToGrid).toBe(true);
	});
});

describe("机位操作", () => {
	it("新增机位自动成为当前机位，id 不重复", () => {
		const project = addCamera(freshProject());
		expect(project.cameras).toHaveLength(2);
		expect(new Set(project.cameras.map((camera) => camera.id)).size).toBe(2);
		expect(project.activeCameraId).toBe(project.cameras[1]?.id);
	});

	it("FOV 写入时夹紧到 10–120", () => {
		const project = freshProject();
		const cameraId = project.cameras[0]?.id ?? "";
		expect(updateCamera(project, cameraId, { fov: 500 }).cameras[0]?.fov).toBe(120);
		expect(updateCamera(project, cameraId, { fov: 1 }).cameras[0]?.fov).toBe(10);
	});

	it("改回手动后清空注视目标", () => {
		const project = freshProject();
		const cameraId = project.cameras[0]?.id ?? "";
		const tracked = updateCamera(project, cameraId, {
			targetMode: "object",
			targetObjectId: characterId(project),
		});
		expect(tracked.cameras[0]?.targetObjectId).toBeDefined();
		const manual = updateCamera(tracked, cameraId, { targetMode: "manual" });
		expect(manual.cameras[0]?.targetObjectId).toBeUndefined();
	});

	it("最后一个机位不允许删除", () => {
		const project = freshProject();
		expect(removeCamera(project, project.cameras[0]?.id ?? "")).toBe(project);
	});

	it("删除当前机位后自动切到剩余机位", () => {
		const withTwo = addCamera(freshProject());
		const active = withTwo.activeCameraId ?? "";
		const next = removeCamera(withTwo, active);
		expect(next.cameras).toHaveLength(1);
		expect(next.activeCameraId).toBe(next.cameras[0]?.id);
	});

	it("只能切到存在的机位", () => {
		const project = freshProject();
		expect(setActiveCamera(project, "missing")).toBe(project);
		expect(setActiveCamera(project, project.cameras[0]?.id ?? "").activeCameraId).toBe(
			project.cameras[0]?.id,
		);
	});
});

describe("几何体工厂协同", () => {
	it("createGeometryProp 生成的 id 不会与现有对象冲突", () => {
		const project = freshProject();
		const first = createGeometryProp(project, "box");
		const withFirst: DirectorProject = { ...project, objects: [...project.objects, first] };
		const second = createGeometryProp(withFirst, "box");
		expect(second.id).not.toBe(first.id);
	});
});

describe("新增对象的落位", () => {
	/** 默认场景的主角就在原点，这正是「加了角色却看不见」的现场。 */
	it("新角色不和已有对象叠在同一个点上", () => {
		const project = addCharacter(freshProject());
		const positions = project.objects.map((object) => object.transform.position);
		expect(positions).toHaveLength(2);
		const [first, second] = positions;
		expect(
			Math.hypot(first![0] - second![0], first![1] - second![1], first![2] - second![2]),
		).toBeGreaterThan(0.6);
	});

	it("连续加多个角色，彼此都不重合", () => {
		let project = freshProject();
		for (let index = 0; index < 4; index += 1) project = addCharacter(project);
		const positions = project.objects.map((object) => object.transform.position);
		for (let a = 0; a < positions.length; a += 1) {
			for (let b = a + 1; b < positions.length; b += 1) {
				const [ax, ay, az] = positions[a]!;
				const [bx, by, bz] = positions[b]!;
				expect(Math.hypot(ax - bx, ay - by, az - bz)).toBeGreaterThan(0.6);
			}
		}
	});

	it("新几何体同样避开已有对象", () => {
		const project = addGeometry(freshProject(), "box");
		const [, added] = project.objects;
		expect(added?.transform.position).not.toEqual([0, 0, 0]);
	});

	it("显式给了位置就照给的来，不被自动落位覆盖", () => {
		const project = addCharacter(freshProject(), { position: [0, 0, 0] });
		expect(project.objects[1]?.transform.position).toEqual([0, 0, 0]);
	});
});

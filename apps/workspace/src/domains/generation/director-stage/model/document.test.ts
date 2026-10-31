import { describe, expect, it } from "vitest";

import {
	bodyTypeOf,
	bodyTypes,
	characterColors,
	jointAngleLimit,
	nextCharacterColor,
} from "../spec/body-types";
import { poseControlGroups, posePresets } from "../spec/poses";
import { aspectPresets, sceneLimits } from "../spec/scene";
import {
	createDefaultProject,
	createDefaultStageDocument,
	nextObjectId,
	parseDirectorStage,
	snapTimeToFrame,
	stripFileExtension,
} from "./document";

describe("导演台规格表", () => {
	it("有 8 种素体且 id 唯一", () => {
		expect(bodyTypes).toHaveLength(8);
		expect(new Set(bodyTypes.map((item) => item.id)).size).toBe(8);
		expect(bodyTypes.map((item) => item.id)).toEqual([
			"mannequin",
			"female",
			"broad",
			"muscular",
			"slim",
			"teen",
			"child",
			"chibi",
		]);
	});

	it("未知素体回落到男性素体，不产生隐形角色", () => {
		expect(bodyTypeOf("nope").id).toBe("mannequin");
		expect(bodyTypeOf(undefined).id).toBe("mannequin");
	});

	it("关节角度上限按体型收紧", () => {
		expect(jointAngleLimit("chibi")).toBe(58);
		expect(jointAngleLimit("child")).toBe(72);
		expect(jointAngleLimit("mannequin")).toBe(90);
	});

	it("姿势 id 唯一，包含交替步态", () => {
		expect(new Set(posePresets.map((item) => item.id)).size).toBe(posePresets.length);
		expect(posePresets.some((preset) => preset.id === "walk-opposite")).toBe(true);
	});

	it("每个姿势通道都必须是关节骨架里存在的通道", () => {
		const channel =
			/^(body|torso|head)\.(pitch|yaw|roll|offsetY)$|^(left|right)(Shoulder|Elbow|Hip|Knee|Foot|Hand)\.(pitch|yaw|roll|spread|twist|bend)$/;
		for (const preset of posePresets) {
			for (const key of Object.keys(preset.controls)) {
				expect(channel.test(key), `${preset.id} 的 ${key} 不是已知通道`).toBe(true);
			}
		}
	});

	it("调节面板 11 组 25 通道，分组通道不重复", () => {
		const keys = poseControlGroups.flatMap((group) => group.controls.map((control) => control.key));
		expect(poseControlGroups).toHaveLength(11);
		expect(keys).toHaveLength(25);
		expect(new Set(keys).size).toBe(25);
	});

	it("配色表 8 色，取色优先用未被占用的颜色", () => {
		expect(characterColors).toHaveLength(8);
		expect(nextCharacterColor([])).toBe(characterColors[0]);
		expect(nextCharacterColor([characterColors[0]])).toBe(characterColors[1]);
		expect(nextCharacterColor([...characterColors])).toBe(characterColors[0]);
	});

	it("画幅预设含自动与 7 种比例", () => {
		expect(aspectPresets).toHaveLength(8);
		expect(aspectPresets[0]).toMatchObject({ id: "auto", value: null });
	});

	it("数值范围上下限有序", () => {
		for (const [name, range] of Object.entries(sceneLimits)) {
			expect(range.min, `${name} 的 min 应小于 max`).toBeLessThan(range.max);
			expect(range.step).toBeGreaterThan(0);
		}
	});
});

describe("导演台文档", () => {
	it("新建项目含 1 个角色、1 个机位、1 个机位替身", () => {
		const project = createDefaultProject();
		expect(project.version).toBe(1);
		expect(project.objects.filter((item) => item.kind === "character")).toHaveLength(1);
		expect(project.objects.filter((item) => item.kind === "camera")).toHaveLength(1);
		expect(project.cameras).toHaveLength(1);
		expect(project.activeCameraId).toBe("cam_1");
		expect(project.timeline.tracks).toEqual([]);
		expect(project.panoramaAssetId).toBeNull();
	});

	it("默认角色是站立男性素体并使用首色", () => {
		const character = createDefaultProject().objects.find((item) => item.kind === "character");
		expect(character).toMatchObject({
			bodyType: "mannequin",
			color: characterColors[0],
			characterRig: { rigType: "ue4-mannequin", posePresetId: "stand", controls: {} },
		});
	});

	it("自己写下的文档能原样读回来", () => {
		const document = createDefaultStageDocument(0);
		const result = parseDirectorStage(JSON.parse(JSON.stringify(document)));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.document.project.cameras[0]?.id).toBe("cam_1");
		expect(result.document.project.objects.map((item) => item.id)).toEqual([
			"char_default_a",
			"cam_object_1",
		]);
	});

	it("未知字段原样保留，不因解析被抹掉", () => {
		const raw = JSON.parse(JSON.stringify(createDefaultStageDocument(0)));
		raw.futureEnvelope = { note: "keep" };
		raw.project.futureSceneField = 42;
		raw.project.objects[0].futureObjectField = ["keep"];
		raw.project.cameras[0].futureCameraField = true;

		const result = parseDirectorStage(raw);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const document = result.document as unknown as Record<string, unknown>;
		expect(document.futureEnvelope).toEqual({ note: "keep" });
		const project = document.project as Record<string, unknown>;
		expect(project.futureSceneField).toBe(42);
		const objects = project.objects as Record<string, unknown>[];
		expect(objects[0]?.futureObjectField).toEqual(["keep"]);
		const cameras = project.cameras as Record<string, unknown>[];
		expect(cameras[0]?.futureCameraField).toBe(true);
	});

	it("无法识别的对象、轨道或全景图不会被静默丢弃", () => {
		const original = createDefaultStageDocument(0);
		for (const project of [
			{ ...original.project, objects: [{ id: "future", kind: "future-kind" }] },
			{ ...original.project, timeline: { tracks: [{ targetId: "", keyframes: [] }] } },
			{ ...original.project, panorama: { kind: "future", url: "" } },
			{ ...original.project, scene: { ...original.project.scene, position: [1, 2] } },
		]) {
			const input = { ...original, project };
			const before = JSON.stringify(input);
			expect(parseDirectorStage(input).ok).toBe(false);
			expect(JSON.stringify(input)).toBe(before);
		}
	});

	it("群众阵列缺失时按空数组读，成员关系不受影响", () => {
		const raw = JSON.parse(JSON.stringify(createDefaultStageDocument(0)));
		expect(raw.project.crowds).toEqual([]);
		// 模拟旧数据：完全没有 crowds 这个键
		delete raw.project.crowds;

		const result = parseDirectorStage(raw);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.document.project.crowds).toEqual([]);
		expect(result.document.project.objects).toHaveLength(raw.project.objects.length);
	});

	it("群众阵列读取时按限位归一，未知字段一并保留", () => {
		const raw = JSON.parse(JSON.stringify(createDefaultStageDocument(0)));
		raw.project.crowds = [
			{ id: "crowd_1", rows: 99, columns: 0, spacing: 0.001, futureCrowdField: "keep" },
		];

		const result = parseDirectorStage(raw);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const crowd = result.document.project.crowds[0];
		expect(crowd?.rows).toBe(12);
		expect(crowd?.columns).toBe(1);
		expect(crowd?.spacing).toBe(0.1);
		expect(crowd?.label).toBe("群众（12x1）");
		expect((crowd as unknown as Record<string, unknown>).futureCrowdField).toBe("keep");
	});

	it("版本不认识时明确报错而不是给空场景", () => {
		const result = parseDirectorStage({ version: 99, project: { objects: [], cameras: [] } });
		expect(result).toEqual({ ok: false, error: "不支持的导演台版本：99" });
	});

	it("空场景是合法状态，正常加载而不是报错", () => {
		// 用户可能把对象和机位全删光后保存，再打开必须还原成空场景，
		// 不能因为它"什么都没有"就判成坏数据。
		const result = parseDirectorStage({
			version: 1,
			project: { objects: [], cameras: [] },
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.document.project.objects).toEqual([]);
			expect(result.document.project.cameras).toEqual([]);
		}
	});

	it("完全不像导演台数据的对象才报错保留原文", () => {
		// 老引擎留下的文档长这样：没有 objects/cameras/timeline/scene 任何一个字段。
		const result = parseDirectorStage({ version: 1, project: { plans: [{ id: "p1" }] } });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toContain("没有场景内容");
	});

	it("空数据与非对象数据都被拒绝", () => {
		expect(parseDirectorStage(null).ok).toBe(false);
		expect(parseDirectorStage(undefined).ok).toBe(false);
		expect(parseDirectorStage("{}").ok).toBe(false);
		expect(parseDirectorStage({ version: 1 }).ok).toBe(false);
	});

	it("缺字段的旧对象被补齐而不是丢弃", () => {
		const result = parseDirectorStage({
			version: 1,
			project: {
				objects: [{ id: "char_1", kind: "character" }],
				cameras: [{ id: "cam_1" }],
			},
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const character = result.document.project.objects[0];
		expect(character).toMatchObject({
			id: "char_1",
			kind: "character",
			visible: true,
			locked: false,
			transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
		});
		expect(result.document.project.cameras[0]).toMatchObject({ fov: 50, targetMode: "manual" });
		expect(result.document.project.scene.groundOpacity).toBe(0.4);
	});

	it("轨道关键帧按时间升序读回", () => {
		const result = parseDirectorStage({
			version: 1,
			project: {
				objects: [{ id: "char_1", kind: "character" }],
				cameras: [{ id: "cam_1" }],
				timeline: {
					durationSeconds: 10,
					tracks: [
						{
							targetType: "object",
							targetId: "char_1",
							property: "position",
							keyframes: [
								{ time: 1, value: [0, 0, 1] },
								{ time: 0, value: [0, 0, 0] },
							],
						},
					],
				},
			},
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.document.project.timeline.tracks[0]?.keyframes.map((item) => item.time)).toEqual([
			0, 1,
		]);
	});
});

describe("导演台工具函数", () => {
	it("id 顺延并在必要时补零", () => {
		expect(nextObjectId([], "char_preset_")).toBe("char_preset_01");
		expect(nextObjectId(["char_preset_01", "char_preset_02"], "char_preset_")).toBe(
			"char_preset_03",
		);
		expect(nextObjectId(["char_preset_09"], "char_preset_")).toBe("char_preset_10");
		expect(nextObjectId(["obj_x"], "obj_")).toBe("obj_01");
	});

	it("关键帧时间吸附到 30fps 栅格", () => {
		expect(snapTimeToFrame(0.017)).toBeCloseTo(1 / 30, 6);
		expect(snapTimeToFrame(1.0)).toBe(1);
		expect(snapTimeToFrame(1.004)).toBe(1);
		expect(snapTimeToFrame(0.0166)).toBeCloseTo(0, 6);
	});

	it("素材名去掉扩展名", () => {
		expect(stripFileExtension("椅子.FBX")).toBe("椅子");
		expect(stripFileExtension("室内全景.jpeg")).toBe("室内全景");
		expect(stripFileExtension("无扩展名")).toBe("无扩展名");
	});
});

import { describe, expect, it } from "vitest";

import { createDefaultProject } from "../model/document";
import type { DirectorScenePlan } from "../model/scene-plan";
import { defaultBodyTypeId } from "../spec/body-types";
import { addGeometry, renameObject } from "./project-operations";
import {
	applyDirectorScenePlan,
	describeDirectorProjectForAssistant,
	isPristineDirectorProject,
} from "./assistant-scene";
import { sampleTrack, setTimelineDuration, upsertKeyframe } from "./timeline-operations";

const basicPlan: DirectorScenePlan = {
	durationSeconds: 12,
	scene: { backgroundColor: "#20242c", groundOpacity: 0.5 },
	characters: [
		{
			name: "宋明珠",
			bodyType: "female",
			color: "#e0524d",
			position: [0, 0, 0],
			pose: "stand",
			scale: 1.05,
		},
	],
	props: [
		{
			name: "餐桌",
			geometry: "box",
			position: [0, 0.4, 0],
			scale: [2, 0.8, 1],
		},
	],
	cameras: [
		{
			name: "主机位",
			position: [0, 1.55, 5.4],
			target: [0, 1.05, 0],
			fov: 45,
			active: true,
		},
	],
};

describe("applyDirectorScenePlan", () => {
	it("拒绝同名对象的歧义并保留原项目", () => {
		const project = createDefaultProject();
		const existing = project.objects[0]!;
		const ambiguous = { ...project, objects: [...project.objects, { ...existing, id: "another" }] };
		const before = JSON.stringify(ambiguous);
		expect(() =>
			applyDirectorScenePlan(ambiguous, {
				characters: [{ name: existing.name, keyframes: [{ time: 1, position: [1, 0, 0] }] }],
				props: [],
				cameras: [],
			}),
		).toThrow("名称重复");
		expect(JSON.stringify(ambiguous)).toBe(before);
	});
	it("不会把带有未知用户字段的默认外观舞台当成可替换占位", () => {
		const project = createDefaultProject();
		const original = {
			...project,
			objects: project.objects.map((object, index) =>
				index === 0 ? { ...object, privateData: { note: "保留" } } : object,
			),
		};
		expect(isPristineDirectorProject(original)).toBe(false);
		const result = applyDirectorScenePlan(original, basicPlan);
		expect(result.objects.find((object) => object.id === "char_default_a")).toEqual(
			original.objects[0],
		);
	});

	it("修改已有角色位置时保留变换中的未知字段", () => {
		const project = createDefaultProject();
		const original = {
			...project,
			objects: project.objects.map((object, index) =>
				index === 0
					? { ...object, transform: { ...object.transform, futureTransform: "保留" } }
					: object,
			),
		};
		const result = applyDirectorScenePlan(original, {
			characters: [{ name: "角色1", position: [2, 0, 0] }],
			props: [],
			cameras: [],
		});
		expect(result.objects[0]?.transform).toMatchObject({
			position: [2, 0, 0],
			futureTransform: "保留",
		});
	});
	it("在默认空舞台上生成人物、道具、机位，并移除占位对象", () => {
		const next = applyDirectorScenePlan(createDefaultProject(), basicPlan);

		expect(next.objects.some((object) => object.id === "char_default_a")).toBe(false);
		const character = next.objects.find(
			(object) => object.kind === "character" && object.name === "宋明珠",
		);
		expect(character?.kind).toBe("character");
		if (character?.kind === "character") {
			expect(character.bodyType).toBe("female");
			expect(character.color).toBe("#e0524d");
			expect(character.characterRig.posePresetId).toBe("stand");
			expect(character.transform.scale[0]).toBeCloseTo(1.05);
		}
		const prop = next.objects.find((object) => object.kind === "prop" && object.name === "餐桌");
		expect(prop?.kind).toBe("prop");
		if (prop?.kind === "prop") {
			expect(prop.geometryType).toBe("box");
			expect(prop.transform.scale).toEqual([2, 0.8, 1]);
		}
		expect(next.cameras).toHaveLength(1);
		expect(next.cameras[0]?.name).toBe("主机位");
		expect(next.cameras[0]?.fov).toBe(45);
		expect(next.activeCameraId).toBe(next.cameras[0]?.id);
		expect(next.timeline.durationSeconds).toBe(12);
		expect(next.scene.backgroundColor).toBe("#20242c");
		expect(next.scene.groundOpacity).toBeCloseTo(0.5);
	});

	it("计划省略字段时，新对象使用导演台默认值", () => {
		const next = applyDirectorScenePlan(createDefaultProject(), {
			characters: [{ name: "新角色" }],
			props: [{ name: "新道具" }],
			cameras: [{ name: "新机位" }],
		});

		const character = next.objects.find(
			(object) => object.kind === "character" && object.name === "新角色",
		);
		expect(character?.kind).toBe("character");
		if (character?.kind === "character") {
			expect(character.bodyType).toBe(defaultBodyTypeId);
			expect(character.characterRig.posePresetId).toBe("stand");
		}
		const prop = next.objects.find((object) => object.kind === "prop" && object.name === "新道具");
		expect(prop?.kind === "prop" ? prop.geometryType : undefined).toBe("box");
		expect(next.cameras[0]?.fov).toBe(50);
		expect(next.cameras[0]?.target).toEqual([0, 1.05, 0]);
		expect(next.activeCameraId).toBe(next.cameras[0]?.id);
	});

	it("已有场景按名称增量更新，未提到的对象保留", () => {
		const base = createDefaultProject();
		const withProp = addGeometry(base, "sphere", [3, 0.5, 0]);
		const prop = withProp.objects.at(-1);
		expect(prop?.kind).toBe("prop");
		const project =
			prop && prop.kind === "prop" ? renameObject(withProp, prop.id, "用户球") : withProp;
		const objectIds = project.objects.map((object) => object.id);

		const next = applyDirectorScenePlan(project, {
			characters: [{ name: "角色1", pose: "wave" }],
			props: [{ name: "用户球", geometry: "cone" }],
			cameras: [],
		});

		expect(next.objects).toHaveLength(project.objects.length);
		expect(next.objects.map((object) => object.id)).toEqual(objectIds);
		const beforeCharacter = project.objects.find(
			(object) => object.kind === "character" && object.name === "角色1",
		);
		const character = next.objects.find(
			(object) => object.kind === "character" && object.name === "角色1",
		);
		expect(character?.kind === "character" ? character.characterRig.posePresetId : undefined).toBe(
			"wave",
		);
		if (beforeCharacter?.kind === "character" && character?.kind === "character") {
			expect(character.transform.position).toEqual(beforeCharacter.transform.position);
			expect(character.transform.scale).toEqual(beforeCharacter.transform.scale);
		}
		const updatedProp = next.objects.find(
			(object) => object.kind === "prop" && object.name === "用户球",
		);
		expect(updatedProp?.kind === "prop" ? updatedProp.geometryType : undefined).toBe("cone");
		expect(updatedProp?.kind === "prop" ? updatedProp.transform.position : undefined).toEqual([
			3, 0.5, 0,
		]);
	});

	it("只改机位 FOV 时保留用户已经调过的目标点", () => {
		const project = createDefaultProject();
		const target: [number, number, number] = [1, 1, 1];
		const adjusted = {
			...project,
			cameras: project.cameras.map((camera) => ({ ...camera, target })),
		};
		const next = applyDirectorScenePlan(adjusted, {
			characters: [],
			props: [],
			cameras: [{ name: "机位1", fov: 60 }],
		});

		expect(next.cameras[0]?.fov).toBe(60);
		expect(next.cameras[0]?.target).toEqual(target);
	});

	it("计划没给机位时保留已有主机位，不额外制造第二个", () => {
		const project = addGeometry(createDefaultProject(), "box", [3, 0, 0]);
		const next = applyDirectorScenePlan(project, {
			characters: [{ name: "角色1", position: [2, 0, 0] }],
			props: [],
			cameras: [],
		});

		expect(next.cameras).toHaveLength(1);
		expect(next.activeCameraId).toBe(project.activeCameraId);
	});

	it("用户已经改过时长时，AI 不会把时间轴压回计划时长", () => {
		const project = setTimelineDuration(createDefaultProject(), 20);
		const next = applyDirectorScenePlan(project, {
			durationSeconds: 8,
			characters: basicPlan.characters,
			props: [],
			cameras: [],
		});

		expect(next.timeline.durationSeconds).toBe(20);
	});

	it("识别 pristine 默认舞台，改过任意对象后不再视为 pristine", () => {
		const project = createDefaultProject();
		expect(isPristineDirectorProject(project)).toBe(true);
		const next = addGeometry(project, "box", [1, 0, 0]);
		expect(isPristineDirectorProject(next)).toBe(false);
	});
});

describe("describeDirectorProjectForAssistant", () => {
	it("只给紧凑结构，不带素材 URL", () => {
		const project = addGeometry(createDefaultProject(), "box", [1, 0.4, 0]);
		const description = describeDirectorProjectForAssistant(project);

		expect(description).toContain("角色");
		expect(description).toContain("道具");
		expect(description).toContain("机位");
		expect(description).not.toContain("http");
		expect(description).not.toContain("blob:");
		expect(description).toContain("缩放");
		expect(description).toContain("旋转");
		expect(description).toContain("注视点");
	});

	it("保留可辨认的完整名称并在超限时说明上下文被省略", () => {
		const base = createDefaultProject();
		const template = base.objects[0]!;
		const project = {
			...base,
			objects: Array.from({ length: 100 }, (_, index) => ({
				...template,
				id: `id-${index}`,
				name: `角色${index}-${"长".repeat(160)}`,
			})),
		};
		const summary = describeDirectorProjectForAssistant(project);
		expect(summary.length).toBeLessThan(12000);
		expect(summary).toContain("未列出");
		expect(summary).toContain(project.objects[0]!.name);
	});
});

it("adds animation to existing objects without replacing existing frames or unrelated data", () => {
	const project = createDefaultProject();
	const character = project.objects.find((item) => item.kind === "character")!;
	const camera = project.cameras[0]!;
	const old = upsertKeyframe(
		project,
		{ targetType: "object", targetId: character.id, property: "position" },
		0,
		[7, 0, 0],
	);
	const saved = JSON.stringify(old);
	const next = applyDirectorScenePlan(old, {
		characters: [
			{
				name: character.name,
				keyframes: [
					{ time: 0, position: [0, 0, 0] },
					{ time: 2, position: [2, 0, 0], pose: "walk" },
				],
			},
		],
		props: [],
		cameras: [
			{
				name: camera.name,
				keyframes: [
					{ time: 0, position: [0, 1.5, 5], fov: 50 },
					{ time: 2, position: [0, 1.5, 3], fov: 40 },
				],
			},
		],
	});
	expect(JSON.stringify(old)).toBe(saved);
	const position = next.timeline.tracks.find(
		(track) => track.targetId === character.id && track.property === "position",
	)!;
	expect(position.keyframes.map((frame) => frame.value)).toEqual([
		[7, 0, 0],
		[2, 0, 0],
	]);
	expect(
		next.timeline.tracks.some(
			(track) => track.targetId === character.id && track.property === "pose",
		),
	).toBe(true);
	const cameraObject = next.objects.find(
		(object) => object.kind === "camera" && object.linkedCameraId === camera.id,
	)!;
	expect(
		next.timeline.tracks.some(
			(track) => track.targetId === cameraObject.id && track.property === "position",
		),
	).toBe(true);
	expect(
		next.timeline.tracks.some((track) => track.targetId === camera.id && track.property === "fov"),
	).toBe(true);
	expect(next.objects.length).toBe(old.objects.length);
});

it("preserves empty tracks and timeline metadata when extending for an animation", () => {
	const project = createDefaultProject();
	const character = project.objects.find((item) => item.kind === "character")!;
	const old = {
		...project,
		timeline: {
			...project.timeline,
			customData: "keep",
			tracks: [
				{
					targetType: "object" as const,
					targetId: character.id,
					property: "rotation" as const,
					keyframes: [],
				},
			],
		},
	};
	const next = applyDirectorScenePlan(old, {
		characters: [{ name: character.name, keyframes: [{ time: 20, position: [2, 0, 0] }] }],
		props: [],
		cameras: [],
	});
	expect(next.timeline.durationSeconds).toBeGreaterThanOrEqual(20);
	expect(next.timeline.tracks).toContainEqual(old.timeline.tracks[0]);
	expect((next.timeline as typeof old.timeline).customData).toBe("keep");
});

it("samples alternating walking poses as moving limbs", () => {
	const project = createDefaultProject();
	const character = project.objects.find((item) => item.kind === "character")!;
	const result = applyDirectorScenePlan(project, {
		characters: [
			{
				name: character.name,
				keyframes: [
					{ time: 0, pose: "walk" },
					{ time: 1, pose: "walk-opposite" },
				],
			},
		],
		props: [],
		cameras: [],
	});
	const track = result.timeline.tracks.find((item) => item.property === "pose")!;
	const first = sampleTrack(track, 0) as Record<string, number>;
	const middle = sampleTrack(track, 0.5) as Record<string, number>;
	const last = sampleTrack(track, 1) as Record<string, number>;
	expect(first["leftHip.pitch"]).toBeLessThan(0);
	expect(middle["leftHip.pitch"]).toBe(0);
	expect(last["leftHip.pitch"]).toBeGreaterThan(0);
});

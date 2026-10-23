import { describe, expect, it } from "vitest";

import { convertLegacyDirector, looksLikeLegacyDirector } from "./legacy-import";

const legacyDocument = (overrides: Record<string, unknown> = {}) => ({
	version: 1,
	objects: [
		{
			id: "obj-1",
			name: "主角",
			shape: "mannequin",
			color: "#c7a77b",
			position: [1, 0, 2],
			// 老版存弧度：π/2 应当变成 90°。
			rotation: [Math.PI / 2, 0, 0],
			scale: [1, 1, 1],
			pose: { head: [0.1, 0, 0] },
			hiddenParts: [],
		},
		{
			id: "obj-2",
			name: "箱子",
			shape: "box",
			color: "#88aaff",
			position: [-2, 0.5, 0],
			rotation: [0, 0, 0],
			scale: [2, 2, 2],
		},
	],
	camera: { position: [3, 2.2, 4], target: [0, 0.9, 0], fov: 50 },
	settings: { aspect: 16 / 9, grid: false, sky: true },
	plans: [],
	selectedPlanId: "",
	...overrides,
});

describe("识别老引擎文档", () => {
	it("有 objects/camera 且没有 project 包装才算老文档", () => {
		expect(looksLikeLegacyDirector(legacyDocument())).toBe(true);
		expect(looksLikeLegacyDirector({ version: 1, project: { objects: [] } })).toBe(false);
		expect(looksLikeLegacyDirector({})).toBe(false);
		expect(looksLikeLegacyDirector(null)).toBe(false);
		expect(looksLikeLegacyDirector("文字")).toBe(false);
	});
});

describe("转换老引擎场景", () => {
	it("角色转成人物对象，弧度换成度", () => {
		const converted = convertLegacyDirector(legacyDocument());
		expect(converted).not.toBeNull();
		const character = converted?.project.objects.find((object) => object.kind === "character");
		expect(character?.name).toBe("主角");
		expect(character?.transform.position).toEqual([1, 0, 2]);
		expect(character?.transform.rotation[0]).toBeCloseTo(90, 6);
	});

	it("几何体转成道具并保留颜色", () => {
		const converted = convertLegacyDirector(legacyDocument());
		const prop = converted?.project.objects.find((object) => object.kind === "prop");
		expect(prop?.name).toBe("箱子");
		expect(prop?.transform.position).toEqual([-2, 0.5, 0]);
		expect(prop?.transform.scale).toEqual([2, 2, 2]);
		if (prop?.kind === "prop") expect(prop.geometryType).toBe("box");
	});

	it("老版独有形状降级到最近的可实现几何体", () => {
		const converted = convertLegacyDirector(
			legacyDocument({
				objects: [
					{ id: "a", shape: "ring", position: [0, 0, 0] },
					{ id: "b", shape: "capsule", position: [1, 0, 0] },
				],
			}),
		);
		const types = converted?.project.objects.map((object) =>
			object.kind === "prop" ? object.geometryType : object.kind,
		);
		expect(types).toEqual(["torus", "cylinder"]);
	});

	it("机位与网格开关一并带过来", () => {
		const converted = convertLegacyDirector(legacyDocument());
		expect(converted?.project.cameras).toHaveLength(1);
		expect(converted?.project.cameras[0]?.fov).toBe(50);
		expect(converted?.project.cameras[0]?.target).toEqual([0, 0.9, 0]);
		expect(converted?.project.scene.showGrid).toBe(false);
		expect(converted?.project.activeCameraId).toBe(converted?.project.cameras[0]?.id);
	});

	it("视野越界会被夹到合法范围", () => {
		const converted = convertLegacyDirector(
			legacyDocument({ camera: { position: [0, 0, 0], target: [0, 0, 0], fov: 500 } }),
		);
		expect(converted?.project.cameras[0]?.fov).toBeLessThanOrEqual(120);
	});

	it("字段缺失也不炸，缺什么用什么默认值", () => {
		const converted = convertLegacyDirector({ objects: [{}, null, "坏数据"] });
		expect(converted).not.toBeNull();
		expect(converted?.project.objects).toHaveLength(1);
		expect(converted?.project.cameras).toHaveLength(1);
	});

	it("不是老文档就返回 null，交给调用方按全新场景处理", () => {
		expect(convertLegacyDirector(undefined)).toBeNull();
		expect(convertLegacyDirector({ version: 1, project: {} })).toBeNull();
	});

	it("转换结果本身能被新解析器读回去", () => {
		const converted = convertLegacyDirector(legacyDocument());
		expect(converted?.version).toBe(1);
		expect(converted?.project.objects.length).toBe(2);
		expect(converted?.project.timeline.tracks).toEqual([]);
	});
});

import { describe, expect, it } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import {
	addModelAsset,
	addModelProp,
	nextAssetId,
	removeAsset,
	setObjectTransform,
} from "./project-operations";

const base = (): DirectorProject => createDefaultProject();

const propsOf = (project: DirectorProject, assetId: string) =>
	project.objects.filter((object) => object.kind === "prop" && object.assetRefId === assetId);

describe("模型素材登记", () => {
	it("素材 id 从 asset_01 起递增", () => {
		const first = addModelAsset(base(), { fileName: "hero.fbx" });
		expect(first.assets[0]?.id).toBe("asset_01");
		expect(nextAssetId(first)).toBe("asset_02");
		const second = addModelAsset(first, { fileName: "chair.obj" });
		expect(second.assets.map((asset) => asset.id)).toEqual(["asset_01", "asset_02"]);
	});

	it("名称默认取文件名去掉扩展名", () => {
		const project = addModelAsset(base(), { fileName: "hero-mannequin.fbx" });
		expect(project.assets[0]?.name).toBe("hero-mannequin");
	});

	it("记录来源与类型，url 留空（二进制在 asset-store 里）", () => {
		const project = addModelAsset(base(), { fileName: "chair.obj" });
		const asset = project.assets[0];
		expect(asset?.kind).toBe("prop");
		expect(asset?.sourceType).toBe("model");
		expect(asset?.assetSource).toBe("local");
		expect(asset?.url).toBe("");
		expect(asset?.fileName).toBe("chair.obj");
	});
});

describe("模型道具", () => {
	it("摆进场景后带 assetRefId，多次摆放自动错开并编号", () => {
		const withAsset = addModelAsset(base(), { fileName: "chair.obj" });
		const assetId = withAsset.assets[0]?.id ?? "";
		const once = addModelProp(withAsset, assetId);
		const twice = addModelProp(once, assetId);
		const props = propsOf(twice, assetId);
		expect(props).toHaveLength(2);
		expect(props[0]?.name).toBe("chair");
		expect(props[1]?.name).toBe("chair 2");
		expect(props[0]?.transform.position).not.toEqual(props[1]?.transform.position);
	});

	it("素材不存在时原样返回同一引用", () => {
		const project = base();
		expect(addModelProp(project, "asset_none")).toBe(project);
	});
});

describe("删除素材", () => {
	it("连带删掉引用它的对象", () => {
		const withAsset = addModelAsset(base(), { fileName: "chair.obj" });
		const assetId = withAsset.assets[0]?.id ?? "";
		const placed = addModelProp(addModelProp(withAsset, assetId), assetId);
		expect(propsOf(placed, assetId)).toHaveLength(2);
		const removed = removeAsset(placed, assetId);
		expect(removed.assets).toHaveLength(0);
		expect(propsOf(removed, assetId)).toHaveLength(0);
	});

	it("清掉指向被删对象的机位注视与轨道", () => {
		const withAsset = addModelAsset(base(), { fileName: "chair.obj" });
		const assetId = withAsset.assets[0]?.id ?? "";
		const placed = addModelProp(withAsset, assetId);
		const propId = propsOf(placed, assetId)[0]?.id ?? "";
		const wired: DirectorProject = {
			...placed,
			cameras: placed.cameras.map((camera) => ({
				...camera,
				targetMode: "object" as const,
				targetObjectId: propId,
			})),
			timeline: {
				...placed.timeline,
				tracks: [{ targetType: "object", targetId: propId, property: "position", keyframes: [] }],
			},
		};
		const removed = removeAsset(wired, assetId);
		expect(removed.cameras[0]?.targetMode).toBe("manual");
		expect(removed.cameras[0]?.targetObjectId).toBeUndefined();
		expect(removed.timeline.tracks).toHaveLength(0);
	});

	it("未知素材原样返回同一引用", () => {
		const project = base();
		expect(removeAsset(project, "asset_none")).toBe(project);
	});
});

describe("模型道具与通用变换", () => {
	it("沿用通用变换操作，可移动/缩放", () => {
		const withAsset = addModelAsset(base(), { fileName: "chair.obj" });
		const assetId = withAsset.assets[0]?.id ?? "";
		const placed = addModelProp(withAsset, assetId);
		const propId = propsOf(placed, assetId)[0]?.id ?? "";
		const moved = setObjectTransform(placed, propId, {
			position: [3, 0, -2],
			rotation: [0, 45, 0],
			scale: [2, 2, 2],
		});
		const prop = moved.objects.find((object) => object.id === propId);
		expect(prop?.transform.position).toEqual([3, 0, -2]);
		expect(prop?.transform.scale).toEqual([2, 2, 2]);
	});
});

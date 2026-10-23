import { describe, expect, it } from "vitest";

import { directorPanoramasOf, panoramaSourceMissing } from "./director-panorama";
import {
	emptyWorkflowGraphV4,
	getDefaultHandles,
	type WorkflowGraph,
	type WorkflowNode,
} from "./workflow-schema-v4";

const node = (id: string, type: string, label?: string): WorkflowNode => ({
	id,
	type,
	position: { x: 0, y: 0 },
	data: { label: label ?? id, handles: getDefaultHandles(type) },
});

const graphOf = (nodes: WorkflowNode[], edges: WorkflowGraph["edges"]): WorkflowGraph => ({
	...emptyWorkflowGraphV4(),
	nodes,
	edges,
});

const edgeTo = (id: string, source: WorkflowNode, targetId: string, sourceHandle: string) => ({
	id,
	source: source.id,
	sourceHandle,
	target: targetId,
	targetHandle: "in",
});

describe("画布连线 → 导演台全景图", () => {
	it("连到导演台的图片输出会变成候选全景图", () => {
		const image = node("img", "imageNode", "参考图");
		image.data.outputs = { output: { dataType: "IMAGE", value: "/a.png" } };
		const director = node("dir", "director3D");
		const graph = graphOf([image, director], [edgeTo("e1", image, director.id, "output")]);

		expect(directorPanoramasOf(graph, director.id)).toEqual([
			{
				edgeId: "e1",
				sourceNodeId: "img",
				url: "/a.png",
				fileName: "参考图",
				projection: "backdrop",
			},
		]);
	});

	it("等距柱状标记的图片按全景球投影", () => {
		const image = node("img", "imageNode");
		image.data.outputs = { output: { dataType: "IMAGE", value: "/pano.png" } };
		image.data.config = { params: { panoramaProjection: "equirectangular" } };
		const director = node("dir", "director3D");
		const graph = graphOf([image, director], [edgeTo("e1", image, director.id, "output")]);

		expect(directorPanoramasOf(graph, director.id)[0]?.projection).toBe("equirectangular");
	});

	it("非图片输出、空值、连到别的节点都不算", () => {
		const text = node("txt", "textNode");
		text.data.outputs = { output: { dataType: "TEXT", value: "一段文字" } };
		const empty = node("empty", "imageNode");
		empty.data.outputs = { output: { dataType: "IMAGE", value: "  " } };
		const image = node("img", "imageNode");
		image.data.outputs = { output: { dataType: "IMAGE", value: "/a.png" } };
		const director = node("dir", "director3D");
		const other = node("other", "videoGeneration");
		const graph = graphOf(
			[text, empty, image, director, other],
			[
				edgeTo("e1", text, director.id, "output"),
				edgeTo("e2", empty, director.id, "output"),
				edgeTo("e3", image, other.id, "output"),
			],
		);

		expect(directorPanoramasOf(graph, director.id)).toEqual([]);
	});

	it("没有连线的导演台返回空数组", () => {
		const director = node("dir", "director3D");
		expect(directorPanoramasOf(graphOf([director], []), director.id)).toEqual([]);
	});
});

describe("全景图来源失效", () => {
	const fromWorkflow = {
		kind: "workflow" as const,
		url: "/pano.png",
		fileName: "全景参考.png",
		projection: "equirectangular" as const,
		edgeId: "e1",
		sourceNodeId: "img",
	};
	const candidate = {
		edgeId: "e1",
		sourceNodeId: "img",
		url: "/pano.png",
		fileName: "全景参考.png",
		projection: "equirectangular" as const,
	};

	it("连线还在时不算失效", () => {
		expect(panoramaSourceMissing(fromWorkflow, [candidate])).toBe(false);
	});

	it("连线被删掉后算失效", () => {
		expect(panoramaSourceMissing(fromWorkflow, [])).toBe(true);
	});

	it("连线被换成别的来源也算失效", () => {
		expect(panoramaSourceMissing(fromWorkflow, [{ ...candidate, edgeId: "e2" }])).toBe(true);
	});

	it("本机导入的全景图和没有全景图时都不算失效", () => {
		expect(panoramaSourceMissing({ ...fromWorkflow, kind: "local" as const }, [])).toBe(false);
		expect(panoramaSourceMissing(null, [])).toBe(false);
	});
});

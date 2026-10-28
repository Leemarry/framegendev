import { describe, expect, it } from "vitest";
import { workflowNodeRequest, workflowNodeResult } from "./workflow-node-generation";
import { emptyWorkflowGraphV4, getDefaultHandles, type WorkflowNode } from "./workflow-schema-v4";
import type { GenerationModelsResponse, GenerationMessageResponse } from "../api/generation";
import { defaultImageToolSettings } from "./workflow-image-tools";

const node: WorkflowNode = {
	id: "generate",
	type: "imageGeneration",
	position: { x: 0, y: 0 },
	data: {
		label: "图片",
		handles: getDefaultHandles("imageGeneration"),
		config: { modelId: "configured-image", prompt: "日落", params: { assetId: "old-output" } },
	},
};
const catalog: GenerationModelsResponse = {
	families: [],
	versions: [],
	providers: [],
	routes: [],
	models: [
		{
			id: "configured-image",
			kind: "image",
			provider: "local",
			model: "image-model",
			label: "Image",
			adapter: "local",
			docUrl: "",
			async: false,
			supportsReferenceUrls: true,
			params: [],
		},
	],
};
const scope = { projectId: "project", documentId: "doc", workflowId: "flow" };
const response: GenerationMessageResponse = {
	id: "task",
	role: "assistant",
	status: "completed",
	message: "",
	assets: [
		{ kind: "image", url: "/first.png", assetId: "first" },
		{ kind: "image", url: "/second.png" },
	],
	usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, reasoningTokens: 0, cachedTokens: 0 },
};

describe("workflow node generation", () => {
	it("keeps connected video and audio types without changing stored graph data", () => {
		const generator: WorkflowNode = { ...node, type: "videoGeneration" };
		const sources: WorkflowNode[] = ["VIDEO", "AUDIO"].map((dataType) => ({
			id: dataType,
			type: dataType === "VIDEO" ? "videoNode" : "audioNode",
			position: { x: 0, y: 0 },
			data: {
				label: dataType,
				handles: getDefaultHandles(dataType === "VIDEO" ? "videoNode" : "audioNode"),
				outputs: {
					output: {
						dataType: dataType as "VIDEO" | "AUDIO",
						value: dataType === "VIDEO" ? "/clip.mp4" : "/voice.wav",
					},
				},
			},
		}));
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [...sources, generator],
			edges: sources.map((source) => ({
				id: source.id,
				source: source.id,
				sourceHandle: "output",
				target: generator.id,
				targetHandle: "in",
			})),
		};
		const before = JSON.stringify(graph);
		const request = workflowNodeRequest(
			graph,
			generator,
			{ ...catalog, models: [{ ...catalog.models[0]!, kind: "video" }] },
			scope,
		);
		expect(request.referenceUrls).toEqual(["/clip.mp4", "/voice.wav"]);
		expect(request.referenceMedia).toEqual([
			{ kind: "video", role: "reference", url: "/clip.mp4" },
			{ kind: "audio", role: "reference", url: "/voice.wav" },
		]);
		expect(JSON.stringify(graph)).toBe(before);
	});
	it("retains declared frame semantics even when the settings popover was never opened", () => {
		const generator: WorkflowNode = {
			...node,
			type: "videoGeneration",
			data: {
				...node.data,
				config: { modelId: "h3", prompt: "转身", params: { videoMode: "text", width: 1024 } },
			},
		};
		const source: WorkflowNode = {
			...node,
			id: "reference",
			type: "imageNode",
			data: {
				label: "首帧",
				handles: getDefaultHandles("imageNode"),
				outputs: { output: { dataType: "IMAGE", value: "data:image/png;base64,YQ==" } },
			},
		};
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [source, generator],
			edges: [
				{
					id: "ref",
					source: source.id,
					sourceHandle: "output",
					target: generator.id,
					targetHandle: "in",
				},
			],
		};
		const h3Catalog: GenerationModelsResponse = {
			...catalog,
			models: [
				{
					...catalog.models[0],
					id: "h3",
					kind: "video",
					adapter: "comfyui",
					params: [
						{
							name: "videoMode",
							label: "模式",
							type: "select",
							options: ["text", "endFrameOptional", "startFrameOptional", "startEndRequired"].map(
								(value) => ({ value, label: value }),
							),
						},
						{
							name: "duration",
							label: "时长",
							type: "select",
							default: "4",
							options: [{ value: "4", label: "4" }],
						},
					],
				},
			],
		};
		const first = workflowNodeRequest(graph, generator, h3Catalog, scope);
		expect(first.params).toEqual({ videoMode: "endFrameOptional", duration: "4" });
		expect(first.referenceMedia).toEqual([
			{ kind: "image", role: "firstFrame", url: "data:image/png;base64,YQ==" },
		]);
		generator.data.config!.params!.videoMode = "startFrameOptional";
		expect(workflowNodeRequest(graph, generator, h3Catalog, scope).params?.videoMode).toBe(
			"startFrameOptional",
		);
		expect(workflowNodeRequest(graph, generator, h3Catalog, scope).referenceMedia).toEqual([
			{ kind: "image", role: "lastFrame", url: "data:image/png;base64,YQ==" },
		]);
		source.data.outputs!.output.dataType = "AUDIO";
		expect(() => workflowNodeRequest(graph, generator, h3Catalog, scope)).toThrow("只接受图片");
	});
	it("sends the inpaint original then guide and rejects changed or ambiguous image inputs", () => {
		const source: WorkflowNode = {
			id: "reference",
			type: "imageNode",
			position: { x: 0, y: 0 },
			data: {
				label: "original",
				handles: getDefaultHandles("imageNode"),
				outputs: { output: { dataType: "IMAGE", value: "/original.png" } },
			},
		};
		const generator: WorkflowNode = {
			...node,
			data: {
				...node.data,
				config: {
					...node.data.config,
					params: {
						imageTool: {
							mode: "inpaint",
							original: "/original.png",
							guide: "/guide.png",
							mask: "/mask.png",
							settings: defaultImageToolSettings(),
						},
					},
				},
			},
		};
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [source, generator],
			edges: [
				{
					id: "ref",
					source: source.id,
					sourceHandle: "output",
					target: generator.id,
					targetHandle: "in",
				},
			],
		};
		const request = workflowNodeRequest(graph, generator, catalog, scope);
		expect(request.referenceUrls).toEqual(["/original.png", "/guide.png"]);
		expect(request.params).not.toHaveProperty("imageTool");
		graph.edges.push({ ...graph.edges[0], id: "extra" });
		expect(() => workflowNodeRequest(graph, generator, catalog, scope)).toThrow("原图连接已变化");
		graph.edges.pop();
		source.data.outputs!.output.value = "/new-candidate.png";
		expect(() => workflowNodeRequest(graph, generator, catalog, scope)).toThrow("原图连接已变化");
	});
	it("passes upstream media and asset identity through an intermediate media node", () => {
		const producer: WorkflowNode = {
			...node,
			id: "upstream",
			data: {
				...node.data,
				outputs: { image: { dataType: "IMAGE", value: "/chosen.png" } },
				config: { params: { assetId: "chosen" } },
			},
		};
		const relay: WorkflowNode = {
			...node,
			id: "relay",
			type: "imageNode",
			data: { label: "relay", handles: getDefaultHandles("imageNode") },
		};
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [producer, relay, node],
			edges: [
				{
					id: "a",
					source: producer.id,
					sourceHandle: "image",
					target: relay.id,
					targetHandle: "in",
				},
				{ id: "b", source: relay.id, sourceHandle: "output", target: node.id, targetHandle: "in" },
			],
		};
		const request = workflowNodeRequest(graph, node, catalog, scope);
		expect(request.referenceUrls).toEqual(["/chosen.png"]);
		expect(request.referenceAssetIds).toEqual(["chosen"]);
	});
	it("collects connected text and media while keeping internal asset metadata out of parameters", () => {
		const text: WorkflowNode = {
			...node,
			id: "text",
			type: "textNode",
			data: {
				label: "提示",
				handles: getDefaultHandles("textNode"),
				outputs: { output: { dataType: "TEXT", value: "海边" } },
			},
		};
		const image: WorkflowNode = {
			...node,
			id: "image",
			type: "imageNode",
			data: {
				label: "参考",
				handles: getDefaultHandles("imageNode"),
				config: { params: { assetId: "reference" } },
				outputs: { output: { dataType: "IMAGE", value: "/reference.png" } },
			},
		};
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [text, image, node],
			edges: [text, image].map((source) => ({
				id: source.id,
				source: source.id,
				sourceHandle: "output",
				target: node.id,
				targetHandle: "in",
			})),
		};
		const request = workflowNodeRequest(graph, node, catalog, scope);
		expect(request.prompt).toBe("海边\n\n日落");
		expect(request.referenceUrls).toEqual(["/reference.png"]);
		expect(request.referenceAssetIds).toEqual(["reference"]);
		expect(request.params).not.toHaveProperty("assetId");
		delete text.data.outputs;
		expect(() => workflowNodeRequest(graph, node, catalog, scope)).toThrow("还没有输出");
	});
	it("uses a text node's persisted prompt when it has no connected text", () => {
		const textNode: WorkflowNode = {
			id: "text-generator",
			type: "textNode",
			position: { x: 0, y: 0 },
			data: {
				label: "文本",
				handles: getDefaultHandles("textNode"),
				config: { modelId: "configured-text", prompt: "编辑后的正文" },
			},
		};
		const textCatalog = {
			...catalog,
			models: [
				...catalog.models,
				{
					id: "configured-text",
					kind: "text" as const,
					provider: "local",
					model: "text-model",
					label: "Text",
					adapter: "local",
					docUrl: "",
					async: false,
					supportsReferenceUrls: false,
					params: [],
				},
			],
		};
		const request = workflowNodeRequest(
			{ ...emptyWorkflowGraphV4(), nodes: [textNode] },
			textNode,
			textCatalog,
			scope,
		);
		expect(request.prompt).toBe("编辑后的正文");
	});
	it("keeps queued results pending and stores every real candidate on completion", () => {
		const graph = { ...emptyWorkflowGraphV4(), nodes: [node] };
		expect(workflowNodeResult(graph, node, { ...response, status: "submitted" })).toEqual({
			status: "generating",
			taskId: "task",
		});
		const result = workflowNodeResult(graph, node, response);
		expect(result.candidates).toHaveLength(2);
		expect(result.outputs?.image.value).toBe("/first.png");
		expect(result.config?.params?.assetId).toBe("first");
		expect(workflowNodeResult(graph, node, { ...response, assets: [] }).status).toBe("failed");
		expect(
			workflowNodeResult(graph, node, {
				...response,
				status: "failed",
				error: "provider unavailable",
			}),
		).toMatchObject({ status: "failed", error: "provider unavailable" });
	});

	/*
	 * 文本节点是流式的：正文边收边写进 outputs，最后一次响应里 `text` 常常是空的。
	 * 只认 `result.text` 会把状态判成还在生成，卡片就永远停在「生成中…」。
	 */
	it("treats streamed text as the result so the node leaves the generating state", () => {
		const handles = getDefaultHandles("textNode");
		const sourceId = handles.find((handle) => handle.type === "source")?.id ?? "output";
		const textNode: WorkflowNode = {
			id: "text-1",
			type: "textNode",
			position: { x: 0, y: 0 },
			data: {
				label: "文本",
				handles,
				config: { modelId: "configured-text", prompt: "写一段旁白" },
				outputs: { [sourceId]: { dataType: "TEXT", value: "流式累积出来的正文" } },
			},
		};
		const graph = { ...emptyWorkflowGraphV4(), nodes: [textNode] };

		const result = workflowNodeResult(graph, textNode, {
			...response,
			assets: [],
			text: "",
			status: "completed",
		});
		expect(result.status).toBe("succeeded");
		expect(result.outputs?.[sourceId]).toEqual({
			dataType: "TEXT",
			value: "流式累积出来的正文",
		});

		// 真的一点文本都没有时，要如实报失败，同样不能挂在生成中。
		const emptyTextNode: WorkflowNode = {
			...textNode,
			data: { ...textNode.data, outputs: {} },
		};
		expect(
			workflowNodeResult(graph, emptyTextNode, { ...response, assets: [], text: "" }).status,
		).toBe("failed");
	});
});

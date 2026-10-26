import { describe, expect, it } from "vitest";
import { planUpscaleNode, settleUpscaleNode, upscaleSpawnMessage } from "./workflow-upscale-node";
import { getDefaultHandles, type WorkflowGraph, type WorkflowNode } from "./workflow-schema-v4";

const videoNode = (id: string, assetId?: string): WorkflowNode => ({
	id,
	type: "videoNode",
	position: { x: 0, y: 0 },
	data: {
		label: "镜01",
		handles: getDefaultHandles("videoNode"),
		outputs: { output: { dataType: "VIDEO", value: "/api/v1/media-assets/asset-src/content" } },
		config: { params: assetId ? { assetId } : {} },
	},
});

const graphOf = (...nodes: WorkflowNode[]): WorkflowGraph => ({
	schemaVersion: 4,
	nodes,
	edges: [],
	viewport: { x: 0, y: 0, zoom: 1 },
});

/** 派生时用到的节点工厂：和画布的 makeNode 同形（类型由参数给，端口取默认值）。 */
const createNode = (type: string, position: { x: number; y: number }): WorkflowNode => ({
	id: `new-${type}`,
	type,
	position,
	data: { label: type, handles: getDefaultHandles(type), config: {}, outputs: {} },
});

describe("planUpscaleNode", () => {
	it("视频节点派生一个视频素材节点，并带上要超分的素材", () => {
		const plan = planUpscaleNode(
			graphOf(videoNode("v1", "asset-src")),
			"v1",
			{ scale: 2 },
			createNode,
			{ x: 300, y: 0 },
		);

		expect("error" in plan).toBe(false);
		if ("error" in plan) return;
		expect(plan.target.type).toBe("videoNode");
		expect(plan.assetId).toBe("asset-src");
		// 派生瞬间就是「生成中」，画布现成的状态渲染直接生效。
		expect(plan.target.data.status).toBe("generating");
		expect(plan.target.data.upscale).toEqual({ scale: 2, dtype: undefined });
		expect(plan.target.data.label).toContain("2×");
		expect(plan.target.position).toEqual({ x: 300, y: 0 });
	});

	it("图片节点派生出图片素材节点", () => {
		const image: WorkflowNode = {
			id: "i1",
			type: "imageNode",
			position: { x: 0, y: 0 },
			data: {
				label: "王姐",
				handles: getDefaultHandles("imageNode"),
				outputs: { output: { dataType: "IMAGE", value: "/a.png" } },
				config: { params: { assetId: "asset-img" } },
			},
		};

		const plan = planUpscaleNode(graphOf(image), "i1", { scale: 4 }, createNode, { x: 1, y: 2 });

		expect("error" in plan).toBe(false);
		if ("error" in plan) return;
		expect(plan.target.type).toBe("imageNode");
		expect(plan.target.data.upscale?.scale).toBe(4);
	});

	it("没有已入库素材时明确报 no-asset，而不是提交一个必定失败的任务", () => {
		const plan = planUpscaleNode(graphOf(videoNode("v1")), "v1", { scale: 2 }, createNode, {
			x: 0,
			y: 0,
		});
		expect(plan).toEqual({ error: "no-asset" });
	});

	it("源节点不存在时报 source-missing", () => {
		expect(planUpscaleNode(graphOf(), "ghost", { scale: 2 }, createNode, { x: 0, y: 0 })).toEqual({
			error: "source-missing",
		});
	});

	it("错误都有中文说明，画布不会显示空提示", () => {
		for (const error of ["no-asset", "unsupported-kind", "source-missing"] as const) {
			expect(upscaleSpawnMessage(error).length).toBeGreaterThan(0);
		}
	});
});

describe("settleUpscaleNode", () => {
	const spawned = (): WorkflowGraph => {
		const source = videoNode("v1", "asset-src");
		const target = createNode("videoNode", { x: 300, y: 0 });
		target.data.status = "generating";
		return { ...graphOf(source, target), nodes: [source, target] };
	};

	it("成功时写输出、候选与 assetId", () => {
		const { graph, saved } = settleUpscaleNode(spawned(), "new-videoNode", {
			id: "job-1",
			status: "succeeded",
			progress: 100,
			asset: {
				id: "asset-up",
				url: "/api/v1/media-assets/asset-up/content",
				filename: "clip-upscale-2x-2560x1440.mp4",
			} as never,
		});

		expect(saved).toBe(true);
		const node = graph.nodes.find((item) => item.id === "new-videoNode")!;
		expect(node.data.status).toBe("succeeded");
		expect(node.data.error).toBeUndefined();
		expect(node.data.candidates?.[0]).toEqual({
			url: "/api/v1/media-assets/asset-up/content",
			dataType: "VIDEO",
			assetId: "asset-up",
		});
		expect(node.data.outputs?.output).toEqual({
			dataType: "VIDEO",
			value: "/api/v1/media-assets/asset-up/content",
		});
		expect(node.data.config?.params?.assetId).toBe("asset-up");
		expect(node.data.upscaleJobId).toBeUndefined();
	});

	it("失败时保留节点、写明原因，不伪造结果", () => {
		const { graph, saved } = settleUpscaleNode(spawned(), "new-videoNode", {
			id: "job-1",
			status: "failed",
			progress: 0.3,
			error: "超分服务未启动",
		});

		expect(saved).toBe(false);
		const node = graph.nodes.find((item) => item.id === "new-videoNode")!;
		expect(node.data.status).toBe("failed");
		expect(node.data.error).toBe("超分服务未启动");
		expect(node.data.candidates).toBeUndefined();
		expect(node.data.outputs?.output).toBeUndefined();
	});

	it("取消回到空闲状态，不留「生成中」", () => {
		const { graph } = settleUpscaleNode(spawned(), "new-videoNode", {
			id: "job-1",
			status: "canceled",
			progress: 0.2,
		});
		const node = graph.nodes.find((item) => item.id === "new-videoNode")!;
		expect(node.data.status).toBe("idle");
		expect(node.data.error).toBeUndefined();
	});

	it("节点已被删掉时不动图", () => {
		const original = spawned();
		const { graph, saved } = settleUpscaleNode(original, "gone", {
			id: "job-1",
			status: "failed",
			progress: 0,
		});
		expect(saved).toBe(false);
		expect(graph).toBe(original);
	});
});

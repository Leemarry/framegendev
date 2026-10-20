import { describe, expect, it } from "vitest";
import {
	appendWorkflowCandidates,
	WORKFLOW_CANDIDATE_LIMIT,
	workflowCandidateRun,
	workflowGenerationInput,
} from "./workflow-node-candidates";
import {
	emptyWorkflowGraphV4,
	getDefaultHandles,
	type WorkflowCandidate,
	type WorkflowNode,
} from "./workflow-schema-v4";

const generator = (overrides: Partial<WorkflowNode["data"]> = {}): WorkflowNode => ({
	id: "generate",
	type: "videoGeneration",
	position: { x: 0, y: 0 },
	data: {
		label: "视频",
		handles: getDefaultHandles("videoGeneration"),
		config: { modelId: "route-video", prompt: "镜头缓慢推进" },
		...overrides,
	},
});

/** 图里放一个生成节点 + 一条图片入边，用来验证引用怎么进轮次记录。 */
const graphOf = (node: WorkflowNode, referenceUrl?: string) => ({
	...emptyWorkflowGraphV4(),
	nodes: referenceUrl
		? [
				node,
				{
					id: "image",
					type: "imageNode",
					position: { x: 0, y: 0 },
					data: {
						label: "参考图",
						handles: getDefaultHandles("imageNode"),
						outputs: { output: { dataType: "IMAGE" as const, value: referenceUrl } },
					},
				},
			]
		: [node],
	edges: referenceUrl
		? [
				{
					id: "edge",
					source: "image",
					sourceHandle: "output",
					target: node.id,
					targetHandle: "in",
					dataType: "IMAGE" as const,
				},
			]
		: [],
});

describe("workflow candidates", () => {
	it("appends new candidates instead of overwriting, selecting the fresh batch", () => {
		const first = appendWorkflowCandidates(graphOf(generator()), generator(), [
			{ url: "/a.png", dataType: "IMAGE", assetId: "a" },
		]);
		const afterFirst = generator(first);
		const second = appendWorkflowCandidates(graphOf(afterFirst), afterFirst, [
			{ url: "/b.png", dataType: "IMAGE", assetId: "b" },
			{ url: "/c.png", dataType: "IMAGE", assetId: "c" },
		]);
		const candidates = second.candidates ?? [];
		expect(candidates.map((item) => item.url)).toEqual(["/a.png", "/b.png", "/c.png"]);
		// 新生成的一批成为当前结果，旧候选的下标没有被打乱。
		expect(second.selectedCandidate).toBe(1);
		expect(second.generationCount).toBe(2);
	});

	it("stores one input record per distinct prompt and reuses it when nothing changed", () => {
		const first = appendWorkflowCandidates(graphOf(generator()), generator(), [
			{ url: "/a.png", dataType: "IMAGE" },
		]);
		const second = appendWorkflowCandidates(graphOf(generator(first)), generator(first), [
			{ url: "/b.png", dataType: "IMAGE" },
		]);
		// 提示词没变：两条候选共用一条轮次记录，提示词只存一份。
		expect(second.generationRuns).toHaveLength(1);
		const candidates = second.candidates ?? [];
		expect(candidates[0].runId).toBe(candidates[1].runId);
		expect(candidates.map((item) => item.attempt)).toEqual([1, 2]);
		expect(workflowCandidateRun(generator(second), candidates[1])?.prompt).toBe("镜头缓慢推进");
	});

	it("records a new input record when the prompt changes", () => {
		const first = appendWorkflowCandidates(graphOf(generator()), generator(), [
			{ url: "/a.png", dataType: "IMAGE" },
		]);
		const edited = generator({ ...first, config: { modelId: "route-video", prompt: "改成夜景" } });
		const second = appendWorkflowCandidates(graphOf(edited), edited, [
			{ url: "/b.png", dataType: "IMAGE" },
		]);
		expect(second.generationRuns).toHaveLength(2);
		expect(second.generationRuns?.map((run) => run.prompt)).toEqual(["镜头缓慢推进", "改成夜景"]);
	});

	it("drops the oldest unselected candidate past the limit and keeps selection valid", () => {
		const existing: WorkflowCandidate[] = Array.from(
			{ length: WORKFLOW_CANDIDATE_LIMIT },
			(_, index) => ({ url: `/old-${index}.png`, dataType: "IMAGE" as const, attempt: index + 1 }),
		);
		const node = generator({
			candidates: existing,
			selectedCandidate: 0,
			generationCount: WORKFLOW_CANDIDATE_LIMIT,
		});
		const next = appendWorkflowCandidates(graphOf(node), node, [
			{ url: "/new.png", dataType: "IMAGE" },
		]);
		const candidates = next.candidates ?? [];
		expect(candidates).toHaveLength(WORKFLOW_CANDIDATE_LIMIT);
		// 用户已选的最终结果（旧的第一张）被保住，被丢的是它后面那张。
		expect(candidates[0].url).toBe("/old-0.png");
		expect(candidates[1].url).toBe("/old-2.png");
		expect(candidates.at(-1)?.url).toBe("/new.png");
		expect(candidates[next.selectedCandidate ?? 0].url).toBe("/new.png");
	});

	it("derives prompt and references from connected nodes, deduplicating media", () => {
		const node = generator();
		const input = workflowGenerationInput(graphOf(node, "/ref.png"), node);
		expect(input.prompt).toBe("镜头缓慢推进");
		expect(input.references).toEqual([{ url: "/ref.png", dataType: "IMAGE", label: "参考图" }]);
	});
});

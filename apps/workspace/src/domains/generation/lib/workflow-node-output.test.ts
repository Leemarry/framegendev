import { describe, expect, it } from "vitest";
import { resolveWorkflowOutput, withMediaInputs } from "./workflow-node-output";
import { workflowRunPlan } from "./workflow-run-plan";
import { connectionToNewNode } from "./workflow-canvas-editing";
import { validateConnection } from "./node-connection";
import { emptyWorkflowGraphV4, getDefaultHandles, type WorkflowNode } from "./workflow-schema-v4";

const node = (id: string, type: string): WorkflowNode => ({
	id,
	type,
	position: { x: 0, y: 0 },
	data: { label: id, handles: getDefaultHandles(type) },
});

describe("connected media outputs", () => {
	it("creates a media node from an output and propagates selected candidates through relays", () => {
		const producer = node("generate", "imageGeneration"),
			relay = node("relay", "imageNode"),
			second = node("second", "imageNode"),
			downstream = node("video", "videoGeneration");
		producer.data.config = { modelId: "image-model", params: { assetId: "first" } };
		downstream.data.config = { modelId: "video-model" };
		const graph = {
			...emptyWorkflowGraphV4(),
			nodes: [downstream, second, relay, producer],
			edges: [] as ReturnType<typeof emptyWorkflowGraphV4>["edges"],
		};
		for (const [source, target, handle] of [
			[producer, relay, "image"],
			[relay, second, "output"],
			[second, downstream, "output"],
		] as const) {
			const edge = connectionToNewNode(
				graph,
				{ nodeId: source.id, handleId: handle, type: "source" },
				target,
			);
			expect(edge).toBeDefined();
			graph.edges.push(edge!);
		}
		// Empty relay cards must not prevent their upstream generator from running.
		expect(workflowRunPlan(graph)).toEqual([producer.id, downstream.id]);
		producer.data.outputs = { image: { dataType: "IMAGE", value: "/first.png" } };
		expect(resolveWorkflowOutput(graph, second.id).output?.value).toBe("/first.png");
		producer.data.outputs.image.value = "/selected.png";
		producer.data.config.params = { assetId: "selected" };
		expect(resolveWorkflowOutput(graph, second.id)).toMatchObject({
			output: { value: "/selected.png" },
			assetId: "selected",
		});
		const restored = JSON.parse(JSON.stringify(graph));
		expect(resolveWorkflowOutput(restored, second.id).output?.value).toBe("/selected.png");
		graph.edges = graph.edges.filter((edge) => edge.target !== relay.id);
		expect(resolveWorkflowOutput(graph, second.id).output).toBeUndefined();
	});
	it("upgrades saved media ports without breaking output IDs and accepts legacy STRING text", () => {
		const media = node("old", "imageNode");
		media.data.handles = [{ id: "old-output", type: "source", dataType: "IMAGE" }];
		const graph = withMediaInputs({ ...emptyWorkflowGraphV4(), nodes: [media] });
		expect(graph.nodes[0].data.handles.map((handle) => handle.id)).toEqual(["in", "old-output"]);
		expect(withMediaInputs(graph)).toBe(graph);
		const text = node("text", "textNode"),
			image = node("image", "imageGeneration");
		text.data.handles = [{ id: "output", type: "source", dataType: "STRING" }];
		expect(validateConnection(text, "output", image, "in", []).valid).toBe(true);
	});
});

import { getDefaultHandles, type WorkflowGraph, type WorkflowNode } from "./workflow-schema-v4";

export const isMediaRelay = (node: WorkflowNode) =>
	["imageNode", "videoNode", "audioNode"].includes(node.type);

/** Upgrade old cards without changing IDs of saved output ports or existing edges. */
export function withMediaInputs(graph: WorkflowGraph): WorkflowGraph {
	let changed = false;
	const nodes = graph.nodes.map((node) => {
		if (
			(!isMediaRelay(node) && node.type !== "director3D") ||
			node.data.handles.some((handle) => handle.type === "target")
		)
			return node;
		changed = true;
		return {
			...node,
			data: {
				...node.data,
				handles: [
					...getDefaultHandles(node.type).filter((handle) => handle.type === "target"),
					...node.data.handles,
				],
			},
		};
	});
	return changed ? { ...graph, nodes } : graph;
}

/** Resolve live connected media, never persist copied output that becomes stale after disconnect. */
export function resolveWorkflowOutput(
	graph: WorkflowGraph,
	nodeId: string,
	handleId?: string,
	visited = new Set<string>(),
): {
	output?: NonNullable<WorkflowNode["data"]["outputs"]>[string];
	assetId?: string;
	producer?: WorkflowNode;
} {
	const node = graph.nodes.find((item) => item.id === nodeId);
	if (!node || visited.has(nodeId)) return {};
	const source = node.data.handles.find(
		(handle) => handle.type === "source" && (!handleId || handle.id === handleId),
	);
	if (!source) return {};
	if (isMediaRelay(node)) {
		const input = graph.edges.find((edge) => edge.target === node.id);
		if (input)
			return resolveWorkflowOutput(
				graph,
				input.source,
				input.sourceHandle,
				new Set([...visited, nodeId]),
			);
	}
	const assetId = node.data.config?.params?.assetId;
	return {
		output: node.data.outputs?.[source.id],
		assetId: typeof assetId === "string" ? assetId : undefined,
		producer: node,
	};
}

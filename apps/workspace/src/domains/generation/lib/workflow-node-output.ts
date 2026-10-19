import { getNodeCapability } from "./workflow-node-capabilities";
import { getDefaultHandles, type WorkflowGraph, type WorkflowNode } from "./workflow-schema-v4";

/**
 * 素材中转节点：自己直接持有媒体资产，取输出时沿输入边去找上游产物。
 * 「能落素材」的节点就是这一类，因此从能力表 `dropMedia` 派生。
 */
export const isMediaRelay = (node: WorkflowNode) => getNodeCapability(node.type).dropMedia === true;

/**
 * 只接收引用、自身没有生成参数的节点（素材节点与 3D 导演台）。
 * 这类节点的输入端口在旧卡片里可能缺失，需要补回；生成类节点由提示词面板负责，不在此列。
 */
const acceptsReferenceOnly = (type: string) => {
	const capability = getNodeCapability(type);
	return !capability.settingsKind && capability.handles.some((handle) => handle.type === "target");
};

/** Upgrade old cards without changing IDs of saved output ports or existing edges. */
export function withMediaInputs(graph: WorkflowGraph): WorkflowGraph {
	let changed = false;
	const nodes = graph.nodes.map((node) => {
		if (
			!acceptsReferenceOnly(node.type) ||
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

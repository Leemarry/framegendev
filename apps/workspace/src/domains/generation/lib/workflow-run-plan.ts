import { getNodeCapability } from "./workflow-node-capabilities";
import { validateConnection } from "./node-connection";
import { resolveWorkflowOutput, withMediaInputs } from "./workflow-node-output";
import type { WorkflowGraph, WorkflowNode } from "./workflow-schema-v4";

/**
 * 是否参与生成：有生成参数种类的节点才是生成器。
 * 文本节点还需要先选定模型才计入，媒体生成节点本身即为生成器。
 */
export const isWorkflowGenerator = (node: WorkflowNode) => {
	const kind = getNodeCapability(node.type).settingsKind;
	if (!kind) return false;
	return kind === "text" ? !!node.data.config?.modelId : true;
};

/** Build a dependency order and reject missing inputs before submitting any paid task. */
export function workflowRunPlan(graph: WorkflowGraph): string[] {
	graph = withMediaInputs(graph);
	const nodes = graph.nodes.filter((node) => node.type !== "canvasGroup");
	const byId = new Map(nodes.map((node) => [node.id, node]));
	for (const edge of graph.edges) {
		const source = byId.get(edge.source);
		const target = byId.get(edge.target);
		if (!source || !target) throw new Error("画布包含失效连线，请删除后重连");
		const validation = validateConnection(
			source,
			edge.sourceHandle,
			target,
			edge.targetHandle,
			graph.edges.filter((item) => item.id !== edge.id),
		);
		if (!validation.valid) throw new Error(`${target.data.label}：${validation.reason}`);
		const resolved = resolveWorkflowOutput(graph, source.id, edge.sourceHandle);
		if (
			!isWorkflowGenerator(source) &&
			!(resolved.producer && isWorkflowGenerator(resolved.producer))
		) {
			const output = resolved.output;
			if (!output || typeof output.value !== "string" || !output.value.trim())
				throw new Error(`请先填写或上传「${source.data.label}」的内容`);
		}
	}
	const remaining = new Set(nodes.map((node) => node.id));
	const queue: string[] = [];
	while (remaining.size) {
		const ready = nodes.filter(
			(node) =>
				remaining.has(node.id) &&
				!graph.edges.some((edge) => edge.target === node.id && remaining.has(edge.source)),
		);
		if (!ready.length) throw new Error("工作流包含循环依赖");
		for (const node of ready) {
			remaining.delete(node.id);
			if (!isWorkflowGenerator(node)) continue;
			if (!node.data.config?.modelId) throw new Error(`请为「${node.data.label}」选择模型`);
			if (node.data.status === "generating")
				throw new Error(`「${node.data.label}」正在生成，请等待结束`);
			queue.push(node.id);
		}
	}
	if (!queue.length) throw new Error("请先添加图片、视频或音频生成节点");
	return queue;
}

export const workflowTopology = (graph: WorkflowGraph) =>
	JSON.stringify({
		nodes: graph.nodes.map((node) => [node.id, node.type]).sort(),
		edges: graph.edges
			.map((edge) => [edge.source, edge.sourceHandle, edge.target, edge.targetHandle])
			.sort(),
	});

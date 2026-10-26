import { getNodeCapability, nodeContentKind } from "./workflow-node-capabilities";
import { resolveWorkflowOutput } from "./workflow-node-output";
import type {
	NodeDataType,
	WorkflowGraph,
	WorkflowNode,
	WorkflowUpscaleConfig,
} from "./workflow-schema-v4";
import type { UpscaleJob } from "../api/upscale";

/** 派生超分节点的失败原因；能说得具体就不返回通用错误。 */
export type UpscaleSpawnError = "source-missing" | "unsupported-kind" | "no-asset";

export interface UpscaleSpawnPlan {
	/** 派生出来的素材节点，画布负责落位与连线。 */
	target: WorkflowNode;
	/** 送去超分的素材 id，调用方直接拿去提交任务。 */
	assetId: string;
}

/** createNode 由画布提供，保证派生出来的节点和「添加节点」造出来的完全一致。 */
export type CreateNode = (type: string, position: { x: number; y: number }) => WorkflowNode;

/**
 * 规划一个派生超分节点：算类型、算标签、置「生成中」，并取出要送超分的素材。
 *
 * 派生的是普通 `imageNode` / `videoNode`：它天然能接下游、能被逐步运行当素材用，
 * 和「图片生成视频」的产物一致，不需要新的节点类型。
 * 落位和连线交给画布（`connectionToNewNode`），这里不重复那一套判断。
 */
export function planUpscaleNode(
	graph: WorkflowGraph,
	sourceId: string,
	params: WorkflowUpscaleConfig,
	createNode: CreateNode,
	position: { x: number; y: number },
): UpscaleSpawnPlan | { error: UpscaleSpawnError } {
	const source = graph.nodes.find((node) => node.id === sourceId);
	if (!source) return { error: "source-missing" };
	const kind = nodeContentKind(getNodeCapability(source.type));
	if (kind !== "image" && kind !== "video") return { error: "unsupported-kind" };
	const handle = source.data.handles.find((item) => item.type === "source");
	const assetId = resolveWorkflowOutput(graph, sourceId, handle?.id).assetId;
	// 没有已入库素材就去提交任务，只会在服务端报一个更难懂的错误。
	if (!assetId) return { error: "no-asset" };

	const target = createNode(kind === "video" ? "videoNode" : "imageNode", position);
	const modeLabel = kind === "video" && params.mode === "quality" ? " · 高质量" : "";
	target.data = {
		...target.data,
		label: `${source.data.label || getNodeCapability(source.type).label} · 超分 ${params.scale}×${modeLabel}`,
		status: "generating",
		upscale: { scale: params.scale, dtype: params.dtype, mode: params.mode },
	};
	return { target, assetId };
}

/** 派生失败的中文说明；画布直接拿去提示用户，不再各处手写一份。 */
export const upscaleSpawnMessage = (error: UpscaleSpawnError): string =>
	error === "no-asset"
		? "这个节点还没有已入库的素材，请先生成或上传"
		: error === "unsupported-kind"
			? "只有图片和视频可以超分"
			: "源节点已不存在";

/**
 * 把一次超分结果写回派生节点。
 *
 * 成功才写输出与候选；失败、取消只改状态并保留节点，让用户看得见原因再重试。
 * 返回新图而不是就地改，是因为画布要把「保存」也一起触发。
 */
export function settleUpscaleNode(
	graph: WorkflowGraph,
	nodeId: string,
	result: UpscaleJob,
): { graph: WorkflowGraph; saved: boolean } {
	const node = graph.nodes.find((item) => item.id === nodeId);
	if (!node) return { graph, saved: false };
	const kind = nodeContentKind(getNodeCapability(node.type));
	const dataType: NodeDataType = kind === "image" ? "IMAGE" : "VIDEO";
	const outputId = node.data.handles.find((item) => item.type === "source")?.id ?? "output";
	const succeeded = result.status === "succeeded" && !!result.asset;
	const patch: Partial<WorkflowNode["data"]> = succeeded
		? {
				status: "succeeded",
				error: undefined,
				upscaleJobId: undefined,
				config: {
					...node.data.config,
					params: { ...node.data.config?.params, assetId: result.asset!.id },
				},
				outputs: {
					...node.data.outputs,
					[outputId]: { dataType, value: result.asset!.url },
				},
				candidates: [{ url: result.asset!.url, dataType, assetId: result.asset!.id }],
				selectedCandidate: 0,
			}
		: {
				status: result.status === "canceled" ? "idle" : "failed",
				error: result.status === "canceled" ? undefined : result.error || "超分失败",
				upscaleJobId: undefined,
			};
	return {
		graph: {
			...graph,
			nodes: graph.nodes.map((item) =>
				item.id === nodeId ? { ...item, data: { ...item.data, ...patch } } : item,
			),
		},
		saved: succeeded,
	};
}

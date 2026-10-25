import type { NodeStatus, WorkflowUpscaleConfig } from "./workflow-schema-v4";

/** 自动超分一次触发所需的全部判据，抽成纯函数便于单测。 */
export interface AutoUpscaleInput {
	nodeId: string;
	status?: NodeStatus;
	/** 上一次渲染看到的节点状态；只有「生成中 → 成功」这一跳才算新结果。 */
	previousStatus?: NodeStatus;
	config?: WorkflowUpscaleConfig;
	assetId?: string;
	outputKind?: "image" | "video";
	/** 本次会话已经自动超分过的键，用来去重。 */
	seen: ReadonlySet<string>;
}

export interface AutoUpscaleDecision {
	key: string;
	assetId: string;
	params: { scale: 2 | 4; dtype?: "fp8" | "bf16" };
}

/**
 * 判断该节点此刻是否要自动丢一个超分任务出去。
 *
 * 三个条件缺一不可：开关是开的、素材已经进了素材库（有 assetId）、
 * 且这次成功是新产出的（不是刷新页面重放历史状态）。任务本身是分钟级，
 * 重复触发会白占显存，所以去重键用「节点 + 素材」。
 */
export function resolveAutoUpscale(input: AutoUpscaleInput): AutoUpscaleDecision | null {
	const { nodeId, status, previousStatus, config, assetId, outputKind, seen } = input;
	if (!assetId || !outputKind) return null;
	if (config?.auto !== true) return null;
	if (previousStatus !== "generating" || status !== "succeeded") return null;
	const key = `${nodeId}:${assetId}`;
	if (seen.has(key)) return null;
	return {
		key,
		assetId,
		params: {
			scale: config.scale === 4 ? 4 : 2,
			dtype: outputKind === "video" ? config.dtype : undefined,
		},
	};
}

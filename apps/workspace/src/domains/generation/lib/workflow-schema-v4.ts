// WorkflowGraph v4 - 兼容 Toonflow 端口类型系统

import { getNodeCapability } from "./workflow-node-capabilities";

/**
 * 节点数据类型（端口类型）
 * 参考 Toonflow: packages/nodeScaffold/src/connection.ts
 */
export type NodeDataType =
	| "STRING"
	| "INT"
	| "FLOAT"
	| "BOOLEAN"
	| "IMAGE" // 图像
	| "MASK" // 蒙版
	| "VIDEO" // 视频
	| "AUDIO" // 音频
	| "TEXT" // 文本（长文本）
	| "MODEL" // AI 模型
	| "*"; // 通配符（兼容任意类型）

/**
 * 节点端口（输入/输出）
 */
export interface NodeHandle {
	id: string; // 端口唯一标识
	type: "source" | "target"; // source=输出端口, target=输入端口
	dataType: NodeDataType | NodeDataType[]; // 支持单类型或多类型
	label?: string; // 端口显示名称
	multiple?: boolean;
}

/**
 * 节点状态
 */
export type NodeStatus = "idle" | "generating" | "succeeded" | "failed";

/** 一次生成留下的输入记录；同一组输入只存一条，供该轮所有候选共用。 */
export interface WorkflowGenerationRun {
	id: string;
	/** 这一轮实际发给模型的提示词（含文本引用拼进来的部分）。 */
	prompt: string;
	modelId?: string;
	/** 这一轮引用的素材，url 在轮次内已去重。 */
	references: Array<{ url: string; dataType: NodeDataType; label?: string }>;
	createdAt: string;
}

/**
 * 一张生成结果。
 *
 * `runId` 指回 `generationRuns` 里的输入记录，`attempt` 是「第几次生成」，
 * 两者都是短字段：候选再多，提示词也只存一份。
 */
export interface WorkflowCandidate {
	url: string;
	dataType: NodeDataType;
	assetId?: string;
	runId?: string;
	attempt?: number;
}

/**
 * 节点级超分参数：只记住「这个节点默认怎么超分」，不记录某一次任务。
 * 与单次弹窗参数分开，避免把一次性选择写死到画布文档里。
 */
export interface WorkflowUpscaleConfig {
	/** 默认放大倍数。 */
	scale: 2 | 4;
	/** 视频默认精度；图片忽略。 */
	dtype?: "fp8" | "bf16";
	/** 视频档位：fast 逐帧（默认），quality 走 FlashVSR；图片忽略。 */
	mode?: "fast" | "quality";
	/** 该节点生成成功后自动跑一次超分；默认关闭。 */
	auto?: boolean;
}

/**
 * 工作流节点（v4）
 */
export interface WorkflowNode {
	id: string;
	type: string; // 节点类型：videoGeneration, imageInpaint, videoTrim 等
	position: { x: number; y: number };
	parentId?: string;
	width?: number;
	height?: number;
	data: {
		label: string; // 节点显示名称
		handles: NodeHandle[]; // 端口定义
		config?: {
			// 节点配置
			modelId?: string; // 模型 ID
			prompt?: string; // 提示词
			params?: Record<string, unknown>; // 其他参数
		};
		outputs?: {
			// 节点输出值（生成完成后填充）
			[handleId: string]: {
				dataType: NodeDataType;
				value: unknown; // assetId | url | text | number
			};
		};
		status?: NodeStatus; // 节点状态
		taskId?: string;
		generationStartedAt?: string;
		/** 每次生成产出的一条候选；用户在这里挑最终结果。 */
		candidates?: WorkflowCandidate[];
		selectedCandidate?: number;
		/**
		 * 生成轮次的输入记录（提示词 / 模型 / 引用素材），候选通过 `runId` 引用。
		 * 输入相同就复用同一条，避免每张候选都抄一份提示词。
		 */
		generationRuns?: WorkflowGenerationRun[];
		/** 该节点已生成过多少次，新候选的「第几次」由它递增得出。 */
		generationCount?: number;
		/** 节点级超分默认参数；没有就是「不常用超分」，弹窗用内置默认值。 */
		upscale?: WorkflowUpscaleConfig;
		/**
		 * 该节点正在跑的超分任务 id（`upscale_jobs.id`）。
		 * 只用来刷新后接着等结果：没有它，页面一刷新节点就永远停在「生成中」。
		 */
		upscaleJobId?: string;
		error?: string; // 错误信息
	};
}

/**
 * 工作流边（连接）v4
 */
export interface WorkflowEdge {
	id: string;
	source: string; // 源节点 ID
	sourceHandle: string; // 源端口 ID
	target: string; // 目标节点 ID
	targetHandle: string; // 目标端口 ID
	dataType?: NodeDataType; // 运行时数据类型（连接建立时验证）
}

/**
 * 工作流画布（v4）
 */
export interface WorkflowGraph {
	schemaVersion: 4;
	nodes: WorkflowNode[];
	edges: WorkflowEdge[];
	viewport: { x: number; y: number; zoom: number };
}

/**
 * 工作流来源类型
 */
export type WorkflowSourceType = "private" | "public-ref" | "public-fork";

/**
 * 工作流实例（后端数据模型）
 */
export interface WorkflowInstance {
	id: string;
	shotId: string; // 所属分镜
	name: string; // 工作流名称
	sourceType: WorkflowSourceType; // 来源类型
	publicTemplateId?: string; // 引用的公共模板 ID
	graph: WorkflowGraph; // 画布数据
	status: "draft" | "generating" | "completed" | "failed";
	outputCandidates: Array<{ assetId: string; createdAt: string }>; // 候选输出列表
	assetScope: string; // 素材作用域：shots/<shotName>/workflows/<workflowId>
	createdAt: string;
	updatedAt: string;
}

/**
 * 创建空白画布
 */
export const emptyWorkflowGraphV4 = (): WorkflowGraph => ({
	schemaVersion: 4,
	nodes: [],
	edges: [],
	viewport: { x: 0, y: 0, zoom: 1 },
});

/**
 * 节点类型到默认端口的映射。
 *
 * 端口定义存放在能力表 `workflow-node-capabilities.ts`，这里只做查表包装，
 * 保持既有调用点不变。
 */
export const getDefaultHandles = (nodeType: string): NodeHandle[] =>
	getNodeCapability(nodeType).handles.map((handle) => ({ ...handle }));

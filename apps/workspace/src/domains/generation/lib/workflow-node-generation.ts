import type {
	GenerationMessageRequest,
	GenerationMessageResponse,
	GenerationModelsResponse,
} from "../api/generation";
import type { WorkflowGraph, WorkflowNode } from "./workflow-schema-v4";
import { getNodeCapability } from "./workflow-node-capabilities";
import { resolveWorkflowOutput } from "./workflow-node-output";
import { readImageToolConfig } from "./workflow-image-tools";
import {
	resolveWorkflowVideoMode,
	workflowVideoModeLimits,
	workflowVideoModeLabels,
} from "./workflow-video-frames";
import { resolveWorkflowModelParams } from "./workflow-model-params";
import { appendWorkflowCandidates } from "./workflow-node-candidates";
import { buildGenerationReferenceMedia } from "./generation-reference-media";

/**
 * 按节点配置的 `modelId` 找到目录路由。
 *
 * `modelId` 既可能是路由 id，也可能是旧卡片里保存的模型 id，
 * 因此两个字段都要认。画布面板与请求构造共用这一份解析。
 */
export function findWorkflowNodeRoute(
	catalog: GenerationModelsResponse | undefined,
	kind: string | undefined,
	modelId: string | undefined,
) {
	if (!catalog || !kind || !modelId) return undefined;
	return catalog.routes.find(
		(route) => route.kind === kind && (route.id === modelId || route.legacyModelId === modelId),
	);
}

/** Resolve the configured catalog route and connected values before sending a real request. */
export function workflowNodeRequest(
	graph: WorkflowGraph,
	node: WorkflowNode,
	catalog: GenerationModelsResponse,
	scope: { projectId: string; documentId: string; workflowId: string },
): GenerationMessageRequest {
	// 生成种类由能力表声明，不在这里重复一份类型到种类的映射。
	const kind = getNodeCapability(node.type).settingsKind;
	if (!kind) throw new Error("该节点不支持生成");
	const id = node.data.config?.modelId;
	if (!id) throw new Error("请先选择生成模型");
	const route = findWorkflowNodeRoute(catalog, kind, id);
	const model = catalog.models.find((item) => item.kind === kind && item.id === id);
	if (!route && !model) throw new Error("请先选择可用的生成模型");
	if (route && (route.status !== "available" || route.configured === false))
		throw new Error(route.statusReason || "模型尚未配置，请在生成设置中完成配置");
	const references = graph.edges
		.filter((edge) => edge.target === node.id)
		.map((edge) => {
			const source = graph.nodes.find((item) => item.id === edge.source);
			const { output, assetId } = resolveWorkflowOutput(graph, edge.source, edge.sourceHandle);
			if (!output || typeof output.value !== "string" || !output.value.trim())
				throw new Error(`引用节点「${source?.data.label ?? edge.source}」还没有输出`);
			return { output, assetId };
		});
	const prompt = [
		...references
			.filter(({ output }) => ["TEXT", "STRING"].includes(output.dataType))
			.map(({ output }) => output.value),
		node.data.config?.prompt ?? "",
	]
		.filter(Boolean)
		.join("\n\n")
		.trim();
	if (!prompt) throw new Error("请输入提示词或连接文本节点");
	const media = references.filter(({ output }) => !["TEXT", "STRING"].includes(output.dataType));
	const imageTool = readImageToolConfig(node.data.config?.params?.imageTool);
	if (imageTool?.mode === "inpaint") {
		if (
			media.length !== 1 ||
			media[0].output.dataType !== "IMAGE" ||
			media[0].output.value !== imageTool.original
		)
			throw new Error("重绘原图连接已变化，请重新涂抹创建重绘节点");
		media.push({ output: { dataType: "IMAGE", value: imageTool.guide }, assetId: undefined });
	}
	if (kind === "audio" && media.length > 1) throw new Error("音频生成只能引用一份图片或音频");
	if (media.length && !(route ?? model)!.supportsReferenceUrls)
		throw new Error("当前模型不支持引用素材");
	if (route?.maxReferenceUrls && media.length > route.maxReferenceUrls)
		throw new Error(`当前模型最多支持 ${route.maxReferenceUrls} 份引用素材`);
	const paramRoute = route ?? model;
	const params = resolveWorkflowModelParams(paramRoute, node.data.config?.params ?? {}).params;
	delete params.assetId;
	delete params.imageTool;
	const referenceUrls = [...new Set(media.map(({ output }) => String(output.value)))];
	if (kind === "video") {
		const mode = resolveWorkflowVideoMode(
			paramRoute?.params ?? [],
			node.data.config?.params?.videoMode,
			media.length,
		);
		if (mode) {
			if (media.some(({ output }) => output.dataType !== "IMAGE"))
				throw new Error("当前生成模式只接受图片输入");
			const limit = workflowVideoModeLimits[mode];
			if (limit && (media.length < limit.min || media.length > limit.max))
				throw new Error(`${workflowVideoModeLabels[mode]}需要 ${limit.min} 至 ${limit.max} 张图片`);
			params.videoMode = mode;
		}
	}
	for (const param of route?.params ?? model?.params ?? [])
		if (param.required && (params[param.name] === undefined || params[param.name] === ""))
			throw new Error(`请配置${param.label}`);
	return {
		kind,
		projectId: scope.projectId,
		documentId: scope.documentId,
		sessionId: `workflow-${scope.workflowId}-${node.id}`,
		routeId: route?.id ?? "",
		modelId: model?.id ?? route?.legacyModelId ?? "",
		model: route?.model ?? model!.model,
		provider: route?.provider ?? model!.provider,
		prompt,
		assetTitle: node.data.label,
		referenceUrls,
		referenceMedia: buildGenerationReferenceMedia({
			sources: media.map(({ output }) => ({
				kind: output.dataType.toLowerCase(),
				url: String(output.value),
			})),
			kind,
			params: paramRoute?.params,
			videoMode: params.videoMode,
		}),
		referenceAssetIds: [
			...new Set(
				media.map(({ assetId }) => (typeof assetId === "string" ? assetId : "")).filter(Boolean),
			),
		],
		params,
	};
}

/**
 * 把一次生成结果并进节点：候选**追加**而不是覆盖，新结果成为当前结果，
 * 旧候选留在历史里随时可以改选。失败与进行中的状态照旧如实反映，不伪造成功。
 */
export function workflowNodeResult(
	graph: WorkflowGraph,
	node: WorkflowNode,
	result: GenerationMessageResponse,
): Partial<WorkflowNode["data"]> {
	if (["failed", "error", "cancelled"].includes(result.status) || result.error)
		return {
			status: "failed",
			error: result.error || result.message || "生成失败",
			taskId: undefined,
		};
	if (["submitted", "queued", "pending", "running", "processing"].includes(result.status))
		return { status: "generating", taskId: result.id };
	/*
	 * 文本节点走流式：正文是边收边写进 `outputs` 的，最后那次响应往往只有结束状态、
	 * `text` 为空。只看 `result.text` 会判成「没返回东西」，状态卡在 `generating`。
	 * 所以这里回退到节点上已经累积的文本 —— 它才是这次生成真正的产物。
	 */
	if (getNodeCapability(node.type).textual) {
		const handle = node.data.handles.find((item) => item.type === "source");
		const outputId = handle?.id ?? "output";
		const streamed = node.data.outputs?.[outputId];
		const streamedText =
			streamed?.dataType === "TEXT" && typeof streamed.value === "string" ? streamed.value : "";
		const text = result.text?.trim() ? result.text : streamedText;
		if (text.trim()) {
			return {
				status: "succeeded",
				taskId: undefined,
				error: undefined,
				outputs: {
					...node.data.outputs,
					[outputId]: { dataType: "TEXT", value: text },
				},
			};
		}
	}
	const candidates = result.assets.flatMap((asset) => {
		const url =
			asset.url ||
			(asset.base64 && asset.mimeType
				? `data:${asset.mimeType};base64,${asset.base64}`
				: undefined);
		if (!url) return [];
		const dataType =
			asset.kind === "image"
				? ("IMAGE" as const)
				: asset.kind === "video"
					? ("VIDEO" as const)
					: asset.kind === "audio"
						? ("AUDIO" as const)
						: undefined;
		return dataType ? [{ url, dataType, assetId: asset.assetId }] : [];
	});
	if (!candidates.length) {
		if (["completed", "succeeded", "success"].includes(result.status))
			return { status: "failed", error: "任务已结束，但未返回可用素材", taskId: undefined };
		return { status: "generating", taskId: result.id };
	}
	const handle = node.data.handles.find((item) => item.type === "source");
	const appended = appendWorkflowCandidates(graph, node, candidates);
	const pool = appended.candidates ?? [];
	const chosen = pool[appended.selectedCandidate ?? 0];
	return {
		status: "succeeded",
		error: undefined,
		taskId: undefined,
		...appended,
		config: {
			...node.data.config,
			params: { ...node.data.config?.params, assetId: chosen?.assetId },
		},
		outputs: {
			...node.data.outputs,
			[handle?.id ?? "output"]: { dataType: chosen.dataType, value: chosen.url },
		},
	};
}

import type {
	NodeDataType,
	WorkflowCandidate,
	WorkflowGenerationRun,
	WorkflowGraph,
	WorkflowNode,
} from "./workflow-schema-v4";

/**
 * 候选与生成轮次的保留上限。
 *
 * 候选是「可以变成最终结果」的结果清单，轮次是「当时的输入」。两者都只保留最近若干条：
 * 工作流 JSON 会整份存进数据库，无限追加会让保存和加载一起变慢。
 */
export const WORKFLOW_CANDIDATE_LIMIT = 24;
export const WORKFLOW_RUN_LIMIT = 12;

/** 这一轮生成用到的输入；由画布现状推出，和历史记录展示、候选归档共用。 */
export interface WorkflowGenerationInput {
	prompt: string;
	modelId?: string;
	references: Array<{ url: string; dataType: NodeDataType; label?: string }>;
}

const mediaDataTypes = (dataType: NodeDataType) => !["TEXT", "STRING"].includes(dataType);

/**
 * 从节点及其入边还原这一轮生成的输入。
 *
 * 与 `workflowNodeRequest` 的口径一致（文本引用拼进提示词、媒体引用按 url 去重），
 * 但**不校验**、不抛错：任务恢复时节点可能已经缺引用，历史记录仍要能记下当时的样子。
 */
export function workflowGenerationInput(
	graph: WorkflowGraph,
	node: WorkflowNode,
): WorkflowGenerationInput {
	const references: WorkflowGenerationInput["references"] = [];
	for (const edge of graph.edges.filter((item) => item.target === node.id)) {
		const source = graph.nodes.find((item) => item.id === edge.source);
		const output = source?.data.outputs?.[edge.sourceHandle] ?? firstOutputOf(source);
		if (!output || typeof output.value !== "string" || !output.value.trim()) continue;
		references.push({ url: output.value, dataType: output.dataType, label: source?.data.label });
	}
	const prompt = [
		...references.filter((item) => !mediaDataTypes(item.dataType)).map((item) => item.url),
		node.data.config?.prompt ?? "",
	]
		.filter(Boolean)
		.join("\n\n")
		.trim();
	const seen = new Set<string>();
	const media = references.filter((item) => {
		if (!mediaDataTypes(item.dataType) || seen.has(item.url)) return false;
		seen.add(item.url);
		return true;
	});
	return { prompt, modelId: node.data.config?.modelId, references: media };
}

/** 单输出节点（源节点没带 handleId 时）取第一个输出，保持与解析输出同一口径。 */
function firstOutputOf(node: WorkflowNode | undefined) {
	const outputs = node?.data.outputs;
	if (!outputs) return undefined;
	const handle = node?.data.handles.find((item) => item.type === "source");
	return handle ? outputs[handle.id] : Object.values(outputs)[0];
}

/** 两组输入是否等价：等价就复用同一条轮次记录，不再新增。 */
function sameInput(
	run: Pick<WorkflowGenerationRun, "prompt" | "modelId" | "references">,
	input: WorkflowGenerationInput,
) {
	return (
		run.prompt === input.prompt &&
		(run.modelId ?? "") === (input.modelId ?? "") &&
		run.references.length === input.references.length &&
		run.references.every(
			(reference, index) =>
				reference.url === input.references[index]?.url &&
				reference.dataType === input.references[index]?.dataType,
		)
	);
}

/**
 * 追加一批候选，并记下这一轮用了什么输入。
 *
 * 规则：
 * - 候选只增不改：旧结果留在历史里，用户可以随时改选；
 * - 新生成的候选成为当前结果（不是永远停在候选 1）；
 * - 输入与已有轮次等价时复用那一条，提示词和引用不会因为再次生成而重复存储；
 * - 选出超出上限时丢最旧的未选中候选，再剪掉没人引用的轮次。
 */
export function appendWorkflowCandidates(
	graph: WorkflowGraph,
	node: WorkflowNode,
	incoming: Array<Omit<WorkflowCandidate, "runId" | "attempt">>,
): Partial<WorkflowNode["data"]> {
	if (!incoming.length) return {};
	const input = workflowGenerationInput(graph, node);
	const runs = node.data.generationRuns ?? [];
	const existing = runs.find((run) => sameInput(run, input));
	const run: WorkflowGenerationRun = existing ?? {
		id: crypto.randomUUID(),
		prompt: input.prompt,
		modelId: input.modelId,
		references: input.references,
		createdAt: new Date().toISOString(),
	};
	const attempt = (node.data.generationCount ?? 0) + 1;
	const appended: WorkflowCandidate[] = incoming.map((candidate) => ({
		...candidate,
		runId: run.id,
		attempt,
	}));
	const candidates = [...(node.data.candidates ?? []), ...appended];
	// 新候选默认成为当前结果：用户点了生成，第一眼要看到的就是它。
	const selectedCandidate = candidates.length - appended.length;
	// 用户之前挑的最终结果不能因为再生成一次就从历史里消失。
	const kept = trimCandidates(candidates, [selectedCandidate, node.data.selectedCandidate ?? -1]);
	const runsAfter = existing ? runs : [...runs, run];
	return {
		candidates: kept.candidates,
		selectedCandidate: kept.selectedCandidate,
		generationRuns: trimRuns(runsAfter, kept.candidates),
		generationCount: attempt,
	};
}

/**
 * 超出上限时按「优先保留 → 再留最新」的顺序裁剪：
 * `mustKeep` 里的候选（新生成的、用户已选的最终结果）一定留下，其余从最旧的开始丢。
 * 返回值里的下标随丢弃同步前移，调用方不必再算一次。
 */
function trimCandidates(candidates: WorkflowCandidate[], mustKeep: number[]) {
	if (candidates.length <= WORKFLOW_CANDIDATE_LIMIT)
		return { candidates, selectedCandidate: mustKeep[0] ?? 0 };
	const keep = new Set(mustKeep.filter((index) => index >= 0 && index < candidates.length));
	for (
		let index = candidates.length - 1;
		index >= 0 && keep.size < WORKFLOW_CANDIDATE_LIMIT;
		index--
	)
		keep.add(index);
	const ordered = [...keep].sort((left, right) => left - right);
	return {
		candidates: ordered.map((index) => candidates[index]),
		selectedCandidate: ordered.indexOf(mustKeep[0] ?? 0),
	};
}

/** 只有还被候选引用的轮次值得留；再按时间保留最近若干条。 */
function trimRuns(runs: WorkflowGenerationRun[], candidates: WorkflowCandidate[]) {
	const used = new Set(candidates.map((candidate) => candidate.runId).filter(Boolean));
	const alive = runs.filter((run) => used.has(run.id));
	return alive.slice(-WORKFLOW_RUN_LIMIT);
}

/** 取候选对应的输入记录，历史记录据此显示「第几次 + 当时的提示词与引用」。 */
export function workflowCandidateRun(
	node: WorkflowNode,
	candidate: WorkflowCandidate,
): WorkflowGenerationRun | undefined {
	const runId = candidate.runId;
	if (!runId) return undefined;
	return node.data.generationRuns?.find((run) => run.id === runId);
}

import type { GenerationTask, SelectedGenerationAsset } from "@/domains/generation/api/generation";
import type { SectionAutomationStage } from "@/domains/documents/lib/automation-stages";
import {
	sectionAutomationStageLabel,
	sectionAutomationStages,
} from "@/domains/documents/lib/automation-stages";
import { documentGenerationVersions } from "./document-generation-history";
import {
	generationTaskTime,
	latestSectionGenerationTask,
	resourceGenerationStatusKind,
	sectionGenerationTasks,
} from "./resource-generation-status";

// 章节自动化运行（run）：把「一册文档里的若干章节 + 该项目已有的生成任务 + 已选用主图」
// 归约成一条可展示的运行记录。运行对象全部由既有任务派生，不新增服务端实体、
// 不落库；刷新页面后能从任务历史原样重建，这是本轮 P0 的取舍（见设计报告 §4）。
export interface SectionAutomationRunItem {
	sectionId: string;
	stage: SectionAutomationStage;
	taskId?: string;
	batchId?: string;
	versionCount: number;
	failedOutputCount: number;
	hasPrimary: boolean;
	retryable: boolean;
	message?: string;
	updatedAt?: string;
}

export type SectionAutomationStageCounts = Record<SectionAutomationStage, number>;

export interface SectionAutomationRun {
	projectId: string;
	documentId: string;
	outputKind: "image" | "video";
	items: SectionAutomationRunItem[];
	counts: SectionAutomationStageCounts;
	total: number;
	// 已进入终态（成功或失败）的章节数，用于进度分子。
	settled: number;
	// 0–1，按「已定终态 / 全部章节」计算；没有章节时为 0。
	progress: number;
	activeBatchId?: string;
	retryableSectionIds: string[];
}

const queuedGenerationStatuses = new Set(["queued", "pending", "submitted", "waiting"]);

const emptyStageCounts = (): SectionAutomationStageCounts => ({
	not_started: 0,
	queued: 0,
	generating: 0,
	succeeded: 0,
	failed: 0,
});

// 任务 → 环节。排队与生成中都属于 resourceGenerationStatusKind 的 pending，
// 这里只做「pending 内部再细分」这一步，不重复定义失败/完成的判定。
export const sectionAutomationStageFromTask = (task?: GenerationTask): SectionAutomationStage => {
	if (!task) return "not_started";
	const kind = resourceGenerationStatusKind(task.status);
	// 取消也算这一环没产出：自动化摘要只关心「这章有没有出片」，
	// 但原因已经在任务状态里说清楚了，不需要再区分一种环节。
	if (kind === "failed" || kind === "canceled") return "failed";
	if (kind === "completed") return "succeeded";
	return queuedGenerationStatuses.has(task.status.toLowerCase().trim()) ? "queued" : "generating";
};

const completedAssetsOf = (task: GenerationTask, outputKind: "image" | "video") => {
	const deleted = task.deletedAssetSlots ?? [];
	return task.assets.filter((asset, index) => {
		if (asset.kind !== outputKind) return false;
		const slot = asset.slotIndex ?? (deleted.length ? -1 : index);
		if (slot < 0 || deleted.includes(slot)) return false;
		return Boolean(asset.url || asset.base64);
	});
};

const latestBatchId = (tasks: GenerationTask[]) =>
	[...tasks]
		.filter((task) => Boolean(task.batchId?.trim()))
		.sort((a, b) => generationTaskTime(a) - generationTaskTime(b))
		.at(-1)?.batchId;

export const sectionAutomationRun = (options: {
	projectId: string;
	documentId: string;
	sectionIds: readonly string[];
	tasks: readonly GenerationTask[];
	selectedAssets?: readonly SelectedGenerationAsset[];
	outputKind?: "image" | "video";
}): SectionAutomationRun => {
	const { projectId, documentId, sectionIds, selectedAssets = [] } = options;
	const outputKind = options.outputKind ?? "image";
	const tasks = [...options.tasks];
	const counts = emptyStageCounts();
	const items: SectionAutomationRunItem[] = sectionIds.map((sectionId) => {
		const task = latestSectionGenerationTask(tasks, documentId, sectionId);
		const stage = sectionAutomationStageFromTask(task);
		counts[stage] += 1;
		const matchedTasks = sectionGenerationTasks(tasks, documentId, sectionId);
		// 版本口径：图片沿用结果面板的版本序（同一章节的已完成任务逐个平铺），
		// 视频以「一格一段视频」计数，一格不因多次重生成而变成多个镜头。
		const versionCount =
			outputKind === "image"
				? documentGenerationVersions(tasks, projectId, documentId, sectionId).length
				: matchedTasks
						.filter((item) => resourceGenerationStatusKind(item.status) === "completed")
						.reduce((total, item) => total + completedAssetsOf(item, outputKind).length, 0);
		const failedOutputCount = matchedTasks
			.filter((item) => resourceGenerationStatusKind(item.status) === "failed")
			.reduce((total, item) => total + completedAssetsOf(item, outputKind).length, 0);
		const hasPrimary = selectedAssets.some(
			(asset) =>
				asset.sourceDocumentId?.trim() === documentId &&
				asset.resourceId?.trim() === sectionId &&
				asset.kind === outputKind,
		);
		return {
			sectionId,
			stage,
			taskId: task?.id,
			batchId: task?.batchId,
			versionCount,
			failedOutputCount,
			hasPrimary,
			retryable: stage === "failed" && task?.retryable !== false,
			message: task?.error || task?.message || undefined,
			updatedAt: task?.updatedAt,
		};
	});
	const settled = items.filter(
		(item) => item.stage === "succeeded" || item.stage === "failed",
	).length;
	return {
		projectId,
		documentId,
		outputKind,
		items,
		counts,
		total: items.length,
		settled,
		progress: items.length ? settled / items.length : 0,
		activeBatchId: latestBatchId(
			tasks.filter(
				(task) =>
					task.documentId?.trim() === documentId &&
					sectionIds.includes(task.sectionId?.trim() ?? ""),
			),
		),
		retryableSectionIds: items.filter((item) => item.retryable).map((item) => item.sectionId),
	};
};

// 运行级提示：只在有需要用户处理的项时给一句话，避免每次渲染都复述规范。
export const sectionAutomationRunSummary = (run: SectionAutomationRun) => {
	if (run.total === 0) return "本册还没有可推进的章节";
	const parts = sectionAutomationStages
		.map((stage) => [stage, run.counts[stage]] as const)
		.filter(([, count]) => count > 0)
		.map(([stage, count]) => `${sectionAutomationStageLabel[stage]} ${count}`);
	return parts.join(" · ");
};

import { documentCategoryDescriptorMap } from "@/domains/documents/lib/categories";
import type { DocumentCategory } from "@/domains/documents/stores";

// 文档自动化环节的唯一事实源。
// 类别语义（catalog / sequence / source）从类别描述符的 resourcePanel 派生，
// 不在这里再抄一份类别清单；环节只描述「一个章节实体在流水线上的位置」。
export type DocumentAutomationKind = "catalog" | "sequence" | "source";

// 章节维度的环节状态。顺序即推进顺序，failed 是 succeeded 之外的一条分支。
export const sectionAutomationStages = [
	"not_started",
	"queued",
	"generating",
	"succeeded",
	"failed",
] as const;

export type SectionAutomationStage = (typeof sectionAutomationStages)[number];

export interface DocumentAutomationProfile {
	kind: DocumentAutomationKind;
	// 该类别章节的产出物类型；null 表示这一环不产出媒体资源（例如剧本源文本）。
	outputKind: "image" | "video" | null;
	// 该类别是否有可推进的生成环节。
	generates: boolean;
}

export const documentAutomationProfiles: Record<DocumentAutomationKind, DocumentAutomationProfile> =
	{
		catalog: { kind: "catalog", outputKind: "image", generates: true },
		sequence: { kind: "sequence", outputKind: "video", generates: true },
		source: { kind: "source", outputKind: null, generates: false },
	};

export const automationKindForCategory = (
	category?: DocumentCategory | null,
): DocumentAutomationKind => {
	if (!category) return "source";
	const panel = documentCategoryDescriptorMap[category]?.resourcePanel;
	if (panel === "catalog") return "catalog";
	if (panel === "sequence") return "sequence";
	return "source";
};

export const automationProfileForCategory = (
	category?: DocumentCategory | null,
): DocumentAutomationProfile => documentAutomationProfiles[automationKindForCategory(category)];

export const sectionAutomationStageLabel: Record<SectionAutomationStage, string> = {
	not_started: "未开始",
	queued: "已排队",
	generating: "生成中",
	succeeded: "已生成",
	failed: "失败",
};

// 环节是否还需要用户/Agent 推进（未开始、失败可重跑，排队与生成中不可重复提交）。
export const isActionableAutomationStage = (stage: SectionAutomationStage) =>
	stage === "not_started" || stage === "failed";

export const isSettledAutomationStage = (stage: SectionAutomationStage) =>
	stage === "succeeded" || stage === "failed";

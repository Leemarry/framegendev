import type { GenerationTask } from "@/domains/generation/api/generation";
import {
	generationStatusForSection,
	resourceGenerationStatusTime,
	type ResourceGenerationStatus,
} from "@/domains/generation/lib/resource-generation-status";
import { sectionGenerationIdentityKeyOf } from "@/domains/documents/lib/section-generation";

/**
 * 一个角色/分镜「当下在干什么」。
 *
 * 弹窗里看到的生成结果，和资源栏看到的「生成中」必须是同一件事：外面发起的批量
 * 生成还没回执时列表只有乐观占位，任务落库后才有服务端状态，所以这里把两层合并成
 * 一份按 section 索引的活动表，谁都能查，不必各自重写一遍取最新逻辑。
 */
export interface SectionGenerationActivityResource {
	blockId: string;
	documentId: string;
	id: string;
	sectionId?: string;
}

export const sectionGenerationActivityKey = (
	documentId?: string | null,
	sectionId?: string | null,
) => sectionGenerationIdentityKeyOf(documentId ?? "", sectionId ?? "");

export const sectionGenerationActivityOf = (
	activity: ReadonlyMap<string, ResourceGenerationStatus>,
	documentId?: string | null,
	sectionId?: string | null,
) => activity.get(sectionGenerationActivityKey(documentId, sectionId));

/**
 * 同一个 section 可能有两种 id（blockId / sectionId），任务和资源各用一套，
 * 两套都要能查到，否则「任务在跑但弹窗查不到」。
 */
export const sectionGenerationActivityMap = ({
	optimisticStatuses,
	resources,
	tasks,
}: {
	optimisticStatuses: Record<string, ResourceGenerationStatus>;
	resources: readonly SectionGenerationActivityResource[];
	tasks: readonly GenerationTask[];
}) => {
	const activity = new Map<string, ResourceGenerationStatus>();
	for (const resource of resources) {
		const sectionIds = [resource.blockId, resource.sectionId ?? ""].filter(
			(id, index, all) => id && all.indexOf(id) === index,
		);
		const serverStatuses = sectionIds
			.map((sectionId) =>
				generationStatusForSection(tasks as GenerationTask[], resource.documentId, sectionId),
			)
			.filter((status): status is ResourceGenerationStatus => Boolean(status));
		const latestServerStatus = latestGenerationStatus(serverStatuses);
		const status = latestGenerationStatus(
			[latestServerStatus, optimisticStatuses[resource.id]].filter(
				(candidate): candidate is ResourceGenerationStatus => Boolean(candidate),
			),
		);
		if (!status) continue;
		for (const sectionId of sectionIds) {
			activity.set(sectionGenerationActivityKey(resource.documentId, sectionId), status);
		}
	}
	return activity;
};

const latestGenerationStatus = (statuses: ResourceGenerationStatus[]) =>
	statuses.reduce<ResourceGenerationStatus | undefined>(
		(latest, status) =>
			!latest || resourceGenerationStatusTime(status) >= resourceGenerationStatusTime(latest)
				? status
				: latest,
		undefined,
	);

export type GenerationActivityRailState = "canceled" | "failed" | "generating";

/** 侧栏缩略图只需要三种活动态：在生成、生成失败、已取消。已完成交给结果本身。 */
export const generationActivityRailState = (
	activity?: ResourceGenerationStatus,
): GenerationActivityRailState | undefined => {
	if (!activity) return undefined;
	if (activity.kind === "pending") return "generating";
	if (activity.kind === "failed") return "failed";
	if (activity.kind === "canceled") return "canceled";
	return undefined;
};

import { getGenerationTasks, type GenerationTask } from "@/domains/generation/api/generation";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { resourceGenerationStatusKind } from "./resource-generation-status";

export const loadDocumentGenerationHistory = async (projectId: string) => {
	const tasks = new Map<string, GenerationTask>();
	const limit = 500;
	for (let offset = 0; ; offset += limit) {
		const page = await getGenerationTasks(null, "image", undefined, projectId, { limit, offset });
		const before = tasks.size;
		for (const task of page.tasks) tasks.set(task.id, task);
		if (page.tasks.length < limit) return [...tasks.values()];
		if (tasks.size === before) throw new Error("任务历史在分页过程中发生变化，请刷新重试");
	}
};

export interface DocumentGenerationVersion {
	key: string;
	taskId: string;
	slotIndex: number;
	assetId?: string;
	src: string;
}

export const documentGenerationVersions = (
	tasks: GenerationTask[],
	projectId: string,
	documentId: string,
	sectionId: string,
	mode: "completed" | "partial" = "completed",
): DocumentGenerationVersion[] =>
	[...new Map(tasks.map((task) => [task.id, task])).values()]
		.filter(
			(task) =>
				task.projectId === projectId &&
				task.documentId === documentId &&
				task.sectionId === sectionId &&
				task.kind === "image" &&
				resourceGenerationStatusKind(task.status) === (mode === "partial" ? "failed" : "completed"),
		)
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
		.flatMap((task) =>
			task.assets
				.flatMap((asset, index) => {
					// Legacy tasks without tombstones retain their original array order.
					const slotIndex = asset.slotIndex ?? (task.deletedAssetSlots?.length ? -1 : index);
					const src = generationAssetSource(asset);
					return slotIndex < 0 ||
						asset.kind !== "image" ||
						!src ||
						task.deletedAssetSlots?.includes(slotIndex)
						? []
						: [
								{
									key: `${task.id}:${slotIndex}`,
									taskId: task.id,
									slotIndex,
									assetId: asset.assetId,
									src,
								},
							];
				})
				.sort((a, b) => a.slotIndex - b.slotIndex),
		);

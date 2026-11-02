import { useCallback, useMemo } from "react";
import useSWR from "swr";
import {
	type GenerationKind,
	type GenerationTasksResponse,
	generationProjectConversationScopeId,
	generationTasksQueryKey,
	getGenerationTasks,
} from "@/domains/generation/api/generation";
import {
	getWorkspaceDocumentResources,
	workspaceDocumentResourcesKey,
} from "@/domains/workspace/api/workspace";
import { hasPendingGenerationTasks } from "@/domains/generation/lib/resource-generation-status";
import {
	sectionGenerationActivityMap,
	type SectionGenerationActivityResource,
} from "@/domains/generation/lib/section-generation-activity";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";

// 有任务在跑就快速跟上（外面点开始、这里马上变「生成中」）；
// 闲着也慢速兜底，别的地方（批量、另一个窗口）提交的任务同样能被发现。
const activityBusyRefreshIntervalMs = 3_000;
const activityIdleRefreshIntervalMs = 15_000;

const emptyResources: SectionGenerationActivityResource[] = [];

/**
 * 按 section 索引的生成活动表（任务状态 ⊕ 乐观占位）。
 *
 * 批量生成是「提交 → 优化 → 排到才提交任务」，中间这段时间服务端还没有任务，
 * 只有资源栏的乐观占位；两层合起来才能让弹窗也立刻显示「生成中」。
 */
export const useSectionGenerationActivity = ({
	kind,
	projectId,
}: {
	kind: GenerationKind;
	projectId?: string | null;
}) => {
	const normalizedProjectId = projectId?.trim() ?? "";
	const optimisticStatuses = useMediaGenerationStore((state) => state.optimisticStatuses);
	const optimisticPending = useMemo(
		() => Object.values(optimisticStatuses).some((status) => status.kind === "pending"),
		[optimisticStatuses],
	);
	const scopeId = normalizedProjectId
		? generationProjectConversationScopeId(normalizedProjectId)
		: "";
	const { data: resourceData } = useSWR(
		normalizedProjectId ? workspaceDocumentResourcesKey(normalizedProjectId) : null,
		() => getWorkspaceDocumentResources(normalizedProjectId),
		{ revalidateOnFocus: false },
	);
	/*
	 * 乐观占位还在时也要快轮询：任务落库前会先有一段时间没有服务端记录，
	 * 只按 page.tasks 判断的话，这段时间的轮询会退到 15s，任务出现得慢半拍。
	 */
	const refreshInterval = useCallback(
		(page?: GenerationTasksResponse | null) =>
			optimisticPending || (page && hasPendingGenerationTasks(page.tasks))
				? activityBusyRefreshIntervalMs
				: activityIdleRefreshIntervalMs,
		[optimisticPending],
	);
	const { data: taskData } = useSWR(
		normalizedProjectId ? generationTasksQueryKey(null, kind, scopeId, normalizedProjectId) : null,
		() => getGenerationTasks(null, kind, scopeId, normalizedProjectId),
		{ refreshInterval },
	);
	const resources = resourceData?.resources ?? emptyResources;
	const tasks = taskData?.tasks;

	return useMemo(
		() =>
			sectionGenerationActivityMap({
				optimisticStatuses,
				resources,
				tasks: tasks ?? [],
			}),
		[optimisticStatuses, resources, tasks],
	);
};

import type { GenerationBatchResponse } from "@/domains/generation/api/generation";
import {
	resourceGenerationStatusTime,
	type ResourceGenerationStatus,
} from "@/domains/generation/lib/resource-generation-status";
import { isFailedGenerationBatchStatus } from "@/domains/generation/lib/section-batch-requests";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";

// 批量生成的乐观状态：提交前先占位，回执后换成真实任务，服务端状态到达后清掉。
// 资源 key 一律用文档资源 id（`resource.id`），任务派生状态也按同一 key 合并。

const resourceKeys = (resourceIds: readonly (string | undefined)[]) =>
	resourceIds.map((id) => id?.trim() ?? "").filter(Boolean);

/** 提交前占位：每个目标资源立即显示「生成中」，列表与资源栏无需等服务端回执。 */
export const markBatchGenerationSubmitting = (
	resourceIds: readonly (string | undefined)[],
	message = "正在提交生成任务",
) => {
	for (const resourceKey of resourceKeys(resourceIds)) {
		useMediaGenerationStore.getState().markGenerating(resourceKey, {
			message,
			taskId: `local:${resourceKey}`,
		});
	}
};

/**
 * 回执：已受理的子项继续显示「生成中」，被当场拒绝的直接显示失败原因。
 *
 * 异步批次里「受理」不等于「已提交」——排队和优化中的子项本来就没有 taskId，
 * 所以不能再用 taskId 是否存在来判断成败，否则整批一受理就被标成失败。
 */
export const applyBatchGenerationReceipt = (receipt: GenerationBatchResponse) => {
	receipt.items.forEach((item, index) => {
		const resourceKey = item.id.trim();
		if (!resourceKey) return;

		const placeholderTaskId = `batch:${receipt.id}:${item.id || index}`;
		if (isFailedGenerationBatchStatus(item.status)) {
			useMediaGenerationStore.getState().markFailed(resourceKey, {
				message: item.error?.trim() || "子任务提交失败",
				taskId: placeholderTaskId,
			});
			return;
		}

		useMediaGenerationStore.getState().markGenerating(resourceKey, {
			message: batchGenerationPendingMessage(item.status, item.message),
			taskId: item.taskId?.trim() || placeholderTaskId,
		});
	});
};

// 排队/优化/提交这三个阶段对用户是同一件事「还没出图」，但文案要说明卡在哪一步。
const batchGenerationPendingMessage = (status: string, message?: string) => {
	if (message?.trim()) return message.trim();
	switch (status.trim().toLowerCase()) {
		case "queued":
			return "已排队，等待提交";
		case "optimizing":
			return "正在优化提示词";
		case "submitting":
			return "正在提交生成任务";
		default:
			return "生成任务已提交";
	}
};

/**
 * 提交整体失败：请求没发出去才标失败；已经发出但没有回执时保持「生成中」，
 * 因为服务端可能已经建了任务，不能把未知当失败。
 */
export const markBatchGenerationSubmitFailed = (
	resourceIds: readonly (string | undefined)[],
	message: string,
	options: { uncertain?: boolean } = {},
) => {
	for (const resourceKey of resourceKeys(resourceIds)) {
		if (options.uncertain) {
			useMediaGenerationStore.getState().markGenerating(resourceKey, {
				message: "提交结果未知，请核对创作台任务",
				taskId: `local:${resourceKey}`,
			});
			continue;
		}

		useMediaGenerationStore.getState().markFailed(resourceKey, {
			message,
			taskId: `local:${resourceKey}`,
		});
	}
};

/** 服务端状态到达后清掉同资源的乐观层，避免旧状态常驻并压过真实结果。 */
export const pruneSettledOptimisticStatuses = (
	realStatuses: ReadonlyMap<string, ResourceGenerationStatus>,
) => {
	if (realStatuses.size === 0) return;

	const store = useMediaGenerationStore.getState();
	for (const [resourceKey, optimisticStatus] of Object.entries(store.optimisticStatuses)) {
		const realStatus = realStatuses.get(resourceKey);
		if (
			realStatus &&
			resourceGenerationStatusTime(realStatus) >= resourceGenerationStatusTime(optimisticStatus)
		) {
			store.clearStatus(resourceKey);
		}
	}
};

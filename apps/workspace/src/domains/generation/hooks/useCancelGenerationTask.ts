import { useCallback, useState } from "react";
import { mutate as mutateSWR } from "swr";
import { cancelGenerationTask, generationTasksKey } from "@/domains/generation/api/generation";
import { useToast } from "@/hooks/useToast";
import { errorMessage } from "@/shared/lib/error-message";

// 取消一条正在跑的生成任务。
//
// 只有用户显式点击「取消生成」才会走到这里：切角色、换段落、关弹窗都是「先干别的」，
// 不是放弃这次生成，所以那些路径一律不调用本 hook。

/** 服务端把「任务已结束」映射成 409；这不是失败，刷新一次让界面看到最终状态即可。 */
const isAlreadySettledError = (error: unknown) =>
	Boolean(
		error &&
		typeof error === "object" &&
		"code" in error &&
		Number((error as { code?: unknown }).code) === 409,
	);

/** 取消后任务列表必须重新拉一次，否则卡片还停在「生成中」。 */
const revalidateGenerationTaskCaches = () =>
	mutateSWR((key) => Array.isArray(key) && key[0] === generationTasksKey, undefined, {
		revalidate: true,
	});

export const useCancelGenerationTask = () => {
	const toast = useToast();
	const [cancelingTaskIds, setCancelingTaskIds] = useState<string[]>([]);

	const cancel = useCallback(
		async (taskId: string) => {
			const id = taskId.trim();
			if (!id) return false;
			let started = false;
			setCancelingTaskIds((current) => {
				if (current.includes(id)) return current;
				started = true;
				return [...current, id];
			});
			if (!started) return false;

			try {
				await cancelGenerationTask(id);
				await revalidateGenerationTaskCaches();
				toast.info("已取消这次生成", {
					description: "不再等待这条结果；上游可能仍在出图，需要的话可以重试。",
				});
				return true;
			} catch (error) {
				// 任务刚好在这一刻结束：不算取消失败，刷新让界面显示真实结果。
				await revalidateGenerationTaskCaches();
				if (isAlreadySettledError(error)) {
					toast.info("这条任务已经结束", { description: "无需取消，已刷新为最新状态。" });
					return false;
				}
				toast.error("取消失败", {
					description: errorMessage(error, "服务端没有确认取消，请稍后重试。"),
				});
				return false;
			} finally {
				setCancelingTaskIds((current) => current.filter((item) => item !== id));
			}
		},
		[toast],
	);

	const isCanceling = useCallback(
		(taskId: string) => cancelingTaskIds.includes(taskId.trim()),
		[cancelingTaskIds],
	);

	return { cancel, cancelingTaskIds, isCanceling };
};

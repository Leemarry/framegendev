import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
	cancelPromptOptimizeTask,
	promptOptimizeCenterSnapshot,
	startPromptOptimizeTask,
	subscribePromptOptimizeCenter,
	type PromptOptimizeStartRequest,
	type PromptOptimizeTask,
} from "@/domains/generation/lib/prompt-optimize-center";

export interface UsePromptOptimizeTasksOptions {
	/** 当前面板关心的作用域：只映射这一批任务，别的页面的任务不受影响。 */
	scopeKey: string;
	/** 每产出一版结果就回调一次：用来把优化稿写回该角色自己的草稿。 */
	onResult?: (key: string, prompt: string) => void;
}

/**
 * 订阅全局优化中心的视图层。
 *
 * 这里不持有请求，也不在卸载时 abort——只负责把中心的任务表映射成组件状态，
 * 所以关闭弹窗、切换角色都不会打断正在跑的优化。
 * 重新挂载时会立刻看到未结束的任务，进度是连续的。
 */
export const usePromptOptimizeTasks = ({ scopeKey, onResult }: UsePromptOptimizeTasksOptions) => {
	const tasks = useSyncExternalStore(
		subscribePromptOptimizeCenter,
		promptOptimizeCenterSnapshot,
		promptOptimizeCenterSnapshot,
	);
	const onResultRef = useRef(onResult);
	onResultRef.current = onResult;
	const appliedRef = useRef(new Set<string>());

	/*
	 * 任务可能在面板卸载期间就完成了（中心一直在跑），那时候没有回调可收。
	 * 所以挂载后、以及每次任务表变化时都补一次：把已完成的结果写回对应角色的草稿。
	 * 用 key+prompt 去重，避免同一份结果被反复写回。
	 */
	useEffect(() => {
		for (const task of Object.values(tasks)) {
			if (task.scopeKey !== scopeKey) continue;
			if (task.status !== "done" || !task.prompt) continue;
			const signature = `${task.key}:${task.prompt}`;
			if (appliedRef.current.has(signature)) continue;
			appliedRef.current.add(signature);
			onResultRef.current?.(task.key, task.prompt);
		}
	}, [scopeKey, tasks]);

	const scopedTasks = useMemo(() => {
		const result: Record<string, PromptOptimizeTask> = {};
		for (const [key, task] of Object.entries(tasks)) {
			if (task.scopeKey === scopeKey) result[key] = task;
		}
		return result;
	}, [scopeKey, tasks]);

	const isRunning = useMemo(
		() => Object.values(scopedTasks).some((task) => task.status === "optimizing"),
		[scopedTasks],
	);

	const start = useCallback(
		(request: Omit<PromptOptimizeStartRequest, "scopeKey">) =>
			startPromptOptimizeTask({ ...request, scopeKey }),
		[scopeKey],
	);

	const cancel = useCallback((key: string) => cancelPromptOptimizeTask(key), []);

	return {
		cancel,
		isRunning,
		start,
		tasks: scopedTasks,
	};
};

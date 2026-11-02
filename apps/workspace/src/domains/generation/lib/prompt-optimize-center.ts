import { toast } from "sonner";
import type { GenerationMessageRequest } from "@/domains/generation/api/generation";
import {
	type PromptOptimizeRunContext,
	type PromptOptimizeRunInput,
	type PromptOptimizeRunResult,
	runPromptOptimize,
} from "@/domains/generation/lib/prompt-optimize-runner";

export type PromptOptimizeTaskStatus = "optimizing" | "done" | "error" | "cancelled";

export interface PromptOptimizeTask {
	error?: string;
	finishedAt?: number;
	key: string;
	/** 优化稿；流式场景下会逐步更新，完成后是终稿。 */
	prompt?: string;
	scopeKey: string;
	/** 任务真正开始的时刻：切走再切回来，界面上显示的用时才不会从 0 重新算。 */
	startedAt: number;
	status: PromptOptimizeTaskStatus;
	title: string;
}

export interface PromptOptimizeTaskTarget extends PromptOptimizeRunInput {
	/** 该角色的 capability（如 character / storyboard）。 */
	capabilityId?: string;
	documentContext?: GenerationMessageRequest["documentContext"];
	historySessionId?: string | null;
	key: string;
	title: string;
}

export interface PromptOptimizeStartRequest {
	context: PromptOptimizeRunContext;
	scopeKey: string;
	target: PromptOptimizeTaskTarget;
}

/*
 * 全局提示词优化中心。
 *
 * 放在模块作用域而不是组件里，是为了让任务的生命周期脱离 UI：
 * 优化要跑几十秒，用户中途会切角色、关弹窗、甚至跳到别的页面，
 * 只要任务挂在组件上，卸载时 AbortController 就会把请求掐掉——用户从没要求取消。
 *
 * 结束方式有三种：
 * 1. 跑完（done）；
 * 2. 用户显式点「停止」（cancelled）；
 * 3. 上游一直不响应，超时自动失败（error）。
 *
 * 第 3 条是必须的：额度不足、密钥失效、上游排队时，SSE 可能既不报错也不返回，
 * 请求会永远挂着，界面就一直显示「优化中」。任何任务都必须能收敛到终态。
 */

/**
 * 迟迟不开口的容忍时间。
 *
 * 额度不足、密钥失效时，上游常常既不报错也不返回（请求挂在网关里），
 * 用户只能干看着「优化中」。这个阈值让失败在 45 秒内落地，而不是等到连接自己断。
 */
export const promptOptimizeFirstTokenTimeoutMs = 45_000;
/** 已经开始吐字之后，卡多久算断流。 */
export const promptOptimizeIdleTimeoutMs = 90_000;
/** 单条优化的绝对上限，防止上游持续吐字但不收尾。 */
export const promptOptimizeHardTimeoutMs = 10 * 60_000;

const tasks = new Map<string, PromptOptimizeTask>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

let snapshot: Record<string, PromptOptimizeTask> = {};

const emit = () => {
	snapshot = Object.fromEntries(tasks);
	for (const listener of listeners) listener();
};

export const subscribePromptOptimizeCenter = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const promptOptimizeCenterSnapshot = () => snapshot;

const patchTask = (key: string, patch: Partial<PromptOptimizeTask>) => {
	const previous = tasks.get(key);
	if (!previous) return;
	tasks.set(key, { ...previous, ...patch });
	emit();
};

const formatSeconds = (ms: number) => Math.max(1, Math.round(ms / 1000));

export const startPromptOptimizeTask = async (
	request: PromptOptimizeStartRequest,
): Promise<PromptOptimizeTask | null> => {
	const { context, scopeKey, target } = request;
	// 同一条已经在跑就直接复用它：重复点击不再发第二个请求，也不会多一个计时器。
	const existing = tasks.get(target.key);
	if (existing?.status === "optimizing") return existing;

	tasks.set(target.key, {
		key: target.key,
		prompt: existing?.prompt,
		scopeKey,
		startedAt: Date.now(),
		status: "optimizing",
		title: target.title,
	});
	emit();

	const controller = new AbortController();
	controllers.set(target.key, controller);

	let timeoutMessage: string | null = null;
	let started = false;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	const abortForTimeout = (message: string) => {
		if (controller.signal.aborted) return;
		timeoutMessage = message;
		controller.abort();
	};
	const armIdleTimer = () => {
		if (idleTimer) clearTimeout(idleTimer);
		// 第一次有输出前用更短的阈值：上游根本没接活，没必要等它一分钟。
		const waitingForFirstToken = !started;
		started = true;
		idleTimer = setTimeout(
			() => {
				abortForTimeout(
					waitingForFirstToken
						? `模型 ${formatSeconds(promptOptimizeFirstTokenTimeoutMs)} 秒没有开始返回内容，已自动停止。常见原因：额度不足、密钥失效或上游无响应。`
						: `模型中途停顿超过 ${formatSeconds(promptOptimizeIdleTimeoutMs)} 秒，已自动停止。`,
				);
			},
			waitingForFirstToken ? promptOptimizeFirstTokenTimeoutMs : promptOptimizeIdleTimeoutMs,
		);
	};
	const hardTimer = setTimeout(() => {
		abortForTimeout(
			`优化超过 ${formatSeconds(promptOptimizeHardTimeoutMs)} 秒仍未结束，已自动停止。可以让模型重新生成，或换一个更快的模型。`,
		);
	}, promptOptimizeHardTimeoutMs);
	armIdleTimer();

	let result: PromptOptimizeRunResult;
	try {
		result = await runPromptOptimize(
			{
				...context,
				capabilityId: target.capabilityId ?? context.capabilityId,
				documentContext: target.documentContext ?? context.documentContext,
				historySessionId: target.historySessionId ?? context.historySessionId,
				referencePreviousShot: target.referencePreviousShot ?? context.referencePreviousShot,
			},
			target,
			{
				signal: controller.signal,
				// 只要上游还在吐字就重置空闲计时：慢模型不算卡死。
				onActivity: armIdleTimer,
				onDelta: (prompt) => patchTask(target.key, { prompt }),
				onOptimized: (prompt) => patchTask(target.key, { prompt }),
			},
		);
	} catch (caught) {
		// 兜底：任何没被 runner 吃掉的异常也要落成终态，不能让界面永远转圈。
		result = {
			cancelled: false,
			error: caught instanceof Error ? caught.message : "提示词优化失败，请稍后重试。",
			prompt: null,
			unchanged: false,
		};
	} finally {
		clearTimeout(hardTimer);
		if (idleTimer) clearTimeout(idleTimer);
	}

	controllers.delete(target.key);

	const fail = (message: string) => {
		patchTask(target.key, {
			error: message,
			finishedAt: Date.now(),
			status: "error",
		});
		// 面板可能已经关掉/切走，所以提示放在中心这一层：用户在任何页面都能知道失败了。
		toast.error("提示词优化失败", { description: message });
		return tasks.get(target.key) ?? null;
	};

	if (result.cancelled) {
		// 超时也会走到这里（abort 的表现和用户取消一样），要靠 timeoutMessage 区分。
		if (timeoutMessage) return fail(timeoutMessage);
		patchTask(target.key, { finishedAt: Date.now(), status: "cancelled" });
		return tasks.get(target.key) ?? null;
	}
	if (result.error || !result.prompt) return fail(result.error ?? "没有返回优化结果。");
	patchTask(target.key, {
		finishedAt: Date.now(),
		prompt: result.prompt,
		status: "done",
	});
	return tasks.get(target.key) ?? null;
};

/** 取消单条：只有用户显式点这一条的停止才调用。 */
export const cancelPromptOptimizeTask = (key: string) => {
	controllers.get(key)?.abort();
	controllers.delete(key);
	const task = tasks.get(key);
	if (!task) return;
	tasks.set(key, { ...task, finishedAt: Date.now(), status: "cancelled" });
	emit();
};

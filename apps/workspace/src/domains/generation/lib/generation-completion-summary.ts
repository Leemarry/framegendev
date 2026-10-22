import { kindLabel } from "@/domains/generation/hooks/generationFormatters";
import type { GenerationKind } from "@/domains/generation/api/generation";
import { resourceGenerationStatusKind } from "./resource-generation-status";

// 生成任务终态提醒的聚合规则。
//
// 两个必须满足的产品约束：
// 1. 一批只提醒一次。一次批量生成 4 张图会产生 4 条任务，逐条弹提醒会刷屏。
//    批次已经写在任务记录上（BatchID），有就按批次归组，没有就退化成单条一组。
// 2. 失败必须区分能不能重试。内容审核拒绝重试多少次都还是被拒，给一个必然失败的
//    重试按钮等于骗用户；只有 retryable 的失败才提供重试。
export interface GenerationTerminalTask {
	id: string;
	batchId?: string;
	kind?: string;
	status: string;
	error?: string;
	errorCode?: string;
	retryable?: boolean;
}

export interface GenerationCompletionGroup {
	key: string;
	kind?: string;
	tasks: GenerationTerminalTask[];
	completed: number;
	failed: GenerationTerminalTask[];
	retryableTaskIds: string[];
}

export interface GenerationCompletionNotice {
	tone: "success" | "error";
	title: string;
	description: string;
	/** 非空时界面应提供「重试」按钮；为空表示这类失败重试无效。 */
	retryableTaskIds: string[];
}

const groupKeyForTask = (task: GenerationTerminalTask) => task.batchId?.trim() || task.id;

export const groupGenerationTerminalTasks = (
	tasks: GenerationTerminalTask[],
): GenerationCompletionGroup[] => {
	const buckets = new Map<string, GenerationTerminalTask[]>();
	for (const task of tasks) {
		// 只处理终态；「pending」说明还在跑，此时提醒是错的。
		if (resourceGenerationStatusKind(task.status) === "pending") continue;
		const key = groupKeyForTask(task);
		const bucket = buckets.get(key);
		if (bucket) {
			bucket.push(task);
		} else {
			buckets.set(key, [task]);
		}
	}

	return [...buckets.entries()].map(([key, items]) => {
		const failed = items.filter((task) => resourceGenerationStatusKind(task.status) === "failed");
		return {
			key,
			kind: items[0]?.kind,
			tasks: items,
			completed: items.length - failed.length,
			failed,
			retryableTaskIds: failed.filter((task) => task.retryable).map((task) => task.id),
		};
	});
};

export const generationCompletionNotice = (
	group: GenerationCompletionGroup,
): GenerationCompletionNotice => {
	const noun = kindNoun(group.kind);

	if (group.failed.length === 0) {
		return {
			tone: "success",
			title: "生成完成",
			description: `${group.completed} 个${noun}已生成完成。`,
			retryableTaskIds: [],
		};
	}

	const reason = firstFailureReason(group.failed);
	const counts =
		group.completed > 0
			? `${group.completed} 个完成，${group.failed.length} 个失败`
			: `${group.failed.length} 个${noun}生成失败`;

	return {
		tone: "error",
		title: group.completed > 0 ? "部分生成失败" : "生成失败",
		description: reason ? `${counts}。${reason}` : `${counts}。`,
		retryableTaskIds: group.retryableTaskIds,
	};
};

const kindNoun = (kind?: string) => (kind ? kindLabel(kind as GenerationKind) : "内容");

const firstFailureReason = (failed: GenerationTerminalTask[]) => {
	for (const task of failed) {
		const reason = task.error?.trim();
		if (reason) return reason;
	}
	return "";
};

/**
 * 撤销 / 重做 —— 只记项目快照，不记"哪个滑杆动了几下"。
 *
 * 为什么用快照而不是命令模式：导演台的状态都是不可变对象，一次变更就是一份新引用，
 * 存引用几乎不花内存；反过来要实现"每个操作的反向操作"，漏掉一个就会出现在
 * 撤销后数据和界面对不上的诡异问题。
 */

import type { DirectorProject } from "../model/document";

/** 历史栈上限：导演台的对象数量有限，200 步足够，再深只是白占内存。 */
export const historyLimit = 200;

export interface HistoryState<T> {
	/** 当前状态。 */
	present: T;
	/** 更早的状态，末尾是最近一步。 */
	past: readonly T[];
	/** 被撤销掉的状态，末尾是最近一次撤销。 */
	future: readonly T[];
}

export const createHistory = <T>(present: T): HistoryState<T> => ({
	present,
	past: [],
	future: [],
});

/**
 * 记一步新状态。
 *
 * 新状态与当前完全相同（同一引用）时不记 —— 否则点一下不动的滑杆也会占掉一次撤销。
 */
export const pushHistory = <T>(history: HistoryState<T>, next: T): HistoryState<T> => {
	if (next === history.present) return history;
	const past = [...history.past, history.present];
	return {
		present: next,
		past: past.length > historyLimit ? past.slice(past.length - historyLimit) : past,
		future: [],
	};
};

/** 撤销一步；没有可撤销的返回原对象。 */
export const undoHistory = <T>(history: HistoryState<T>): HistoryState<T> => {
	const previous = history.past[history.past.length - 1];
	if (previous === undefined) return history;
	return {
		present: previous,
		past: history.past.slice(0, -1),
		future: [history.present, ...history.future],
	};
};

/** 重做一步；没有可重做的返回原对象。 */
export const redoHistory = <T>(history: HistoryState<T>): HistoryState<T> => {
	const next = history.future[0];
	if (next === undefined) return history;
	return {
		present: next,
		past: [...history.past, history.present],
		future: history.future.slice(1),
	};
};

/**
 * 外部数据被改掉时对齐当前值（例如切换节点、从服务端重新加载）。
 *
 * 历史保留不动：用户切回来还能继续撤销，但不再拿旧快照覆盖新数据。
 */
export const syncHistory = <T>(history: HistoryState<T>, present: T): HistoryState<T> =>
	history.present === present ? history : { ...history, present };

/** 撤销/重做快捷键判定。 */
export const historyShortcut = (
	event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey">,
): "undo" | "redo" | null => {
	if (!(event.ctrlKey || event.metaKey)) return null;
	const key = event.key.toLowerCase();
	if (key !== "z") return null;
	return event.shiftKey ? "redo" : "undo";
};

/** 导演台专用的历史类型，写在这里免得调用方各写一遍。 */
export type DirectorHistory = HistoryState<DirectorProject>;

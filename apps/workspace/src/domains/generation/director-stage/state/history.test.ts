import { describe, expect, it } from "vitest";

import {
	createHistory,
	historyLimit,
	historyShortcut,
	pushHistory,
	redoHistory,
	syncHistory,
	undoHistory,
} from "./history";

const num = (value: number) => value;

describe("历史栈", () => {
	it("初始没有可撤销可重做", () => {
		const history = createHistory(num(1));
		expect(undoHistory(history)).toBe(history);
		expect(redoHistory(history)).toBe(history);
	});

	it("记一步后可撤销", () => {
		const history = pushHistory(createHistory(num(1)), num(2));
		expect(history.present).toBe(2);
		const undone = undoHistory(history);
		expect(undone.present).toBe(1);
		expect(redoHistory(undone).present).toBe(2);
	});

	it("同引用不入栈", () => {
		const history = createHistory(num(1));
		expect(pushHistory(history, num(1))).toBe(history);
	});

	it("新操作清空重做栈", () => {
		let history = pushHistory(createHistory(num(1)), num(2));
		history = undoHistory(history);
		history = pushHistory(history, num(3));
		expect(history.future).toEqual([]);
		expect(redoHistory(history)).toBe(history);
	});

	it("连续撤销回到最初，再撤销仍是同一对象", () => {
		let history = createHistory(num(1));
		history = pushHistory(history, num(2));
		history = pushHistory(history, num(3));
		history = undoHistory(history);
		history = undoHistory(history);
		expect(history.present).toBe(1);
		expect(undoHistory(history)).toBe(history);
	});

	it("超过上限时丢最旧的一步", () => {
		let history = createHistory(num(0));
		for (let index = 1; index <= historyLimit + 5; index += 1) {
			history = pushHistory(history, num(index));
		}
		expect(history.past).toHaveLength(historyLimit);
		expect(history.past[0]).toBe(5);
	});

	it("外部数据变化只对齐当前值，不毁掉历史", () => {
		let history = pushHistory(createHistory(num(1)), num(2));
		const synced = syncHistory(history, 9);
		expect(synced.present).toBe(9);
		expect(undoHistory(synced).present).toBe(1);
		expect(syncHistory(synced, 9)).toBe(synced);
	});
});

describe("撤销快捷键", () => {
	it("Ctrl/Cmd+Z 撤销，加 Shift 重做", () => {
		expect(historyShortcut({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false })).toBe(
			"undo",
		);
		expect(historyShortcut({ key: "Z", ctrlKey: false, metaKey: true, shiftKey: true })).toBe(
			"redo",
		);
	});

	it("其他键与无修饰键不触发", () => {
		expect(
			historyShortcut({ key: "y", ctrlKey: true, metaKey: false, shiftKey: false }),
		).toBeNull();
		expect(
			historyShortcut({ key: "z", ctrlKey: false, metaKey: false, shiftKey: false }),
		).toBeNull();
	});
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { createScrollSyncDriver, syncedScrollKeyNames } from "./scroll-sync-driver";

afterEach(() => {
	vi.useRealTimers();
});

describe("createScrollSyncDriver", () => {
	it("only lets the pane that received a gesture drive the other one", () => {
		const driver = createScrollSyncDriver();

		driver.mark("editor");

		expect(driver.isDriven("editor")).toBe(true);
		expect(driver.isDriven("list")).toBe(false);
	});

	it("forgets a gesture once the input pulse is over", () => {
		vi.useFakeTimers();
		const driver = createScrollSyncDriver({ windowMs: 200 });

		driver.mark("list");
		vi.advanceTimersByTime(199);
		expect(driver.isDriven("list")).toBe(true);

		vi.advanceTimersByTime(2);
		expect(driver.isDriven("list")).toBe(false);
	});

	it("treats a later gesture on the other pane as the new driver", () => {
		vi.useFakeTimers();
		const driver = createScrollSyncDriver();

		driver.mark("editor");
		vi.advanceTimersByTime(10);
		driver.mark("list");

		expect(driver.isDriven("editor")).toBe(true);
		expect(driver.isDriven("list")).toBe(true);
	});
});

describe("syncedScrollKeyNames", () => {
	it("covers the keys that scroll a container but not typing keys", () => {
		for (const key of ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]) {
			expect(syncedScrollKeyNames.has(key)).toBe(true);
		}
		// 空格是打字，回车是换行：它们会让光标滚动，但不是「用户在滚窗格」。
		for (const key of [" ", "Enter", "Backspace", "a", "Delete"]) {
			expect(syncedScrollKeyNames.has(key)).toBe(false);
		}
	});
});

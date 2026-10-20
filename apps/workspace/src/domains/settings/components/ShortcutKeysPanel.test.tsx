import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ShortcutKeysPanel } from "./ShortcutKeysPanel";
import { primaryModifier } from "@/lib/platform";

describe("ShortcutKeysPanel", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders the read-only shortcut catalog", () => {
		render(<ShortcutKeysPanel />);

		expect(screen.getByRole("heading", { name: "快捷键" })).toBeTruthy();
		expect(screen.getByText("新建项目")).toBeTruthy();
		expect(screen.getByText("打开搜索")).toBeTruthy();
		expect(screen.getAllByText("提示词斜杠菜单").length).toBeGreaterThan(0);
		// 主修饰键按平台只显示一个：Windows / Linux 是 Ctrl，macOS 是 ⌘。
		expect(screen.getAllByText(primaryModifier).length).toBeGreaterThan(0);
		expect(screen.getAllByText("Enter").length).toBeGreaterThan(0);
	});

	it("renders the canvas group from the canvas shortcut catalog", () => {
		render(<ShortcutKeysPanel />);

		// 画布键位与画布上的「画布操作」面板同源，这里只确认分组确实接进来了。
		expect(screen.getByRole("heading", { name: "画布 · 创建节点" })).toBeTruthy();
		for (const label of [
			"添加节点",
			"打组",
			"合并分组",
			"解组",
			"搜索节点",
			"删除选中的节点或连线",
		])
			expect(screen.getAllByText(label).length).toBeGreaterThan(0);
	});
});

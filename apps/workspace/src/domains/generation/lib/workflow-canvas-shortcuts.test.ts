import { describe, expect, it } from "vitest";
import { canvasShortcutGroups, canvasShortcutText } from "./workflow-canvas-shortcuts";
import { primaryModifier } from "@/lib/platform";

describe("canvas shortcuts", () => {
	const items = canvasShortcutGroups.flatMap((group) => group.items);
	const labels = items.map((item) => item.label);

	it("documents every operation the canvas implements", () => {
		// 画布能力清单：官方帮助面板的每一条都必须有对应行；
		// 真正删掉某个能力时，这里和 WorkflowCanvasEditor 一起改。
		expect(new Set(labels).size).toBe(labels.length);
		for (const label of [
			"添加节点",
			"在画布中间添加节点",
			"操作菜单",
			"平移画布",
			"框选节点",
			"缩放",
			"放大",
			"缩小",
			"适应视图",
			"显示浮动工具栏",
			"展开提示词与参数面板",
			"连接节点",
			"断开连接（移开即关闭）",
			"拖动复制节点",
			"连副本一起复制连线",
			"打组",
			"合并分组",
			"解组",
			"搜索节点",
			"撤销",
			"重做",
			"删除选中的节点或连线",
		])
			expect(labels).toContain(label);
	});

	it("keeps every row readable", () => {
		for (const group of canvasShortcutGroups) {
			expect(group.items.length).toBeGreaterThan(0);
			for (const item of group.items) {
				expect(item.chords.length).toBeGreaterThan(0);
				for (const chord of item.chords) expect(chord.join("")).not.toBe("");
			}
		}
	});

	it("formats the alternative bindings of one row", () => {
		expect(
			canvasShortcutText({
				label: "重做",
				chords: [
					["Shift", "Z"],
					[primaryModifier, "Y"],
				],
			}),
		).toBe(`Shift + Z / ${primaryModifier} + Y`);
	});

	it("shows only the platform primary modifier", () => {
		// 以前每行都并列 Ctrl 和 ⌘，Windows 用户不知道 ⌘ 是什么键。
		const primary = canvasShortcutGroups
			.flatMap((group) => group.items)
			.filter((item) => item.chords.some((chord) => chord.includes(primaryModifier)));
		expect(primary.length).toBeGreaterThan(0);
		for (const item of canvasShortcutGroups.flatMap((group) => group.items))
			for (const chord of item.chords)
				expect(chord).not.toContain(primaryModifier === "Ctrl" ? "⌘" : "Ctrl");
	});
});

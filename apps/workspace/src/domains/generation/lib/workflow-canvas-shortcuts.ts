/**
 * 画布操作的唯一事实源：键位文案只写在这里。
 *
 * 来源是 toonflowLocal 的 `apps/web/src/lib/canvasShortcuts.ts`（默认绑定）与
 * `apps/web/src/pages/workspace/panels/canvas/index.vue` 的 `updateCanvasKeys`
 * （实际处理），按本项目画布 `WorkflowCanvasEditor` 已经实现的能力裁剪。
 *
 * 画布上的「画布操作」帮助面板和设置页的「画布」分组都从这里派生；
 * 改键位只改这一处，新增能力时同时在 `WorkflowCanvasEditor` 的 `onKeyDown`
 * （或对应的 ReactFlow 配置）里实现，再回来补一行。
 *
 * 主修饰键只显示当前平台的那一个（`primaryModifier`）：Windows / Linux 写 Ctrl，
 * macOS 写 ⌘。以前两组都写，Windows 用户看到 ⌘ 不知道是什么键。
 */
import { primaryModifier } from "@/lib/platform";

/** 一种按法：每个元素是一个键帽，例如 ["Ctrl", "G"]。 */
export type CanvasShortcutChord = readonly string[];

export interface CanvasShortcutItem {
	/** 操作名，兼作列表左列的说明。 */
	label: string;
	/** 同一操作的多种按法，渲染时用「或」分隔。 */
	chords: readonly CanvasShortcutChord[];
}

export interface CanvasShortcutGroup {
	label: string;
	items: readonly CanvasShortcutItem[];
}

/**
 * 面板顺序与官方帮助一致：先工具，再创建，再视图，再节点与连线，最后编辑。
 * 文案保留官方中文说法（「打组」「合并分组」「解组」「断开连接」）。
 */
export const canvasShortcutGroups: readonly CanvasShortcutGroup[] = [
	{
		label: "工具",
		items: [
			{ label: "移动工具（拖动节点、框选）", chords: [["V"]] },
			{ label: "抓手工具（只挪画布）", chords: [["H"]] },
			{ label: "按住临时抓手", chords: [["Space"]] },
			{ label: "整理画布", chords: [["Alt", "Shift", "F"]] },
		],
	},
	{
		label: "创建节点",
		items: [
			{ label: "添加节点", chords: [["双击空白处"]] },
			{ label: "在画布中间添加节点", chords: [["Tab"]] },
			{ label: "操作菜单", chords: [["右键"]] },
		],
	},
	{
		label: "视图",
		items: [
			{ label: "平移画布", chords: [["中键拖动空白处"]] },
			{ label: "框选节点", chords: [["左键拖动空白处"]] },
			{ label: "平移", chords: [["滚轮"]] },
			{ label: "缩放", chords: [[primaryModifier, "滚轮"]] },
			{ label: "放大", chords: [[primaryModifier, "="]] },
			{ label: "缩小", chords: [[primaryModifier, "-"]] },
			{ label: "适应视图", chords: [[primaryModifier, "0"]] },
		],
	},
	{
		label: "节点与连线",
		items: [
			{ label: "显示浮动工具栏", chords: [["悬停节点"]] },
			{ label: "展开提示词与参数面板", chords: [["单击选中"]] },
			{ label: "连接节点", chords: [["拖动端口"]] },
			{ label: "断开连接（移开即关闭）", chords: [["点击连线"]] },
		],
	},
	{
		label: "编辑",
		items: [
			{ label: "拖动复制节点", chords: [["Alt", "拖动节点"]] },
			{ label: "连副本一起复制连线", chords: [["Alt", primaryModifier, "拖动节点"]] },
			{ label: "复制", chords: [[primaryModifier, "C"]] },
			{ label: "粘贴", chords: [[primaryModifier, "V"]] },
			{ label: "创建副本", chords: [[primaryModifier, "D"]] },
			{ label: "打组", chords: [[primaryModifier, "G"]] },
			{ label: "合并分组", chords: [["Alt", "G"]] },
			{ label: "解组", chords: [["Shift", "G"]] },
			{ label: "搜索节点", chords: [[primaryModifier, "F"]] },
			{ label: "撤销", chords: [[primaryModifier, "Z"]] },
			{
				label: "重做",
				chords: [
					["Shift", "Z"],
					[primaryModifier, "Y"],
				],
			},
			{ label: "删除选中的节点或连线", chords: [["Delete"], ["Backspace"]] },
		],
	},
];

/** 单行展示用文案，例如 "Ctrl + G"（macOS 上是 "⌘ + G"）。 */
export function canvasShortcutText(item: CanvasShortcutItem): string {
	return item.chords.map((chord) => chord.join(" + ")).join(" / ");
}

/**
 * 键位图例。文案只解释当前平台的那一个修饰键：
 * Windows / Linux 是 Ctrl，macOS 是 Command（⌘），不再让 Windows 用户猜 ⌘。
 */
export const canvasShortcutLegend =
	primaryModifier === "⌘"
		? "⌘ 指 macOS 的 Command 键，可与 Control 键同时按出。"
		: "Ctrl 指 Windows / Linux 的 Ctrl 键。";

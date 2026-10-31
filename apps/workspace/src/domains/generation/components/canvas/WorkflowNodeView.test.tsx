import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import { WorkflowNodeView, NodeConfigContext, type CanvasNode } from "./WorkflowNodeView";
import type { WorkflowGraph, WorkflowNode } from "../../lib/workflow-schema-v4";
import { emptyWorkflowGraphV4, getDefaultHandles } from "../../lib/workflow-schema-v4";

/**
 * 模拟 xyflow store 的最小表面。`userSelectionActive` 决定是否正在拉框选，
 * 测试要能在「正在框选」与「框选结束」两种状态之间切换。
 */
const { storeState } = vi.hoisted(() => ({
	storeState: {
		nodes: [{ selected: false }],
		transform: [0, 0, 1] as [number, number, number],
		width: 1280,
		userSelectionActive: false,
	},
}));

vi.mock("@xyflow/react", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@xyflow/react")>();
	return {
		...actual,
		Handle: () => null,
		useNodeConnections: () => [],
		useStore: (selector: (state: typeof storeState) => unknown) => selector(storeState),
		NodeToolbar: ({
			isVisible,
			children,
			...rest
		}: {
			isVisible?: boolean;
			children?: React.ReactNode;
		}) => (isVisible ? <div {...rest}>{children}</div> : null),
	};
});

afterEach(() => {
	storeState.userSelectionActive = false;
	cleanup();
	vi.useRealTimers();
});

function makeNode(
	type: string,
	outputs?: WorkflowNode["data"]["outputs"],
): { node: WorkflowNode; graph: WorkflowGraph } {
	const node: WorkflowNode = {
		id: `${type}-1`,
		type,
		position: { x: 0, y: 0 },
		data: { label: "测试节点", handles: getDefaultHandles(type), config: {}, outputs },
	};
	return { node, graph: { ...emptyWorkflowGraphV4(), nodes: [node] } };
}

/**
 * 渲染节点并把悬停判定挂到真实的 React Flow 容器类名上：
 * 生产代码通过 `closest(".react-flow__node")` 找外层容器，
 * 这样鼠标移到浮动工具栏上不会让工具栏闪退。
 */
function renderNode(
	node: WorkflowNode,
	graph: WorkflowGraph,
	selected = false,
	storyboardSection?: MarkdownSectionContext,
) {
	const canvasNode = { id: node.id, type: "workflow", data: { node } } as CanvasNode;
	return render(
		<div className="react-flow__node">
			<NodeConfigContext.Provider
				value={{
					update: vi.fn(),
					generate: vi.fn(),
					generationLocked: false,
					pickMedia: vi.fn(),
					remove: vi.fn(),
					copy: vi.fn(),
					duplicate: vi.fn(),
					graph,
					disconnect: vi.fn(),
					projectId: "project-1",
					storyboardSection,
					insertAssets: vi.fn(),
				}}
			>
				<WorkflowNodeView
					{...({
						id: node.id,
						data: canvasNode.data,
						selected,
						type: "workflow",
						dragging: false,
						draggable: true,
						selectable: true,
						deletable: true,
						zIndex: 0,
						isConnectable: true,
						positionAbsoluteX: 0,
						positionAbsoluteY: 0,
					} as unknown as React.ComponentProps<typeof WorkflowNodeView>)}
				/>
			</NodeConfigContext.Provider>
		</div>,
	);
}

describe("WorkflowNodeView director assistant context", () => {
	it("shows the linked storyboard and allows generating without typing", () => {
		const { node, graph } = makeNode("director3D");
		renderNode(node, graph, false, {
			blockId: "block-2",
			documentId: "doc-1",
			headingLevel: 2,
			headingOccurrence: 2,
			headingText: "段02 10.5s | 嫦娥与首付",
			markdown: "中景，嫦娥把茶杯推到桌子中央。",
			plainText: "中景，嫦娥把茶杯推到桌子中央。",
			prompt: "",
		});

		expect(screen.getByText("已关联分镜")).toBeTruthy();
		expect(screen.getByText("段02 10.5s | 嫦娥与首付")).toBeTruthy();
		expect(screen.getByRole("button", { name: "AI搭建" })).not.toBeDisabled();
	});
});

describe("WorkflowNodeView media sizing", () => {
	it.each(["imageNode", "imageGeneration"])("fits %s to the loaded image", (type) => {
		const { node, graph } = makeNode(type, {
			[getDefaultHandles(type).find((handle) => handle.type === "source")!.id]: {
				dataType: "IMAGE",
				value: "/media/landscape.png",
			},
		});
		const { container } = renderNode(node, graph);
		const image = screen.getByAltText("测试节点");
		Object.defineProperties(image, {
			naturalWidth: { value: 1280, configurable: true },
			naturalHeight: { value: 720, configurable: true },
		});
		fireEvent.load(image);
		expect(screen.getByText("1280 × 720")).toBeTruthy();
		expect(container.querySelector<HTMLElement>(".react-flow__node > div")?.style.width).toBe(
			"430px",
		);
		expect(image.parentElement?.style.height).toBe("236.25px");
	});

	it.each(["videoNode", "videoGeneration"])(
		"fits %s after a portrait frame is decoded",
		async (type) => {
			const { node, graph } = makeNode(type, {
				output: { dataType: "VIDEO", value: "/media/portrait.mp4" },
			});
			const { container } = renderNode(node, graph);
			const video = container.querySelector("video")!;
			Object.defineProperties(video, {
				videoWidth: { value: 1080 },
				videoHeight: { value: 1920 },
				duration: { value: 4 },
				readyState: { value: 2 },
			});
			fireEvent.loadedData(video);
			expect(await screen.findByText("1080 × 1920")).toBeTruthy();
			expect(container.querySelector<HTMLElement>(".react-flow__node > div")?.style.width).toBe(
				"212.5px",
			);
			expect(video.parentElement?.parentElement?.style.height).toBe("360px");
		},
	);
});

describe("WorkflowNodeView floating toolbar", () => {
	/**
	 * 官方每个节点的 topActions 顺序，逐条比对 `packages/nodes/<节点>/src/index.vue`。
	 * 工具栏按钮的 DOM 顺序必须与之一致，改动能力表时这条会先报警。
	 */
	const expectedToolbar: Record<string, string[]> = {
		textNode: ["编辑文本"],
		imageNode: [
			"全景取景",
			"全景图",
			"局部重绘",
			"打光",
			"多角度",
			"宫格切分",
			"裁剪",
			"超分",
			"标记",
		],
		imageGeneration: [
			"全景取景",
			"全景图",
			"局部重绘",
			"打光",
			"多角度",
			"宫格切分",
			"历史记录",
			"裁剪",
			"超分",
			"标记",
		],
		videoNode: ["提取音轨", "分离音视频", "截取片段", "超分", "截取视频帧"],
		videoGeneration: ["提取音轨", "分离音视频", "截取片段", "历史记录", "超分", "截取视频帧"],
		audioNode: ["剪辑音频", "保持音高变速"],
		audioGeneration: ["剪辑音频", "保持音高变速"],
		director3D: ["打开导演台"],
	};
	const outputsOf: Record<string, WorkflowNode["data"]["outputs"]> = {
		textNode: { output: { dataType: "TEXT", value: "文本" } },
		imageNode: { output: { dataType: "IMAGE", value: "/media/a.png" } },
		imageGeneration: { image: { dataType: "IMAGE", value: "/media/a.png" } },
		videoNode: { output: { dataType: "VIDEO", value: "/media/a.mp4" } },
		videoGeneration: { output: { dataType: "VIDEO", value: "/media/a.mp4" } },
		audioNode: { output: { dataType: "AUDIO", value: "/media/a.mp3" } },
		audioGeneration: { audio: { dataType: "AUDIO", value: "/media/a.mp3" } },
		director3D: {},
	};

	it.each(Object.keys(expectedToolbar))(
		"orders the %s toolbar exactly like the official topActions",
		(type) => {
			const { node, graph } = makeNode(type, outputsOf[type]);
			renderNode(node, graph, true);
			// 只比对节点动作：通用动作（保存到素材库/下载/全屏/复制节点）和替换不参与排序断言。
			const universal = new Set(["保存到素材库", "创建副本", "下载", "全屏", "复制节点"]);
			const bar = screen.getByRole("button", { name: /保存到素材库/ }).parentElement!;
			const labels = Array.from(bar.querySelectorAll("button"))
				// 纯图标按钮没有文字，官方用的是 aria-label，两种都算标签。
				.map((button) => button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "")
				.filter((text) => text && !universal.has(text) && !text.startsWith("替换"));
			expect(labels).toEqual(expectedToolbar[type]);
		},
	);

	it("puts 标记 / 复制节点 / 下载 / 全屏 on the right of the divider", () => {
		// 官方 nodeSkeleton：[添加到素材库 + topActions] | [topRightActions + 下载 + 全屏]。
		const { node, graph } = makeNode("imageNode", {
			output: { dataType: "IMAGE", value: "/media/a.png" },
		});
		renderNode(node, graph, true);

		const bar = screen.getByRole("button", { name: /保存到素材库/ }).parentElement!;
		const children = Array.from(bar.children);
		const divider = children.findIndex(
			(element) => element.getAttribute("aria-hidden") === "true" && element.tagName === "SPAN",
		);
		expect(divider).toBeGreaterThan(0);

		const position = (label: string) =>
			children.findIndex(
				(element) =>
					element.getAttribute("aria-label") === label || element.textContent?.includes(label),
			);
		// 左侧是节点动作，替换在分隔线之前。
		expect(position("宫格切分")).toBeLessThan(divider);
		expect(position("替换图片")).toBeLessThan(divider);
		// 右侧是标记与通用图标。
		expect(position("标记")).toBeGreaterThan(divider);
		expect(bar.querySelector('[aria-label="复制节点"]')).not.toBeNull();
		expect(bar.querySelector('[aria-label="下载"]')).not.toBeNull();
		expect(bar.querySelector('[aria-label="全屏"]')).not.toBeNull();
		const copyIndex = children.findIndex(
			(element) => element.getAttribute("aria-label") === "复制节点",
		);
		expect(copyIndex).toBeGreaterThan(divider);
	});

	it("swaps the bar for the paint toolbar while marking", () => {
		// 官方把画笔条 teleport 到 top 槽，顶替普通工具栏。
		const { node, graph } = makeNode("imageNode", {
			output: { dataType: "IMAGE", value: "/media/a.png" },
		});
		renderNode(node, graph, true);

		fireEvent.click(screen.getByRole("button", { name: "标记" }));

		expect(screen.getByRole("button", { name: "画笔" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "矩形" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "圆形" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "文本" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "橡皮擦" })).toBeTruthy();
		expect(screen.getByLabelText("画笔颜色")).toBeTruthy();
		expect(screen.getByLabelText("画笔粗细")).toBeTruthy();
		expect(screen.getByRole("button", { name: "撤销标记" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "清空标记" })).toBeTruthy();
		// 普通工具栏让位。
		expect(screen.queryByRole("button", { name: /保存到素材库/ })).toBeNull();
	});

	it("shows the toolbar on hover without needing a selection", () => {
		const { node, graph } = makeNode("imageNode", {
			output: { dataType: "IMAGE", value: "/media/a.png" },
		});
		const { container } = renderNode(node, graph);
		expect(screen.queryByRole("button", { name: /保存到素材库/ })).toBeNull();

		fireEvent.pointerEnter(container.querySelector(".react-flow__node")!);

		expect(screen.getByRole("button", { name: /保存到素材库/ })).toBeTruthy();
	});

	it("flattens the complete image toolset onto the bar, as Toonflow does", () => {
		const { node, graph } = makeNode("imageNode", {
			output: { dataType: "IMAGE", value: "/media/a.png" },
		});
		renderNode(node, graph, true);

		// 官方图片节点把 topActions 全部平铺，不是藏进菜单。
		for (const name of [
			"全景取景",
			"全景图",
			"局部重绘",
			"打光",
			"多角度",
			"宫格切分",
			"裁剪",
			"标记",
		]) {
			expect(screen.getByRole("button", { name })).toBeTruthy();
		}
		expect(screen.getByRole("button", { name: /替换图片/ })).toBeTruthy();
	});

	it("hides the expanded panel while a box selection is in progress", () => {
		// 框选途中经过的节点会被逐个置为 selected；若这时渲染「提示词与参数面板」，
		// 表现就是拉框把文本节点下面的面板拽出来。官方在 userSelectionActive 期间隐藏。
		const { node, graph } = makeNode("textNode", {
			output: { dataType: "TEXT", value: "文本" },
		});
		storeState.userSelectionActive = true;
		const { container, unmount } = renderNode(node, graph, true);
		expect(container.querySelector("[data-node-panel]")).toBeNull();
		unmount();

		storeState.userSelectionActive = false;
		const settled = renderNode(node, graph, true);
		expect(settled.container.querySelector("[data-node-panel]")).not.toBeNull();
	});

	it("keeps output-dependent tools listed but disabled when the node is empty", () => {
		const { node, graph } = makeNode("imageNode");
		renderNode(node, graph, true);

		const panorama = screen.getByRole("button", { name: "全景图" });
		expect(panorama.hasAttribute("disabled")).toBe(true);
		// 按钮仍在，只是置灰：用户能看到这个节点能做什么。
		const inpaint = screen.getByRole("button", { name: "局部重绘" });
		expect(inpaint.hasAttribute("disabled")).toBe(true);
	});

	it("keeps the toolbar open while the pointer moves from the node onto it", () => {
		// NodeToolbar 被 portal 到 .react-flow__renderer，和节点是兄弟元素；
		// 鼠标移向工具栏必然先触发节点 pointerleave，不能因此立刻关闭。
		vi.useFakeTimers();
		const { node, graph } = makeNode("imageNode", {
			output: { dataType: "IMAGE", value: "/media/a.png" },
		});
		const { container } = renderNode(node, graph);
		const wrapper = container.querySelector(".react-flow__node")!;

		fireEvent.pointerEnter(wrapper);
		const toolbar = screen.getByRole("button", { name: /保存到素材库/ }).closest("div")!;

		// 离开节点：延迟关闭期间仍然可见，等鼠标穿过去。
		fireEvent.pointerLeave(wrapper);
		act(() => vi.advanceTimersByTime(100));
		expect(screen.getByRole("button", { name: /保存到素材库/ })).toBeTruthy();

		// 进入工具栏：取消关闭，停多久都不消失。
		fireEvent.pointerEnter(toolbar);
		act(() => vi.advanceTimersByTime(500));
		expect(screen.getByRole("button", { name: /保存到素材库/ })).toBeTruthy();

		// 离开工具栏：延迟后才收起。
		fireEvent.pointerLeave(toolbar);
		act(() => vi.advanceTimersByTime(300));
		expect(screen.queryByRole("button", { name: /保存到素材库/ })).toBeNull();
	});

	it("pins the toolbar while its menu is open so the menu is not unmounted", () => {
		// 菜单内容 portal 到 body，鼠标移进菜单等于离开工具栏；
		// 工具栏必须钉住，否则菜单会跟着卸载。菜单项本身就是要断言的对象。
		vi.useFakeTimers();
		const { node, graph } = makeNode("videoNode", {
			output: { dataType: "VIDEO", value: "/media/a.mp4" },
		});
		const { container } = renderNode(node, graph);
		const wrapper = container.querySelector(".react-flow__node")!;

		fireEvent.pointerEnter(wrapper);
		fireEvent.pointerDown(screen.getByRole("button", { name: "截取视频帧" }));
		expect(screen.getByRole("menuitem", { name: "截取首帧" })).toBeTruthy();

		fireEvent.pointerLeave(wrapper);
		act(() => vi.advanceTimersByTime(500));

		expect(screen.getByRole("menuitem", { name: "截取首帧" })).toBeTruthy();
	});

	it("names the frame-capture menu after the video node", () => {
		const { node, graph } = makeNode("videoNode", {
			output: { dataType: "VIDEO", value: "/media/a.mp4" },
		});
		renderNode(node, graph, true);

		expect(screen.getByRole("button", { name: "截取视频帧" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "截取片段" })).toBeTruthy();
		expect(screen.getByRole("button", { name: /替换视频/ })).toBeTruthy();
	});

	it("offers replacement on generator nodes as Toonflow does", () => {
		const { node, graph } = makeNode("videoGeneration", {
			output: { dataType: "VIDEO", value: "/media/a.mp4" },
		});
		renderNode(node, graph, true);

		expect(screen.getByRole("button", { name: /替换视频/ })).toBeTruthy();
	});

	it("opens the node history from the generator toolbar", () => {
		// 对应官方 mediaHistory：列出节点产出的候选，确认后设为最终结果；
		// 每条记录标出「候选 N · 第 K 次」，并带上那一轮的提示词与引用。
		const { node, graph } = makeNode("imageGeneration", {
			image: { dataType: "IMAGE", value: "/media/b.png" },
		});
		node.data.candidates = [
			{ url: "/media/a.png", dataType: "IMAGE", runId: "run-1", attempt: 1 },
			{ url: "/media/b.png", dataType: "IMAGE", runId: "run-2", attempt: 2 },
		];
		node.data.generationRuns = [
			{
				id: "run-1",
				prompt: "雨夜街道",
				references: [],
				createdAt: "2026-10-19T00:00:00.000Z",
			},
			{
				id: "run-2",
				prompt: "晴天的街道",
				references: [],
				createdAt: "2026-10-19T00:05:00.000Z",
			},
		];
		node.data.selectedCandidate = 1;
		renderNode(node, graph, true);

		fireEvent.click(screen.getByRole("button", { name: "历史记录" }));

		expect(screen.getByLabelText("历史记录列表")).toBeTruthy();
		expect(screen.getByText("最终结果")).toBeTruthy();
		expect(screen.getByText("第 1 次")).toBeTruthy();
		expect(screen.getByText("雨夜街道")).toBeTruthy();
		// 选中的就是最终结果，不能再设一次。
		expect(
			(screen.getByRole("button", { name: "设为最终结果" }) as HTMLButtonElement).disabled,
		).toBe(true);
	});

	it("says so when a generator has no history yet", () => {
		const { node, graph } = makeNode("imageGeneration");
		renderNode(node, graph, true);

		fireEvent.click(screen.getByRole("button", { name: "历史记录" }));

		expect(screen.getByText("暂无历史记录")).toBeTruthy();
	});
});

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvasEditor } from "./WorkflowCanvasEditor";
import type { WorkflowDocument } from "../../api/workflow";
import { emptyWorkflowGraphV4 } from "../../lib/workflow-schema-v4";
import { primaryModifier } from "@/lib/platform";
import { useContext } from "react";
import { NodeConfigContext } from "./WorkflowNodeView";

const ImmediateSaveProbe = () => {
	const context = useContext(NodeConfigContext);
	return (
		<button
			onClick={() => {
				const target = context?.graph.nodes.find((node) => node.id === "target");
				if (!target) return;
				context?.update(
					target.id,
					{
						config: {
							...target.data.config,
							params: { ...target.data.config?.params, directorStage: { planApplied: true } },
						},
					},
					true,
				);
			}}
		>
			立即保存导演计划
		</button>
	);
};

/** 最近一次传给 ReactFlow 的配置，用于断言平移/框选的交互契约。 */
let flowProps: {
	deleteKeyCode?: unknown;
	panOnDrag?: unknown;
	selectionKeyCode?: unknown;
	selectionOnDrag?: unknown;
};

vi.mock("@xyflow/react", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@xyflow/react")>();
	return {
		...actual,
		ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children,
		ReactFlow: (props: React.ComponentProps<typeof actual.ReactFlow>) => {
			flowProps = props;
			return (
				<div
					className="react-flow__pane"
					data-testid="flow-pane"
					onMouseUp={(event) => {
						const fromNode = props.nodes?.[event.altKey ? 1 : 0];
						if (!fromNode) return;
						props.onConnectEnd?.(event.nativeEvent, {
							isValid: event.ctrlKey,
							from: { x: 220, y: 80 },
							fromNode: {
								...fromNode,
								measured: {},
								internals: { positionAbsolute: fromNode.position, z: 0, userNode: fromNode },
							},
							fromHandle: {
								id: event.altKey ? "in" : "out",
								nodeId: fromNode.id,
								type: event.altKey ? "target" : "source",
								position: event.altKey ? actual.Position.Left : actual.Position.Right,
								x: 220,
								y: 80,
								width: 16,
								height: 16,
							},
							fromPosition: event.altKey ? actual.Position.Left : actual.Position.Right,
							to: { x: event.clientX, y: event.clientY },
							toHandle: null,
							toNode: null,
							toPosition: actual.Position.Left,
							pointer: { x: event.clientX, y: event.clientY },
						});
					}}
				>
					<ImmediateSaveProbe />
					<button
						onClick={() =>
							props.onNodesChange?.([
								{ id: "source", type: "position", position: { x: 100, y: 200 } },
							])
						}
					>
						移动节点
					</button>
					<button
						onClick={() =>
							props.onNodesChange?.([{ id: "source", type: "select", selected: true }])
						}
					>
						选中节点
					</button>
					<button
						onClick={() =>
							props.onConnect?.({
								source: "source",
								sourceHandle: "out",
								target: "target",
								targetHandle: "in",
							})
						}
					>
						连接
					</button>
					<button
						onClick={() =>
							props.onNodesChange?.([{ id: "target", type: "select", selected: true }])
						}
					>
						选中第二个节点
					</button>
					<button
						onClick={() =>
							props.onNodesChange?.(
								(props.nodes ?? [])
									.filter((node) => node.type === "workflowGroup")
									.map((node) => ({ id: node.id, type: "select" as const, selected: true })),
							)
						}
					>
						选中所有分组
					</button>
					<button onClick={() => props.onNodesChange?.([{ id: "source", type: "remove" }])}>
						删除节点
					</button>
				</div>
			);
		},
	};
});
const workflow: WorkflowDocument = {
	id: "workflow-a",
	projectId: "project",
	documentId: "doc",
	shotName: "shot",
	name: "方案A",
	description: "",
	schemaVersion: 4,
	createdAt: "",
	updatedAt: "",
	graphData: {
		...emptyWorkflowGraphV4(),
		viewport: { x: 9, y: 10, zoom: 0.8 },
		nodes: [
			{
				id: "source",
				type: "textNode",
				position: { x: 0, y: 0 },
				data: {
					label: "文本",
					handles: [{ id: "out", type: "source", dataType: "TEXT" }],
					config: { prompt: "保留提示词" },
					outputs: { out: { dataType: "TEXT", value: "结果" } },
				},
			},
			{
				id: "target",
				type: "videoGeneration",
				position: { x: 300, y: 0 },
				data: { label: "视频", handles: [{ id: "in", type: "target", dataType: "TEXT" }] },
			},
		],
	},
};
const originalElementFromPoint = document.elementFromPoint;
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.clearAllMocks();
	Object.defineProperty(document, "elementFromPoint", {
		configurable: true,
		value: originalElementFromPoint,
	});
});

describe("workflow graph persistence", () => {
	it("立即保存导演计划后，旧候选、提示词、输出和连线仍完整", async () => {
		vi.useFakeTimers();
		const candidates = [
			{ url: "/assets/old-1", dataType: "VIDEO" as const, assetId: "old-1" },
			{ url: "/assets/old-2", dataType: "VIDEO" as const, assetId: "old-2" },
		];
		const oldNode = {
			...workflow.graphData.nodes[1]!,
			data: {
				...workflow.graphData.nodes[1]!.data,
				config: { prompt: "旧提示词", params: { existing: "保留" } },
				candidates,
				outputs: { out: { dataType: "VIDEO" as const, value: "/assets/old-1" } },
			},
		};
		const oldGraph = {
			...workflow.graphData,
			nodes: [workflow.graphData.nodes[0]!, oldNode],
			edges: [
				{
					id: "edge-old",
					source: "source",
					target: "target",
					sourceHandle: "out",
					targetHandle: "in",
				},
			],
		};
		const save = vi.fn().mockResolvedValue(undefined);
		render(
			<WorkflowCanvasEditor workflow={{ ...workflow, graphData: oldGraph }} onUpdate={save} />,
		);
		await act(async () => fireEvent.click(screen.getByText("立即保存导演计划")));
		expect(save).toHaveBeenCalledTimes(1);
		const saved = save.mock.lastCall![0];
		expect(saved.edges).toEqual(oldGraph.edges);
		expect(saved.nodes[1].data).toMatchObject({
			candidates,
			outputs: oldNode.data.outputs,
			config: {
				prompt: "旧提示词",
				params: { existing: "保留", directorStage: { planApplied: true } },
			},
		});
		fireEvent.click(screen.getByText("移动节点"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		const savedAgain = save.mock.lastCall![0];
		expect(savedAgain.nodes[1].data).toEqual(saved.nodes[1].data);
		expect(savedAgain.edges).toEqual(oldGraph.edges);
	});
	it("box-selects with the left button in move mode and pans with the middle button", () => {
		// 官方 index.vue：`panOnDrag = handMode ? true : [1]`、`selectionKeyCode = !handMode`。
		// 移动工具下左键是框选（多选、打组都能只用鼠标完成），中键才平移；
		// 切到抓手工具（H）或按住 Space 才整块平移画布。
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={vi.fn()} />);
		expect(flowProps.panOnDrag).toEqual([1]);
		expect(flowProps.selectionOnDrag).toBe(true);
		expect(flowProps.selectionKeyCode).toBeUndefined();

		fireEvent.keyDown(screen.getByLabelText("工作流画布"), { key: "h" });
		expect(flowProps.panOnDrag).toBe(true);
		expect(flowProps.selectionOnDrag).toBe(false);
		expect(flowProps.selectionKeyCode).toBeNull();
	});

	it.each([false, true])(
		"keeps the picker after release/click and creates a connected node (reverse=%s)",
		async (reverse) => {
			vi.useFakeTimers();
			const save = vi.fn().mockResolvedValue(undefined);
			render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
			const pane = screen.getByTestId("flow-pane");
			const hitTest = vi.fn().mockReturnValue(pane);
			Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hitTest });
			// The release target can still be the starting element (touch capture).
			fireEvent.mouseUp(screen.getByText("移动节点"), {
				clientX: 500,
				clientY: 300,
				altKey: reverse,
			});
			fireEvent.click(pane);
			expect(screen.getByRole("menu", { name: "画布操作" })).toBeInTheDocument();
			expect(screen.getByLabelText("待连接预览")).toBeInTheDocument();
			expect(screen.queryByRole("menuitem", { name: "图片" })).not.toBeInTheDocument();
			const item = screen.getByRole("menuitem", { name: reverse ? "文本" : "视频生成" });
			fireEvent.pointerDown(item);
			fireEvent.click(item);
			await act(() => vi.advanceTimersByTimeAsync(500));
			const graph = save.mock.lastCall?.[0];
			expect(graph.nodes).toHaveLength(3);
			expect(graph.edges).toEqual([
				expect.objectContaining(
					reverse
						? {
								source: graph.nodes[2].id,
								target: "target",
								targetHandle: "in",
							}
						: { source: "source", sourceHandle: "out", target: graph.nodes[2].id },
				),
			]);
			expect(screen.queryByLabelText("待连接预览")).not.toBeInTheDocument();
			fireEvent.click(screen.getByRole("button", { name: "撤销" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
			expect(save.mock.lastCall?.[0].nodes).toHaveLength(2);
			expect(save.mock.lastCall?.[0].edges).toHaveLength(0);
		},
	);
	it("cancels a pending connection without saving and ignores drops outside the pane or on valid handles", () => {
		const save = vi.fn().mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		const pane = screen.getByTestId("flow-pane");
		const hitTest = vi.fn().mockReturnValue(pane);
		Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hitTest });
		fireEvent.mouseUp(pane, { clientX: 500, clientY: 300 });
		fireEvent.keyDown(screen.getByLabelText("工作流画布"), { key: "Escape" });
		expect(screen.queryByRole("menu")).not.toBeInTheDocument();
		expect(screen.queryByLabelText("待连接预览")).not.toBeInTheDocument();
		fireEvent.mouseUp(pane, { clientX: 500, clientY: 300 });
		fireEvent.pointerDown(pane);
		expect(screen.queryByRole("menu")).not.toBeInTheDocument();
		fireEvent.mouseUp(pane, { ctrlKey: true });
		expect(screen.queryByRole("menu")).not.toBeInTheDocument();
		hitTest.mockReturnValue(document.body);
		fireEvent.mouseUp(pane);
		expect(screen.queryByRole("menu")).not.toBeInTheDocument();
		expect(save).not.toHaveBeenCalled();
	});
	it("restores a removed node and its connection with undo, then reapplies with redo", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		fireEvent.click(screen.getByText("连接"));
		fireEvent.click(screen.getByText("删除节点"));
		fireEvent.click(screen.getByRole("button", { name: "撤销" }));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0].nodes).toHaveLength(2);
		expect(save.mock.lastCall?.[0].edges).toHaveLength(1);
		fireEvent.click(screen.getByRole("button", { name: "重做" }));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0].nodes).toHaveLength(1);
		expect(save.mock.lastCall?.[0].edges).toHaveLength(0);
	});
	it("debounces real edits, preserves all v4 fields, and flushes on close", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockResolvedValue(undefined);
		const view = render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		fireEvent.click(screen.getByText("选中节点"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save).not.toHaveBeenCalled();
		fireEvent.click(screen.getByText("移动节点"));
		await act(() => vi.advanceTimersByTimeAsync(499));
		expect(save).not.toHaveBeenCalled();
		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(save).toHaveBeenCalledWith({
			...workflow.graphData,
			nodes: [
				{ ...workflow.graphData.nodes[0], position: { x: 100, y: 200 } },
				workflow.graphData.nodes[1],
			],
		});
		expect(screen.getByText("已保存")).toBeInTheDocument();
		fireEvent.click(screen.getByText("连接"));
		view.unmount();
		await act(async () => {});
		expect(save).toHaveBeenCalledTimes(2);
		expect(save.mock.calls[1][0].edges).toEqual([
			expect.objectContaining({
				source: "source",
				sourceHandle: "out",
				target: "target",
				targetHandle: "in",
			}),
		]);
	});
	it("keeps a failed graph for retry and removes dangling edges with deleted nodes", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		fireEvent.click(screen.getByText("连接"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(screen.getByText("保存失败")).toBeInTheDocument();
		await act(async () => fireEvent.click(screen.getByText("重试保存")));
		expect(screen.getByText("已保存")).toBeInTheDocument();
		fireEvent.click(screen.getByText("删除节点"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0]).toMatchObject({ edges: [], nodes: [{ id: "target" }] });
	});
	it("serializes slow saves so the latest edit wins", async () => {
		vi.useFakeTimers();
		let finish: () => void = () => {};
		const save = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise<void>((resolve) => {
						finish = resolve;
					}),
			)
			.mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		fireEvent.click(screen.getByText("移动节点"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		fireEvent.click(screen.getByText("连接"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save).toHaveBeenCalledTimes(1);
		await act(async () => finish());
		expect(save).toHaveBeenCalledTimes(2);
		expect(save.mock.lastCall?.[0].edges).toHaveLength(1);
		expect(screen.getByText("已保存")).toBeInTheDocument();
	});
	it("opens the node picker on Tab and removes the selection on Backspace", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		const canvas = screen.getByLabelText("工作流画布");
		fireEvent.keyDown(canvas, { key: "Tab" });
		expect(screen.getByRole("menu", { name: "画布操作" })).toBeInTheDocument();
		expect(screen.getByRole("menuitem", { name: "文本" })).toBeInTheDocument();
		fireEvent.click(screen.getByText("选中节点"));
		fireEvent.keyDown(canvas, { key: "Backspace" });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0].nodes.map((node: { id: string }) => node.id)).toEqual([
			"target",
		]);
	});

	it("deletes a selected edge with Delete as well as Backspace", () => {
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={vi.fn()} />);
		expect(flowProps.deleteKeyCode).toEqual(["Backspace", "Delete"]);
	});

	it("groups with Ctrl/⌘ + G, merges with Alt + G and ungroups with Shift + G", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		const canvas = screen.getByLabelText("工作流画布");
		const groups = () =>
			(save.mock.lastCall?.[0].nodes ?? []).filter(
				(node: { type: string }) => node.type === "canvasGroup",
			);
		fireEvent.click(screen.getByText("选中节点"));
		fireEvent.keyDown(canvas, { key: "g", ctrlKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(groups()).toHaveLength(1);
		fireEvent.click(screen.getByText("选中第二个节点"));
		fireEvent.keyDown(canvas, { key: "g", metaKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(groups()).toHaveLength(2);
		// Alt + G 让选中的多个分组并成一组。
		fireEvent.click(screen.getByText("选中所有分组"));
		fireEvent.keyDown(canvas, { key: "g", altKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(groups()).toHaveLength(1);
		// Shift + G 把剩下的分组解开。
		fireEvent.keyDown(canvas, { key: "g", shiftKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(groups()).toHaveLength(0);
	});

	it("undoes with Ctrl/⌘ + Z and redoes with Shift + Z", async () => {
		vi.useFakeTimers();
		const save = vi.fn().mockResolvedValue(undefined);
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={save} />);
		const canvas = screen.getByLabelText("工作流画布");
		fireEvent.click(screen.getByText("移动节点"));
		await act(() => vi.advanceTimersByTimeAsync(500));
		fireEvent.keyDown(canvas, { key: "z", ctrlKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0].nodes[0].position).toEqual({ x: 0, y: 0 });
		fireEvent.keyDown(canvas, { key: "z", shiftKey: true });
		await act(() => vi.advanceTimersByTimeAsync(500));
		expect(save.mock.lastCall?.[0].nodes[0].position).toEqual({ x: 100, y: 200 });
	});

	it("lists every canvas operation in the 画布操作 panel", () => {
		render(<WorkflowCanvasEditor workflow={workflow} onUpdate={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "帮助" }));
		const panel = screen.getByText("画布操作").closest("[data-workflow-popup]") as HTMLElement;
		for (const text of [
			"双击空白处",
			"左键拖动空白处",
			"中键拖动空白处",
			`${primaryModifier} + 滚轮`,
			`${primaryModifier} + G`,
			"Alt + G",
			"Shift + G",
			`Shift + Z / ${primaryModifier} + Y`,
			"Delete / Backspace",
		])
			expect(within(panel).getByText(text)).toBeInTheDocument();
	});
});

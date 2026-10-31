import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveWorkflowOutput, withMediaInputs } from "../../lib/workflow-node-output";
import type React from "react";
import useSWR from "swr";
import { useToast } from "@/hooks/useToast";
import { primaryModifier } from "@/lib/platform";
import { getMediaAssets, uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { WorkflowGroupView } from "./WorkflowGroupView";
import { CanvasSelectionToolbar } from "./CanvasSelectionToolbar";
import { nodeIconComponents } from "./canvasIcons";
import { WorkflowRunControls } from "./WorkflowRunControls";
import { CanvasAssetLibrary } from "./CanvasAssetLibrary";
import "./workflow-canvas.css";
import {
	CanvasSaveToLibraryDialog,
	type CanvasSaveToLibraryOptions,
} from "./CanvasSaveToLibraryDialog";
import {
	getGenerationModels,
	sendGenerationMessage,
	getGenerationVideo,
	getGenerationTasks,
	streamGenerationText,
} from "../../api/generation";
import { workflowNodeRequest, workflowNodeResult } from "../../lib/workflow-node-generation";
import { finishWorkflowImageTool } from "../../lib/workflow-image-tools";
import { pollUpscaleJob, runUpscaleJob } from "../../lib/upscale-run";
import {
	planUpscaleNode,
	settleUpscaleNode,
	upscaleSpawnMessage,
} from "../../lib/workflow-upscale-node";
import { useCanvasCapabilitySettings } from "../../lib/canvas-capability-settings";
import type { StartUpscaleRequest, UpscaleJob } from "../../api/upscale";
import { MaterialLibraryImportDialog } from "../MaterialLibraryImportDialog";
import { NodeConfigContext, WorkflowNodeView, type CanvasNode } from "./WorkflowNodeView";
import {
	creatableNodeTypes,
	getNodeCapability,
	isGenerationNodeType,
	nodeMediaKindOf,
} from "../../lib/workflow-node-capabilities";
import {
	arrangeWorkflowNodes,
	groupWorkflowNodes,
	ungroupWorkflowNodes,
	mergeWorkflowGroups,
	workflowSelectionTree,
	workflowSpinoffPosition,
	workflowOutputPositions,
	arrangeWorkflowSelection,
	connectionToNewNode,
	connectInsertedNode,
	type PendingConnection,
	type SelectionLayout,
	pasteWorkflowNodes,
	type CanvasOperation,
} from "../../lib/workflow-canvas-editing";
import { canvasShortcutGroups, canvasShortcutText } from "../../lib/workflow-canvas-shortcuts";
import {
	ReactFlow,
	ReactFlowProvider,
	Background,
	MiniMap,
	SelectionMode,
	getBezierPath,
	Position,
	addEdge,
	applyNodeChanges,
	applyEdgeChanges,
	type Edge,
	type NodeChange,
	type EdgeChange,
	type Connection,
	type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
	Boxes,
	CircleHelp,
	ChevronLeft,
	Clipboard,
	Columns3,
	Copy,
	CopyPlus,
	Focus,
	Folders,
	Hand,
	LayoutGrid,
	Map as MapIcon,
	Magnet,
	Merge,
	Minus,
	MousePointer2,
	Network,
	Plus,
	Redo2,
	Route,
	Rows3,
	Sparkles,
	Trash2,
	Undo2,
	Ungroup,
	Unlink,
	Upload,
	X,
} from "lucide-react";
import type { WorkflowDocument } from "../../api/workflow";
import {
	getDefaultHandles,
	type WorkflowGraph,
	type WorkflowNode,
	type WorkflowEdge,
} from "../../lib/workflow-schema-v4";
import { inferEdgeDataType, validateConnection } from "../../lib/node-connection";
import type { NodeDataType } from "../../lib/workflow-schema-v4";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";

interface WorkflowCanvasEditorProps {
	workflow: WorkflowDocument;
	onUpdate: (graphData: WorkflowGraph) => Promise<void>;
	/** 当前视频片段/分镜；节点内的导演台 AI 直接读取它。 */
	storyboardSection?: MarkdownSectionContext;
}

type CanvasEdge = Edge & WorkflowEdge;
function asCanvasNode(node: WorkflowNode): CanvasNode {
	return {
		id: node.id,
		type: node.type === "canvasGroup" ? "workflowGroup" : "workflow",
		position: node.position,
		parentId: node.parentId,
		...(node.type === "canvasGroup"
			? {
					style: { width: node.width ?? 400, height: node.height ?? 260 },
					width: node.width ?? 400,
					height: node.height ?? 260,
					zIndex: -1,
				}
			: {}),
		data: { node },
	};
}
function makeNode(type: string, position: { x: number; y: number }): WorkflowNode {
	return {
		id: crypto.randomUUID(),
		type,
		position,
		data: {
			label: getNodeCapability(type).label,
			handles: getDefaultHandles(type),
			config: {},
			outputs: {},
		},
	};
}

const nodeTypes = { workflow: WorkflowNodeView, workflowGroup: WorkflowGroupView };

function WorkflowCanvasEditorInner({
	workflow,
	onUpdate,
	storyboardSection,
}: WorkflowCanvasEditorProps) {
	const [nodes, setNodes] = useState<CanvasNode[]>(() =>
		workflow.graphData.nodes.map(asCanvasNode),
	);
	const [edges, setEdges] = useState<CanvasEdge[]>(workflow.graphData.edges);
	const [viewport, setViewport] = useState(workflow.graphData.viewport);
	const [snapEnabled, setSnapEnabled] = useState(true);
	const [showEdges, setShowEdges] = useState(true);
	const [showMap, setShowMap] = useState(false);
	const [generationLocked, setGenerationLocked] = useState(false);
	const toast = useToast();
	const [picker, setPicker] = useState<{
		kind: "image" | "video" | "audio";
		nodeId?: string;
		position: { x: number; y: number };
	} | null>(null);
	const media = useSWR(picker ? ["workflow-media", workflow.projectId] : null, () =>
		getMediaAssets({ projectId: workflow.projectId }),
	);
	const [libraryOpen, setLibraryOpen] = useState(false);
	const [helpOpen, setHelpOpen] = useState(false);
	const [zoomOpen, setZoomOpen] = useState(false);
	const [searchOpen, setSearchOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [layoutSnapshot, setLayoutSnapshot] = useState<WorkflowGraph | null>(null);
	// 工具模式与官方一致：V 移动（可拖节点、Shift 框选），H / 按住 Space 只挪画布。
	const [tool, setTool] = useState<"move" | "hand">("move");
	const [panHeld, setPanHeld] = useState(false);
	/** 正在拉框选时隐藏选区悬浮条（官方 userSelectionActive）。 */
	const [selecting, setSelecting] = useState(false);
	const handMode = tool === "hand" || panHeld;
	// "保存到素材库": the node output being written into the project assets.
	const [saveToLibrary, setSaveToLibrary] = useState<CanvasSaveToLibraryOptions | null>(null);
	const requestSaveToLibrary = useCallback(
		(nodeId: string) => {
			const node = graphRef.current.nodes.find((item) => item.id === nodeId);
			if (!node) return;
			const outputs = node.data.handles
				.filter((handle) => handle.type === "source")
				.flatMap((handle) => {
					const { output } = resolveWorkflowOutput(graphRef.current, node.id, handle.id);
					return output ? [[handle.id, output] as const] : [];
				})
				.filter(([, output]) => typeof output.value === "string" && output.value)
				.map(([id, output]) => {
					const handle = node.data.handles.find((item) => item.id === id);
					return {
						id,
						label: handle?.label ?? id,
						value: output.value as string,
						dataType: output.dataType,
						nodeLabel: node.data.label,
					};
				});
			if (!outputs.length) {
				toast.info("节点还没有可保存的输出");
				return;
			}
			setSaveToLibrary({
				defaultName: node.data.label,
				outputs,
				projectId: workflow.projectId,
			});
		},
		[toast, workflow.projectId],
	);
	// Toonflow lights up the edges touching a selected or dragged node.
	const activeNodeIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
	const highlightActiveEdges = edges.map((edge) => {
		const active = activeNodeIds.has(edge.source) || activeNodeIds.has(edge.target);
		return active === !!edge.animated
			? edge
			: { ...edge, animated: active, className: active ? "workflow-edge-active" : undefined };
	});
	const [edgeMenu, setEdgeMenu] = useState<{ id: string; x: number; y: number } | null>(null);
	const [history, setHistory] = useState<{ past: CanvasOperation[]; future: CanvasOperation[] }>({
		past: [],
		future: [],
	});
	const editGroup = useRef<string | null>(null);
	const clipboard = useRef<Pick<WorkflowGraph, "nodes" | "edges"> | null>(null);
	const uploadInput = useRef<HTMLInputElement>(null);
	const uploadPosition = useRef({ x: 0, y: 0 });
	const [uploading, setUploading] = useState(false);
	const [contextMenu, setContextMenu] = useState<{
		x: number;
		y: number;
		position: { x: number; y: number };
		nodeId?: string;
		selection?: boolean;
		connection?: PendingConnection;
		connectionPath?: string;
		mode: "actions" | "nodes";
	} | null>(null);
	const [status, setStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
	const graphRef = useRef(workflow.graphData);
	const incomingGraph = useRef(workflow.graphData);
	const pending = useRef<WorkflowGraph | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const queue = useRef(Promise.resolve());
	const updateRef = useRef(onUpdate);
	const flowRef = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(null);
	const canvasRef = useRef<HTMLDivElement>(null);
	const mounted = useRef(true);
	const runningNodes = useRef(new Set<string>());
	updateRef.current = onUpdate;
	const graphFrom = (
		nextNodes: CanvasNode[],
		nextEdges: CanvasEdge[],
		nextViewport = viewport,
	): WorkflowGraph => ({
		...graphRef.current,
		nodes: nextNodes.map((node) => ({
			...node.data.node,
			position: node.position,
			...(node.data.node.type === "canvasGroup"
				? {
						width: node.width ?? node.measured?.width,
						height: node.height ?? node.measured?.height,
					}
				: {}),
		})),
		edges: nextEdges,
		viewport: nextViewport,
	});

	// A save flushed while switching tabs can finish after this canvas reopens.
	useEffect(() => {
		if (graphRef.current === incomingGraph.current && graphRef.current !== workflow.graphData) {
			graphRef.current = workflow.graphData;
			setNodes(workflow.graphData.nodes.map(asCanvasNode));
			setEdges(workflow.graphData.edges);
			setViewport(workflow.graphData.viewport);
		}
		incomingGraph.current = workflow.graphData;
	}, [workflow.graphData]);

	// Serialize writes so a slow earlier request cannot overwrite a later edit.
	const flush = useCallback((mounted = true) => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
		const graph = pending.current;
		if (!graph) return;
		pending.current = null;
		const update = updateRef.current;
		if (mounted) setStatus("saving");
		queue.current = queue.current.then(async () => {
			try {
				await update(graph);
				if (mounted && graphRef.current === graph) setStatus("saved");
			} catch {
				if (graphRef.current === graph) {
					pending.current = graph;
					if (mounted) setStatus("error");
				}
			}
		});
	}, []);

	const scheduleSave = useCallback(
		(graph: WorkflowGraph, label = "编辑画布", group?: string, record = true) => {
			const before = graphRef.current;
			if (record && before !== graph) {
				const merge = !!group && editGroup.current === group;
				setHistory((current) => {
					const last = current.past.at(-1);
					return {
						past:
							merge && last
								? [...current.past.slice(0, -1), { ...last, after: graph }]
								: [...current.past.slice(-99), { label, before, after: graph }],
						future: [],
					};
				});
				editGroup.current = group ?? null;
			}
			graphRef.current = graph;
			pending.current = graph;
			setStatus("pending");
			if (timer.current) clearTimeout(timer.current);
			timer.current = setTimeout(() => flush(), 500);
		},
		[flush],
	);

	const onNodesChange = (changes: NodeChange<CanvasNode>[]) => {
		let next = applyNodeChanges(changes, nodes);
		const removed = changes.filter((change) => change.type === "remove").map((change) => change.id);
		if (removed.length) {
			const ids = new Set(
				workflowSelectionTree(graphRef.current.nodes, removed).map((node) => node.id),
			);
			next = next.filter((node) => !ids.has(node.id));
		}
		setNodes(next);
		if (
			changes.some(
				(change) =>
					change.type !== "select" &&
					(change.type !== "dimensions" || change.resizing !== undefined),
			)
		) {
			const ids = new Set(next.map((node) => node.id));
			const remainingEdges = graphRef.current.edges.filter(
				(edge) => ids.has(edge.source) && ids.has(edge.target),
			);
			setEdges(remainingEdges);
			scheduleSave(
				graphFrom(next, remainingEdges),
				"移动或删除节点",
				changes.some((change) => change.type === "position" || change.type === "dimensions")
					? "drag"
					: undefined,
			);
			if (
				changes.some(
					(change) =>
						(change.type === "position" && change.dragging === false) ||
						(change.type === "dimensions" && change.resizing === false),
				)
			)
				editGroup.current = null;
		}
	};
	const onEdgesChange = (changes: EdgeChange<CanvasEdge>[]) => {
		const next = applyEdgeChanges(changes, graphRef.current.edges as CanvasEdge[]);
		setEdges(next);
		if (changes.some((change) => change.type !== "select"))
			scheduleSave({ ...graphRef.current, edges: next }, "删除连线");
	};
	const onConnect = (connection: Connection) => {
		if (!connection.sourceHandle || !connection.targetHandle) return;
		const source = nodes.find((node) => node.id === connection.source)?.data.node;
		const target = nodes.find((node) => node.id === connection.target)?.data.node;
		if (
			!source ||
			!target ||
			!validateConnection(source, connection.sourceHandle, target, connection.targetHandle, edges)
				.valid
		)
			return;
		const next = addEdge(
			{
				...connection,
				id: crypto.randomUUID(),
				dataType: inferEdgeDataType(source, connection.sourceHandle),
			} as CanvasEdge,
			edges,
		);
		setEdges(next);
		scheduleSave(graphFrom(nodes, next));
	};
	const canvasPosition = (event: { clientX: number; clientY: number }) => {
		if (flowRef.current)
			return flowRef.current.screenToFlowPosition({ x: event.clientX, y: event.clientY });
		const rect = canvasRef.current?.getBoundingClientRect();
		return rect
			? {
					x: (event.clientX - rect.left - viewport.x) / viewport.zoom,
					y: (event.clientY - rect.top - viewport.y) / viewport.zoom,
				}
			: { x: 0, y: 0 };
	};
	const addNode = (type: string) => {
		if (!contextMenu) return;
		const node = makeNode(type, contextMenu.position);
		const connection = contextMenu.connection
			? connectionToNewNode(graphRef.current, contextMenu.connection, node)
			: undefined;
		if (contextMenu.connection && !connection) return;
		const next = [
			...nodes.map((item) => ({ ...item, selected: false })),
			{ ...asCanvasNode(node), selected: true },
		];
		const nextEdges = connection ? [...edges, connection] : edges;
		setNodes(next);
		setEdges(nextEdges);
		scheduleSave(graphFrom(next, nextEdges), "创建节点");
		setContextMenu(null);
	};
	const removeNode = (id: string) => {
		const ids = new Set(workflowSelectionTree(graphRef.current.nodes, [id]).map((node) => node.id));
		const nextNodes = nodes.filter((node) => !ids.has(node.id));
		const nextEdges = edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target));
		setNodes(nextNodes);
		setEdges(nextEdges);
		scheduleSave(graphFrom(nextNodes, nextEdges));
		setContextMenu(null);
	};
	const applyGraph = (graph: WorkflowGraph, label: string, record = true) => {
		const selected = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
		setNodes(
			graph.nodes.map((node) => ({ ...asCanvasNode(node), selected: selected.has(node.id) })),
		);
		setEdges(graph.edges);
		scheduleSave(graph, label, undefined, record);
	};
	const undo = () => {
		const operation = history.past.at(-1);
		if (!operation) return;
		applyGraph(
			{ ...operation.before, viewport: graphRef.current.viewport },
			operation.label,
			false,
		);
		setHistory({ past: history.past.slice(0, -1), future: [...history.future, operation] });
		editGroup.current = null;
		setContextMenu(null);
	};
	const redo = () => {
		const operation = history.future.at(-1);
		if (!operation) return;
		applyGraph({ ...operation.after, viewport: graphRef.current.viewport }, operation.label, false);
		setHistory({ past: [...history.past, operation], future: history.future.slice(0, -1) });
		editGroup.current = null;
		setContextMenu(null);
	};
	const selection = (id?: string) => {
		const selected = new Set(
			workflowSelectionTree(
				graphRef.current.nodes,
				id ? [id] : nodes.filter((node) => node.selected).map((node) => node.id),
			).map((node) => node.id),
		);
		return {
			nodes: graphRef.current.nodes.filter((node) => selected.has(node.id)),
			edges: graphRef.current.edges.filter(
				(edge) => selected.has(edge.source) && selected.has(edge.target),
			),
		};
	};
	const removeSelection = () => {
		const ids = new Set(selection().nodes.map((node) => node.id));
		applyGraph(
			{
				...graphRef.current,
				nodes: graphRef.current.nodes.filter((node) => !ids.has(node.id)),
				edges: graphRef.current.edges.filter(
					(edge) => !ids.has(edge.source) && !ids.has(edge.target),
				),
			},
			"删除选中节点",
		);
		setContextMenu(null);
	};
	/** 整理/成组按实测尺寸算间距；节点还没测量时退回能力表的默认尺寸。 */
	const measuredSizes = () => new Map(nodes.map((node) => [node.id, node.measured ?? {}]));
	const selectedIds = () => selection().nodes.map((node) => node.id);
	/** 工具栏按钮与 Alt+Shift+F 共用同一个「整理画布」。 */
	const arrangeCanvas = () => {
		setLayoutSnapshot(graphRef.current);
		applyGraph(arrangeWorkflowNodes(graphRef.current, measuredSizes()), "整理画布");
		requestAnimationFrame(() => {
			void flowRef.current?.fitView({ padding: 0.2, duration: 300 });
		});
	};
	const arrangeSelection = (layout: SelectionLayout) => {
		const ids = selectedIds();
		if (ids.length < 2) return;
		setLayoutSnapshot(graphRef.current);
		applyGraph(
			arrangeWorkflowSelection(graphRef.current, ids, layout, measuredSizes()),
			"整理选中节点",
		);
		setContextMenu(null);
	};
	const groupSelection = () => {
		const ids = selectedIds();
		if (!ids.length) return;
		setLayoutSnapshot(graphRef.current);
		applyGraph(groupWorkflowNodes(graphRef.current, ids, measuredSizes()), "成组");
		setContextMenu(null);
	};
	const ungroupSelection = (id?: string) => {
		const targets = id ? [id] : selectedIds();
		// 没选中分组时 onKeyDown 会走到这里，别为一次空操作记历史。
		if (
			!graphRef.current.nodes.some(
				(node) => node.type === "canvasGroup" && targets.includes(node.id),
			)
		)
			return;
		setLayoutSnapshot(graphRef.current);
		applyGraph(ungroupWorkflowNodes(graphRef.current, targets), "解组");
		setContextMenu(null);
	};
	const mergeSelectionGroups = () => {
		const ids = selectedIds();
		if (!ids.length) return;
		try {
			setLayoutSnapshot(graphRef.current);
			applyGraph(mergeWorkflowGroups(graphRef.current, ids, measuredSizes()), "合并分组");
		} catch (failure) {
			toast.error(failure instanceof Error ? failure.message : "合并分组失败");
		}
		setContextMenu(null);
	};
	const setZoom = (value: number) => {
		if (Number.isFinite(value))
			void flowRef.current?.zoomTo(Math.max(0.2, Math.min(8, value)), { duration: 150 });
	};
	const copy = (id?: string) => {
		const copied = selection(id);
		if (!copied.nodes.length) return;
		clipboard.current = structuredClone(copied);
		setContextMenu(null);
	};
	const centerPosition = () => {
		const rect = canvasRef.current?.getBoundingClientRect();
		return rect
			? canvasPosition({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })
			: { x: 0, y: 0 };
	};
	/** Node-picker menu state anchored at the middle of the canvas (Tab shortcut). */
	const centerPositionMenu = () => {
		const rect = canvasRef.current?.getBoundingClientRect();
		return {
			x: (rect?.width ?? 0) / 2 - 100,
			y: (rect?.height ?? 0) / 2 - 120,
			position: centerPosition(),
			mode: "nodes" as const,
		};
	};
	const paste = (position = centerPosition()) => {
		if (!clipboard.current) return;
		applyGraph(pasteWorkflowNodes(graphRef.current, clipboard.current, position), "粘贴节点");
		setContextMenu(null);
	};
	const duplicateNode = (id?: string) => {
		const copied = selection(id);
		if (!copied.nodes.length) return;
		applyGraph(
			pasteWorkflowNodes(
				graphRef.current,
				copied,
				workflowSpinoffPosition(copied.nodes[0], graphRef.current.nodes),
			),
			"创建副本",
		);
		setContextMenu(null);
	};
	/**
	 * Toonflow copies on drag with a held modifier: Alt copies the nodes, and
	 * Alt+Ctrl (⌥⌘ on macOS) also brings the internal links, matching
	 * copyOnDrag / duplicateOnDrag. The original never moves.
	 */
	const startDragCopy = (ids: string[], withEdges: boolean, position: { x: number; y: number }) => {
		const picked = new Set(ids);
		const selectedNodes = graphRef.current.nodes.filter((node) => picked.has(node.id));
		if (!selectedNodes.length) return;
		const snapshot: WorkflowGraph = {
			...graphRef.current,
			nodes: selectedNodes,
			edges: withEdges
				? graphRef.current.edges.filter(
						(edge) => picked.has(edge.source) && picked.has(edge.target),
					)
				: [],
		};
		const before = graphRef.current;
		const next = pasteWorkflowNodes(graphRef.current, snapshot, position);
		const clones = next.nodes.slice(before.nodes.length);
		graphRef.current = next;
		setNodes((current) => [
			...current.map((node) => ({ ...node, selected: false })),
			...clones.map((node) => ({ ...asCanvasNode(node), selected: true })),
		]);
		setEdges(next.edges);
		scheduleSave(next, withEdges ? "创建副本" : "复制节点");
		editGroup.current = null;
	};
	const updateNodeData = (
		id: string,
		data: Partial<WorkflowNode["data"]>,
		saveImmediately = false,
	) => {
		const nextGraph = {
			...graphRef.current,
			nodes: graphRef.current.nodes.map((node) =>
				node.id === id ? { ...node, data: { ...node.data, ...data } } : node,
			),
		};
		setNodes((current) =>
			current.map((node) =>
				node.id === id
					? {
							...node,
							data: { node: { ...node.data.node, data: { ...node.data.node.data, ...data } } },
						}
					: node,
			),
		);
		scheduleSave(nextGraph, "配置节点", `config:${id}`);
		if (saveImmediately) flush();
	};
	const generateNode = async (id: string) => {
		if (runningNodes.current.has(id)) return;
		const node = graphRef.current.nodes.find((item) => item.id === id);
		if (!node || node.data.status === "generating") return;
		runningNodes.current.add(id);
		try {
			const catalog = await getGenerationModels();
			if (!mounted.current || !graphRef.current.nodes.some((item) => item.id === id)) return;
			const request = workflowNodeRequest(
				graphRef.current,
				graphRef.current.nodes.find((item) => item.id === id)!,
				catalog,
				{ projectId: workflow.projectId, documentId: workflow.documentId, workflowId: workflow.id },
			);
			updateNodeData(id, {
				status: "generating",
				error: undefined,
				taskId: undefined,
				generationStartedAt: new Date().toISOString(),
			});
			let generatedText = "";
			const result =
				request.kind === "text"
					? await streamGenerationText(request, {
							onStart: (event) => {
								if (mounted.current && event.taskId) updateNodeData(id, { taskId: event.taskId });
							},
							onDelta: (delta) => {
								generatedText += delta;
								const current = graphRef.current.nodes.find((item) => item.id === id);
								if (!mounted.current || !current) return;
								const handle = current.data.handles.find((item) => item.type === "source");
								updateNodeData(id, {
									outputs: {
										...current.data.outputs,
										[handle?.id ?? "output"]: { dataType: "TEXT", value: generatedText },
									},
								});
							},
						})
					: await sendGenerationMessage(request);
			if (!mounted.current) return;
			const latest = graphRef.current.nodes.find((item) => item.id === id);
			if (latest) {
				const finished = await finishWorkflowImageTool(latest, result, workflow.projectId);
				if (mounted.current)
					updateNodeData(id, workflowNodeResult(graphRef.current, latest, finished));
			}
		} catch (error) {
			if (mounted.current) {
				updateNodeData(id, {
					status: "failed",
					error: error instanceof Error ? error.message : String(error),
					taskId: undefined,
				});
				toast.error("生成失败", { description: String(error) });
			}
		} finally {
			runningNodes.current.delete(id);
		}
	};
	const activeTasks = nodes
		.filter((node) => node.data.node.data.status === "generating")
		.map((node) => ({
			nodeId: node.id,
			taskId: node.data.node.data.taskId,
			startedAt: node.data.node.data.generationStartedAt,
		}));
	const taskResults = useSWR(
		activeTasks.length ? ["workflow-node-results", workflow.id, activeTasks] : null,
		async () => {
			const missing = activeTasks.some(
				(task) => !task.taskId && task.startedAt && !runningNodes.current.has(task.nodeId),
			);
			const tasks = missing
				? (await getGenerationTasks(null, undefined, undefined, workflow.projectId)).tasks
				: [];
			return Promise.all(
				activeTasks.map(async ({ nodeId, taskId, startedAt }) => {
					if (!taskId && (!startedAt || runningNodes.current.has(nodeId))) return null;
					const recovered = taskId
						? undefined
						: tasks
								.filter(
									(task) =>
										task.sessionId === `workflow-${workflow.id}-${nodeId}` &&
										Date.parse(task.createdAt) >= Date.parse(startedAt!) - 1000,
								)
								.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
					if (runningNodes.current.has(nodeId)) return null;
					const resolvedId = taskId ?? recovered?.id;
					if (!resolvedId) return null;
					const result = await getGenerationVideo(resolvedId);
					const node = graphRef.current.nodes.find((item) => item.id === nodeId);
					let finished = result;
					try {
						if (node) finished = await finishWorkflowImageTool(node, result, workflow.projectId);
					} catch (error) {
						finished = { ...result, status: "failed", error: String(error) };
					}
					return {
						nodeId,
						taskId,
						recoveredId: resolvedId,
						startedAt,
						result: finished,
					};
				}),
			);
		},
		{ refreshInterval: 3000, revalidateOnFocus: false },
	);
	useEffect(() => {
		if (!taskResults.data) return;
		let graph = graphRef.current;
		for (const entry of taskResults.data) {
			if (!entry) continue;
			const { nodeId, taskId, recoveredId, startedAt, result } = entry;
			const node = graph.nodes.find((item) => item.id === nodeId);
			if (
				!node ||
				node.data.status !== "generating" ||
				node.data.taskId !== taskId ||
				node.data.generationStartedAt !== startedAt
			)
				continue;
			const data = workflowNodeResult(graph, node, result);
			if (data.status === "generating" && node.data.taskId === recoveredId) continue;
			if (data.status === "generating") data.taskId = recoveredId;
			graph = {
				...graph,
				nodes: graph.nodes.map((item) =>
					item.id === nodeId ? { ...item, data: { ...item.data, ...data } } : item,
				),
			};
		}
		if (graph !== graphRef.current) {
			setNodes((current) =>
				current.map((item) => ({
					...item,
					data: { node: graph.nodes.find((node) => node.id === item.id) ?? item.data.node },
				})),
			);
			scheduleSave(graph, "生成结果");
		}
	}, [taskResults.data, scheduleSave]);
	/**
	 * 把素材落成画布节点。
	 *
	 * - `nodeId`：覆盖已有节点的输出，而不是新建（替换素材走这条）；
	 * - `connectFrom`：新建节点后把它接回来源端口（标记、截帧这类派生产物，官方都会连线）；
	 * - `label`：新节点的显示名，缺省用素材文件名；
	 * - `focus`：落位后把视图带过去。不带的调用方（批量导入）保持不动视野。
	 */
	const insertAssets = (
		assets: MediaAsset[],
		position: { x: number; y: number },
		options: {
			nodeId?: string;
			outputOf?: string;
			/** 接到来源节点的哪个输出端口；省略时按素材类型在能力表里挑。 */
			connectFrom?: { nodeId: string; handleId?: string };
			label?: string;
			action?: string;
			/** 落位后把画布视图移到新节点上。 */
			focus?: boolean;
		} = {},
	): string[] => {
		const { nodeId, connectFrom, label, action } = options;
		let graph = graphRef.current;
		const source = graph.nodes.find((node) => node.id === options.outputOf);
		const positions = source
			? workflowOutputPositions(source, graph.nodes, assets.length, measuredSizes())
			: undefined;
		const inserted: string[] = [];
		for (const [index, asset] of assets.entries()) {
			const existing = nodeId ? graph.nodes.find((node) => node.id === nodeId) : undefined;
			if (nodeId && !existing) continue;
			// 素材类型 → 节点类型。以前是直接拼 `${kind}Node` 再对非文本素材放行，
			// 于是模型（`model`）这类素材会拼出不存在的节点类型，`dataType` 还会落到 AUDIO，
			// 造出来的节点画不出来 —— 现在按白名单映射，落不下去就明说。
			const typeWhenNew =
				asset.kind === "image"
					? "imageNode"
					: asset.kind === "video"
						? "videoNode"
						: asset.kind === "audio"
							? "audioNode"
							: null;
			if (!existing && !typeWhenNew) {
				// 静默 `continue` 会让「导出到画布」看起来什么都没发生，必须报出来。
				toast.error("素材没能放上画布", {
					description: `不支持的素材类型：${asset.kind}（${asset.filename}）`,
				});
				continue;
			}
			const node =
				existing ??
				makeNode(
					typeWhenNew!,
					positions?.[index] ?? { x: position.x + index * 272, y: position.y },
				);
			const handle = node.data.handles.find((item) => item.type === "source");
			const dataType: NodeDataType =
				asset.kind === "image" ? "IMAGE" : asset.kind === "video" ? "VIDEO" : "AUDIO";
			const next: WorkflowNode = {
				...node,
				data: {
					...node.data,
					label: existing?.data.label ?? label ?? asset.filename,
					config: {
						...node.data.config,
						params: { ...node.data.config?.params, assetId: asset.id },
					},
					outputs: {
						...node.data.outputs,
						[handle?.id ?? "output"]: { dataType, value: asset.url },
					},
				},
			};
			graph = {
				...graph,
				edges: existing ? graph.edges.filter((edge) => edge.target !== existing.id) : graph.edges,
				nodes: existing
					? graph.nodes.map((item) => (item.id === existing.id ? next : item))
					: [...graph.nodes, next],
			};
			if (!existing && connectFrom) {
				graph = connectInsertedNode(graph, {
					fromNodeId: connectFrom.nodeId,
					handleId: connectFrom.handleId,
					target: next,
				});
			}
			inserted.push(next.id);
		}
		applyGraph(graph, action ?? "导入素材");
		// 新节点落在源节点右侧，往往不在当前视野里：不跟过去，用户看到的就是"没反应"。
		// 用 `setCenter` 而不是 `fitView(nodes)`：此刻节点还没进 React Flow 的内部表，
		// 按 id 找会落空，而落位坐标本来就是算好的绝对画布坐标。
		if (options.focus && inserted.length > 0) {
			const first = graph.nodes.find((node) => node.id === inserted[0]);
			if (first) {
				flowRef.current?.setCenter(first.position.x + 180, first.position.y + 130, {
					zoom: 1,
					duration: 300,
				});
			}
		}
		return inserted;
	};
	/**
	 * 把一次超分结果写回派生节点。
	 *
	 * 成功才填输出与候选；失败、取消只改状态并保留节点，让用户能看见原因再重试。
	 */
	const settleUpscale = (nodeId: string, result: UpscaleJob) => {
		const { graph, saved } = settleUpscaleNode(graphRef.current, nodeId, result);
		applyGraph(graph, "超分结果");
		if (saved) {
			toast.success("超分完成", { description: result.asset?.filename });
			void media.mutate();
			return;
		}
		if (result.status === "failed") {
			toast.error("超分失败", { description: result.error ?? undefined });
		}
	};
	/** 刷新后接着等：任务在服务端还在跑，界面不该假装它没发生。 */
	const resumeUpscale = useCallback(
		async (nodeId: string, jobId: string) => {
			settleUpscale(nodeId, await pollUpscaleJob(workflow.projectId, jobId));
		},
		// settleUpscale 每次渲染重建，但 effect 用 ref 去重，重复触发是空转。
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[workflow.projectId],
	);
	const resumedUpscale = useRef(new Set<string>());
	// 超分的排队/进度只在内存里：data 是落库的，不该为了转圈状态不停写盘。
	// startedAt 用于显示「已用 X 分」——微服务的进度在等 ComfyUI 时封顶 0.85，
	// 只报百分比的话，长视频会一直停在 85% 像是卡死。
	const [upscaleStatus, setUpscaleStatus] = useState<
		Record<string, { status: string; progress: number; startedAt: number }>
	>({});
	const upscaleCanceled = useRef(new Set<string>());
	useEffect(() => {
		for (const node of graphRef.current.nodes) {
			const jobId = node.data.upscaleJobId;
			if (!jobId || node.data.status !== "generating") continue;
			if (resumedUpscale.current.has(jobId)) continue;
			resumedUpscale.current.add(jobId);
			void resumeUpscale(node.id, jobId);
		}
	}, [nodes, resumeUpscale]);
	// 画布一出现就把「哪些能力被关掉」取回来，否则工具栏会先闪一下再消失。
	useEffect(() => {
		void useCanvasCapabilitySettings.getState().hydrate();
	}, []);
	/**
	 * 超分：在源节点右侧派生一个素材节点，并立刻跑起来。
	 *
	 * 派生的是普通 `imageNode` / `videoNode`，不是新节点类型——所以它天然能连下游、
	 * 能被逐步运行当素材用、能保存到素材库，和「图片生成视频」的产物一致。
	 * 过程状态走 `data.status`，画布现成的「生成中…」直接复用。
	 */
	const upscaleNode = async (sourceId: string, params: StartUpscaleRequest) => {
		const source = graphRef.current.nodes.find((item) => item.id === sourceId);
		if (!source) return;
		const plan = planUpscaleNode(
			graphRef.current,
			sourceId,
			params,
			makeNode,
			workflowSpinoffPosition(source, graphRef.current.nodes),
		);
		if ("error" in plan) {
			// 早期返回时连个提示都没有，用户只会看到「点了没反应」。
			toast.error("无法超分", { description: upscaleSpawnMessage(plan.error) });
			return;
		}
		const { target, assetId } = plan;
		const handle = source.data.handles.find((item) => item.type === "source");
		const edge =
			handle &&
			connectionToNewNode(
				graphRef.current,
				{ nodeId: sourceId, handleId: handle.id, type: "source" },
				target,
			);
		applyGraph(
			{
				...graphRef.current,
				nodes: [...graphRef.current.nodes, target],
				edges: edge ? [...graphRef.current.edges, edge] : graphRef.current.edges,
			},
			"超分",
		);
		const result = await runUpscaleJob(workflow.projectId, assetId, params, {
			onProgress: (job) => {
				// 记住服务端任务 id：刷新页面后靠它接着等，而不是永远停在「生成中」。
				const current = graphRef.current.nodes.find((item) => item.id === target.id);
				if (job.id && current && current.data.upscaleJobId !== job.id) {
					updateNodeData(target.id, { upscaleJobId: job.id });
				}
				// 排队和进度只放在内存里：写进 data 会让 2 秒一次的轮询不停触发保存。
				setUpscaleStatus((previous) => ({
					...previous,
					[target.id]: {
						status: job.status,
						progress: job.progress,
						startedAt: previous[target.id]?.startedAt ?? Date.now(),
					},
				}));
			},
			// 微服务并发为 1，长任务会排很久；用户要能中途放弃，而不是只能干等。
			shouldCancel: () => upscaleCanceled.current.has(target.id),
		});
		upscaleCanceled.current.delete(target.id);
		setUpscaleStatus((previous) => {
			const next = { ...previous };
			delete next[target.id];
			return next;
		});
		settleUpscale(target.id, result);
	};
	/** 取消一次正在跑的超分：轮询看到信号就去停服务端任务。 */
	const cancelUpscaleNode = (nodeId: string) => {
		upscaleCanceled.current.add(nodeId);
	};
	const uploadFiles = async (files: File[], position: { x: number; y: number }) => {
		setUploading(true);
		try {
			// Keep each successful import even when a later file fails.
			for (const [index, file] of files.entries()) {
				if (!/^(image|video|audio)\//.test(file.type)) {
					toast.error(`不支持的素材：${file.name}`);
					continue;
				}
				const asset = await uploadMediaAsset(file, workflow.projectId);
				insertAssets([asset], { x: position.x + index * 272, y: position.y });
			}
		} catch (error) {
			toast.error("上传失败", { description: String(error) });
		} finally {
			setUploading(false);
		}
	};
	const openUpload = () => {
		uploadPosition.current = contextMenu?.position ?? centerPosition();
		uploadInput.current?.click();
		setContextMenu(null);
	};
	const pasteText = (text: string, position: { x: number; y: number }) => {
		if (!text.trim()) return;
		const node = makeNode("textNode", position);
		node.data.config = { prompt: text };
		node.data.outputs = { output: { dataType: "TEXT", value: text } };
		applyGraph({ ...graphRef.current, nodes: [...graphRef.current.nodes, node] }, "粘贴文本");
	};
	const pasteFromMenu = async () => {
		const position = contextMenu?.position ?? centerPosition();
		if (clipboard.current) {
			paste(position);
			return;
		}
		setContextMenu(null);
		try {
			pasteText(await navigator.clipboard.readText(), position);
		} catch {
			toast.info(`请在画布上使用 ${primaryModifier} + V 粘贴文本或媒体`);
		}
	};

	// Space 是「按住即抓手」：抬起或窗口失焦都要退出，否则会卡在抓手模式。
	useEffect(() => {
		if (!panHeld) return;
		const release = (event: Event) => {
			if (event.type === "blur") {
				setPanHeld(false);
				return;
			}
			const key = event as KeyboardEvent;
			if (key.code === "Space" || key.key === " ") setPanHeld(false);
		};
		window.addEventListener("keyup", release);
		window.addEventListener("blur", release);
		return () => {
			window.removeEventListener("keyup", release);
			window.removeEventListener("blur", release);
		};
	}, [panHeld]);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			flush(false);
		};
	}, [flush]);

	/**
	 * 选区悬浮条的数据源，对应官方 selectionToolbar.vue：
	 * 取选中节点的外接矩形，换算成容器坐标后贴在选区上沿居中。
	 *
	 * 显示条件也照官方：`selected.length > 0 && (nodesSelectionActive || hasGroup)`。
	 * `nodesSelectionActive` 指「框选出来的多选」，所以**单选一个节点不显示这条**——
	 * 只有框选到多个节点、或选中了分组时才出现；拉框过程中（userSelectionActive）隐藏。
	 */
	const selectedNodes = nodes.filter((node) => node.selected);
	const selectedHasGroup = selectedNodes.some((node) => node.data.node.type === "canvasGroup");
	const showSelectionToolbar = selectedNodes.length > 1 || selectedHasGroup;
	const selectedCanArrange =
		selectedNodes.length > 1 &&
		selectedNodes.every(
			(node) => (node.measured?.width ?? 0) > 0 && (node.measured?.height ?? 0) > 0,
		);
	const selectedGenerationNodeIds = selectedNodes
		.filter((node) => isGenerationNodeType(node.data.node.type))
		.map((node) => node.id);
	const generateSelectedNodes = async () => {
		for (const id of selectedGenerationNodeIds) await generateNode(id);
	};
	const selectionAnchor = (() => {
		if (!showSelectionToolbar) return null;
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		for (const node of selectedNodes) {
			const width = node.measured?.width ?? 0;
			minX = Math.min(minX, node.position.x);
			minY = Math.min(minY, node.position.y);
			maxX = Math.max(maxX, node.position.x + width);
		}
		return {
			x: viewport.x + ((minX + maxX) / 2) * viewport.zoom,
			// 官方留 12px 间距，贴在选区上沿。
			y: viewport.y + minY * viewport.zoom - 12,
		};
	})();

	return (
		<NodeConfigContext.Provider
			value={{
				update: updateNodeData,
				generate: (id) => void generateNode(id),
				generationLocked,
				remove: removeNode,
				copy,
				duplicate: duplicateNode,
				graph: graphRef.current,
				disconnect: (id) =>
					applyGraph(
						{ ...graphRef.current, edges: graphRef.current.edges.filter((edge) => edge.id !== id) },
						"移除引用",
					),
				projectId: workflow.projectId,
				documentId: workflow.documentId,
				workflowId: workflow.id,
				storyboardSection,
				addImageTool: (sourceId, config, label) => {
					const source = graphRef.current.nodes.find((item) => item.id === sourceId);
					const handle = source?.data.handles.find((item) => item.type === "source");
					if (!source || !handle) return;
					const node = makeNode("imageGeneration", {
						x: source.position.x + 320,
						y: source.position.y,
					});
					node.data.label = label;
					node.data.config = config;
					const edge = connectionToNewNode(
						graphRef.current,
						{ nodeId: sourceId, handleId: handle.id, type: "source" },
						node,
					);
					if (edge)
						applyGraph(
							{
								...graphRef.current,
								nodes: [...graphRef.current.nodes, node],
								edges: [...graphRef.current.edges, edge],
							},
							"创建图片工具",
						);
				},
				insertAssets,
				upscaleNode,
				upscaleStatus: (nodeId) => upscaleStatus[nodeId],
				cancelUpscale: cancelUpscaleNode,
				pickMedia: (id) => {
					const node = nodes.find((item) => item.id === id);
					if (node)
						setPicker({
							// 素材种类由能力表的端口定义推导，不猜测节点类型名。
							kind: nodeMediaKindOf(node.data.node.type),
							nodeId: id,
							position: node.position,
						});
				},
				saveToLibrary: requestSaveToLibrary,
			}}
		>
			<div
				ref={canvasRef}
				className="relative h-full min-h-0 w-full overflow-hidden bg-background select-none [&_input]:select-text [&_textarea]:select-text"
				tabIndex={0}
				aria-label="工作流画布"
				onPointerDown={(event) => {
					if (event.target instanceof Element && event.target.closest("[data-workflow-popup]"))
						return;
					// A click also fires after releasing a connection. Dismiss on the next
					// press instead, so it cannot immediately close the new node picker.
					setContextMenu(null);
					setEdgeMenu(null);
				}}
				onPointerDownCapture={(event) => {
					if (isEditableTarget(event.target)) return;
					canvasRef.current?.focus({ preventScroll: true });
				}}
				onDragOver={(event) => {
					if (event.dataTransfer.types.includes("Files")) {
						event.preventDefault();
						event.dataTransfer.dropEffect = "copy";
					}
				}}
				onDrop={(event) => {
					if (event.dataTransfer.files.length) {
						event.preventDefault();
						void uploadFiles(Array.from(event.dataTransfer.files), canvasPosition(event));
					}
				}}
				onPaste={(event) => {
					if (isEditableTarget(event.target)) return;
					const files = Array.from(event.clipboardData.files);
					const text = event.clipboardData.getData("text/plain");
					event.preventDefault();
					if (files.length) void uploadFiles(files, centerPosition());
					else if (text) pasteText(text, centerPosition());
					else paste();
				}}
				onKeyDown={(event) => {
					if (isEditableTarget(event.target) || event.nativeEvent.isComposing) return;
					// 这里实现的每一条都要在 lib/workflow-canvas-shortcuts.ts 里有对应行，
					// 提示面板与设置页的文案都从那份清单派生。
					const primary = event.ctrlKey || event.metaKey;
					const key = event.key.toLowerCase();
					// Tab：在画布中间添加节点（官方 addNode）。
					if (event.key === "Tab" && !event.altKey) {
						event.preventDefault();
						setContextMenu(centerPositionMenu());
						return;
					}
					if (
						event.key === "Escape" &&
						(contextMenu || edgeMenu || helpOpen || libraryOpen || zoomOpen || searchOpen)
					) {
						event.preventDefault();
						event.stopPropagation();
						setContextMenu(null);
						setEdgeMenu(null);
						setHelpOpen(false);
						setLibraryOpen(false);
						setZoomOpen(false);
						setSearchOpen(false);
						return;
					}
					if (event.key === "Delete" || event.key === "Backspace") {
						// 只选中连线时不做任何事，交给 ReactFlow 的 deleteKeyCode 删除。
						if (selection().nodes.length) {
							event.preventDefault();
							removeSelection();
						}
						return;
					}
					// 整理画布：Alt + Shift + F（官方 arrange）。
					if (event.altKey && event.shiftKey && key === "f") {
						event.preventDefault();
						arrangeCanvas();
						return;
					}
					// 工具：V 移动、H 抓手，按住 Space 临时抓手（官方 moveTool / handTool / pan）。
					if (!primary && !event.altKey) {
						if (key === "v" || key === "h") {
							event.preventDefault();
							setTool(key === "h" ? "hand" : "move");
							return;
						}
						if (event.key === " " || event.code === "Space") {
							// 空格默认会滚动页面，也会「点」当前聚焦的按钮。
							event.preventDefault();
							setPanHeld(true);
							return;
						}
					}
					// 打组 / 合并分组 / 解组：Ctrl / ⌘ + G、Alt + G、Shift + G。
					// 同时按住多个修饰键时与官方一致：带 Shift 一律解组，Alt 才合并。
					if (key === "g" && (primary || event.altKey || event.shiftKey)) {
						event.preventDefault();
						if (event.shiftKey) ungroupSelection();
						else if (event.altKey) mergeSelectionGroups();
						else groupSelection();
						return;
					}
					// 撤销 / 重做：Ctrl / ⌘ + Z、Shift + Z、Ctrl + Y。
					if (key === "z" && (primary || event.shiftKey)) {
						event.preventDefault();
						if (event.shiftKey) redo();
						else undo();
						return;
					}
					if (key === "y" && primary) {
						event.preventDefault();
						redo();
						return;
					}
					if (!primary) return;
					// 放大 / 缩小 / 适应视图：Ctrl / ⌘ + =、-、0。
					if (event.key === "=" || event.key === "+") {
						event.preventDefault();
						void flowRef.current?.zoomIn({ duration: 150 });
						return;
					}
					if (event.key === "-") {
						event.preventDefault();
						void flowRef.current?.zoomOut({ duration: 150 });
						return;
					}
					if (event.key === "0") {
						event.preventDefault();
						void flowRef.current?.fitView({ padding: 0.2, duration: 300 });
						return;
					}
					if (key === "f") {
						event.preventDefault();
						setSearchOpen(true);
						return;
					}
					if (key === "c" && selection().nodes.length) {
						event.preventDefault();
						copy();
						return;
					}
					// 剪贴板里没有节点时保留原生粘贴，交给 onPaste 处理文本和媒体。
					if (key === "v" && clipboard.current) {
						event.preventDefault();
						paste();
						return;
					}
					if (key === "d") {
						event.preventDefault();
						duplicateNode();
						return;
					}
					if (key === "a") {
						event.preventDefault();
						setNodes((current) => current.map((node) => ({ ...node, selected: true })));
					}
				}}
			>
				<input
					ref={uploadInput}
					type="file"
					className="hidden"
					accept="image/*,video/*,audio/*,.glb,.gltf,.fbx,.obj"
					multiple
					aria-label="上传画布素材"
					onChange={(event) => {
						const files = Array.from(event.target.files ?? []);
						event.target.value = "";
						void uploadFiles(files, uploadPosition.current);
					}}
				/>
				<ReactFlow<CanvasNode, CanvasEdge>
					className={cn("workflow-canvas-flow", handMode && "workflow-canvas-hand")}
					nodes={nodes}
					edges={showEdges ? highlightActiveEdges : []}
					nodeTypes={nodeTypes}
					onNodesChange={onNodesChange}
					onEdgesChange={onEdgesChange}
					onConnect={onConnect}
					onConnectStart={() => setContextMenu(null)}
					isValidConnection={(connection) => {
						const source = graphRef.current.nodes.find((node) => node.id === connection.source);
						const target = graphRef.current.nodes.find((node) => node.id === connection.target);
						return (
							!!source &&
							!!target &&
							!!connection.sourceHandle &&
							!!connection.targetHandle &&
							validateConnection(
								source,
								connection.sourceHandle,
								target,
								connection.targetHandle,
								graphRef.current.edges,
							).valid
						);
					}}
					onConnectEnd={(event, state) => {
						if (
							state.isValid ||
							!state.fromNode ||
							!state.fromHandle ||
							event.type === "touchcancel"
						)
							return;
						const point = "changedTouches" in event ? event.changedTouches[0] : event;
						if (!point || !state.fromHandle.id) return;
						// Touch/pointer capture can leave event.target on the starting handle.
						const target = document.elementFromPoint(point.clientX, point.clientY);
						if (
							!target?.classList.contains("react-flow__pane") ||
							!canvasRef.current?.contains(target)
						)
							return;
						const rect = canvasRef.current?.getBoundingClientRect();
						const x = point.clientX - (rect?.left ?? 0);
						const y = point.clientY - (rect?.top ?? 0);
						const sourceHandle = [
							...(canvasRef.current?.querySelectorAll(".react-flow__handle") ?? []),
						].find(
							(handle) =>
								handle instanceof HTMLElement &&
								handle.dataset.nodeid === state.fromNode?.id &&
								handle.dataset.handleid === state.fromHandle?.id,
						);
						const sourceRect = sourceHandle?.getBoundingClientRect();
						// FinalConnectionState.from is in flow coordinates. The DOM handle
						// gives the exact rendered point after zoom, pan and group transforms.
						const origin = sourceRect
							? {
									x: sourceRect.left + sourceRect.width / 2 - (rect?.left ?? 0),
									y: sourceRect.top + sourceRect.height / 2 - (rect?.top ?? 0),
								}
							: state.from && {
									x: state.from.x * viewport.zoom + viewport.x,
									y: state.from.y * viewport.zoom + viewport.y,
								};
						setContextMenu({
							x,
							y,
							position: canvasPosition(point),
							mode: "nodes",
							connectionPath: origin
								? getBezierPath({
										sourceX: origin.x,
										sourceY: origin.y,
										sourcePosition: state.fromPosition ?? Position.Right,
										targetX: x,
										targetY: y,
										targetPosition:
											state.fromHandle.type === "source" ? Position.Left : Position.Right,
									})[0]
								: undefined,
							connection: {
								nodeId: state.fromNode.id,
								handleId: state.fromHandle.id,
								type: state.fromHandle.type,
							},
						});
					}}
					onInit={(flow) => {
						flowRef.current = flow;
					}}
					defaultViewport={viewport}
					minZoom={0.2}
					maxZoom={8}
					snapToGrid={snapEnabled}
					snapGrid={[16, 16]}
					panOnScroll
					// Toonflow: wheel pans; Ctrl/⌘ + wheel (and trackpad pinch, which Chromium
					// reports as ctrlKey + wheel) zooms around the pointer. xyflow's
					// pan-on-scroll handler gives exactly that once zoomOnScroll is off.
					zoomOnScroll={false}
					// 官方 index.vue：`panOnDrag = handMode ? true : [1]`、`selectionKeyCode = !handMode`。
					// 移动工具下左键拖动是**框选**（中键才平移），抓手工具 / 按住 Space 才平移整张画布；
					// 这样多选、打组都能只用鼠标完成。
					panOnDrag={handMode ? true : [1]}
					selectionOnDrag={!handMode}
					selectionKeyCode={handMode ? null : undefined}
					selectionMode={SelectionMode.Partial}
					zoomOnDoubleClick={false}
					// 只选中连线时由 ReactFlow 删除（Delete / Backspace），节点删除走 onKeyDown。
					deleteKeyCode={["Backspace", "Delete"]}
					// 拉框选的过程中隐藏选区悬浮条（官方 userSelectionActive）。
					onSelectionStart={() => setSelecting(true)}
					onSelectionEnd={() => setSelecting(false)}
					// Ctrl / ⌘ + 滚轮都以指针为中心缩放，跨平台与帮助文案一致。
					zoomActivationKeyCode={["Control", "Meta"]}
					onNodeDragStart={(event) => {
						editGroup.current = null;
						setContextMenu(null);
						if (event.altKey) {
							const point = "changedTouches" in event ? event.changedTouches[0] : event;
							startDragCopy(
								nodes.filter((node) => node.selected).map((node) => node.id),
								// Alt+Ctrl (⌥⌘) duplicates with the internal links.
								event.ctrlKey || event.metaKey,
								canvasPosition(point),
							);
						}
					}}
					onNodeDoubleClick={(event, node) => {
						if (
							event.target instanceof Element &&
							event.target.closest("input,textarea,button,[contenteditable=true]")
						)
							return;
						void flowRef.current?.fitView({
							nodes: [{ id: node.id }],
							padding: 0.5,
							maxZoom: 1.5,
							duration: 250,
						});
					}}
					onSelectionContextMenu={(event) => {
						event.preventDefault();
						const rect = canvasRef.current?.getBoundingClientRect();
						setContextMenu({
							x: event.clientX - (rect?.left ?? 0),
							y: event.clientY - (rect?.top ?? 0),
							position: canvasPosition(event),
							mode: "actions",
							selection: true,
						});
					}}
					onDoubleClick={(event) => {
						if (!(event.target instanceof Element) || !event.target.closest(".react-flow__pane"))
							return;
						event.preventDefault();
						setContextMenu({
							x: event.clientX - (canvasRef.current?.getBoundingClientRect().left ?? 0),
							y: event.clientY - (canvasRef.current?.getBoundingClientRect().top ?? 0),
							position: canvasPosition(event),
							mode: "nodes",
						});
					}}
					onPaneContextMenu={(event) => {
						event.preventDefault();
						setContextMenu({
							x: event.clientX - (canvasRef.current?.getBoundingClientRect().left ?? 0),
							y: event.clientY - (canvasRef.current?.getBoundingClientRect().top ?? 0),
							position: canvasPosition(event),
							mode: "actions",
						});
					}}
					onNodeContextMenu={(event, node) => {
						event.preventDefault();
						setContextMenu({
							x: event.clientX - (canvasRef.current?.getBoundingClientRect().left ?? 0),
							y: event.clientY - (canvasRef.current?.getBoundingClientRect().top ?? 0),
							position: node.position,
							nodeId: node.id,
							selection: node.selected && nodes.filter((item) => item.selected).length > 1,
							mode: "actions",
						});
					}}
					onEdgeClick={(event, edge) => {
						event.stopPropagation();
						const rect = canvasRef.current?.getBoundingClientRect();
						setEdgeMenu({
							id: edge.id,
							x: event.clientX - (rect?.left ?? 0),
							y: event.clientY - (rect?.top ?? 0),
						});
					}}
					onMoveStart={() => setContextMenu(null)}
					onMove={(_, nextViewport) => setViewport(nextViewport)}
					onMoveEnd={(_, nextViewport) => {
						setViewport(nextViewport);
						scheduleSave(
							{ ...graphRef.current, viewport: nextViewport },
							"移动视图",
							undefined,
							false,
						);
					}}
					attributionPosition="bottom-left"
				>
					<Background gap={16} size={1} />
					{showMap && <MiniMap pannable zoomable position="bottom-left" style={{ bottom: 56 }} />}
				</ReactFlow>
				<WorkflowRunControls
					workflowId={workflow.id}
					documentId={workflow.documentId}
					projectId={workflow.projectId}
					graph={graphRef.current}
					generate={generateNode}
					onActiveChange={setGenerationLocked}
					onNodeConfigChange={(id, config) => updateNodeData(id, { config })}
					onSelectCandidate={(id, slot, outputs) => {
						const node = graphRef.current.nodes.find((item) => item.id === id);
						if (!node) return;
						updateNodeData(id, {
							selectedCandidate: slot,
							outputs,
							config: {
								...node.data.config,
								params: {
									...node.data.config?.params,
									assetId: node.data.candidates?.[slot]?.assetId,
								},
							},
						});
					}}
					focus={(id) => {
						setNodes((current) => current.map((node) => ({ ...node, selected: node.id === id })));
						void flowRef.current?.fitView({
							nodes: [{ id }],
							padding: 0.6,
							maxZoom: 1,
							duration: 250,
						});
					}}
				/>
				{selectionAnchor && !selecting && (
					<CanvasSelectionToolbar
						anchor={selectionAnchor}
						bounds={{
							width: canvasRef.current?.clientWidth ?? 0,
							height: canvasRef.current?.clientHeight ?? 0,
						}}
						canArrange={selectedCanArrange}
						hasGroup={selectedHasGroup}
						onArrange={arrangeSelection}
						onDuplicate={() => duplicateNode()}
						onGroup={groupSelection}
						onUngroup={() => ungroupSelection()}
					/>
				)}
				<div
					role="status"
					className="absolute right-4 top-4 flex items-center gap-2 rounded-md border border-border bg-background/95 px-3 py-2 text-sm shadow-sm"
				>
					{status === "idle"
						? "自动保存"
						: status === "pending"
							? "未保存"
							: status === "saving"
								? "保存中..."
								: status === "saved"
									? "已保存"
									: "保存失败"}
					{status === "error" && (
						<Button size="sm" variant="outline" onClick={() => flush()}>
							重试保存
						</Button>
					)}
				</div>
				<div className="absolute bottom-4 left-4 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-card/95 p-1 shadow-sm">
					<ToolButton label="素材库" onClick={() => setLibraryOpen((value) => !value)}>
						<Folders />
					</ToolButton>
					<ToolButton label="整理画布" onClick={arrangeCanvas}>
						<Network />
					</ToolButton>
					<ToolButton label="移动工具（V）" pressed={!handMode} onClick={() => setTool("move")}>
						<MousePointer2 />
					</ToolButton>
					<ToolButton
						label="抓手工具（H，按住 Space 临时）"
						pressed={handMode}
						onClick={() => setTool("hand")}
					>
						<Hand />
					</ToolButton>
					<ToolButton
						label="显示或隐藏地图"
						pressed={showMap}
						onClick={() => setShowMap((value) => !value)}
					>
						<MapIcon />
					</ToolButton>
					<ToolButton
						label="网格吸附"
						pressed={snapEnabled}
						onClick={() => setSnapEnabled((value) => !value)}
					>
						<Magnet />
					</ToolButton>
					<ToolButton
						label="显示或隐藏连线"
						pressed={showEdges}
						onClick={() => setShowEdges((value) => !value)}
					>
						<Route />
					</ToolButton>
					<ToolButton
						label="适应视图"
						onClick={() => flowRef.current?.fitView({ padding: 0.2, duration: 300 })}
					>
						<Focus />
					</ToolButton>
					<ToolButton label="缩小" onClick={() => flowRef.current?.zoomOut({ duration: 150 })}>
						<Minus />
					</ToolButton>
					<button
						aria-label="缩放菜单"
						aria-expanded={zoomOpen}
						onClick={() => setZoomOpen(!zoomOpen)}
						className="min-w-12 text-center text-xs text-muted-foreground"
					>
						{Math.round(viewport.zoom * 100)}%
					</button>
					<ToolButton label="放大" onClick={() => flowRef.current?.zoomIn({ duration: 150 })}>
						<Plus />
					</ToolButton>
					<ToolButton label="撤销" disabled={!history.past.length} onClick={undo}>
						<Undo2 />
					</ToolButton>
					<ToolButton label="重做" disabled={!history.future.length} onClick={redo}>
						<Redo2 />
					</ToolButton>
					<ToolButton
						label="帮助"
						pressed={helpOpen}
						onClick={() => setHelpOpen((value) => !value)}
					>
						<CircleHelp />
					</ToolButton>
				</div>
				{layoutSnapshot && (
					<div
						data-workflow-popup=""
						className="absolute bottom-16 left-16 z-20 flex gap-2 rounded border border-border bg-card p-2 shadow-md"
					>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => {
								const positions = new Map(
									layoutSnapshot.nodes.map((node) => [node.id, node.position]),
								);
								applyGraph(
									{
										...graphRef.current,
										nodes: graphRef.current.nodes.map((node) => ({
											...node,
											position: positions.get(node.id) ?? node.position,
										})),
									},
									"撤销整理",
								);
								setLayoutSnapshot(null);
							}}
						>
							撤销整理
						</Button>
						<button aria-label="关闭撤销整理" onClick={() => setLayoutSnapshot(null)}>
							<X className="size-4" />
						</button>
					</div>
				)}
				{zoomOpen && (
					<div
						data-workflow-popup=""
						className="absolute bottom-16 left-52 z-30 w-48 space-y-1 rounded-lg border border-border bg-popover p-2 shadow-md"
					>
						<label className="flex items-center gap-2 text-sm">
							缩放
							<input
								aria-label="缩放百分比"
								type="number"
								min={20}
								max={800}
								key={Math.round(viewport.zoom * 100)}
								defaultValue={Math.round(viewport.zoom * 100)}
								className="w-20 rounded border border-input bg-background p-1"
								onBlur={(event) => setZoom(Number(event.target.value) / 100)}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										setZoom(Number(event.currentTarget.value) / 100);
										setZoomOpen(false);
									}
								}}
							/>
							%
						</label>
						{[0.5, 1, 2].map((zoom) => (
							<MenuButton
								key={zoom}
								label={`${zoom * 100}%`}
								onClick={() => {
									setZoom(zoom);
									setZoomOpen(false);
								}}
							/>
						))}
						<MenuButton
							label="适应视图"
							onClick={() => {
								void flowRef.current?.fitView({ padding: 0.2, duration: 250 });
								setZoomOpen(false);
							}}
						/>
					</div>
				)}
				{searchOpen && (
					<div
						data-workflow-popup=""
						className="absolute left-4 top-4 z-30 w-72 rounded-lg border border-border bg-popover p-2 shadow-md"
					>
						<input
							autoFocus
							aria-label="搜索节点"
							placeholder="搜索节点名称或文本…"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							className="w-full rounded border border-input bg-background p-2 text-sm"
						/>
						<div className="max-h-64 overflow-auto">
							{nodes
								.filter((node) =>
									`${node.data.node.data.label} ${node.data.node.data.config?.prompt ?? ""}`
										.toLowerCase()
										.includes(search.toLowerCase()),
								)
								.map((node) => (
									<MenuButton
										key={node.id}
										label={node.data.node.data.label}
										onClick={() => {
											setNodes((current) =>
												current.map((item) => ({ ...item, selected: item.id === node.id })),
											);
											void flowRef.current?.fitView({
												nodes: [{ id: node.id }],
												padding: 0.5,
												maxZoom: 1.2,
												duration: 250,
											});
											setSearchOpen(false);
										}}
									/>
								))}
						</div>
					</div>
				)}
				{uploading && (
					<p role="status" className="absolute left-4 top-4 rounded bg-card p-2 text-sm">
						正在上传素材…
					</p>
				)}
				{taskResults.error && (
					<p
						role="alert"
						className="absolute right-4 top-16 z-20 rounded border border-border bg-card p-2 text-sm"
					>
						暂时无法读取生成状态，将自动重试。
						<Button size="sm" variant="ghost" onClick={() => void taskResults.mutate()}>
							立即重试
						</Button>
					</p>
				)}
				{!nodes.length && (
					<p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
						双击空白处创建节点，或拖入图片、视频、音频
					</p>
				)}
				{helpOpen && (
					<div
						data-workflow-popup=""
						className="absolute bottom-16 left-4 z-20 flex max-h-[70%] w-96 max-w-[calc(100%-2rem)] flex-col rounded-lg border border-border bg-card p-4 text-sm shadow-md"
					>
						<div className="mb-2 flex items-start justify-between gap-2">
							<div>
								<strong>画布操作</strong>
								<p className="text-xs text-muted-foreground">键位与鼠标手势，与设置 → 快捷键同源</p>
							</div>
							<button aria-label="关闭帮助" onClick={() => setHelpOpen(false)}>
								<X className="size-4" />
							</button>
						</div>
						<div className="min-h-0 space-y-3 overflow-y-auto pr-1">
							{canvasShortcutGroups.map((group) => (
								<section key={group.label} className="space-y-1">
									<h3 className="px-1 text-xs font-semibold text-muted-foreground">
										{group.label}
									</h3>
									{group.items.map((item) => (
										<div
											key={item.label}
											className="flex items-start justify-between gap-3 rounded px-1 py-0.5"
										>
											<span className="min-w-0">{item.label}</span>
											<kbd className="shrink-0 rounded-sm border border-border bg-ide-editor px-1.5 py-0.5 font-mono text-[11px] leading-5 text-muted-foreground">
												{canvasShortcutText(item)}
											</kbd>
										</div>
									))}
								</section>
							))}
						</div>
					</div>
				)}
				{edgeMenu && (
					<Button
						size="icon"
						variant="destructive"
						data-workflow-popup=""
						aria-label="断开连接"
						title="断开连接"
						className="absolute z-30 size-8 rounded-full"
						style={{
							left: Math.max(0, Math.min(edgeMenu.x, (canvasRef.current?.clientWidth ?? 0) - 40)),
							top: Math.max(0, Math.min(edgeMenu.y, (canvasRef.current?.clientHeight ?? 0) - 40)),
						}}
						onMouseLeave={() => setEdgeMenu(null)}
						onClick={() => {
							applyGraph(
								{
									...graphRef.current,
									edges: graphRef.current.edges.filter((edge) => edge.id !== edgeMenu.id),
								},
								"断开连接",
							);
							setEdgeMenu(null);
						}}
					>
						<Unlink className="size-4" />
					</Button>
				)}
				{libraryOpen && (
					<CanvasAssetLibrary
						assets={media.data?.assets ?? []}
						error={media.error}
						loading={!media.data && !media.error}
						projectId={workflow.projectId}
						onClose={() => setLibraryOpen(false)}
						onRefresh={() => void media.mutate()}
						onChanged={() => void media.mutate()}
						onUse={(asset) => {
							insertAssets([asset], centerPosition());
							setLibraryOpen(false);
						}}
					/>
				)}
				{picker && (
					<>
						{media.error ? (
							<div role="alert" className="absolute inset-x-4 top-16 z-30 bg-card p-3">
								素材加载失败<Button onClick={() => void media.mutate()}>重试</Button>
								<Button onClick={() => setPicker(null)}>关闭</Button>
							</div>
						) : (
							<MaterialLibraryImportDialog
								open
								assetKind={picker.kind}
								mediaAssets={media.data?.assets ?? []}
								selectionMode={picker.nodeId ? "single" : "multiple"}
								confirmLabel="加入画布"
								description="选择项目素材或上传本地文件。"
								onUploadAsset={(file, folderId) =>
									uploadMediaAsset(file, workflow.projectId, folderId)
								}
								onOpenChange={(open) => {
									if (!open) setPicker(null);
								}}
								onConfirmSelection={(assets) => {
									insertAssets(assets, picker.position, { nodeId: picker.nodeId });
									setPicker(null);
								}}
							/>
						)}
					</>
				)}
				{contextMenu?.connectionPath && (
					<svg
						aria-label="待连接预览"
						className="pointer-events-none absolute inset-0 z-10 h-full w-full"
					>
						<path
							d={contextMenu.connectionPath}
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							strokeDasharray="6 4"
							className="text-muted-foreground"
						/>
					</svg>
				)}
				{contextMenu && (
					<CanvasContextMenu
						menu={contextMenu}
						bounds={{
							width: canvasRef.current?.clientWidth ?? 0,
							height: canvasRef.current?.clientHeight ?? 0,
						}}
						canUndo={!!history.past.length}
						canRedo={!!history.future.length}
						selectionCount={selection().nodes.length}
						generationCount={selectedGenerationNodeIds.length}
						onGenerateSelected={() => void generateSelectedNodes()}
						onGroup={groupSelection}
						onMergeGroups={mergeSelectionGroups}
						onUngroup={() => ungroupSelection(contextMenu.nodeId)}
						isGroup={
							nodes.find((node) => node.id === contextMenu.nodeId)?.data.node.type === "canvasGroup"
						}
						onArrangeSelection={arrangeSelection}
						onDeleteSelection={removeSelection}
						compatibleTypes={
							contextMenu.connection
								? creatableNodeTypes.filter(
										(type) =>
											!!connectionToNewNode(
												graphRef.current,
												contextMenu.connection!,
												makeNode(type, contextMenu.position),
											),
									)
								: undefined
						}
						onUndo={undo}
						onRedo={redo}
						onCopy={copy}
						onPaste={() => void pasteFromMenu()}
						onUpload={openUpload}
						onAdd={addNode}
						onDelete={removeNode}
						onDuplicate={duplicateNode}
						onOpenNodes={() => setContextMenu({ ...contextMenu, nodeId: undefined, mode: "nodes" })}
						onBack={() =>
							setContextMenu({
								...contextMenu,
								mode: "actions",
								connection: undefined,
								connectionPath: undefined,
							})
						}
					/>
				)}
			</div>
			<CanvasSaveToLibraryDialog
				options={saveToLibrary}
				onOpenChange={(open) => {
					if (!open) setSaveToLibrary(null);
				}}
				onSaved={(asset) => {
					toast.success("已保存到素材库", { description: asset.filename });
					void media.mutate();
				}}
			/>
		</NodeConfigContext.Provider>
	);
}

/** 输入类控件里的按键与粘贴都归控件自己处理，画布快捷键不抢。 */
function isEditableTarget(target: EventTarget | null) {
	return (
		target instanceof Element && !!target.closest("input,textarea,select,[contenteditable=true]")
	);
}

function ToolButton({
	disabled,
	label,
	pressed,
	onClick,
	children,
}: {
	disabled?: boolean;
	label: string;
	pressed?: boolean;
	onClick?: () => void;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			aria-pressed={pressed}
			disabled={disabled}
			onClick={onClick}
			className={cn(
				"flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:pointer-events-none",
				pressed && "bg-primary/10 text-primary",
			)}
		>
			{children}
		</button>
	);
}

function CanvasContextMenu({
	onGroup,
	onMergeGroups,
	onUngroup,
	isGroup,
	selectionCount,
	generationCount,
	onGenerateSelected,
	onArrangeSelection,
	onDeleteSelection,
	compatibleTypes,
	bounds,
	canUndo,
	canRedo,
	onUndo,
	onRedo,
	onCopy,
	onPaste,
	onUpload,
	menu,
	onAdd,
	onDelete,
	onDuplicate,
	onOpenNodes,
	onBack,
}: {
	onGroup: () => void;
	onMergeGroups: () => void;
	onUngroup: () => void;
	isGroup?: boolean;
	selectionCount: number;
	generationCount: number;
	onGenerateSelected: () => void;
	onArrangeSelection: (layout: SelectionLayout) => void;
	onDeleteSelection: () => void;
	compatibleTypes?: string[];
	bounds: { width: number; height: number };
	canUndo: boolean;
	canRedo: boolean;
	onUndo: () => void;
	onRedo: () => void;
	onCopy: (id?: string) => void;
	onPaste: () => void;
	onUpload: () => void;
	menu: {
		x: number;
		y: number;
		position: { x: number; y: number };
		nodeId?: string;
		selection?: boolean;
		connection?: PendingConnection;
		mode: "actions" | "nodes";
	};
	onAdd: (type: string) => void;
	onDelete: (id: string) => void;
	onDuplicate: (id?: string) => void;
	onOpenNodes: () => void;
	onBack: () => void;
}) {
	const types = creatableNodeTypes;
	return (
		<div
			data-workflow-popup=""
			role="menu"
			aria-label="画布操作"
			className="absolute z-30 max-h-full overflow-y-auto w-48 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
			style={{
				left: Math.max(0, Math.min(menu.x, bounds.width - 200)),
				top: Math.max(0, Math.min(menu.y, bounds.height - (menu.mode === "nodes" ? 340 : 260))),
			}}
			onClick={(event) => event.stopPropagation()}
		>
			{menu.selection ? (
				<>
					<MenuButton label="成组" icon={Boxes} onClick={onGroup} />
					<MenuButton label="合并分组" icon={Merge} onClick={onMergeGroups} />
					<MenuButton label="解组" icon={Ungroup} onClick={onUngroup} />
					<MenuButton label="复制选中节点" icon={Copy} onClick={() => onCopy()} />
					<MenuButton label="创建副本" icon={CopyPlus} onClick={() => onDuplicate()} />
					{generationCount > 0 && (
						<MenuButton
							label={`从选中的 ${generationCount} 个节点生成`}
							icon={Sparkles}
							onClick={onGenerateSelected}
						/>
					)}
					<MenuButton
						label="水平排列"
						icon={Columns3}
						onClick={() => onArrangeSelection("horizontal")}
					/>
					<MenuButton
						label="垂直排列"
						icon={Rows3}
						onClick={() => onArrangeSelection("vertical")}
					/>
					<MenuButton
						label="宫格排列"
						icon={LayoutGrid}
						onClick={() => onArrangeSelection("grid")}
					/>
					<MenuButton
						label={`删除选中节点（${selectionCount}）`}
						icon={Trash2}
						onClick={onDeleteSelection}
					/>
				</>
			) : menu.nodeId ? (
				<>
					{isGroup && <MenuButton label="解组" icon={Ungroup} onClick={onUngroup} />}
					<MenuButton label="复制节点" icon={Copy} onClick={() => onCopy(menu.nodeId!)} />
					<MenuButton label="创建副本" icon={CopyPlus} onClick={() => onDuplicate(menu.nodeId!)} />
					<MenuButton label="删除节点" icon={Trash2} onClick={() => onDelete(menu.nodeId!)} />
					<MenuButton label="添加节点" icon={Plus} onClick={onOpenNodes} />
				</>
			) : menu.mode === "actions" ? (
				<>
					<MenuButton label="上传" icon={Upload} onClick={onUpload} />
					<MenuButton label="添加节点" icon={Plus} onClick={onOpenNodes} />
					<div className="my-1 border-t border-border" />
					<MenuButton label="撤销" icon={Undo2} disabled={!canUndo} onClick={onUndo} />
					<MenuButton label="重做" icon={Redo2} disabled={!canRedo} onClick={onRedo} />
					<div className="my-1 border-t border-border" />
					<MenuButton label="粘贴节点、文本或媒体" icon={Clipboard} onClick={onPaste} />
				</>
			) : (
				<>
					<MenuButton label="返回操作菜单" icon={ChevronLeft} onClick={onBack} />
					<div className="border-t border-border" />
					{menu.connection && (
						<p className="px-2 py-1 text-xs text-muted-foreground">选择兼容节点并连接</p>
					)}
					{compatibleTypes?.length === 0 && (
						<p className="p-2 text-sm text-muted-foreground">没有兼容的节点类型</p>
					)}
					{types
						.filter((type) => !compatibleTypes || compatibleTypes.includes(type))
						.map((type) => (
							<MenuButton
								key={type}
								label={getNodeCapability(type).label}
								icon={nodeIconComponents[getNodeCapability(type).icon]}
								onClick={() => onAdd(type)}
							/>
						))}
				</>
			)}
		</div>
	);
}

function MenuButton({
	label,
	icon: Icon,
	onClick,
	disabled,
}: {
	label: string;
	icon?: typeof Plus;
	onClick?: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			role="menuitem"
			className="disabled:opacity-40 disabled:pointer-events-none flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
		>
			{Icon ? <Icon className="size-4" /> : <Plus className="size-4" />}
			{label}
		</button>
	);
}

/** Canvas edits retain the complete v4 graph, including ports, outputs and viewport. */
export function WorkflowCanvasEditor(props: WorkflowCanvasEditorProps) {
	const graph = useMemo(
		() => withMediaInputs(props.workflow.graphData),
		[props.workflow.graphData],
	);
	return (
		<ReactFlowProvider>
			<WorkflowCanvasEditorInner {...props} workflow={{ ...props.workflow, graphData: graph }} />
		</ReactFlowProvider>
	);
}

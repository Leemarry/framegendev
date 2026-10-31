import {
	createContext,
	lazy,
	Suspense,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type FormEvent,
} from "react";
import { MarkdownHybridEditor as TextEditor } from "@/domains/documents/components/MarkdownHybridEditor";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import {
	Handle,
	Position,
	NodeToolbar,
	useNodeConnections,
	useStore,
	type Node,
	type NodeProps,
} from "@xyflow/react";
import {
	Copy,
	Download,
	Maximize,
	Pencil,
	Plus,
	Replace,
	FolderPlus,
	RefreshCw,
	Sparkles,
	X,
} from "lucide-react";
import { CanvasLoadingVeil } from "./CanvasLoadingVeil";
import { useStableImageURL } from "@/hooks/useStableImageURL";
import { CanvasAudioPlayer } from "./CanvasAudioPlayer";
import { CanvasVideoPlayer } from "./CanvasVideoPlayer";
import { WorkflowNodePromptPanel } from "./WorkflowNodePromptPanel";
import { PromptEditor } from "../PromptEditor";
import {
	GenerationComposerPanel,
	generationComposerPromptInputClassName,
} from "../GenerationComposerPanel";
import { WorkflowVideoFramePicker } from "./WorkflowVideoFramePicker";
import { resolveWorkflowOutput } from "../../lib/workflow-node-output";
import { workflowCandidateRun } from "../../lib/workflow-node-candidates";
import { workflowMediaLayout, type WorkflowMediaSize } from "../../lib/workflow-media-layout";
import { workflowVideoImages } from "../../lib/workflow-video-frames";
import {
	nodeCanvasWidth,
	nodeOutputKindOfDataType,
	resolveNodeCapabilities,
	getNodeCapability,
	type NodeToolChoice,
	type NodeToolId,
} from "../../lib/workflow-node-capabilities";
import { WorkflowAudioEditor } from "./WorkflowAudioEditor";
import { WorkflowAVTools, type AVAction } from "./WorkflowAVTools";
import { WorkflowMediaTools, type MediaTool } from "./WorkflowMediaTools";
import { WorkflowNodeHistory } from "./WorkflowNodeHistory";
import { ImageMarkCanvas, ImageMarkToolbar, useImageMark } from "./WorkflowImageMark";
import { WorkflowImageTools } from "./WorkflowImageTools";
import { DirectorStoryboardChip } from "../../director-stage/ui/DirectorStoryboardChip";
import type { WorkflowImageTool } from "../../lib/workflow-image-tools";
import { workflowSpinoffPosition } from "../../lib/workflow-canvas-editing";
import { nodeIconComponents, toolIconComponents } from "./canvasIcons";
import type { WorkflowNode, WorkflowGraph } from "../../lib/workflow-schema-v4";
import { Button } from "@/shared/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Input } from "@/shared/components/ui/input";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { directorOutputPatch } from "../../lib/director-output";
import { directorPanoramasOf } from "../../lib/director-panorama";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";
import { useToast } from "@/hooks/useToast";
import {
	elapsedLabel,
	estimateUpscale,
	formatUpscaleEstimate,
} from "@/domains/generation/lib/upscale-run";
import { probeMediaDuration } from "@/domains/generation/lib/workflow-media-probe";
import { useCanvasCapabilitySettings } from "@/domains/generation/lib/canvas-capability-settings";
import type { StartUpscaleRequest, UpscaleVideoMode } from "@/domains/generation/api/upscale";

const WorkflowDirectorStage = lazy(() =>
	import("./WorkflowDirectorStage").then((module) => ({ default: module.WorkflowDirectorStage })),
);
const WorkflowPanorama = lazy(() =>
	import("./WorkflowPanorama").then((module) => ({ default: module.WorkflowPanorama })),
);

/** 图标映射在 canvasIcons.ts：节点壳、工具栏、「添加节点」菜单共用同一份。 */

export type CanvasNode = Node<{ node: WorkflowNode }>;
export const NodeConfigContext = createContext<{
	update: (id: string, data: Partial<WorkflowNode["data"]>, saveImmediately?: boolean) => void;
	generate: (id: string) => void;
	generationLocked: boolean;
	pickMedia: (id: string) => void;
	remove: (id: string) => void;
	copy: (id: string) => void;
	duplicate: (id: string) => void;
	graph: WorkflowGraph;
	disconnect: (id: string) => void;
	projectId: string;
	documentId?: string;
	workflowId?: string;
	/** 当前视频片段/分镜；导演台 AI 直接读取它，不需要用户再复制粘贴。 */
	storyboardSection?: MarkdownSectionContext;
	addImageTool?: (
		sourceId: string,
		config: NonNullable<WorkflowNode["data"]["config"]>,
		label: string,
	) => void;
	insertAssets: (
		assets: MediaAsset[],
		position: { x: number; y: number },
		options?: {
			nodeId?: string;
			outputOf?: string;
			/** 接到来源节点的哪个输出端口；省略时按素材类型在能力表里挑。 */
			connectFrom?: { nodeId: string; handleId?: string };
			label?: string;
			action?: string;
			/** 落位后把画布视图移到新节点上（全屏浮层里导出的素材需要）。 */
			focus?: boolean;
		},
	) => void;
	/** Opens Toonflow's 「保存到素材库」 dialog for this node's outputs. */
	saveToLibrary?: (id: string) => void;
	/**
	 * 超分：在源节点右侧派生一个素材节点并开始跑。
	 * 参数来自节点自己的 `data.upscale`，缺省 2×。
	 */
	upscaleNode?: (sourceId: string, params: StartUpscaleRequest) => void;
	/** 超分的排队/进度；只在内存里，刷新后由轮询恢复。 */
	upscaleStatus?: (
		nodeId: string,
	) => { status: string; progress: number; startedAt: number } | undefined;
	/** 取消正在跑的超分。 */
	cancelUpscale?: (nodeId: string) => void;
} | null>(null);
/** 节点显示名：优先用户自定义标签，其次能力表。 */
export const nodeLabel = (node: WorkflowNode) =>
	node.data.label || getNodeCapability(node.type).label;

/**
 * Load a detached video and seek it to `seconds`.
 *
 * `Number.MAX_SAFE_INTEGER` means "the last frame": the browser clamps the
 * seek to the media duration, and seeking to exactly `duration` can resolve
 * one frame past the end, so clamp just inside it.
 */
function seekVideo(video: HTMLVideoElement, src: string, seconds: number): Promise<void> {
	return new Promise((resolve, reject) => {
		const cleanup = () => {
			video.removeEventListener("loadedmetadata", onMeta);
			video.removeEventListener("loadeddata", onData);
			video.removeEventListener("seeked", onSeeked);
			video.removeEventListener("error", onError);
		};
		const onError = () => {
			cleanup();
			reject(new Error("视频加载失败"));
		};
		let target = seconds;
		const onMeta = () => {
			if (!Number.isFinite(video.duration) || video.duration <= 0) return;
			if (target >= video.duration) target = Math.max(0, video.duration - 0.001);
			video.currentTime = target;
		};
		const onSeeked = () => {
			cleanup();
			resolve();
		};
		// Safari needs the first frame painted before drawImage is reliable.
		const onData = () => {
			if (target === 0 && video.readyState >= 2) {
				cleanup();
				resolve();
			}
		};
		video.addEventListener("loadedmetadata", onMeta);
		video.addEventListener("loadeddata", onData);
		video.addEventListener("seeked", onSeeked);
		video.addEventListener("error", onError);
		video.src = src;
		video.load();
	});
}

export function WorkflowNodeView({ data, selected }: NodeProps<CanvasNode>) {
	const node = data.node;
	const capability = getNodeCapability(node.type);
	const Icon = nodeIconComponents[capability.icon];
	const {
		update,
		generate,
		generationLocked,
		pickMedia,
		remove,
		copy,
		graph,
		disconnect,
		projectId,
		storyboardSection,
		addImageTool,
		insertAssets,
		upscaleNode,
		upscaleStatus,
		cancelUpscale,
		saveToLibrary,
	} = useContext(NodeConfigContext)!;
	const toast = useToast();
	const connections = useNodeConnections({ id: node.id });
	const [renaming, setRenaming] = useState(false);
	const [preview, setPreview] = useState(false);
	const [promptExpanded, setPromptExpanded] = useState(false);
	const [mediaTool, setMediaTool] = useState<MediaTool | null>(null);
	const [audioEditing, setAudioEditing] = useState(false);
	const [directorOpen, setDirectorOpen] = useState(false);
	const [directorAssistantDraft, setDirectorAssistantDraft] = useState("");
	const [directorAssistantPrompt, setDirectorAssistantPrompt] = useState<string>();
	const [imageTool, setImageTool] = useState<WorkflowImageTool | null>(null);
	const [panoramaOpen, setPanoramaOpen] = useState(false);
	const [avAction, setAVAction] = useState<AVAction | null>(null);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [revision, setRevision] = useState(0);
	const [mediaSize, setMediaSize] = useState<WorkflowMediaSize>();
	const [hovered, setHovered] = useState(false);
	/**
	 * 下拉菜单是否展开。菜单内容 portal 到 body，鼠标移进菜单会离开工具栏，
	 * 所以菜单开着时工具栏必须钉住，否则菜单会被连带卸载。
	 */
	const [menuOpen, setMenuOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const videoRef = useRef<HTMLVideoElement>(null);
	/**
	 * 浮动工具栏由 NodeToolbar portal 到 `.react-flow__renderer`，和节点容器是兄弟关系，
	 * 鼠标从节点移向工具栏时一定会先触发节点的 pointerleave。
	 * 所以用「延迟关闭 + 进入工具栏时取消」避免工具栏闪没，可点按体验与官方 topSlot 一致。
	 */
	const hoverCloseTimer = useRef<number | null>(null);
	const cancelHoverClose = useCallback(() => {
		if (hoverCloseTimer.current === null) return;
		window.clearTimeout(hoverCloseTimer.current);
		hoverCloseTimer.current = null;
	}, []);
	const openHover = useCallback(() => {
		cancelHoverClose();
		setHovered(true);
	}, [cancelHoverClose]);
	const scheduleHoverClose = useCallback(() => {
		cancelHoverClose();
		hoverCloseTimer.current = window.setTimeout(() => {
			hoverCloseTimer.current = null;
			setHovered(false);
		}, 220);
	}, [cancelHoverClose]);
	useEffect(() => {
		const wrapper = rootRef.current?.closest(".react-flow__node");
		if (!wrapper) return;
		const enter = () => openHover();
		const leave = () => scheduleHoverClose();
		wrapper.addEventListener("pointerenter", enter);
		wrapper.addEventListener("pointerleave", leave);
		return () => {
			wrapper.removeEventListener("pointerenter", enter);
			wrapper.removeEventListener("pointerleave", leave);
			cancelHoverClose();
		};
	}, [openHover, scheduleHoverClose, cancelHoverClose]);
	/** 多选时只保留右侧批量工具条，避免每张卡都弹出工具栏。 */
	const multiSelected = useStore((state) => state.nodes.filter((item) => item.selected).length > 1);
	/**
	 * 正在拉框选（鼠标还没松开）。框选途中经过的节点会被逐个置为 selected，
	 * 若此时渲染「提示词与参数面板」，表现就是框选把文本节点下面的面板全拽出来。
	 * 官方同样在 userSelectionActive 期间隐藏这些逐节点 UI。
	 */
	const selecting = useStore((state) => state.userSelectionActive ?? false);
	const config = node.data.config ?? {};
	// 生成种类决定底部面板显示什么；没有生成能力的节点不渲染提示词面板。
	const settingsKind = capability.settingsKind;
	const videoImageCount = settingsKind === "video" ? workflowVideoImages(graph, node).length : 0;
	// 节点的行为全部来自能力表，这里不再按类型判断。
	const isText = capability.textual === true;
	const canDropMedia = capability.dropMedia === true;
	const { output, assetId: resolvedAssetId } = resolveWorkflowOutput(graph, node.id);
	const mediaURL =
		output && output.dataType !== "TEXT" && typeof output.value === "string"
			? apiResourceURL(output.value)
			: undefined;
	// 切换候选时用「稳定地址」：旧图留到新图解码完再换，避免中间闪一帧空白。
	const shownImageURL = useStableImageURL(output?.dataType === "IMAGE" ? mediaURL : undefined);
	const visualMedia = output?.dataType === "IMAGE" || output?.dataType === "VIDEO";
	// Keep the displayed frame's geometry while a replacement is still decoding.
	const currentMediaSize = visualMedia ? mediaSize : undefined;
	const mediaLayout = currentMediaSize && workflowMediaLayout(currentMediaSize);
	// The media shell has a 4px inset and a 1px border on each side.
	const canvasWidth = mediaLayout ? mediaLayout.width + 10 : nodeCanvasWidth(node.type);
	const recordMediaSize = (size: WorkflowMediaSize) => {
		if (workflowMediaLayout(size)) {
			setMediaSize(size);
		}
	};
	const toolbarAlign = useStore((state) => {
		const [tx, , zoom] = state.transform;
		const width = state.width ?? 0;
		if (!width) return "center" as const;
		const center = tx + (node.position.x + canvasWidth / 2) * zoom;
		if (center > width * 0.55) return "end" as const;
		if (center < width * 0.45) return "start" as const;
		return "center" as const;
	});
	const prompt =
		isText && output && ["TEXT", "STRING"].includes(output.dataType)
			? String(output.value)
			: (config.prompt ?? "");
	const targets = node.data.handles.filter((handle) => handle.type === "target");
	const sources = node.data.handles.filter((handle) => handle.type === "source");
	// 一张能力表驱动所有节点类型的工具栏：新节点只需加一行能力声明。
	const outputKind = nodeOutputKindOfDataType(output?.dataType);
	// 设置页关掉的能力在这里生效：只是让按钮不再出现，节点数据一行都不动。
	const disabledTools = useCanvasCapabilitySettings((state) => state.disabled);
	const capabilities = resolveNodeCapabilities({ type: node.type, outputKind, disabledTools });
	/**
	 * 点「超分」：直接在右侧派生一个素材节点开始跑。
	 *
	 * 视频有两种档位（快速=逐帧、高质量=FlashVSR），成本差一个数量级：
	 * 实测 720P→1440P 逐帧 1.8（2×）–8.7（4×）秒/帧，FlashVSR 44.7–51.8 秒/帧。
	 * 所以只对高质量档给预估和二次确认，快速档直接跑。
	 */
	const startUpscale = async (scale: 2 | 4, mode?: UpscaleVideoMode) => {
		const params: StartUpscaleRequest = {
			scale,
			dtype: node.data.upscale?.dtype,
			mode,
		};
		if (outputKind === "video" && mediaURL && mode !== "fast") {
			const estimate = estimateUpscale(await probeMediaDuration(mediaURL), scale, mode);
			if (estimate && estimate.minutes >= 5) {
				const go = window.confirm(
					`这条视频约 ${estimate.frames} 帧，${scale}× 高质量超分预计${formatUpscaleEstimate(estimate)}。继续？`,
				);
				if (!go) return;
			}
		}
		upscaleNode?.(node.id, params);
	};
	/**
	 * 「生成中」这句要说人话：微服务并发为 1，排队和跑起来是两件事，
	 * 只写「生成中…」会让人以为卡住了。
	 */
	const upscaleRunText = (current: typeof node) => {
		const run = upscaleStatus?.(current.id);
		if (run?.status === "queued") return "排队中…";
		if (run?.status !== "running") return "生成中…";
		// 微服务等 ComfyUI 时进度封顶 85%，只报百分比的话长视频会一直停在 85%。
		// 到顶之后改报已用时长，比一个不动的数字有用。
		if (run.progress >= 0.85) return `生成中 · 已用 ${elapsedLabel(run.startedAt)}`;
		return `生成中 ${Math.round(Math.min(1, Math.max(0, run.progress)) * 100)}%`;
	};
	/** 该节点是否带导演台工具（决定内容区能否直接点开全屏）。 */
	const opensDirector = capabilities.tools.some(
		(tool) => tool.id === "openDirector" && tool.enabled,
	);
	const hasStoryboardContext = Boolean(
		storyboardSection?.plainText?.trim() || storyboardSection?.markdown?.trim(),
	);
	const submitDirectorAssistant = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		event.stopPropagation();
		const prompt =
			directorAssistantDraft.trim() || (hasStoryboardContext ? "按当前分镜搭建基础场景" : "");
		if (!prompt) return;
		setDirectorAssistantPrompt(prompt);
		setDirectorAssistantDraft("");
		setDirectorOpen(true);
	};
	/**
	 * 预热导演台。
	 *
	 * 导演台的代码分块（three.js）和 733KB 素体模型原本都等到点击那一刻才开始下载，
	 * 于是每次「进去」都要先等一两秒。节点出现在画布上就空闲预取，点击基本瞬开。
	 * 只在带导演台工具的节点上做，且已经打开过就不再重复。
	 */
	useEffect(() => {
		if (!opensDirector || directorOpen) return;
		let cancelled = false;
		const warm = () => {
			if (cancelled) return;
			void import("./WorkflowDirectorStage")
				.then(() => import("../../director-stage/stage/ue-mannequin"))
				.then((module) => {
					if (!cancelled) module.preloadUeMannequin();
				})
				.catch(() => {
					// 预取失败不打扰用户：真正打开时还会走一次正常加载。
				});
		};
		// 空闲时预热，不和画布首屏抢带宽；浏览器不支持 idle 回调就退化成定时预取。
		const idleScheduler = (
			globalThis as {
				requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
			}
		).requestIdleCallback;
		const idle = idleScheduler?.call(globalThis, warm, { timeout: 3000 });
		const timer = idle === undefined ? globalThis.setTimeout(warm, 1200) : undefined;
		return () => {
			cancelled = true;
			if (timer !== undefined) globalThis.clearTimeout(timer);
		};
	}, [opensDirector, directorOpen]);
	/** 浮动工具栏：悬停即出现，单选时也保持出现（与 Toonflow 的 topSlot 一致）。 */
	const showToolbar = hovered || menuOpen || (selected && !multiSelected);
	const sourceTools = capabilities.tools.filter(
		(tool) => tool.group === "inline" && tool.side === "left",
	);
	// 分隔线右侧：内联工具（标记）+ 通用图标；菜单类工具（截帧）走下拉，不内联。
	const rightTools = capabilities.tools.filter(
		(tool) => tool.group === "inline" && tool.side === "right",
	);
	const editTools = capabilities.tools.filter((tool) => tool.group === "menu");
	/** 官方「截帧」是只有图标的下拉触发器，图标取自能力表里第一项。 */
	const EditToolIcon = toolIconComponents[editTools[0]?.icon ?? "photoScan"];
	/**
	 * 标记：官方是节点内联画笔（工具条顶替悬浮条），保存后新建一个
	 * 「… - 标记」图片节点，并从源节点拉一条连线过去。
	 */
	const mark = useImageMark({
		src: mediaURL,
		label: nodeLabel(node),
		projectId,
		onSaved: (assets) =>
			insertAssets(assets, workflowSpinoffPosition(node, graph.nodes), {
				label: `${nodeLabel(node)} - 标记`,
				connectFrom: sources[0] ? { nodeId: node.id, handleId: sources[0].id } : undefined,
				action: "标记图片",
			}),
	});
	/** 工具 id -> 打开的面板或立即执行的动作。 */
	const runTool = (tool: NodeToolId, choice?: NodeToolChoice) => {
		switch (tool) {
			case "editText":
				setPreview(true);
				return;
			case "panorama":
				setPanoramaOpen(true);
				return;
			case "history":
				setHistoryOpen(true);
				return;
			// 工具 id 是「全景图」（生成），面板内部的模式名是 "panorama"。
			case "panoramaImage":
				setImageTool("panorama");
				return;
			case "inpaint":
			case "lighting":
			case "angle":
				setImageTool(tool);
				return;
			case "grid":
			case "crop":
				setMediaTool(tool);
				return;
			// 标记在节点内联进行，不走弹窗。
			case "mark":
				mark.start();
				return;
			case "trim":
			case "extractAudio":
			case "separate":
			case "speed":
				setAVAction(tool);
				return;
			case "upscale":
				void startUpscale((choice?.factor as 2 | 4) ?? 2, choice?.mode);
				return;
			case "captureFirst":
				void captureFrame("first");
				return;
			case "captureLast":
				void captureFrame("last");
				return;
			case "captureCurrent":
				void captureFrame("current");
				return;
			case "audioEditor":
				setAudioEditing(true);
				return;
			case "openDirector":
				setDirectorOpen(true);
				return;
		}
	};
	/**
	 * 选中候选：同步节点输出与 params.assetId。
	 * 卡片缩略图和「历史记录」弹窗都走这里，避免两处各写一份。
	 */
	const selectCandidate = (index: number) => {
		const candidate = node.data.candidates?.[index];
		if (!candidate) return;
		update(node.id, {
			selectedCandidate: index,
			outputs: {
				...node.data.outputs,
				[sources[0]?.id ?? "output"]: { dataType: candidate.dataType, value: candidate.url },
			},
			config: { ...config, params: { ...config.params, assetId: candidate.assetId } },
		});
	};
	const references = graph.edges
		.filter((edge) => edge.target === node.id)
		.map((edge) => ({
			edge,
			label: graph.nodes.find((item) => item.id === edge.source)?.data.label ?? "引用节点",
			output: resolveWorkflowOutput(graph, edge.source, edge.sourceHandle).output,
		}));
	// 连到导演台的图片输出就是候选全景图；断开时删掉对应连线（工作流入边）。
	const directorPanoramas = useMemo(() => directorPanoramasOf(graph, node.id), [graph, node.id]);
	const setPrompt = (value: string) =>
		update(node.id, {
			// Text-node editing is also the source used by its generation request.
			// Keep the rendered output and the persisted prompt in sync.
			config: { ...config, prompt: value },
			...(isText
				? {
						outputs: {
							...node.data.outputs,
							[sources[0]?.id ?? "output"]: { dataType: "TEXT" as const, value },
						},
					}
				: {}),
		});
	const fileFromOutput = async () => {
		if (isText) return new File([prompt], `${nodeLabel(node)}.md`, { type: "text/markdown" });
		if (!mediaURL) throw new Error("节点没有可用的输出");
		const response = await fetch(mediaURL);
		if (!response.ok) throw new Error(`读取素材失败：${response.status}`);
		const blob = await response.blob();
		const extension = blob.type.split("/")[1]?.split(";")[0] || "bin";
		return new File([blob], `${nodeLabel(node)}.${extension}`, { type: blob.type });
	};
	const outputAction = async (action: "download" | "save" | "clipboard") => {
		setBusy(true);
		try {
			if (action === "clipboard") {
				await navigator.clipboard.writeText(isText ? prompt : (mediaURL ?? ""));
				toast.success("已复制到剪贴板");
			} else if (action === "save" && resolvedAssetId) toast.info("此素材已在项目素材库中");
			else {
				const file = await fileFromOutput();
				if (action === "save") {
					const asset = await uploadMediaAsset(file, projectId);
					update(node.id, {
						config: { ...config, params: { ...config.params, assetId: asset.id } },
					});
					toast.success("已添加到素材库");
				} else {
					const url = URL.createObjectURL(file);
					const link = document.createElement("a");
					link.href = url;
					link.download = file.name;
					link.click();
					setTimeout(() => URL.revokeObjectURL(url), 1000);
				}
			}
		} catch (error) {
			toast.error("操作失败", { description: String(error) });
		} finally {
			setBusy(false);
		}
	};
	/**
	 * Capture a frame from this node's video into a NEW image node.
	 *
	 * Ported from Toonflow `videoPlayer.vue#captureFrame`: first/last frames are
	 * decoded in a detached <video> so the visible player keeps its position,
	 * and the last frame is sought just before the end because seeking to
	 * exactly `duration` resolves past the final frame.
	 */
	const captureFrame = async (command: "current" | "first" | "last" | number) => {
		const video = videoRef.current;
		const src = mediaURL;
		if (!src) return;
		setBusy(true);
		let detached: HTMLVideoElement | undefined;
		try {
			let source = video;
			let seconds: number;
			if (command === "current") {
				if (!video?.videoWidth) throw new Error("视频尚未就绪");
				seconds = video.currentTime;
			} else if (typeof command === "number") {
				detached = document.createElement("video");
				detached.muted = true;
				detached.preload = "auto";
				detached.crossOrigin = "anonymous";
				await seekVideo(detached, src, Math.max(0, command));
				source = detached;
				seconds = command;
			} else {
				detached = document.createElement("video");
				detached.muted = true;
				detached.preload = "auto";
				detached.crossOrigin = "anonymous";
				// Duration is only known after metadata loads.
				await seekVideo(detached, src, command === "first" ? 0 : Number.MAX_SAFE_INTEGER);
				seconds = detached.currentTime;
				source = detached;
			}
			if (!source?.videoWidth) throw new Error("视频帧尚未就绪");
			const canvas = document.createElement("canvas");
			canvas.width = source.videoWidth;
			canvas.height = source.videoHeight;
			const context = canvas.getContext("2d");
			if (!context) throw new Error("无法创建画布");
			context.drawImage(source, 0, 0);
			const blob = await new Promise<Blob>((resolve, reject) =>
				canvas.toBlob(
					(result) => (result ? resolve(result) : reject(new Error("截帧失败"))),
					"image/png",
				),
			);
			const label =
				command === "current"
					? "当前帧"
					: command === "first"
						? "首帧"
						: command === "last"
							? "尾帧"
							: `第${seconds.toFixed(2)}秒`;
			const asset = await uploadMediaAsset(
				new File([blob], `${nodeLabel(node)} · ${label}.png`, { type: "image/png" }),
				projectId,
			);
			insertAssets([asset], workflowSpinoffPosition(node, graph.nodes));
			toast.success(`已截取${label}为图片节点`);
		} catch (error) {
			toast.error("截帧失败", { description: String(error) });
		} finally {
			if (detached) {
				detached.removeAttribute("src");
				detached.load();
			}
			setBusy(false);
		}
	};
	const renderMedia = (large = false) =>
		output?.dataType === "IMAGE" ? (
			<img
				key={revision}
				className={cn(
					"block max-w-full rounded object-contain",
					large ? "max-h-[75vh]" : "h-full w-full",
				)}
				src={shownImageURL ?? mediaURL}
				alt={nodeLabel(node)}
				draggable={false}
				onLoad={
					large
						? undefined
						: (event) =>
								recordMediaSize({
									width: event.currentTarget.naturalWidth,
									height: event.currentTarget.naturalHeight,
								})
				}
			/>
		) : output?.dataType === "VIDEO" ? (
			<CanvasVideoPlayer
				key={revision}
				src={mediaURL ?? ""}
				videoRef={large ? undefined : videoRef}
				compact={!large}
				onMediaSize={large ? undefined : recordMediaSize}
			/>
		) : (
			<CanvasAudioPlayer key={revision} src={mediaURL ?? ""} />
		);
	return (
		<div
			ref={rootRef}
			className={cn(
				"relative text-left transition-[width] duration-200 ease-out motion-reduce:transition-none",
				selected && "z-10",
			)}
			style={{ width: canvasWidth }}
		>
			<NodeToolbar
				isVisible={showToolbar}
				position={Position.Top}
				offset={14}
				align={toolbarAlign}
				// 官方是一条不裁切的长条：左半节点动作、右侧标记/下载/全屏/复制。
				// 之前加了 max-w + overflow-x-auto，窄节点上右侧那半被滚出可视区，看起来就像没有。
				className="nodrag nopan nowheel flex w-max max-w-none items-center gap-0.5 rounded-lg border border-border bg-card p-1 shadow-md"
				onPointerDown={(event) => event.stopPropagation()}
				onPointerEnter={openHover}
				onPointerLeave={scheduleHoverClose}
			>
				{mark.active ? (
					<ImageMarkToolbar mark={mark} />
				) : (
					<>
						<Button
							size="sm"
							variant="ghost"
							disabled={busy || (!mediaURL && !isText)}
							onClick={() => (saveToLibrary ? saveToLibrary(node.id) : void outputAction("save"))}
						>
							<FolderPlus className="size-4" />
							保存到素材库
						</Button>
						{/* 顺序完全照能力表声明（等于官方 topActions 顺序）：官方每个动作都是「图标 + 文字」。 */}
						{sourceTools.map((tool) => {
							const ToolIcon = toolIconComponents[tool.icon];
							// 需要选参数的工具（超分 2×/4×）出一级下拉，选项里直接带目标尺寸。
							if (tool.choices?.length) {
								return (
									<DropdownMenu key={tool.id}>
										<DropdownMenuTrigger asChild>
											<Button
												size="sm"
												variant="ghost"
												title={tool.label}
												disabled={busy || !tool.enabled}
											>
												<ToolIcon className="size-4" />
												{tool.label}
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent align="start">
											{tool.choices.map((choice) => (
												<DropdownMenuItem key={choice.id} onSelect={() => runTool(tool.id, choice)}>
													<span>{choice.label}</span>
													{choice.factor && currentMediaSize ? (
														<span className="ml-2 text-xs text-muted-foreground">
															{currentMediaSize.width * choice.factor}×
															{currentMediaSize.height * choice.factor}
														</span>
													) : null}
												</DropdownMenuItem>
											))}
										</DropdownMenuContent>
									</DropdownMenu>
								);
							}
							return (
								<Button
									key={tool.id}
									size="sm"
									variant="ghost"
									title={tool.label}
									disabled={busy || !tool.enabled}
									onClick={() => runTool(tool.id)}
								>
									<ToolIcon className="size-4" />
									{tool.label}
								</Button>
							);
						})}
						{capabilities.common.replace && (
							<Button size="sm" variant="ghost" onClick={() => pickMedia(node.id)}>
								<Replace className="size-4" />
								替换{capability.noun}
							</Button>
						)}
						{/* 分隔线之后是官方 topRightActions + 通用图标。 */}
						<span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />
						{rightTools.map((tool) => {
							const ToolIcon = toolIconComponents[tool.icon];
							return (
								<Button
									key={tool.id}
									size="icon"
									variant="ghost"
									title={tool.label}
									aria-label={tool.label}
									disabled={busy || !tool.enabled}
									onClick={() => runTool(tool.id)}
								>
									<ToolIcon className="size-4" />
								</Button>
							);
						})}
						{editTools.length > 0 && (
							<DropdownMenu
								open={menuOpen}
								onOpenChange={(open) => {
									setMenuOpen(open);
									if (open) {
										cancelHoverClose();
										setHovered(true);
									}
								}}
							>
								<DropdownMenuTrigger asChild>
									<Button
										size="icon"
										variant="ghost"
										className="nodrag nopan"
										title="截取视频帧"
										aria-label="截取视频帧"
										disabled={busy || !editTools.some((tool) => tool.enabled)}
									>
										<EditToolIcon className="size-4" />
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="center">
									{editTools.map((tool) => (
										<DropdownMenuItem
											key={tool.id}
											disabled={!tool.enabled}
											onSelect={() => runTool(tool.id)}
										>
											{tool.label}
										</DropdownMenuItem>
									))}
								</DropdownMenuContent>
							</DropdownMenu>
						)}
						<Button
							size="icon"
							variant="ghost"
							title="下载"
							aria-label="下载"
							disabled={busy || (!mediaURL && !isText)}
							onClick={() => void outputAction("download")}
						>
							<Download className="size-4" />
						</Button>
						<Button
							size="icon"
							variant="ghost"
							title="全屏"
							aria-label="全屏"
							disabled={!mediaURL && !isText}
							onClick={() => setPreview(true)}
						>
							<Maximize className="size-4" />
						</Button>
						<Button
							size="icon"
							variant="ghost"
							title="复制节点"
							aria-label="复制节点"
							onClick={() => copy(node.id)}
						>
							<Copy className="size-4" />
						</Button>
					</>
				)}
			</NodeToolbar>
			<div className="group flex h-7 items-center gap-1.5 px-1 text-sm text-foreground">
				<Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				{renaming ? (
					<Input
						autoFocus
						aria-label="节点名称"
						className="nodrag nopan h-6"
						defaultValue={node.data.label}
						onBlur={(event) => {
							if (event.target.value.trim()) update(node.id, { label: event.target.value.trim() });
							setRenaming(false);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === "Enter") event.currentTarget.blur();
							if (event.key === "Escape") setRenaming(false);
						}}
					/>
				) : (
					<span
						className="min-w-0 flex-1 truncate"
						role="button"
						tabIndex={0}
						title="双击编辑名称"
						onDoubleClick={(event) => {
							event.stopPropagation();
							setRenaming(true);
						}}
						onKeyDown={(event) => {
							if (event.key === "Enter") setRenaming(true);
						}}
					>
						{nodeLabel(node)}
					</span>
				)}
				{currentMediaSize && !selected && !hovered && !renaming && (
					<span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
						{currentMediaSize.width} × {currentMediaSize.height}
					</span>
				)}
				{(selected || hovered) && (
					<div className="nodrag nopan flex shrink-0">
						<button
							aria-label="刷新预览"
							title="刷新预览"
							className="p-1"
							onClick={() => setRevision(revision + 1)}
						>
							<RefreshCw className="size-3.5" />
						</button>
						<button
							aria-label="移除节点"
							title="移除节点"
							className="p-1"
							onClick={() => remove(node.id)}
						>
							<X className="size-3.5" />
						</button>
					</div>
				)}
			</div>
			<div
				className={cn(
					"relative rounded-xl border bg-card transition-[border-color,box-shadow] duration-150",
					visualMedia && mediaURL ? "p-1" : "min-h-32 p-2",
					// 选中用实心主色描边；悬浮时给一圈更淡的描边，让人一眼看出「鼠标在这个节点上」，
					// 不必先点一下才知道选中了谁。
					selected
						? "border-primary ring-1 ring-primary/20"
						: hovered
							? "border-primary/50 ring-1 ring-primary/10 shadow-md"
							: "border-border",
				)}
			>
				{isText ? (
					<div className="flex min-h-28 flex-col">
						<div className="nopan nowheel max-h-56 overflow-auto whitespace-pre-wrap break-words p-2 text-sm">
							{prompt}
						</div>
						<Button
							size="sm"
							variant="ghost"
							className="nodrag nopan mt-auto self-center"
							onClick={() => setPreview(true)}
						>
							<Pencil className="size-3" />
							编辑
						</Button>
					</div>
				) : mediaURL ? (
					<div
						className="relative flex items-center justify-center overflow-hidden rounded-lg bg-muted/40 transition-[height] duration-200 ease-out motion-reduce:transition-none"
						style={visualMedia ? { height: mediaLayout?.height ?? 160 } : undefined}
					>
						{renderMedia()}
						{/* 标记画布盖在图片上，和官方一样就地涂画。 */}
						<ImageMarkCanvas mark={mark} />
					</div>
				) : (
					<div
						className={
							opensDirector
								? "director-node-empty nodrag nopan flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-muted/40"
								: "flex min-h-36 flex-col items-center justify-center gap-2 text-muted-foreground"
						}
						// 有导演台的节点：点内容直接全屏打开，工具栏按钮保留给习惯找按钮的人。
						role={opensDirector ? "button" : undefined}
						tabIndex={opensDirector ? 0 : undefined}
						onClick={opensDirector ? () => setDirectorOpen(true) : undefined}
						onKeyDown={
							opensDirector
								? (event) => {
										if (event.key === "Enter" || event.key === " ") {
											event.preventDefault();
											setDirectorOpen(true);
										}
									}
								: undefined
						}
					>
						<Icon className="size-12 stroke-1" aria-hidden="true" />
						{opensDirector ? (
							<div className="max-w-[260px] text-center">
								<strong className="block text-sm font-medium text-foreground">3D 导演台</strong>
								<span className="mt-1 block text-xs leading-5 text-muted-foreground">
									搭建角色、机位和镜头动画；截图或视频会回到画布成为新节点。
								</span>
							</div>
						) : null}
						{canDropMedia && (
							<Button
								size="sm"
								variant="ghost"
								className="nodrag nopan"
								onClick={() => pickMedia(node.id)}
							>
								上传或选择素材
							</Button>
						)}
						{capabilities.tools.some((tool) => tool.id === "openDirector" && tool.enabled) && (
							<Button
								className="nodrag nopan"
								size="sm"
								variant="outline"
								onClick={() => setDirectorOpen(true)}
							>
								打开导演台
							</Button>
						)}
					</div>
				)}
				{node.data.status === "generating" && (
					<p role="status" className="flex items-center gap-2 text-sm text-primary">
						{upscaleRunText(node)}
						{cancelUpscale && upscaleStatus?.(node.id) ? (
							<button
								type="button"
								className="nodrag nopan text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
								onClick={() => cancelUpscale(node.id)}
							>
								取消
							</button>
						) : null}
					</p>
				)}
				{node.data.error && (
					<p role="alert" className="text-sm text-error-foreground">
						{node.data.error}
					</p>
				)}
				{!!node.data.candidates?.length && (
					<div
						className="nodrag nopan nowheel mt-2 flex gap-1 overflow-x-auto"
						aria-label="候选结果"
					>
						{node.data.candidates.map((candidate, index) => {
							const active = (node.data.selectedCandidate ?? 0) === index;
							const run = workflowCandidateRun(node, candidate);
							return (
								<button
									key={`${candidate.url}-${index}`}
									aria-label={`选择候选 ${index + 1}`}
									aria-pressed={active}
									title={run?.prompt || undefined}
									className={cn(
										"shrink-0 rounded border p-0.5 text-[10px]",
										active ? "border-primary bg-primary/10" : "border-border",
									)}
									onClick={() => selectCandidate(index)}
								>
									{candidate.dataType === "IMAGE" ? (
										<img
											src={apiResourceURL(candidate.url)}
											className="size-8 rounded object-cover"
											alt={`候选 ${index + 1}`}
										/>
									) : (
										`候选 ${index + 1}`
									)}
								</button>
							);
						})}
					</div>
				)}
				{[...targets, ...sources].map((handle) => {
					const siblings = handle.type === "source" ? sources : targets;
					const connected = connections.some((edge) =>
						handle.type === "source"
							? edge.sourceHandle === handle.id
							: edge.targetHandle === handle.id,
					);
					return (
						<Handle
							key={`${handle.type}-${handle.id}`}
							id={handle.id}
							type={handle.type}
							position={handle.type === "source" ? Position.Right : Position.Left}
							title={`${handle.label ?? handle.id} · ${Array.isArray(handle.dataType) ? handle.dataType.join(" / ") : handle.dataType}`}
							style={{ top: `${((siblings.indexOf(handle) + 1) / (siblings.length + 1)) * 100}%` }}
							className={cn(
								"!size-4 !border-2 !bg-card",
								connected
									? "!border-solid !border-primary after:absolute after:inset-1 after:rounded-full after:bg-primary"
									: "!border-dashed !border-muted-foreground",
							)}
						/>
					);
				})}
			</div>
			{opensDirector ? (
				<form
					className="director-node-assistant-panel nodrag nopan absolute left-1/2 top-full z-20 mt-3 w-[660px] max-w-[80vw] -translate-x-1/2"
					onSubmit={submitDirectorAssistant}
					onClick={(event) => event.stopPropagation()}
					onPointerDown={(event) => event.stopPropagation()}
				>
					<GenerationComposerPanel
						cardClassName="shadow-md"
						canSubmit={Boolean(directorAssistantDraft.trim() || hasStoryboardContext)}
						isSubmitting={false}
						promptExtras={
							storyboardSection ? (
								<DirectorStoryboardChip storyboard={storyboardSection} className="mx-2 mt-1" />
							) : undefined
						}
						promptInput={
							<PromptEditor
								value={directorAssistantDraft}
								onChange={setDirectorAssistantDraft}
								placeholder={
									hasStoryboardContext
										? "按当前分镜搭建，或补充你的场景要求"
										: "描述想要搭建的场景，支持通过参考图创建"
								}
								className={generationComposerPromptInputClassName}
							/>
						}
						leftControls={
							<div className="flex h-[var(--generation-control-height)] items-center gap-1.5 rounded-[var(--generation-control-radius)] bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground">
								<Sparkles className="size-3.5 text-primary" aria-hidden="true" />
								<span>AI 场景助手</span>
							</div>
						}
						rightControls={
							<Button
								type="button"
								variant="ghost"
								size="sm"
								aria-label="打开导演台添加参考图"
								title="打开导演台添加参考图"
								onClick={() => setDirectorOpen(true)}
								className="h-[var(--generation-control-height)] gap-1 rounded-[var(--generation-control-radius)] px-2 text-2xs text-muted-foreground"
							>
								<Plus className="size-3.5" aria-hidden="true" />
								<span>参考图</span>
							</Button>
						}
						submitLabel="AI搭建"
						submitTone="image"
					/>
				</form>
			) : null}
			{selected && !multiSelected && !selecting && capability.expandedPanel && settingsKind && (
				<WorkflowNodePromptPanel
					node={node}
					kind={settingsKind}
					config={config}
					prompt={prompt}
					references={references}
					generationLocked={generationLocked}
					imageCount={videoImageCount}
					onConfigChange={(next) => update(node.id, { config: next })}
					onPromptChange={setPrompt}
					onDisconnect={disconnect}
					onGenerate={() => generate(node.id)}
					onExpandPrompt={() => setPromptExpanded(true)}
					projectId={projectId}
				/>
			)}
			{directorOpen && (
				<Suspense fallback={<CanvasLoadingVeil />}>
					<WorkflowDirectorStage
						node={node}
						projectId={projectId}
						storyboard={storyboardSection}
						assistantPrompt={directorAssistantPrompt}
						panoramas={directorPanoramas}
						onRemovePanorama={(edgeId) => disconnect(edgeId)}
						onConfigChange={(config, saveImmediately) =>
							update(node.id, { config }, saveImmediately)
						}
						onClose={() => {
							setDirectorOpen(false);
							setDirectorAssistantPrompt(undefined);
						}}
						onAssets={(assets) => {
							// 出边：截图/视频落成画布节点，并从导演台对应端口自动连线。
							insertAssets(assets, workflowSpinoffPosition(node, graph.nodes), {
								outputOf: node.id,
								connectFrom: { nodeId: node.id },
								// 导演台是全屏浮层盖着画布的，落位后必须把视图带过去，
								// 否则关掉导演台看到的还是原来那块，像是没生成。
								focus: true,
							});
							// 双向：截图同时记成本节点候选，视频记成本节点输出，
							// 下游引用导演台时不必先去找那些派生节点。
							const patch = directorOutputPatch(node.data, assets);
							if (patch) update(node.id, patch);
						}}
					/>
				</Suspense>
			)}
			{preview && (
				<GenerationModalShell
					open
					onOpenChange={setPreview}
					title={isText ? "编辑文本" : nodeLabel(node)}
					titleId={`preview-${node.id}`}
					contentClassName="h-[85vh]"
					headerActions={
						<Button variant="ghost" size="sm" onClick={() => void outputAction("clipboard")}>
							复制到剪贴板
						</Button>
					}
				>
					<div
						className="nodrag nopan nowheel h-full overflow-auto p-4"
						onKeyDown={(event) => event.stopPropagation()}
					>
						{isText && node.data.status === "generating" ? (
							<div className="whitespace-pre-wrap">{prompt}</div>
						) : isText ? (
							<TextEditor documentId={`workflow-${node.id}`} value={prompt} onChange={setPrompt} />
						) : output?.dataType === "VIDEO" && mediaURL ? (
							<WorkflowVideoFramePicker
								src={mediaURL}
								label={nodeLabel(node)}
								busy={busy}
								onExportFrame={(seconds) => void captureFrame(seconds)}
							/>
						) : (
							renderMedia(true)
						)}
					</div>
				</GenerationModalShell>
			)}
			{promptExpanded && (
				<GenerationModalShell
					open
					onOpenChange={setPromptExpanded}
					title="编辑提示词"
					titleId={`prompt-${node.id}`}
				>
					<div
						className="nodrag nopan nowheel h-full overflow-auto p-6"
						onKeyDown={(event) => event.stopPropagation()}
					>
						<PromptEditor
							value={prompt}
							onChange={setPrompt}
							placeholder="描述想要生成的内容…"
							className="min-h-80 text-sm"
						/>
					</div>
				</GenerationModalShell>
			)}
			{historyOpen && (
				<WorkflowNodeHistory
					label={nodeLabel(node)}
					kind={outputKind === "video" ? "video" : outputKind === "audio" ? "audio" : "image"}
					candidates={node.data.candidates ?? []}
					runs={node.data.generationRuns ?? []}
					currentIndex={node.data.selectedCandidate ?? 0}
					onClose={() => setHistoryOpen(false)}
					onSelect={selectCandidate}
				/>
			)}
			{avAction && mediaURL && (
				<WorkflowAVTools
					action={avAction}
					src={mediaURL}
					assetId={resolvedAssetId}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setAVAction(null)}
					onAssets={(assets) => insertAssets(assets, node.position, { outputOf: node.id })}
				/>
			)}
			{audioEditing && mediaURL && (
				<WorkflowAudioEditor
					src={mediaURL}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setAudioEditing(false)}
					onAsset={(asset) => insertAssets([asset], workflowSpinoffPosition(node, graph.nodes))}
				/>
			)}
			{panoramaOpen && mediaURL && (
				<Suspense fallback={<CanvasLoadingVeil />}>
					<WorkflowPanorama
						src={mediaURL}
						label={nodeLabel(node)}
						projectId={projectId}
						onClose={() => setPanoramaOpen(false)}
						onAssets={(assets) => insertAssets(assets, workflowSpinoffPosition(node, graph.nodes))}
					/>
				</Suspense>
			)}
			{imageTool && mediaURL && typeof output?.value === "string" && addImageTool && (
				<WorkflowImageTools
					mode={imageTool}
					src={mediaURL}
					original={output.value}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setImageTool(null)}
					onCreate={(config, label) => addImageTool(node.id, config, label)}
				/>
			)}
			{mediaTool && mediaURL && (
				<WorkflowMediaTools
					mode={mediaTool}
					src={mediaURL}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setMediaTool(null)}
					onAssets={(assets) => insertAssets(assets, workflowSpinoffPosition(node, graph.nodes))}
				/>
			)}
		</div>
	);
}

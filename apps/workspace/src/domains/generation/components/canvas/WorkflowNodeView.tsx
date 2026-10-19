import { createContext, lazy, Suspense, useContext, useRef, useState } from "react";
import { MarkdownHybridEditor as TextEditor } from "@/domains/documents/components/MarkdownHybridEditor";
import {
	Handle,
	Position,
	NodeToolbar,
	useNodeConnections,
	type Node,
	type NodeProps,
} from "@xyflow/react";
import {
	AlignLeft,
	AudioLines,
	Image as ImageIcon,
	LayoutGrid,
	Video,
	Copy,
	Download,
	Maximize,
	X,
	Pencil,
	FolderPlus,
	RefreshCw,
} from "lucide-react";
import { WorkflowNodeSettings } from "./WorkflowNodeSettings";
import { WorkflowVideoSettings } from "./WorkflowVideoSettings";
import { WorkflowVideoFramePicker } from "./WorkflowVideoFramePicker";
import { resolveWorkflowOutput } from "../../lib/workflow-node-output";
import { workflowVideoImages } from "../../lib/workflow-video-frames";
import {
	nodeOutputKindOfDataType,
	resolveNodeCapabilities,
} from "../../lib/workflow-node-capabilities";
import useSWR from "swr";
import { generationModelsKey, getGenerationModels } from "../../api/generation";
import { WorkflowAudioEditor } from "./WorkflowAudioEditor";
import { WorkflowAVTools, type AVAction } from "./WorkflowAVTools";
import { WorkflowMediaTools, type MediaTool } from "./WorkflowMediaTools";
import { WorkflowImageTools } from "./WorkflowImageTools";
import { workflowImageToolLabels, type WorkflowImageTool } from "../../lib/workflow-image-tools";
import type { WorkflowNode, WorkflowGraph } from "../../lib/workflow-schema-v4";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";
import { useToast } from "@/hooks/useToast";

const WorkflowDirector3D = lazy(() =>
	import("./WorkflowDirector3D").then((module) => ({ default: module.WorkflowDirector3D })),
);
const WorkflowPanorama = lazy(() =>
	import("./WorkflowPanorama").then((module) => ({ default: module.WorkflowPanorama })),
);

export type CanvasNode = Node<{ node: WorkflowNode }>;
export const NodeConfigContext = createContext<{
	update: (id: string, data: Partial<WorkflowNode["data"]>) => void;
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
	addImageTool?: (
		sourceId: string,
		config: NonNullable<WorkflowNode["data"]["config"]>,
		label: string,
	) => void;
	insertAssets: (assets: MediaAsset[], position: { x: number; y: number }, nodeId?: string) => void;
	/** Opens Toonflow's 「保存到素材库」 dialog for this node's outputs. */
	saveToLibrary?: (id: string) => void;
} | null>(null);
export const nodeLabels: Record<string, string> = {
	textNode: "文本",
	imageNode: "图片",
	videoNode: "视频",
	audioNode: "音频",
	imageGeneration: "图片生成",
	videoGeneration: "视频生成",
	audioGeneration: "音频生成",
	director3D: "3D 导演台",
};
const nodeIcons: Record<string, typeof ImageIcon> = {
	textNode: AlignLeft,
	imageNode: ImageIcon,
	videoNode: Video,
	audioNode: AudioLines,
	imageGeneration: ImageIcon,
	videoGeneration: Video,
	audioGeneration: AudioLines,
};
export const nodeLabel = (node: WorkflowNode) => node.data.label || nodeLabels[node.type] || "节点";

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
	const Icon = nodeIcons[node.type] ?? LayoutGrid;
	const {
		update,
		generate,
		generationLocked,
		pickMedia,
		remove,
		duplicate,
		copy,
		graph,
		disconnect,
		projectId,
		documentId,
		workflowId,
		addImageTool,
		insertAssets,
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
	const [imageTool, setImageTool] = useState<WorkflowImageTool | null>(null);
	const [panoramaOpen, setPanoramaOpen] = useState(false);
	const [avAction, setAVAction] = useState<AVAction | null>(null);
	const [busy, setBusy] = useState(false);
	const [revision, setRevision] = useState(0);
	const videoRef = useRef<HTMLVideoElement>(null);
	const config = node.data.config ?? {};
	const catalog = useSWR(
		node.type === "videoGeneration" ? generationModelsKey : null,
		getGenerationModels,
	);
	const videoRoute = catalog.data?.routes?.find(
		(route) =>
			route.kind === "video" &&
			(route.id === config.modelId || route.legacyModelId === config.modelId),
	);
	const videoImageCount =
		node.type === "videoGeneration" ? workflowVideoImages(graph, node).length : 0;
	const isText = node.type === "textNode";
	const isMedia = ["imageNode", "videoNode", "audioNode"].includes(node.type);
	const isGenerator = node.type.endsWith("Generation");
	const { output, assetId: resolvedAssetId } = resolveWorkflowOutput(graph, node.id);
	const mediaURL =
		output && output.dataType !== "TEXT" && typeof output.value === "string"
			? apiResourceURL(output.value)
			: undefined;
	const prompt =
		isText && output && ["TEXT", "STRING"].includes(output.dataType)
			? String(output.value)
			: (config.prompt ?? "");
	const targets = node.data.handles.filter((handle) => handle.type === "target");
	const sources = node.data.handles.filter((handle) => handle.type === "source");
	// One registry drives every node type's toolbar, so a new special node only
	// needs a capability row instead of another render branch.
	const outputKind = nodeOutputKindOfDataType(output?.dataType);
	const capabilities = resolveNodeCapabilities({ type: node.type, outputKind });
	const tools = capabilities.tools;
	/** Tool id -> the panel/action it opens. */
	const runTool = (tool: string) => {
		switch (tool) {
			case "editText":
				setPreview(true);
				return;
			case "panorama":
				setPanoramaOpen(true);
				return;
			case "mark":
				setMediaTool("mark");
				return;
			case "grid":
				setMediaTool("grid");
				return;
			case "crop":
				setMediaTool("crop");
				return;
			case "trim":
				setAVAction("trim");
				return;
			case "extractAudio":
				setAVAction("extractAudio");
				return;
			case "separate":
				setAVAction("separate");
				return;
			case "speed":
				setAVAction("speed");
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
			default:
				return;
		}
	};
	/** Labels for capability-driven tools; image tools expand separately. */
	const toolLabels: Record<string, string> = {
		editText: "编辑文本",
		panorama: "全景取景",
		mark: "标记",
		grid: "宫格切分",
		crop: "裁剪",
		trim: "截取片段",
		extractAudio: "提取音轨",
		separate: "分离音视频",
		captureFirst: "截取首帧",
		captureLast: "截取尾帧",
		captureCurrent: "截取当前帧",
		speed: "保持音高变速",
		audioEditor: "剪辑音频",
	};
	const references = graph.edges
		.filter((edge) => edge.target === node.id)
		.map((edge) => ({ edge, source: graph.nodes.find((item) => item.id === edge.source) }));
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
			insertAssets([asset], { x: node.position.x + 300, y: node.position.y });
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
				className={cn("w-full rounded object-contain", large ? "max-h-[75vh]" : "max-h-60")}
				src={mediaURL}
				alt={nodeLabel(node)}
				draggable={false}
			/>
		) : output?.dataType === "VIDEO" ? (
			<video
				key={revision}
				ref={large ? undefined : videoRef}
				className="nodrag nopan nowheel max-h-[70vh] w-full rounded"
				src={mediaURL}
				crossOrigin="anonymous"
				controls
				playsInline
				preload="metadata"
			/>
		) : (
			<audio
				key={revision}
				className="nodrag nopan nowheel w-full"
				src={mediaURL}
				controls
				preload="metadata"
			/>
		);
	return (
		<div
			className={cn(
				"relative text-left",
				isGenerator ? "w-[360px]" : "w-[220px]",
				selected && "z-10",
			)}
		>
			<NodeToolbar
				isVisible={selected}
				position={Position.Top}
				offset={14}
				className="nodrag nopan nowheel flex max-w-[90vw] items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-card p-1 shadow-md"
				onPointerDown={(event) => event.stopPropagation()}
			>
				<Button
					size="sm"
					variant="ghost"
					disabled={busy || (!mediaURL && !isText)}
					onClick={() => (saveToLibrary ? saveToLibrary(node.id) : void outputAction("save"))}
				>
					<FolderPlus className="size-4" />
					保存到素材库
				</Button>
				{/* Kind-specific tools come from the capability registry. */}
				{tools
					.filter((tool) => tool !== "imageTools")
					.map((tool) => (
						<Button
							key={tool}
							size="sm"
							variant="ghost"
							disabled={busy && tool !== "editText"}
							onClick={() => runTool(tool)}
						>
							{toolLabels[tool] ?? tool}
						</Button>
					))}
				{/* Image tools are one entry per tool, still gated by the registry. */}
				{tools.includes("imageTools") && addImageTool && (
					<>
						{(Object.keys(workflowImageToolLabels) as WorkflowImageTool[]).map((mode) => (
							<Button key={mode} size="sm" variant="ghost" onClick={() => setImageTool(mode)}>
								{workflowImageToolLabels[mode]}
							</Button>
						))}
					</>
				)}
				{capabilities.common.replace && (
					<Button size="sm" variant="ghost" onClick={() => pickMedia(node.id)}>
						替换{nodeLabels[node.type]}
					</Button>
				)}
				<Button
					size="icon"
					variant="ghost"
					title="复制节点"
					aria-label="复制节点"
					onClick={() => copy(node.id)}
				>
					<Copy className="size-4" />
				</Button>
				<Button size="sm" variant="ghost" onClick={() => duplicate(node.id)}>
					创建副本
				</Button>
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
					title="全屏预览"
					aria-label="全屏预览"
					disabled={!mediaURL && !isText}
					onClick={() => setPreview(true)}
				>
					<Maximize className="size-4" />
				</Button>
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
				{selected && (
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
					"relative min-h-32 rounded-lg border bg-card p-2 shadow-sm",
					selected ? "border-primary ring-1 ring-primary/20" : "border-border",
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
					renderMedia()
				) : (
					<div className="flex min-h-36 flex-col items-center justify-center gap-2 text-muted-foreground">
						<Icon className="size-12 stroke-1" aria-hidden="true" />
						{isMedia && (
							<Button
								size="sm"
								variant="ghost"
								className="nodrag nopan"
								onClick={() => pickMedia(node.id)}
							>
								上传或选择素材
							</Button>
						)}
						{node.type === "director3D" && (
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
					<p role="status" className="text-sm text-primary">
						生成中…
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
						{node.data.candidates.map((candidate, index) => (
							<button
								key={`${candidate.url}-${index}`}
								aria-label={`选择候选 ${index + 1}`}
								aria-pressed={(node.data.selectedCandidate ?? 0) === index}
								className={cn(
									"shrink-0 rounded border p-1 text-xs",
									(node.data.selectedCandidate ?? 0) === index
										? "border-primary bg-primary/10"
										: "border-border",
								)}
								onClick={() =>
									update(node.id, {
										selectedCandidate: index,
										outputs: {
											...node.data.outputs,
											[sources[0]?.id ?? "output"]: {
												dataType: candidate.dataType,
												value: candidate.url,
											},
										},
										config: { ...config, params: { ...config.params, assetId: candidate.assetId } },
									})
								}
							>
								{candidate.dataType === "IMAGE" ? (
									<img
										src={apiResourceURL(candidate.url)}
										className="size-12 rounded object-cover"
										alt={`候选 ${index + 1}`}
									/>
								) : (
									`候选 ${index + 1}`
								)}
							</button>
						))}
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
			{selected && (isGenerator || isText) && (
				<div
					className="nodrag nopan nowheel absolute left-1/2 top-full z-20 mt-3 w-[660px] max-w-[80vw] -translate-x-1/2 space-y-3 rounded-xl border border-border bg-card p-4 shadow-md"
					onPointerDown={(event) => event.stopPropagation()}
				>
					{!!references.length && (
						<div className="flex flex-wrap gap-2">
							{references.map(({ edge, source }, index) => {
								const value = resolveWorkflowOutput(graph, edge.source, edge.sourceHandle).output;
								return (
									<div
										key={edge.id}
										className="relative flex h-14 max-w-36 items-center gap-1 rounded-lg border border-border bg-muted p-2 text-xs"
										title={source?.data.label}
									>
										<span>{index + 1}</span>
										{value?.dataType === "IMAGE" && typeof value.value === "string" ? (
											<img
												src={apiResourceURL(value.value)}
												alt={source?.data.label}
												className="size-10 rounded object-cover"
											/>
										) : (
											<span className="truncate">{source?.data.label ?? "引用节点"}</span>
										)}
										<button
											className="absolute -right-1 -top-1 rounded-full border border-border bg-card"
											aria-label={`删除引用 ${index + 1}`}
											onClick={() => disconnect(edge.id)}
										>
											<X className="size-3" />
										</button>
									</div>
								);
							})}
						</div>
					)}
					<div className="relative">
						<Textarea
							aria-label="生成提示词"
							className="min-h-24 resize-y border-0 pr-8 shadow-none"
							value={config.prompt ?? ""}
							placeholder="描述想要生成的内容…"
							onChange={(event) =>
								update(node.id, { config: { ...config, prompt: event.target.value } })
							}
						/>
						<button
							aria-label="展开编辑提示词"
							className="absolute right-0 top-1 p-1 text-muted-foreground"
							onClick={() => setPromptExpanded(true)}
						>
							<Maximize className="size-4" />
						</button>
					</div>
					<WorkflowNodeSettings
						type={node.type}
						config={config}
						onChange={(next) => update(node.id, { config: next })}
					/>
					{node.type === "videoGeneration" && (
						<WorkflowVideoSettings
							config={config}
							route={videoRoute}
							imageCount={videoImageCount}
							disabled={generationLocked || node.data.status === "generating"}
							onChange={(next) => update(node.id, { config: next })}
						/>
					)}
					<div className="flex justify-end">
						<Button
							aria-label={`生成${isText ? "文本" : node.type === "videoGeneration" ? "视频" : node.type === "audioGeneration" ? "音频" : "图片"}`}
							disabled={generationLocked || node.data.status === "generating" || !config.modelId}
							onClick={() => generate(node.id)}
						>
							{node.data.status === "generating"
								? "生成中…"
								: node.data.status === "failed"
									? "重试生成"
									: "生成"}
						</Button>
					</div>
				</div>
			)}
			{directorOpen && (
				<Suspense fallback={<p role="status">加载导演台…</p>}>
					<WorkflowDirector3D
						node={node}
						graph={graph}
						projectId={projectId}
						documentId={documentId ?? ""}
						workflowId={workflowId ?? node.id}
						onChange={(config) => update(node.id, { config })}
						onClose={() => setDirectorOpen(false)}
						onAssets={(assets) =>
							insertAssets(assets, { x: node.position.x + 300, y: node.position.y })
						}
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
					<Textarea
						autoFocus
						className="h-full min-h-80 resize-none border-0 p-6"
						value={config.prompt ?? ""}
						onChange={(event) =>
							update(node.id, { config: { ...config, prompt: event.target.value } })
						}
					/>
				</GenerationModalShell>
			)}
			{avAction && mediaURL && (
				<WorkflowAVTools
					action={avAction}
					src={mediaURL}
					assetId={resolvedAssetId}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setAVAction(null)}
					onAssets={(assets) =>
						insertAssets(assets, { x: node.position.x + 300, y: node.position.y })
					}
				/>
			)}
			{audioEditing && mediaURL && (
				<WorkflowAudioEditor
					src={mediaURL}
					label={nodeLabel(node)}
					projectId={projectId}
					onClose={() => setAudioEditing(false)}
					onAsset={(asset) =>
						insertAssets([asset], { x: node.position.x + 300, y: node.position.y })
					}
				/>
			)}
			{panoramaOpen && mediaURL && (
				<Suspense fallback={<p role="status">加载全景…</p>}>
					<WorkflowPanorama
						src={mediaURL}
						label={nodeLabel(node)}
						projectId={projectId}
						onClose={() => setPanoramaOpen(false)}
						onAssets={(assets) =>
							insertAssets(assets, { x: node.position.x + 300, y: node.position.y })
						}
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
					onAssets={(assets) =>
						insertAssets(assets, { x: node.position.x + 300, y: node.position.y })
					}
				/>
			)}
		</div>
	);
}

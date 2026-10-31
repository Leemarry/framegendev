/**
 * 导演台外壳 —— 把工具栏、视口、面板组装成一块可用的工作台。
 *
 * 这一层只做三件事：维护选中项与视图这类**界面状态**、把数据变更交回调用方、
 * 把视口截图交给调用方去上传。它不碰 three，也不改数据结构。
 *
 * 界面状态刻意留在这里而不是塞进持久化文档：选中谁、看哪个视角、开不开构图线，
 * 都是本次操作的习惯，不该写进用户的项目数据。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleHelp, PanelLeftClose, PanelLeftOpen, Sparkles, X } from "lucide-react";

import {
	assetStorageNotice,
	createAssetStore,
	modelFileKind,
	requestPersistentStorage,
	type AssetBinaryStore,
} from "../model/asset-store";
import type { DirectorProject } from "../model/document";
import type { DirectorScenePlan } from "../model/scene-plan";
import { captureShotName } from "../spec/capture";
import { autoKeyframe } from "../state/timeline-operations";
import {
	aspectValueOf,
	defaultAspectPresetId,
	timelineLimits,
	type CapturePreset,
} from "../spec/scene";
import { DirectorCameraPanel } from "./DirectorCameraPanel";
import { DirectorAxisSwitcher } from "./DirectorAxisSwitcher";
import { DirectorCaptureViewer } from "./DirectorCaptureViewer";
import { DirectorCharacterPanel } from "./DirectorCharacterPanel";
import { DirectorCrowdPanel } from "./DirectorCrowdPanel";
import { DirectorCrowdAddDialog, type CrowdAddValues } from "./DirectorCrowdAddDialog";
import { DirectorModelLibraryDialog } from "./DirectorModelLibraryDialog";
import { DirectorModelPanel } from "./DirectorModelPanel";
import { DirectorPropHuePanel } from "./DirectorPropHuePanel";
import { DirectorScenePanel } from "./DirectorScenePanel";
import { DirectorStageFramingOverlay } from "./DirectorStageFramingOverlay";
import { DirectorStageToolbar } from "./DirectorStageToolbar";
import { videoFileName } from "../stage/video-export";
import { DirectorObjectTree } from "./DirectorObjectTree";
import { panoramaSourceMissing, type DirectorWorkflowPanorama } from "../../lib/director-panorama";
import { DirectorTimeline } from "./DirectorTimeline";
import { DirectorTopBar } from "./DirectorTopBar";
import { DirectorStageViewport, type DirectorStageHandle } from "./DirectorStageViewport";
import { DirectorAssistantPanel } from "./DirectorAssistantPanel";
import { useDirectorSceneAssistant } from "./useDirectorSceneAssistant";
import { DirectorTransformPanel } from "./DirectorTransformPanel";
import {
	addCamera,
	setActiveCamera,
	addCharacter,
	addCrowd,
	addGeometry,
	addModelAsset,
	addModelProp,
	duplicateObject,
	nextAssetId,
	replaceModelAssetFile,
	setObjectTransform,
	setPanorama,
} from "../state/project-operations";
import { defaultBodyTypeId, type BodyTypeId } from "../spec/body-types";
import type { GeometryKind } from "../spec/scene";
import { fullTimelineView, type TimelineView } from "../state/timeline-operations";
import { applyDirectorScenePlan } from "../state/assistant-scene";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import {
	createHistory,
	type DirectorHistory,
	historyShortcut,
	pushHistory,
	redoHistory,
	syncHistory,
	undoHistory,
} from "../state/history";
import type { DirectorStageView } from "./stage-view";
// 导演台局部样式：栏目骨架与面板内控件的尺寸一次定义（对齐上游 CSS 实测值）。
import "./director-stage.css";

/**
 * 右侧属性面板的四种形态。上游没有「全局页签」：面板**跟着选中对象**切换，
 * 每个面板自带标题与自己的页签（角色是属性/姿势，摄像机是截图/列表）。
 */
type PanelTab = "scene" | "character" | "model" | "camera";

/** 面板标题与无障碍名（对齐上游 `right-inspector` 与 `aria-label`）。 */
const panelMeta: Readonly<Record<PanelTab, { title: string; ariaLabel: string }>> = {
	scene: { title: "场景", ariaLabel: "场景右侧属性面板" },
	character: { title: "角色", ariaLabel: "角色右侧属性面板" },
	model: { title: "模型", ariaLabel: "模型右侧属性面板" },
	camera: { title: "摄像机", ariaLabel: "摄像机右侧属性面板" },
};

/** 一张截图：名称与 PNG dataURL。 */
export interface DirectorCaptureShot {
	name: string;
	dataUrl: string;
}

/** 画布素材库里的一个 3D 模型；放进场景时按 URL 取字节，不复制文件。 */
export interface DirectorLibraryModel {
	id: string;
	name: string;
	fileName: string;
	url: string;
}

/** 模型导入状态：`importing` 有进度感，`error` 要留着让用户看见原因。 */
export type ModelImportStatus = "importing" | "done" | "error";

/** 模型库里的导入记录，对应上游 `asset-import-item` / `asset-import-status`。 */
export interface ModelImportEntry {
	key: string;
	fileName: string;
	status: ModelImportStatus;
	message?: string;
}

export interface DirectorStageShellProps {
	/** 画布素材库里的 3D 模型；不给就只显示本机导入的那些。 */
	libraryModels?: readonly DirectorLibraryModel[];
	/** 画布连线过来的全景图（工作流入边）。 */
	panoramas?: readonly DirectorWorkflowPanorama[];
	/** 导演台里断开某条连线。 */
	onRemovePanorama?: (edgeId: string, sourceNodeId: string) => void;
	project: DirectorProject;
	/** 节点所属项目；AI 场景计划走项目级接口。 */
	projectId?: string | null;
	/** 当前视频片段/分镜；AI 会把它作为场景规划上下文。 */
	storyboard?: MarkdownSectionContext | null;
	/** 从工作流节点外的快速助手带进来的首句描述；送入同一个 AI 会话。 */
	assistantPrompt?: string;
	onChange: (project: DirectorProject, saveImmediately?: boolean) => void;
	/** 截图完成后回调；由调用方负责上传并落成节点。 */
	onCapture?: (shots: DirectorCaptureShot[]) => void;
	/** 导出视频成功后交给调用方（上传 + 建视频节点）。 */
	onExportVideo?: (video: { name: string; blob: Blob }) => void;
	/** 退出导演台。导演台是整屏工作台，没有弹窗标题栏，所以退出入口放在顶栏右侧操作区。 */
	onExit?: () => void;
}

export const DirectorStageShell = ({
	libraryModels = [],
	panoramas,
	onRemovePanorama,
	project,
	projectId,
	storyboard,
	assistantPrompt,
	onChange,
	onCapture,
	onExportVideo,
	onExit,
}: DirectorStageShellProps) => {
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const selectedIdRef = useRef<string | null>(selectedId);
	selectedIdRef.current = selectedId;
	const clipboardObjectRef = useRef<string | null>(null);
	const [view, setView] = useState<DirectorStageView>("director");
	/** 导演相机朝向；坐标球跟着转，避免球和画面各转各的。 */
	const [orientation, setOrientation] = useState({ azimuthDeg: 0, polarDeg: 90 });
	const [aspectId, setAspectId] = useState(defaultAspectPresetId);
	const [guides, setGuides] = useState(true);
	/** 新增角色用哪种体型；上游是工具栏下拉，选完再点添加。 */
	const [addBodyType, setAddBodyType] = useState<BodyTypeId>(defaultBodyTypeId);
	const [pendingShots, setPendingShots] = useState<DirectorCaptureShot[]>([]);
	/** 本次会话拍下的截图：机位面板「截图」页列的就是它，不落库（上游同样只在会话里留）。 */
	const [captures, setCaptures] = useState<DirectorCaptureShot[]>([]);
	const [missingAssetIds, setMissingAssetIds] = useState<string[]>([]);
	/** 工具条「添加群众」先弹参数面板，确定行列与间距再落场景。 */
	const [crowdAddOpen, setCrowdAddOpen] = useState(false);
	/** 模型导入记录：序号 + 文件名 + 状态，供模型库列表显示。 */
	const [imports, setImports] = useState<ModelImportEntry[]>([]);
	const importSeq = useRef(0);
	const [timelineView, setTimelineView] = useState<TimelineView>(() =>
		fullTimelineView(project.timeline.durationSeconds),
	);
	const [time, setTime] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [loop, setLoop] = useState(false);
	const [exporting, setExporting] = useState(false);
	const [exportProgress, setExportProgress] = useState(0);
	const [exportError, setExportError] = useState<string | null>(null);
	const [modelError, setModelError] = useState<string | null>(null);
	const [panoramaError, setPanoramaError] = useState<string | null>(null);
	/** 自动帧：改属性时顺手记关键帧（上游时间轴的 `自动帧`）。 */
	const [autoKeyframeOn, setAutoKeyframeOn] = useState(false);
	const autoKeyframeRef = useRef(autoKeyframeOn);
	autoKeyframeRef.current = autoKeyframeOn;

	/** 模型库弹层（上游 toolbar 的 `模型库` 打开的是 dialog，不是右侧页签）。 */
	const [modelLibraryOpen, setModelLibraryOpen] = useState(false);
	/** 收起时只留视口，侧栏与时间轴一起让位（上游顶栏的「收起 / 展开」）。 */
	const [collapsed, setCollapsed] = useState(false);
	/** AI 助手与使用说明属于界面状态，不写入导演台文档。 */
	const [assistantOpen, setAssistantOpen] = useState(false);
	const [assistantSeed, setAssistantSeed] = useState<{
		prompt: string;
		key: number;
	} | null>(null);
	const assistantSeedSeq = useRef(0);
	const assistant = useDirectorSceneAssistant({ projectId, storyboard });
	const [previewProject, setPreviewProject] = useState<DirectorProject | null>(null);
	const [previewView, setPreviewView] = useState<DirectorStageView>("camera");
	const [previewTime, setPreviewTime] = useState(0);
	const [previewPlaying, setPreviewPlaying] = useState(false);
	// The preview is based on a snapshot. Any independent project edit makes it
	// stale, so require a fresh preview before showing the plan again.
	useEffect(() => {
		setPreviewProject(null);
		setPreviewPlaying(false);
	}, [project]);
	useEffect(() => {
		if (!previewProject || !previewPlaying) return;
		let last = performance.now();
		const timer = window.setInterval(() => {
			const now = performance.now();
			const delta = (now - last) / 1000;
			last = now;
			setPreviewTime((current) => (current + delta) % previewProject.timeline.durationSeconds);
		}, 33);
		return () => window.clearInterval(timer);
	}, [previewProject, previewPlaying]);
	const [helpOpen, setHelpOpen] = useState(false);
	/** 时间轴高度：可拖拽调整，默认与限位取上游常量（见 `timelineLimits`）。 */
	const [timelineOpen, setTimelineOpen] = useState(false);
	const [transformMode, setTransformMode] = useState<"translate" | "rotate" | "scale">("translate");
	const [timelineHeight, setTimelineHeight] = useState<number>(timelineLimits.default);
	const viewportAreaRef = useRef<HTMLDivElement>(null);
	// 撤销栈：所有编辑都从 commit 进，撤销只是把上一份快照交回去。
	const [history, setHistory] = useState<DirectorHistory>(() => createHistory(project));
	const historyRef = useRef(history);
	historyRef.current = history;
	const projectRef = useRef(project);
	projectRef.current = project;

	// 时长变了就把视野重置到全长，否则窗口可能停在已经不存在的区间。
	useEffect(() => {
		setTimelineView(fullTimelineView(project.timeline.durationSeconds));
	}, [project.timeline.durationSeconds]);

	// 外部换了项目（切节点、重新加载）时对齐当前值，历史不丢。
	useEffect(() => {
		setHistory((current) => syncHistory(current, project));
	}, [project]);

	// 打开导演台就顺手要一次持久化存储授权：不然磁盘紧张时导入的模型会被整体清理。
	useEffect(() => {
		void requestPersistentStorage();
	}, []);

	/**
	 * 连线在画布上被删掉（或者上游换了别的图）时，已经选中的全景图就失去来源，
	 * 必须跟着清掉：`①断开连接即移除` 不能只在导演台里点断开时才成立。
	 *
	 * 只在调用方真的给了候选列表时才判断：没传代表「这个宿主不接工作流」，
	 * 不能把用户已经选好的全景图当成来源失效清掉。
	 */
	useEffect(() => {
		if (!panoramas) return;
		if (!panoramaSourceMissing(project.panorama, panoramas)) return;
		onChange(setPanorama(project, null));
	}, [panoramas, project, onChange]);

	/** 记一步并通知外层；同引用不入栈。 */
	const commit = (next: DirectorProject, skipAutoKey = false) => {
		// 自动帧：只在开着且有选中对象时补帧，改的必须是能记帧的属性才会写。
		const keyed =
			!skipAutoKey && autoKeyframeRef.current && selectedIdRef.current
				? autoKeyframe(projectRef.current, next, selectedIdRef.current, timeRef.current)
				: next;
		setHistory((current) => pushHistory(current, keyed));
		onChange(keyed, skipAutoKey);
	};

	// 节点外的快速助手只负责把第一句带进来；之后的对话仍在导演台内继续，
	// 同一份会话状态不因节点保存而重建。
	useEffect(() => {
		const prompt = assistantPrompt?.trim();
		if (!prompt) return;
		setAssistantOpen(true);
		setAssistantSeed({ prompt, key: ++assistantSeedSeq.current });
	}, [assistantPrompt]);

	const undo = () => {
		const next = undoHistory(historyRef.current);
		if (next === historyRef.current) return;
		setHistory(next);
		onChange(next.present);
	};

	const redo = () => {
		const next = redoHistory(historyRef.current);
		if (next === historyRef.current) return;
		setHistory(next);
		onChange(next.present);
	};

	// 快捷键：Ctrl/Cmd+Z 撤销、加 Shift 重做；C/V 复制粘贴对象；空格播放暂停。
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null;
			const typing =
				target instanceof HTMLElement &&
				(target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
			if (typing) return;
			const action = historyShortcut(event);
			if (action) {
				event.preventDefault();
				if (action === "undo") undo();
				else redo();
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
				if (!selectedIdRef.current) return;
				event.preventDefault();
				clipboardObjectRef.current = selectedIdRef.current;
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
				const sourceId = clipboardObjectRef.current;
				if (!sourceId) return;
				const next = duplicateObject(project, sourceId);
				if (next === project) return;
				event.preventDefault();
				commit(next);
				setSelectedId(next.objects[next.objects.length - 1]?.id ?? null);
				return;
			}
			if (event.code === "Space") {
				event.preventDefault();
				setPlaying((current) => !current);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	});
	const viewportRef = useRef<DirectorStageHandle | null>(null);
	// 素材库按需创建一次：IndexedDB 打开是异步且昂贵的，不能在渲染里反复开。
	const storeRef = useRef<AssetBinaryStore | null>(null);
	const assetStore = () => {
		storeRef.current ??= createAssetStore();
		return storeRef.current;
	};

	const aspect = useMemo(() => aspectValueOf(aspectId), [aspectId]);
	const selected = selectedId
		? project.objects.find((object) => object.id === selectedId)
		: undefined;

	/**
	 * 右侧面板跟着选中对象走。
	 *
	 * 上游没有全局页签：选中角色就是角色面板，选中模型就是模型面板，选中机位就是
	 * 摄像机面板，什么都没选中就是场景面板（点视口空白取消选中即可回到场景）。
	 */
	const tab: PanelTab =
		selected?.kind === "character"
			? "character"
			: selected?.kind === "prop"
				? "model"
				: selected?.kind === "camera"
					? "camera"
					: "scene";

	/** 选中对象。面板由上面的派生值决定，这里只管记录选中项。 */
	const selectObject = (objectId: string | null) => {
		setSelectedId(objectId);
		const object = project.objects.find((item) => item.id === objectId);
		if (object?.kind === "camera" && object.linkedCameraId) {
			const next = setActiveCamera(project, object.linkedCameraId);
			if (next !== project) commit(next);
		}
	};

	// 拍完先进预览，用户确认后才交给调用方上传；四/十二方位一次十几张，不能默默落库。
	const capture = (preset: CapturePreset, fromViewport = false) => {
		const area = viewportAreaRef.current;
		const frame = area?.querySelector(".ds-aspect-frame")?.getBoundingClientRect();
		const outer = area?.getBoundingClientRect();
		const crop =
			frame && outer && frame.width > 0 && frame.height > 0
				? {
						left: frame.left - outer.left,
						top: frame.top - outer.top,
						width: frame.width,
						height: frame.height,
					}
				: undefined;
		const viewport = viewportRef.current;
		const single = fromViewport && preset === "current" ? viewport?.capture(crop) : null;
		const dataUrls =
			fromViewport && preset === "current"
				? single
					? [single]
					: []
				: (viewport?.capturePreset(preset, crop) ?? []);
		if (dataUrls.length === 0) return;
		const cameraName =
			fromViewport && preset === "current"
				? "当前视角"
				: (project.cameras.find((camera) => camera.id === project.activeCameraId)?.name ?? "机位");
		const usedNames = new Set(captures.map((shot) => shot.name));
		let index = 0;
		const shots = dataUrls.map((dataUrl) => {
			let name = captureShotName(cameraName, index++);
			while (usedNames.has(name)) name = captureShotName(cameraName, index++);
			usedNames.add(name);
			return { name, dataUrl };
		});
		setPendingShots(shots);
		// 预览里删掉的那几张，不应该出现在「截图」页；所以先记下来，确认发送后再留。
		setCaptures((current) => [...current, ...shots]);
	};

	// 播放：用 rAF 推进播放头。时间只存在于界面状态里，不进项目数据。
	const timeRef = useRef(time);
	timeRef.current = time;
	useEffect(() => {
		if (!playing) return;
		const duration = project.timeline.durationSeconds;
		let frame = 0;
		let previous = performance.now();
		const step = (now: number) => {
			const next = timeRef.current + (now - previous) / 1000;
			previous = now;
			if (next >= duration) {
				if (!loop) {
					timeRef.current = duration;
					setTime(duration);
					setPlaying(false);
					return;
				}
				timeRef.current = next % duration;
				setTime(timeRef.current);
			} else {
				timeRef.current = next;
				setTime(next);
			}
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [playing, loop, project.timeline.durationSeconds]);

	/**
	 * 导出视频：录制当前机位的一段动画。
	 *
	 * 录制走真实时间，中途不能取消渲染循环，所以按钮要一直显示进度；
	 * 失败一律显式提示，不静默留个空文件。
	 */
	const exportVideo = async () => {
		if (exporting) return;
		const handle = viewportRef.current;
		if (!handle) return;
		setExporting(true);
		setExportProgress(0);
		setExportError(null);
		const controller = new AbortController();
		try {
			const blob = await handle.recordVideo({
				durationSeconds: project.timeline.durationSeconds,
				signal: controller.signal,
				onProgress: setExportProgress,
			});
			const cameraName =
				project.cameras.find((camera) => camera.id === project.activeCameraId)?.name ?? "导演台";
			onExportVideo?.({ name: videoFileName(cameraName), blob });
		} catch (error) {
			setExportError(error instanceof Error ? error.message : "导出失败");
		} finally {
			setExporting(false);
		}
	};

	/**
	 * 导入模型：先存二进制，成功后再登记素材并摆进场景。
	 *
	 * 顺序不能反 —— 先写元数据再存文件，一旦存储失败就会留下一条指向空文件的素材，
	 * 用户下次打开只会看到"模型文件缺失"，却不知道是自己刚才那次导入没成功。
	 *
	 * 整个过程挂一条导入记录到模型库里：FBX 解析和落库都可能要几秒，没有状态反馈
	 * 用户会以为点空了，反复点同一个文件。
	 */
	const importModel = async (file: File) => {
		setModelError(null);
		const key = `import_${(importSeq.current += 1)}`;
		const track = (status: ModelImportStatus, message?: string) =>
			setImports((list) =>
				list.map((entry) => (entry.key === key ? { ...entry, status, message } : entry)),
			);
		setImports((list) => [...list, { key, fileName: file.name, status: "importing" }]);

		if (modelFileKind(file.name) === null) {
			track("error", "只支持 .glb / .fbx / .obj 模型文件");
			setModelError("只支持 .glb / .fbx / .obj 模型文件");
			return;
		}
		const assetId = nextAssetId(project);
		try {
			await assetStore().put(assetId, await file.arrayBuffer());
		} catch (error) {
			const message = error instanceof Error ? error.message : "模型保存失败";
			track("error", message);
			setModelError(message);
			return;
		}
		const withAsset = addModelAsset(project, { fileName: file.name });
		const created = withAsset.assets.at(-1);
		onChange(created ? addModelProp(withAsset, created.id) : withAsset);
		// 存储降级时要说清「这次能用、重启会丢」，否则用户以为已经存好了。
		track("done", assetStorageNotice() ?? undefined);
		// 成功记录留一小会儿让用户看见，之后自动消失；失败记录留着，方便对账。
		window.setTimeout(() => setImports((list) => list.filter((entry) => entry.key !== key)), 2500);
	};

	/**
	 * 重新导入缺失的模型文件。
	 *
	 * 复用原素材 id 写字节，只更新文件名，所以场景里已经摆好的对象不用重摆：
	 * 这正是上游「重新导入后继承之前模型数据」的意思。
	 */
	const reimportModel = async (assetId: string, file: File) => {
		setModelError(null);
		if (modelFileKind(file.name) === null) {
			setModelError("只支持 .glb / .fbx / .obj 模型文件");
			return;
		}
		try {
			await assetStore().put(assetId, await file.arrayBuffer());
		} catch (error) {
			setModelError(error instanceof Error ? error.message : "模型保存失败");
			return;
		}
		// 字节已经补上，先撤掉缺失标记；真加载不出来时视口会再标一次。
		setMissingAssetIds((current) => current.filter((id) => id !== assetId));
		onChange(replaceModelAssetFile(project, assetId, file.name));
	};

	/** 按弹层参数落一队群众，并选中第一个成员把编排参数带进右侧面板。 */
	const addCrowdWith = (values: CrowdAddValues) => {
		const next = addCrowd(project, { ...values, bodyType: addBodyType });
		commit(next);
		const crowd = next.crowds[next.crowds.length - 1];
		const member = crowd
			? next.objects.find((object) => object.kind === "character" && object.crowdId === crowd.id)
			: undefined;
		if (member) setSelectedId(member.id);
		setCrowdAddOpen(false);
	};

	const applyAssistantPrompt = (prompt: string, skill?: string, previousPlan?: DirectorScenePlan) =>
		assistant.generate(prompt, projectRef.current, skill, previousPlan);
	const previewAssistantPlan = (plan: DirectorScenePlan | null) => {
		setPreviewPlaying(false);
		setPreviewTime(0);
		setPreviewView("camera");
		setPreviewProject(plan ? applyDirectorScenePlan(projectRef.current, plan) : null);
	};
	const confirmAssistantPlan = (plan: DirectorScenePlan) => {
		const next = applyDirectorScenePlan(projectRef.current, plan);
		if (next !== projectRef.current) commit(next, true);
	};

	const closeAssistant = () => {
		assistant.cancel();
		setAssistantOpen(false);
	};

	/**
	 * 把画布素材库里的模型放进场景。
	 *
	 * 与「导入本机模型」走同一条落库路径：先取字节写进素材存储，
	 * 再登记资产并摆放，区别只是字节来自 URL 而不是 File。
	 */
	const useLibraryModel = async (model: DirectorLibraryModel) => {
		setModelError(null);
		if (modelFileKind(model.fileName) === null) {
			setModelError("只支持 .glb / .fbx / .obj 模型文件");
			return;
		}
		let buffer: ArrayBuffer;
		try {
			const response = await fetch(model.url);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			buffer = await response.arrayBuffer();
		} catch {
			setModelError("模型文件读取失败，请检查素材是否还在");
			return;
		}
		const assetId = nextAssetId(project);
		try {
			await assetStore().put(assetId, buffer);
		} catch (error) {
			setModelError(error instanceof Error ? error.message : "模型保存失败");
			return;
		}
		const withAsset = addModelAsset(project, { fileName: model.fileName });
		const created = withAsset.assets.at(-1);
		onChange(created ? addModelProp(withAsset, created.id) : withAsset);
	};

	/** 视口读不到素材字节时，把素材标成缺失而不是静默留个空模型。 */
	const markModelMissing = (assetId: string) => {
		setMissingAssetIds((current) => (current.includes(assetId) ? current : [...current, assetId]));
	};

	/**
	 * 拖动时间轴顶边调整高度。
	 *
	 * 用指针事件而不是全局 mousemove：触控板和鼠标走同一条路径，
	 * 指针一松开就解绑，不会留下监听残留。
	 */
	const startTimelineDrag = (event: React.PointerEvent<HTMLDivElement>) => {
		event.preventDefault();
		const startY = event.clientY;
		const startHeight = timelineHeight;
		const target = event.currentTarget;
		target.setPointerCapture(event.pointerId);
		// 上限跟着视口走，不是写死的一个数：上游是 `max(140, 视口高 - 160)`，
		// 矮窗口下把时间轴拖满也不会把视口挤成一条缝。
		const viewportHeight = viewportAreaRef.current?.clientHeight ?? window.innerHeight;
		const maxHeight = Math.max(timelineLimits.min, viewportHeight - timelineLimits.viewportGap);
		const move = (moveEvent: PointerEvent) => {
			const next = startHeight + (startY - moveEvent.clientY);
			setTimelineHeight(Math.min(maxHeight, Math.max(timelineLimits.min, Math.round(next))));
		};
		const stop = () => {
			target.removeEventListener("pointermove", move);
			target.removeEventListener("pointerup", stop);
			target.removeEventListener("pointercancel", stop);
		};
		target.addEventListener("pointermove", move);
		target.addEventListener("pointerup", stop);
		target.addEventListener("pointercancel", stop);
	};

	return (
		// 根节点类 `director-stage` 是整份局部样式的唯一作用域（见 `director-stage.css`）：
		// 栏目骨架、面板内控件、工具条、时间轴的尺寸都从那里来，组件里不再散着写间距。
		// 根节点定位供截图查看器与模型库浮层使用。
		<div
			className={[
				"director-stage",
				timelineOpen ? "is-timeline-open" : "",
				collapsed ? "is-sidebars-collapsed" : "",
			]
				.filter(Boolean)
				.join(" ")}
			style={{ "--ds-timeline-height": timelineHeight + "px" } as React.CSSProperties}
		>
			{/* 顶栏：上游 header.top-bar，70px 三列栅格 */}
			<DirectorTopBar
				view={previewProject ? previewView : view}
				onViewChange={previewProject ? setPreviewView : setView}
				actions={
					<>
						<span
							className="ds-selected-object min-w-0 truncate text-xs text-muted-foreground"
							title={selected?.name ?? "未选中对象"}
						>
							{selected?.name ?? "未选中对象"}
						</span>
						<button
							type="button"
							aria-pressed={assistantOpen}
							aria-label="AI 场景助手"
							title="AI 场景助手：根据描述搭建基础场景"
							className="ds-top-bar-button ds-top-bar-button-wide"
							onClick={() => {
								if (assistantOpen) closeAssistant();
								else setAssistantOpen(true);
							}}
						>
							<Sparkles size={15} aria-hidden="true" />
							<span>AI 场景</span>
						</button>
						<button
							type="button"
							aria-pressed={helpOpen}
							aria-label="导演台使用说明"
							title="导演台使用说明"
							className="ds-top-bar-button"
							onClick={() => setHelpOpen((current) => !current)}
						>
							<CircleHelp size={16} aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-pressed={collapsed}
							aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
							title={collapsed ? "展开侧栏" : "收起侧栏"}
							className="ds-top-bar-button ds-top-bar-button-wide"
							onClick={() => setCollapsed((current) => !current)}
						>
							{collapsed ? (
								<PanelLeftOpen size={15} aria-hidden="true" />
							) : (
								<PanelLeftClose size={15} aria-hidden="true" />
							)}
							<span>{collapsed ? "展开" : "收起"}</span>
						</button>
						{onExit ? (
							<button
								type="button"
								aria-label="退出导演台"
								title="退出导演台"
								className="ds-top-bar-button ds-top-bar-button-wide ds-top-bar-button-exit"
								onClick={onExit}
							>
								<X size={15} aria-hidden="true" />
								<span>退出</span>
							</button>
						) : null}
					</>
				}
			/>

			{/* 视口区：画布铺满，左右侧栏与时间轴都是覆盖层 */}
			<div ref={viewportAreaRef} className="ds-viewport-area">
				<DirectorStageViewport
					transformMode={transformMode}
					project={previewProject ?? project}
					view={previewProject ? previewView : view}
					selectedId={selectedId}
					onSelect={selectObject}
					handleRef={viewportRef}
					animationTime={previewProject ? previewTime : time}
					loadAsset={(assetId) => assetStore().get(assetId)}
					onTransformCommit={(objectId, transform) => {
						if (!previewProject) commit(setObjectTransform(project, objectId, transform));
					}}
					onOrientationChange={setOrientation}
					onModelError={markModelMissing}
					panoramaUrl={project.panorama?.url ?? null}
					onPanoramaError={() => setPanoramaError("全景图加载失败")}
					className="absolute inset-0"
				/>
				<DirectorStageFramingOverlay aspect={aspect} guides={guides} />

				<DirectorAssistantPanel
					open={assistantOpen}
					onClose={closeAssistant}
					onApply={applyAssistantPrompt}
					onPreview={previewAssistantPlan}
					onConfirm={confirmAssistantPlan}
					storyboard={storyboard}
					initialPrompt={assistantSeed?.prompt}
					initialPromptKey={assistantSeed?.key}
					isApplying={assistant.isGenerating}
				/>

				{previewProject ? (
					<div className="ds-plan-preview-controls" aria-label="计划预览控制">
						<span>计划预览（尚未应用） </span>
						<button type="button" onClick={() => setPreviewPlaying((value) => !value)}>
							{previewPlaying ? "暂停" : "播放"}
						</button>
						<input
							aria-label="预览时间"
							type="range"
							min={0}
							max={previewProject.timeline.durationSeconds}
							step={1 / 30}
							value={previewTime}
							onChange={(event) => {
								setPreviewPlaying(false);
								setPreviewTime(Number(event.target.value));
							}}
						/>
						<span>
							{previewTime.toFixed(1)} / {previewProject.timeline.durationSeconds.toFixed(1)} 秒
						</span>
						<button
							type="button"
							onClick={() => {
								setPreviewProject(null);
								setPreviewPlaying(false);
							}}
						>
							退出预览
						</button>
					</div>
				) : null}
				{helpOpen ? (
					<section className="ds-guide" aria-label="导演台使用说明">
						<header>
							<div>
								<strong>导演台怎么用</strong>
								<span>把 3D 场景编排成可出图、可出视频的镜头</span>
							</div>
							<button
								type="button"
								aria-label="关闭导演台使用说明"
								onClick={() => setHelpOpen(false)}
							>
								<X size={15} aria-hidden="true" />
							</button>
						</header>
						<ol>
							<li>
								<b>搭建</b>
								<span>用底部工具条添加角色、群众、道具和机位；左侧列表负责选择、显隐和锁定。</span>
							</li>
							<li>
								<b>编排</b>
								<span>选中对象后在右侧改位置、旋转、姿势和机位；打开时间轴可录制关键帧。</span>
							</li>
							<li>
								<b>回到画布</b>
								<span>
									当前视角、四方位、十二方位截图和视频都会生成新的画布节点，并自动接到当前导演台。
								</span>
							</li>
						</ol>
						<p>
							画布上的图片连线会作为全景图输入。需要快速起步时，点右上角「AI 场景助手」描述一幕戏。
						</p>
					</section>
				) : null}

				{/* 三维坐标球：点面切六向视图，拖动绕场景转 */}
				<div className="ds-axis-cube-position">
					<DirectorAxisSwitcher
						orientation={orientation}
						onOrbit={(deltaXDeg, deltaYDeg) => viewportRef.current?.orbitBy(deltaXDeg, deltaYDeg)}
						onSelect={(axis, sign) => viewportRef.current?.setAxisView(axis, sign)}
					/>
				</div>

				{/* 底部居中胶囊工具条：上游 .viewport-toolbar（bottom:40px / radius:999px / blur 32px） */}
				<div className="ds-viewport-toolbar">
					<DirectorStageToolbar
						transformMode={transformMode}
						onTransformModeChange={setTransformMode}
						timelineOpen={timelineOpen}
						onTimelineToggle={() => setTimelineOpen((open) => !open)}
						bodyType={addBodyType}
						onBodyTypeChange={setAddBodyType}
						onAddCharacter={() => {
							const next = addCharacter(project, { bodyType: addBodyType });
							commit(next);
							// 右侧面板跟着选中对象走：不选中新角色，它就没有可编辑的属性面板。
							const created = next.objects[next.objects.length - 1];
							if (created) setSelectedId(created.id);
						}}
						onAddCrowd={() => setCrowdAddOpen(true)}
						onAddGeometry={(kind) => {
							commit(addGeometry(project, kind as GeometryKind));
						}}
						onAddCamera={() => {
							commit(addCamera(project));
						}}
						onOpenModelLibrary={() => setModelLibraryOpen(true)}
						aspectId={aspectId}
						onAspectChange={setAspectId}
						guides={guides}
						onGuidesChange={setGuides}
						canCapture
						onCapture={(preset) => capture(preset, true)}
						onExportVideo={() => {
							void exportVideo();
						}}
						exporting={exporting}
						exportProgress={exportProgress}
					/>
				</div>

				{/* 左侧栏：220px，场景对象树。上游是贴边不透明列 + 1px 描边，不是悬浮卡片。 */}
				<aside hidden={collapsed} className="ds-sidebar ds-sidebar-left">
					<DirectorObjectTree
						project={project}
						selectedId={selectedId}
						onSelect={selectObject}
						onChange={commit}
					/>
				</aside>

				{/*
				 * 右侧属性面板：300px，跟上游 `section.panel-card.right-inspector` 同构 ——
				 * 平铺（padding 20px、无圆角无阴影）+ 一个标题头 + 内容区。面板由选中对象决定，
				 * 面板内部的页签（角色属性/姿势、摄像机截图/列表）由各面板组件自己维护。
				 */}
				<aside hidden={collapsed} className="ds-sidebar ds-sidebar-right">
					<section className="ds-inspector">
						<header className="ds-inspector-header">
							<h2 className="ds-inspector-title">{panelMeta[tab].title}</h2>
						</header>
						<div
							aria-label={panelMeta[tab].ariaLabel}
							role="region"
							className="ds-inspector-content"
						>
							{tab === "scene" ? (
								<DirectorScenePanel
									project={project}
									onChange={commit}
									workflowPanoramas={panoramas}
									onRemoveWorkflowPanorama={onRemovePanorama}
								/>
							) : null}

							{/* 角色面板：上半是选中角色的属性与姿势，下半是群众（上游把群众并进角色面板）。 */}
							{tab === "character" && selected?.kind === "character" && selectedId ? (
								<div className="space-y-5">
									{/* 变换在角色面板的「属性」页里，这里不重复渲染。 */}
									<DirectorCharacterPanel
										project={project}
										objectId={selectedId}
										onChange={commit}
									/>
									<div className="border-t border-border pt-4">
										<DirectorCrowdPanel
											project={project}
											onChange={commit}
											onSelect={(objectId) => selectObject(objectId)}
										/>
									</div>
								</div>
							) : null}

							{/* 模型面板：选中道具时先给属性，再给模型库（上游就是属性 + 模型库）。 */}
							{tab === "model" ? (
								<div className="space-y-5">
									{selected?.kind === "prop" && selectedId ? (
										<div className="space-y-4">
											<DirectorTransformPanel
												project={project}
												objectId={selectedId}
												onChange={commit}
											/>
											<DirectorPropHuePanel
												project={project}
												objectId={selectedId}
												onChange={commit}
											/>
										</div>
									) : null}
									<DirectorModelPanel
										project={project}
										onChange={commit}
										libraryModels={libraryModels}
										onUseLibraryModel={(model) => {
											void useLibraryModel(model);
										}}
										onImport={(file) => {
											void importModel(file);
										}}
										missingAssetIds={missingAssetIds}
									/>
								</div>
							) : null}

							{tab === "camera" ? (
								<DirectorCameraPanel
									onCapture={() => capture("current")}
									project={project}
									onChange={commit}
									shots={captures}
									onClearShots={() => setCaptures([])}
								/>
							) : null}
						</div>
					</section>
				</aside>

				{/* 时间轴：底部覆盖面板（上游 .timeline-panel，z-index 40）。高度写进 CSS 变量，
				    侧栏与工具条按 `--ds-timeline-height` 自动让位。
				    时间轴独立开关，不跟 `collapsed` 联动。 */}
				{timelineOpen ? (
					<div
						role="region"
						aria-label="时间轴"
						className="ds-timeline"
						style={{ "--ds-timeline-height": `${timelineHeight}px` } as React.CSSProperties}
					>
						<div
							role="separator"
							aria-label="调整时间轴高度"
							aria-orientation="horizontal"
							title="拖动调整时间轴高度"
							className="ds-timeline-resize"
							onPointerDown={startTimelineDrag}
						/>
						<DirectorTimeline
							onSelect={selectObject}
							onExportVideo={() => {
								void exportVideo();
							}}
							exporting={exporting}
							exportProgress={exportProgress}
							project={project}
							onChange={commit}
							view={timelineView}
							onViewChange={setTimelineView}
							onUndo={undo}
							onRedo={redo}
							canUndo={history.past.length > 0}
							canRedo={history.future.length > 0}
							autoKeyframe={autoKeyframeOn}
							onAutoKeyframeChange={setAutoKeyframeOn}
							selectedId={selectedId}
							time={time}
							onTimeChange={(next) => {
								setPlaying(false);
								setTime(next);
							}}
							playing={playing}
							onPlayingChange={setPlaying}
							loop={loop}
							onLoopChange={setLoop}
						/>
					</div>
				) : null}

				{exportError ? (
					<div
						role="alert"
						className="absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded-md border border-destructive bg-card px-2 py-1 text-[11px] text-destructive"
					>
						{exportError}
					</div>
				) : null}
				{panoramaError ? (
					<div
						role="alert"
						className="absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded-md border border-destructive bg-card px-2 py-1 text-[11px] text-destructive"
					>
						{panoramaError}
					</div>
				) : null}
				{modelError ? (
					<div
						role="alert"
						className="absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded-md border border-destructive bg-card px-2 py-1 text-[11px] text-destructive"
					>
						{modelError}
					</div>
				) : null}
			</div>

			{crowdAddOpen ? (
				<DirectorCrowdAddDialog onAdd={addCrowdWith} onClose={() => setCrowdAddOpen(false)} />
			) : null}

			{modelLibraryOpen ? (
				<DirectorModelLibraryDialog
					project={project}
					onChange={commit}
					onImport={(file) => {
						void importModel(file);
					}}
					onReimport={(assetId, file) => {
						void reimportModel(assetId, file);
					}}
					onClose={() => setModelLibraryOpen(false)}
					libraryModels={libraryModels}
					imports={imports}
					onUseLibraryModel={(model) => {
						void useLibraryModel(model);
					}}
					missingAssetIds={missingAssetIds}
				/>
			) : null}

			<DirectorCaptureViewer
				shots={pendingShots}
				onSave={(shots) => {
					onCapture?.(shots);
					setPendingShots([]);
				}}
				onClose={() => setPendingShots([])}
			/>
		</div>
	);
};

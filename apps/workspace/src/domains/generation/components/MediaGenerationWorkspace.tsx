import { FileText, Loader2, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mutate as mutateSWR, useSWRConfig } from "swr";
import type {
	GenerationAsset,
	GenerationKind,
	GenerationMessageRequest,
	GenerationMessageResponse,
	GenerationNotificationOpenTarget,
	GenerationReferenceBinding,
	SelectedGenerationResourceType,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import {
	generationConversationsQueryKey,
	generationModelsKey,
	generationTasksQueryKey,
	previewGenerationVoice,
	deleteSelectedGenerationAsset,
	updateSelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { generationHistoryAvailability } from "@/domains/generation/lib/generation-history-state";
import {
	activeSoftFirstFrame,
	sameReferenceSource,
	softFirstFrameBadge,
	supportsSoftFirstFrame,
} from "@/domains/generation/lib/generation-reference-continuity";
import {
	softFirstFrameScopeKey,
	useSoftFirstFrameStore,
} from "@/domains/generation/lib/soft-first-frame-store";
import {
	refreshSelectedGenerationAssetDependents,
	removeSelectedGenerationAssetFromCache,
} from "@/domains/generation/lib/refresh-selected-assets";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { HistoryGenerationList } from "@/domains/generation/components/MediaGenerationHistory";
import {
	ImageStickerEditorDialog,
	type ImageStickerEditorSaveResult,
} from "@/domains/generation/components/ImageStickerEditorDialog";
import {
	filterImageGenerationSpecParams,
	imageGenerationSpecNormalizationUpdates,
	resolveImageGenerationSpec,
} from "@/domains/generation/components/imageGenerationSpec";
import { displayGenerationLabelWithoutAlias } from "@/domains/generation/components/generationDisplayLabels";
import { ImageGenerationSpecControl } from "@/domains/generation/components/ImageGenerationSpecControl";
import { VideoGenerationSettings } from "@/domains/generation/components/video-settings/VideoGenerationSettings";
import {
	hasVideoSettingContent,
	isVideoSettingParam,
} from "@/domains/generation/components/video-settings/video-param-state";
import {
	GenerationBrandMark,
	generationFamilyBrand,
	generationModelBrand,
} from "@/domains/generation/components/GenerationBrandMark";
import {
	generationComposerPromptInputClassName,
	generationComposerPromptInputFillClassName,
	generationComposerSelectClassName,
	generationComposerToolbarButtonClassName,
	generationComposerToolbarGhostButtonClassName,
} from "@/domains/generation/components/GenerationComposerPanel";
import { GenerationModelRoutePicker } from "@/domains/generation/components/GenerationModelRoutePicker";
import { MediaGenerationInputPanel } from "@/domains/generation/components/MediaGenerationInputPanel";
import { appendPrompt, PromptLibraryTrigger } from "@/domains/generation/components/prompt-library";
import { MediaGenerationWorkspaceDialogs } from "@/domains/generation/components/MediaGenerationWorkspaceDialogs";
import { PromptOptimizeControl } from "@/domains/generation/components/PromptOptimizeControl";
import { generationPromptItemSupplements } from "@/domains/generation/components/generationSettingsValue";
import { PromptOptimizationHistory } from "@/domains/generation/components/PromptOptimizationHistory";
import { ProjectStylePicker } from "@/domains/generation/components/ProjectStylePicker";
import type { GenerationProjectStyleSelection } from "@/api/types/generation";
import {
	MaterialLibraryImportDialog,
	PrimaryParamControl,
	type ReferenceSelectionShortcutGroup,
	SecondaryParamsDropdown,
} from "@/domains/generation/components/MediaGenerationDialogs";
import type { GenerationTaskType } from "@/domains/generation/lib/prompt-categories";
import {
	entryPromptText,
	mediaAssetIdFromGeneratedSource,
	mergeReferencePreviewAssets,
	resolveParamGroups,
} from "@/domains/generation/components/mediaGenerationHelpers";
import { referenceCapabilityOf } from "@/domains/generation/hooks/generationCatalog";
import { GenerationResultGallery } from "@/domains/generation/components/MediaGenerationResultGallery";
import { PromptEditor, type PromptEditorProps } from "@/domains/generation/components/PromptEditor";
import { useMediaGenerationLifecycle } from "@/domains/generation/components/useMediaGenerationLifecycle";
import {
	historyPanelWidth,
	historyResizeHandleWidth,
	inputPanelMinHeight,
	resizeHandleHeight,
	resizeKeyboardStep,
	useMediaGenerationWorkspaceLayout,
} from "@/domains/generation/components/useMediaGenerationWorkspaceLayout";
import {
	generationAssetFile,
	useGeneratedResultActions,
} from "@/domains/generation/components/generatedResultActions";
import { useGenerationCountControl } from "@/domains/generation/components/useGenerationCountControl";
import { useGenerationWorkspace } from "@/domains/generation/hooks/useGenerationWorkspace";
import { usePromptOptimize } from "@/domains/generation/hooks/usePromptOptimize";
import { usePromptOptimizeSetup } from "@/domains/generation/hooks/usePromptOptimizeSetup";
import {
	appendPromptOptimizeText,
	type PromptOptimizeRunInput,
} from "@/domains/generation/lib/prompt-optimize-runner";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import {
	type GenerationEntry,
	generationAssetSelectionKey,
	generationAssetSource,
	maxReferenceUrlsForRoute,
	routeProviderLabel,
	taskIdFromGenerationEntryId,
	useGenerationWorkspacePreferenceStore,
} from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/shared/components/ui/select";
import {
	errorMessage,
	isPlaybackBlockedError,
	openDocumentationUrl,
	voicePreviewPlaybackBlockedMessage,
} from "../lib/generation-surface-helpers";
import { generationKindCopyOf } from "../lib/generation-kind-copy";
import { cn } from "@/shared/lib/utils";

type GenerationExtraValue<T> = T | ((prompt: string) => T);
export type MediaGenerationWorkspaceViewMode = "edit" | "history";

/**
 * 优化提示词的外部执行者。
 *
 * 由外层弹窗提供，任务不随本面板卸载而中止；结果由执行者写回该角色自己的草稿，
 * 面板只负责把「当前提示词」和「技能包」交出去。
 */
export interface PromptOptimizeDelegate {
	isBusy: (targetKey: string) => boolean;
	/** 用户点「停止」时调用；超时不需要它，中心自己会判。 */
	cancel: (targetKey: string) => void;
	/** 任务已跑了多久（毫秒时间戳），用来显示「已等待 N 秒」。 */
	startedAt: (targetKey: string) => number | undefined;
	/** appendPrompt 只做原样拼接：结果不被改写，但会和优化稿一起落进该角色的草稿。 */
	optimize: (
		targetKey: string,
		input: PromptOptimizeRunInput,
		appendPrompt?: string,
	) => Promise<string | null>;
}

export type { PromptEditorProps } from "@/domains/generation/components/PromptEditor";

/**
 * 本面板的提示词占位符。
 *
 * 为什么这一个字段没有放进 `lib/generation-kind-copy.ts`：
 * 占位符的详略取决于面板排版——嵌入式面板一行放得下「描述要生成的图片素材」，
 * 独立生成页用的是更长的引导句。同一个图片种类，两处该说不一样的话，
 * 强行合成一份只会让某一处读起来别扭。其余词汇（标签、按钮、空态）全部走共享表。
 */
const promptPlaceholders: Record<GenerationKind, string> = {
	audio: "输入要合成的语音文案、语气、角色声线和节奏",
	image: "描述要生成的图片素材",
	text: "描述要生成或改写的文本内容",
	video: "描述当前分镜的视频镜头、运动、机位、时长、画幅和质量",
};

const appendPromptOptimizeReference = (currentPrompt: string, referencePrompt: string) => {
	const current = currentPrompt.trim();
	const reference = referencePrompt.trim();
	if (!current) return reference;
	if (!reference || current.includes(reference)) return current;
	return `${current}\n\n${reference}`;
};

const conversationTitleSeparator = " · ";

const projectNameFromConversationTitle = (title?: string | null) => {
	const trimmed = title?.trim();
	if (!trimmed) return "";

	const separatorIndex = trimmed.lastIndexOf(conversationTitleSeparator);
	if (separatorIndex < 0) return trimmed;

	return trimmed.slice(0, separatorIndex).trim();
};

export interface MediaGenerationWorkspaceProps {
	assetTitle?: string | null;
	/** 上一镜的名字（如「镜01 4s | 檐雨·上弦」），软首帧提示词里用来点名来源。 */
	continuityShotLabel?: string | null;
	className?: string;
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
	documentContext?: GenerationMessageRequest["documentContext"] | null;
	emptyResultText?: string;
	extraPrompt?: GenerationExtraValue<string>;
	extraReferenceAssetIds?: GenerationExtraValue<string[]>;
	extraReferenceBindings?: GenerationExtraValue<GenerationReferenceBinding[]>;
	extraReferenceUrls?: GenerationExtraValue<string[]>;
	defaultHistorySourceLabel?: string;
	historyScopeId: string;
	initialPrompt: string;
	promptDraft?: string;
	onPromptDraftChange?: (prompt: string) => void;
	kind: GenerationKind;
	mediaAssetProjectId?: string | null;
	materialLibraryImportOpen?: boolean;
	showMaterialLibraryImportCard?: boolean;
	modelPreferenceScopeId?: string | null;
	notificationTarget?: GenerationNotificationOpenTarget | null;
	onGenerationComplete?: (
		pendingId: string,
		assets: GenerationAsset[],
		sourceEntryId: string,
	) => void;
	onGenerationError?: (pendingId: string) => void;
	onGenerationResponse?: (pendingId: string, response: GenerationMessageResponse) => void;
	onGenerationStart?: (pendingId: string, prompt: string) => void;
	onHistoryCountChange?: (count: number) => void;
	onMaterialLibraryImportOpenChange?: (open: boolean) => void;
	onAssetSelectionPersisted?: () => void;
	onToggleAsset?: (asset: GenerationAsset, selected: boolean) => void;
	onViewModeChange?: (viewMode: MediaGenerationWorkspaceViewMode) => void;
	persistAssetSelection?: boolean;
	/**
	 * 把「优化提示词」交给外层弹窗执行。
	 *
	 * 面板是随角色切换挂载/卸载的，本地 hook 会在卸载时 abort——用户只是想看下一个角色，
	 * 优化就被掐掉了。交给外层队列后，切角色只是换视图，任务照跑。
	 */
	promptOptimizeDelegate?: PromptOptimizeDelegate;
	/** 当前角色在外层任务表里的键，交给 delegate 定位结果。 */
	promptOptimizeTargetKey?: string;
	projectId?: string;
	// When true, the history list is fetched project-wide (across every generation
	// conversation) and then narrowed by the section scope, so agent-generated
	// assets show alongside ones made in this panel. Defaults to false.
	projectHistory?: boolean;
	promptExtras?: React.ReactNode | ((prompt: string) => React.ReactNode);
	promptPlaceholder?: string;
	referenceBadges?: Record<string, string> | ((prompt: string) => Record<string, string>);
	referencePreviewAssets?: MediaAsset[] | ((prompt: string) => MediaAsset[]);
	referenceShortcutGroups?: ReferenceSelectionShortcutGroup[];
	renderPromptEditor?: (props: PromptEditorProps) => React.ReactNode;
	sectionId?: string | null;
	/**
	 * 这个 section 当下的生成活动（含外面发起的批量）：有待跑的生成时，
	 * 历史列表要显示「生成中」而不是「暂无生成历史」。
	 */
	sectionGenerationActivity?: ResourceGenerationStatus;
	taskType?: GenerationTaskType;
	selectedAssetKeys?: string[];
	selectedGenerationAssets?: SelectedGenerationAsset[];
	selectedAssetKeysPersisted?: boolean;
	selectedAssetResourceId?: string | null;
	selectedAssetResourceType?: SelectedGenerationResourceType | null;
	selectedAssetSourceDocumentId?: string | null;
	selectedAssetTitle?: string | null;
	submitLabel?: string;
	uploadIdPrefix?: string;
	validatePrompt?: (prompt: string) => string | null;
	viewMode?: MediaGenerationWorkspaceViewMode;
	onRemoveReferencePreview?: (asset: MediaAsset) => void;
}

export const MediaGenerationWorkspace: React.FC<MediaGenerationWorkspaceProps> = ({
	className,
	conversationId,
	conversationScopeId,
	conversationTitle,
	continuityShotLabel,
	documentContext,
	emptyResultText,
	extraPrompt = "",
	extraReferenceAssetIds = [],
	extraReferenceBindings = [],
	extraReferenceUrls = [],
	defaultHistorySourceLabel,
	historyScopeId,
	initialPrompt,
	promptDraft,
	onPromptDraftChange,
	kind,
	mediaAssetProjectId,
	materialLibraryImportOpen,
	showMaterialLibraryImportCard = false,
	modelPreferenceScopeId,
	notificationTarget,
	onGenerationComplete,
	onGenerationError,
	onGenerationResponse,
	onGenerationStart,
	onHistoryCountChange,
	onMaterialLibraryImportOpenChange,
	onAssetSelectionPersisted,
	onRemoveReferencePreview,
	onToggleAsset,
	onViewModeChange,
	persistAssetSelection = false,
	projectId,
	projectHistory = false,
	promptExtras,
	promptOptimizeDelegate,
	promptOptimizeTargetKey,
	promptPlaceholder,
	referenceBadges,
	referencePreviewAssets,
	referenceShortcutGroups = [],
	renderPromptEditor,
	sectionId,
	sectionGenerationActivity,
	taskType,
	selectedAssetKeys = [],
	selectedAssetKeysPersisted = false,
	selectedGenerationAssets = [],
	selectedAssetResourceId,
	selectedAssetResourceType,
	selectedAssetSourceDocumentId,
	selectedAssetTitle,
	submitLabel,
	uploadIdPrefix = "generation-workspace",
	validatePrompt,
	viewMode,
	assetTitle,
}) => {
	const toast = useToast();
	const { mutate: mutateSWRCache } = useSWRConfig();
	const [inlineHistoryReferences, setInlineHistoryReferences] = useState<MediaAsset[]>([]);
	const [inlineResultReferences, setInlineResultReferences] = useState<MediaAsset[]>([]);
	const [inlineShortcutReferences, setInlineShortcutReferences] = useState<MediaAsset[]>([]);
	const [assetSelectionOverrides, setAssetSelectionOverrides] = useState<Record<string, boolean>>(
		{},
	);
	const syncedDocumentSelectionKeysRef = useRef<Set<string>>(new Set());
	const assetSelectionPersistRequestIdsRef = useRef<Record<string, number>>({});
	const [editingImageTarget, setEditingImageTarget] = useState<{
		asset: GenerationAsset;
		entry: GenerationEntry;
		source: string;
	} | null>(null);
	const [referenceDialogOpen, setReferenceDialogOpen] = useState(false);
	const [referencePreviousShot, setReferencePreviousShot] = useState(true);
	const [appendItemIds, setAppendItemIds] = useState<string[]>([]);
	const [appendText, setAppendText] = useState("");
	const [projectStyle, setProjectStyle] = useState<GenerationProjectStyleSelection>({
		mode: "current",
	});
	const [styleHistoryNote, setStyleHistoryNote] = useState("");
	const [styleEditorOpen, setStyleEditorOpen] = useState(false);
	const styleSelectionEdited = useRef(false);
	const styleHistoryApplied = useRef("");
	useEffect(() => {
		setProjectStyle({ mode: "current" });
		setStyleHistoryNote("");
		styleSelectionEdited.current = false;
		styleHistoryApplied.current = "";
	}, [projectId, mediaAssetProjectId, sectionId]);
	useEffect(() => {
		setReferencePreviousShot(true);
	}, [sectionId]);
	// 软首帧衔接：哪一张参考图是“上一镜尾帧 / 本镜首帧”。软约束只进提示词，不改请求字段。
	// 按分镜身份落本地偏好，关掉弹窗再打开仍然是同一张。
	const softFirstFrameScope = softFirstFrameScopeKey({ sectionId, historyScopeId });
	const softFirstFrame = useSoftFirstFrameStore(
		(state) => state.byScope[softFirstFrameScope] ?? null,
	);
	const setSoftFirstFrame = useSoftFirstFrameStore((state) => state.setSoftFirstFrame);
	const syncedPromptEntryIdRef = useRef<string | null>(null);
	const editingImageObjectUrlRef = useRef<string | null>(null);
	const editingImageRequestIdRef = useRef(0);
	const voicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
	const voicePreviewSourceCacheRef = useRef(new Map<string, string>());
	const voicePreviewCatalogRefreshRef = useRef("");
	const workspaceRef = useRef<HTMLFormElement>(null);
	const rightPaneRef = useRef<HTMLDivElement>(null);
	const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
	const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
	const inlineReferenceAssets = useMemo(
		() =>
			mergeReferencePreviewAssets(
				mergeReferencePreviewAssets(inlineHistoryReferences, inlineResultReferences),
				inlineShortcutReferences,
			),
		[inlineHistoryReferences, inlineResultReferences, inlineShortcutReferences],
	);
	const inlineReferenceUrls = useMemo(
		() => inlineReferenceAssets.map((asset) => referenceUrlFromGenerationSource(asset.url)),
		[inlineReferenceAssets],
	);
	const inlineShortcutReferenceIds = useMemo(
		() => inlineShortcutReferences.map((asset) => asset.id),
		[inlineShortcutReferences],
	);
	const workspaceExtraReferenceUrls = useCallback(
		(prompt: string) =>
			uniqueStrings([
				...resolveStringArrayExtraValue(extraReferenceUrls, prompt).map(
					referenceUrlFromGenerationSource,
				),
				...inlineReferenceUrls,
			]),
		[extraReferenceUrls, inlineReferenceUrls],
	);
	const workspaceExtraReferenceBindings = useCallback(
		(prompt: string) =>
			resolveArrayExtraValue(extraReferenceBindings, prompt).map((binding) => ({
				...binding,
				...(binding.url ? { url: referenceUrlFromGenerationSource(binding.url) } : {}),
			})),
		[extraReferenceBindings],
	);
	const {
		historyWidth,
		inputPanelHeight,
		inputPanelMaxHeight,
		nudgeHistoryWidth,
		nudgeInputPanelHeight,
		promptExpanded,
		startHistoryResize,
		startInputPanelResize,
		togglePromptExpanded,
	} = useMediaGenerationWorkspaceLayout({ workspaceRef });
	const generatedKindLabel = generationKindCopyOf(kind).kindLabel;
	const resolvedSubmitLabel = submitLabel ?? generationKindCopyOf(kind).submitLabel;
	const resolvedPromptPlaceholder = promptPlaceholder ?? promptPlaceholders[kind];
	const resolvedEmptyResultText = emptyResultText ?? generationKindCopyOf(kind).emptyResultText;
	const mediaKindLabel = generationKindCopyOf(kind).assetLabel;
	const referenceButtonLabel = kind === "image" ? "参考图" : "参考素材";
	const materialImportAssetKind = materialImportAssetKindForGenerationKind(kind);
	const pendingDefaultSelectedAssetRef = useRef<GenerationAsset | null>(null);
	const handleGenerationComplete = useCallback(
		(pendingId: string, assets: GenerationAsset[], sourceTaskId: string) => {
			onGenerationComplete?.(pendingId, assets, sourceTaskId);
			if (kind !== "image" || pendingDefaultSelectedAssetRef.current) return;

			const firstSelectableImage = assets.find(
				(asset) => asset.kind === "image" && generationAssetSelectionKey(asset),
			);
			if (firstSelectableImage) pendingDefaultSelectedAssetRef.current = firstSelectableImage;
		},
		[kind, onGenerationComplete],
	);
	const {
		clearDeletedEntry,
		syncGenerationEntries,
		trackGenerationFailure,
		trackGenerationResponse,
		trackGenerationStart,
	} = useMediaGenerationLifecycle({
		kind,
		onGenerationComplete: handleGenerationComplete,
		onGenerationError,
		onGenerationResponse,
		onGenerationStart,
	});
	const tabbedView = viewMode !== undefined;
	const currentViewMode = viewMode ?? "history";
	const showTabbedHistory = tabbedView && currentViewMode === "history";
	const showHistoryResult = !tabbedView || currentViewMode === "history";
	const handleSubmitStart = useCallback(
		(event: Parameters<typeof trackGenerationStart>[0]) => {
			if (tabbedView && event.kind === kind) onViewModeChange?.("history");
			trackGenerationStart(event);
		},
		[kind, onViewModeChange, tabbedView, trackGenerationStart],
	);
	const ws = useGenerationWorkspace({
		assetTitle,
		extraPrompt,
		extraReferenceAssetIds,
		extraReferenceBindings: workspaceExtraReferenceBindings,
		extraReferenceUrls: workspaceExtraReferenceUrls,
		conversationId,
		conversationScopeId,
		conversationTitle,
		documentContext,
		historyScopeId,
		initialKind: kind,
		initialPrompt,
		initialPromptDraft: promptDraft,
		mediaAssetProjectId,
		modelPreferenceScopeId,
		notificationTarget,
		onSubmitFailure: trackGenerationFailure,
		onSubmitResponse: trackGenerationResponse,
		onSubmitStart: handleSubmitStart,
		projectId,
		projectHistory,
		projectStyleOnly: true,
		sectionId,
		softFirstFrame,
		taskType,
		uploadIdPrefix,
		useRawPrompt: true,
	});
	useEffect(() => {
		onPromptDraftChange?.(ws.prompt);
	}, [onPromptDraftChange, ws.prompt]);
	/*
	 * 草稿是角色自己的事实源：切到别的角色时后台跑完的优化结果也写在这里。
	 * 正常输入时 promptDraft 就是 ws.prompt 的回写值，不会重复 set；只有外部写入才生效，
	 * 于是「切回这个角色」能直接看到上一次的优化结果。
	 */
	useEffect(() => {
		if (promptDraft === undefined) return;
		if (promptDraft === ws.prompt) return;
		ws.setPrompt(promptDraft);
	}, [promptDraft, ws.prompt, ws.setPrompt]);
	const rejectInvalidPrompt = useCallback(
		(prompt: string) => {
			const message = validatePrompt?.(prompt)?.trim();
			if (!message) return false;

			toast.warning("无法生成", { description: message });
			return true;
		},
		[toast, validatePrompt],
	);
	const handleWorkspaceSubmit = useCallback(
		async (event: React.FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			if (rejectInvalidPrompt(ws.prompt)) return;

			const items = appendItemIds.flatMap(
				(id) => ws.promptReferenceItems.find((item) => item.id === id) ?? [],
			);
			if (items.length !== appendItemIds.length) {
				toast.error("追加提示词不可用", { description: "请重新选择提示词后再生成。" });
				return;
			}
			const promptSupplements = generationPromptItemSupplements(items, appendText);
			await ws.submitGeneration({ promptSupplements, projectStyle });
		},
		[
			rejectInvalidPrompt,
			ws.prompt,
			ws.promptReferenceItems,
			ws.submitGeneration,
			appendItemIds,
			appendText,
			projectStyle,
			toast,
		],
	);
	const resolvedMediaAssetProjectId =
		mediaAssetProjectId === undefined ? (projectId?.trim() ?? "") : (mediaAssetProjectId ?? "");
	const defaultDownloadTitle = selectedAssetTitle?.trim() || assetTitle?.trim() || undefined;
	const selectedPromptOptimizeRouteId = useGenerationWorkspacePreferenceStore(
		(state) => state.promptOptimizeRouteId,
	);
	const setSelectedPromptOptimizeRouteId = useGenerationWorkspacePreferenceStore(
		(state) => state.setPromptOptimizeRouteId,
	);
	const promptOptimizeProjectName = useMemo(
		() => projectNameFromConversationTitle(conversationTitle),
		[conversationTitle],
	);
	/*
	 * 模型、会话、系统提示词统一由 setup 提供：弹窗层委托也算同一套，
	 * 否则「单条优化」和「切角色后继续跑的那条」可能选到不同的模型或会话。
	 */
	const {
		codexAvailable,
		conversationId: promptOptimizeConversationId,
		conversationScopeId: promptOptimizeConversationScopeId,
		conversationTitle: promptOptimizeConversationTitle,
		localAgentsLoading,
		modelOptions: promptOptimizeModelOptions,
		preferredModel: preferredPromptOptimizeModel,
	} = usePromptOptimizeSetup({
		catalog: ws.catalog,
		conversationId,
		conversationScopeId,
		conversationTitle,
		kind,
		projectId: resolvedMediaAssetProjectId || projectId,
		projectName: promptOptimizeProjectName,
	});
	useEffect(() => {
		if (!selectedPromptOptimizeRouteId || !ws.hasLiveCatalog || localAgentsLoading) return;
		if (promptOptimizeModelOptions.length === 0) {
			setSelectedPromptOptimizeRouteId("");
			return;
		}
		if (promptOptimizeModelOptions.some((option) => option.id === selectedPromptOptimizeRouteId)) {
			return;
		}
		setSelectedPromptOptimizeRouteId("");
	}, [
		promptOptimizeModelOptions,
		selectedPromptOptimizeRouteId,
		setSelectedPromptOptimizeRouteId,
		ws.hasLiveCatalog,
		localAgentsLoading,
	]);
	const selectedPromptOptimizeModel =
		promptOptimizeModelOptions.find((option) => option.id === selectedPromptOptimizeRouteId) ??
		preferredPromptOptimizeModel;
	const refreshPromptOptimizeHistory = useCallback(() => {
		const refreshConversationId = promptOptimizeConversationId?.trim() || undefined;
		const refreshScopeId = promptOptimizeConversationScopeId?.trim() || undefined;
		const refreshProjectId = (resolvedMediaAssetProjectId || projectId || "").trim() || undefined;
		void mutateSWR(
			generationTasksQueryKey(refreshConversationId, "text", refreshScopeId, refreshProjectId),
		);
		void mutateSWR(generationConversationsQueryKey("text", refreshScopeId));
		void mutateSWR(generationConversationsQueryKey("text", "", { allScopes: true }));
	}, [
		projectId,
		promptOptimizeConversationId,
		promptOptimizeConversationScopeId,
		resolvedMediaAssetProjectId,
	]);
	const canReferencePreviousShot =
		kind === "video" && taskType === "storyboard" && Boolean(sectionId?.trim());
	const historyProjectId =
		documentContext?.projectId?.trim() || resolvedMediaAssetProjectId || projectId;
	const optimizationHistoryScope =
		historyProjectId && documentContext?.documentId && documentContext.sectionId
			? {
					kind,
					projectId: historyProjectId,
					documentId: documentContext.documentId,
					sectionId: documentContext.sectionId,
				}
			: conversationId
				? { kind, sessionId: conversationId }
				: null;
	const handlePromptOptimizeUnchanged = useCallback(() => {
		toast.info("提示词没有变化", { description: "已保留当前提示词，可直接生成。" });
	}, [toast]);
	const {
		canOptimize: canOptimizePrompt,
		cancel: cancelLocalPromptOptimize,
		codexAvailable: codexPromptOptimizeAvailable,
		error: promptOptimizeError,
		isOptimizing: localIsPromptOptimizing,
		optimize: optimizePrompt,
	} = usePromptOptimize({
		capabilityId: taskType ?? "studio",
		catalog: ws.catalog,
		conversationId: promptOptimizeConversationId,
		conversationScopeId: promptOptimizeConversationScopeId,
		conversationTitle: promptOptimizeConversationTitle,
		documentContext: documentContext ?? undefined,
		historySessionId: conversationId,
		onSuccess: refreshPromptOptimizeHistory,
		onUnchanged: handlePromptOptimizeUnchanged,
		preferCodex: codexAvailable && !selectedPromptOptimizeModel,
		projectId: resolvedMediaAssetProjectId || projectId,
		promptKind: kind,
		referencePreviousShot: canReferencePreviousShot ? referencePreviousShot : undefined,
		route: selectedPromptOptimizeModel?.route,
		onOptimized: ws.setPrompt,
	});
	useEffect(() => {
		if (!promptOptimizeError) return;
		toast.error("提示词优化失败", { description: promptOptimizeError });
	}, [promptOptimizeError, toast]);
	// 交给外层队列时，转圈状态以队列为准：切走再切回来仍能看到这条任务在跑。
	const isPromptOptimizing =
		promptOptimizeDelegate && promptOptimizeTargetKey
			? promptOptimizeDelegate.isBusy(promptOptimizeTargetKey)
			: localIsPromptOptimizing;
	const canSubmitPromptOverride =
		ws.hasConfiguredRoutesForKind &&
		!ws.needsConversation &&
		ws.selectedRoute.status === "available" &&
		ws.selectedRoute.configured;
	const canSubmitWithPromptOptimization =
		canSubmitPromptOverride &&
		(Boolean(selectedPromptOptimizeModel?.route) || codexPromptOptimizeAvailable);
	/*
	 * 两个入口（只优化 / 优化并生成）对技能包、追加项、引用来源的处理必须完全一致，
	 * 所以集中在这里准备一次，避免两边各写一份、日后改一边忘一边。
	 */
	const preparePromptOptimizeSelection = useCallback(
		(
			item: (typeof ws.promptReferenceItems)[number],
			instructions: string,
			appendItems: typeof ws.promptReferenceItems = [],
			appendText = "",
		) => {
			const referencePrompt = item.prompt.trim();
			const supplements = generationPromptItemSupplements(appendItems, appendText);
			const appendPrompt = supplements
				.map((entry) => entry.referencePrompt.trim())
				.filter(Boolean)
				.join("\n\n");
			const note = instructions.trim();
			const custom = !item.id.trim();
			if (custom && !referencePrompt && !note && kind !== "video") return null;
			if (!custom) ws.addPromptSource(item);
			for (const appendItem of appendItems)
				if (appendItem.id.trim()) ws.addPromptSource(appendItem);
			const sourceRefs =
				!custom && item.sourceRef ? [...ws.promptSourceRefs, item.sourceRef] : ws.promptSourceRefs;
			const fallbackReference = [referencePrompt, note ? `补充要求：${note}` : ""]
				.filter(Boolean)
				.join("\n\n");
			return {
				appendPrompt,
				supplements,
				custom,
				fallbackReference,
				note,
				referencePrompt,
				sourceRefs,
			};
		},
		[kind, ws],
	);

	const handlePromptOptimizeSelect = useCallback(
		async (
			item: (typeof ws.promptReferenceItems)[number],
			instructions = "",
			appendItems: typeof ws.promptReferenceItems = [],
			appendText = "",
		) => {
			const prepared = preparePromptOptimizeSelection(item, instructions, appendItems, appendText);
			if (!prepared) return;
			const { appendPrompt, custom, fallbackReference, note, referencePrompt, sourceRefs } =
				prepared;

			if (!ws.prompt.trim()) {
				if (!fallbackReference) {
					toast.warning("请先输入生成提示词", {
						description: "受保护技能包需要搭配当前提示词使用。",
					});
					return;
				}
				ws.setPrompt(appendPromptOptimizeText(appendPrompt, fallbackReference));
				toast.success(custom ? "已填入自定义参考" : "已填入技能包", {
					description: custom ? "可以直接点优化，或先补当前提示词。" : item.name,
				});
				return;
			}

			if (!canOptimizePrompt) {
				if (!fallbackReference) {
					toast.warning("没有可用文本模型", {
						description: "配置文本模型后即可使用受保护技能包优化提示词。",
					});
					return;
				}
				ws.setPrompt((currentPrompt) =>
					appendPromptOptimizeText(
						appendPrompt,
						appendPromptOptimizeReference(currentPrompt, fallbackReference),
					),
				);
				toast.warning("没有可用文本模型", { description: "已追加参考内容。" });
				return;
			}

			const input = {
				currentPrompt: ws.prompt,
				instructions: note || undefined,
				referenceId: custom ? undefined : item.id,
				referenceName: custom ? "自定义参考" : item.name,
				referencePrompt,
				sourceRefs,
			};
			if (promptOptimizeDelegate && promptOptimizeTargetKey) {
				await promptOptimizeDelegate.optimize(promptOptimizeTargetKey, input);
			} else {
				await optimizePrompt(input);
			}
		},
		[
			canOptimizePrompt,
			kind,
			optimizePrompt,
			preparePromptOptimizeSelection,
			promptOptimizeDelegate,
			promptOptimizeTargetKey,
			toast,
			ws,
		],
	);
	const handlePromptOptimizeAndSubmitSelect = useCallback(
		async (
			item: (typeof ws.promptReferenceItems)[number],
			instructions = "",
			appendItems: typeof ws.promptReferenceItems = [],
			appendText = "",
		) => {
			if (!canSubmitPromptOverride) return;
			const prepared = preparePromptOptimizeSelection(item, instructions, appendItems, appendText);
			if (!prepared) return;
			const {
				appendPrompt,
				supplements,
				custom,
				fallbackReference,
				note,
				referencePrompt,
				sourceRefs,
			} = prepared;

			if (!ws.prompt.trim()) {
				if (!fallbackReference) {
					toast.warning("请先输入生成提示词", {
						description: "受保护技能包需要搭配当前提示词使用。",
					});
					return;
				}
				const fallbackPrompt = appendPromptOptimizeText(appendPrompt, fallbackReference);
				ws.setPrompt(fallbackPrompt);
				if (rejectInvalidPrompt(fallbackPrompt)) return;
				await ws.submitGeneration({ prompt: fallbackPrompt, sourceRefs, projectStyle });
				return;
			}

			const textRoute = selectedPromptOptimizeModel?.route;
			if (!textRoute && !codexPromptOptimizeAvailable) {
				toast.warning("没有可用文本模型", {
					description: "请选择可用文本模型后再优化并生成。",
				});
				return;
			}
			if (rejectInvalidPrompt(ws.prompt)) return;
			/*
			 * 提示词没改过就不要当 override 传：分镜段的标题与时长属于文档，
			 * 服务端按 documentContext 回填段原文做时长校验。把界面正文顶上去
			 * 会掐掉这条回填，「优化并生成」就会因为缺段标题被判 400。
			 */
			const promptEdited = ws.prompt.trim() !== initialPrompt.trim();
			await ws.submitGeneration({
				projectStyle,
				...(promptEdited ? { prompt: ws.prompt } : {}),
				sourceRefs,
				// 追加项交给服务端在优化之后原样拼上，不进改写。
				...(supplements.length ? { promptSupplements: supplements } : {}),
				promptOptimization: {
					capabilityId: taskType ?? "studio",
					conversationTitle: promptOptimizeConversationTitle ?? undefined,
					projectId: (resolvedMediaAssetProjectId || projectId || "").trim() || undefined,
					executor: textRoute ? "route" : "codex",
					routeId: textRoute?.id,
					scopeId: promptOptimizeConversationScopeId ?? undefined,
					sessionId: promptOptimizeConversationId ?? undefined,
					model: textRoute?.model,
					// 与单条优化一致：有内联正文时不再按 ID 取，只有受保护条目才传 ID。
					referenceId: custom ? undefined : referencePrompt.trim() ? undefined : item.id,
					referenceName: custom ? "自定义参考" : item.name,
					referencePrompt,
					instructions: note || undefined,
					targetKind: kind,
					historySessionId: conversationId?.trim() || undefined,
					referencePreviousShot: canReferencePreviousShot ? referencePreviousShot : undefined,
				},
			});
		},
		[
			canReferencePreviousShot,
			canSubmitPromptOverride,
			codexPromptOptimizeAvailable,
			conversationId,
			initialPrompt,
			kind,
			preparePromptOptimizeSelection,
			projectId,
			projectStyle,
			promptOptimizeConversationId,
			promptOptimizeConversationScopeId,
			promptOptimizeConversationTitle,
			referencePreviousShot,
			rejectInvalidPrompt,
			resolvedMediaAssetProjectId,
			selectedPromptOptimizeModel?.route,
			taskType,
			toast,
			ws,
		],
	);
	const resultActions = useGeneratedResultActions({
		defaultDownloadTitle,
		mediaAssetProjectId: resolvedMediaAssetProjectId,
		mutateMediaAssets: ws.mutateMediaAssets,
		projectId,
	});
	const uploadMaterialImportAsset = useCallback(
		async (file: File, folderId?: string) => {
			const mediaAsset = await uploadMediaAsset(file, resolvedMediaAssetProjectId, folderId);
			await ws.mutateMediaAssets();
			return mediaAsset;
		},
		[resolvedMediaAssetProjectId, ws.mutateMediaAssets],
	);

	useEffect(() => {
		if (ws.kind !== kind) ws.setKind(kind);
	}, [kind, ws.kind, ws.setKind]);

	useEffect(
		() => () => {
			voicePreviewAudioRef.current?.pause();
			if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.onended = null;
			voicePreviewAudioRef.current = null;
			voicePreviewSourceCacheRef.current.clear();
		},
		[],
	);

	const modelSummary = ws.hasConfiguredRoutesForKind
		? `${displayGenerationLabelWithoutAlias(ws.selectedFamily.label)} / ${displayGenerationLabelWithoutAlias(ws.selectedVersion.label)} / ${routeProviderLabel(ws.selectedRoute)}`
		: `暂无可用${generatedKindLabel}供应商`;
	const selectedFamilyLabel = displayGenerationLabelWithoutAlias(ws.selectedFamily.label);
	const selectedFamilyBrand = generationModelBrand({
		family: ws.selectedFamily,
		route: ws.selectedRoute,
		version: ws.selectedVersion,
	});
	const modelControls = ws.hasConfiguredRoutesForKind ? (
		<div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2">
			<Select value={ws.selectedFamily.id} onValueChange={ws.updateFamily}>
				<SelectTrigger
					aria-label="模型名称"
					className={generationComposerSelectClassName("min-w-0 max-w-56 shrink")}
				>
					<GenerationBrandMark brand={selectedFamilyBrand} className="size-4 text-[0.5rem]" />
					<span>{selectedFamilyLabel}</span>
				</SelectTrigger>
				<SelectContent align="start">
					{ws.visibleFamilies.map((family) => (
						<SelectItem
							key={family.id}
							value={family.id}
							textValue={displayGenerationLabelWithoutAlias(family.label)}
						>
							<span className="flex min-w-0 items-center gap-2">
								<GenerationBrandMark
									brand={generationFamilyBrand(family)}
									className="size-4 text-[0.5rem]"
								/>
								<span className="min-w-0 truncate">
									{displayGenerationLabelWithoutAlias(family.label)}
								</span>
							</span>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<GenerationModelRoutePicker
				className="min-w-0 max-w-72 flex-1"
				routes={ws.visibleFamilyRoutes}
				selectedRoute={ws.selectedRoute}
				selectedVersion={ws.selectedVersion}
				versions={ws.visibleVersions}
				onSelect={ws.updateModelRoute}
			/>
			{ws.selectedRoute.docUrl.trim() ? (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					aria-label="打开模型文档"
					className={generationComposerToolbarGhostButtonClassName("shrink-0")}
					onClick={() => void openDocumentationUrl(ws.selectedRoute.docUrl)}
				>
					<FileText className="size-4 shrink-0 text-muted-foreground" />
					<span>文档</span>
				</Button>
			) : null}
		</div>
	) : null;
	const generationEntries = ws.orderedGenerationEntries.filter((entry) => entry.kind === kind);
	const { isReading: readingHistory, isUnavailable: historyUnavailable } =
		generationHistoryAvailability({
			error: ws.historyError,
			isLoading: ws.isLoadingHistory,
			isValidating: ws.isRefreshingHistory,
		});
	const historyEntries = historyUnavailable ? [] : generationEntries;
	useEffect(() => {
		if (kind !== "image" || styleSelectionEdited.current) return;
		const selected = selectedGenerationAssets[0];
		if (!selected) return;
		const taskId = selected.sourceTaskId || selected.taskId;
		if (styleHistoryApplied.current === (taskId || "unrecorded")) return;
		if (!taskId) {
			setProjectStyle({ mode: "none" });
			setStyleHistoryNote("原图风格未记录，本次默认不使用项目风格。");
			styleHistoryApplied.current = "unrecorded";
			return;
		}
		const entry = historyEntries.find((item) => item.id === taskId);
		if (!entry) {
			setProjectStyle({ mode: "none" });
			setStyleHistoryNote("正在查找原图风格；找到前本次不使用项目风格。");
			return;
		}
		setProjectStyle(entry.projectStyle ?? { mode: "none" });
		setStyleHistoryNote(
			entry.projectStyle ? "默认沿用原图的风格快照。" : "原图风格未记录，本次默认不使用项目风格。",
		);
		styleHistoryApplied.current = taskId;
	}, [historyEntries, kind, selectedGenerationAssets]);
	// 还没开出历史条目的生成（排队/优化/提交中，或者只是外面刚点的批量）也要说清楚「生成中」。
	const pendingSectionActivity =
		sectionGenerationActivity?.kind === "pending" ? sectionGenerationActivity : undefined;
	const historyStatus = (
		<div className="flex shrink-0 items-center gap-2 border-b border-border bg-muted/30 px-4 py-1">
			<span className="mr-auto text-xs font-semibold text-muted-foreground">生成结果</span>
			{pendingSectionActivity && !ws.isLoadingHistory ? (
				<span
					role="status"
					className="flex items-center gap-1.5 text-xs font-semibold text-info-foreground"
				>
					<Loader2 className="size-3.5 animate-spin" />
					{pendingSectionActivity.label}
				</span>
			) : null}
			{ws.isLoadingHistory ? (
				<span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
					<Loader2 className="size-3.5 animate-spin" />
					正在加载生成历史
				</span>
			) : ws.historyError ? (
				<p role="alert" className="min-w-0 text-xs text-destructive">
					生成历史加载失败，请重试。
				</p>
			) : null}
			<Button
				type="button"
				variant="ghost"
				size="icon"
				aria-label="刷新生成历史"
				title="刷新生成历史"
				disabled={readingHistory || ws.needsConversation}
				onClick={() => void ws.mutateTasks()}
			>
				<RefreshCw className="size-3.5" />
			</Button>
		</div>
	);
	const isAssetSelectionControlled = Boolean(onToggleAsset);
	// 归属类型：调用方显式优先，否则回退到由 taskType 推导（保持历史行为）。
	const resolvedSelectedAssetResourceType =
		selectedAssetResourceType ?? selectedGenerationResourceTypeForTaskType(taskType);
	const canPersistGeneratedAssetSelection = Boolean(
		projectId?.trim() && selectedAssetResourceId?.trim() && resolvedSelectedAssetResourceType,
	);
	const shouldPersistGeneratedAssetSelection =
		canPersistGeneratedAssetSelection && (!isAssetSelectionControlled || persistAssetSelection);
	const authoritativeSelectedAssetKeys = useMemo(() => {
		const baseKeys = isAssetSelectionControlled
			? Array.from(new Set(selectedAssetKeys))
			: selectedAssetKeysPersisted
				? [...selectedAssetKeys]
				: generationSelectionBaseKeys(historyEntries, selectedAssetKeys);
		for (const entry of historyEntries) {
			const taskId = taskIdFromGenerationEntryId(entry.id);
			for (const [index, asset] of (entry.assets ?? []).entries()) {
				if (
					!selectedGenerationAssets.some(
						(selected) =>
							(asset.assetId && selected.mediaAssetId === asset.assetId) ||
							(taskId &&
								taskId === (selected.sourceTaskId || selected.taskId) &&
								(asset.slotIndex ?? index) === (selected.sourceAssetIndex ?? selected.assetIndex)),
					)
				)
					continue;
				const key = generationAssetSelectionKey(asset);
				if (key && !baseKeys.includes(key)) baseKeys.push(key);
			}
		}
		return baseKeys;
	}, [
		historyEntries,
		isAssetSelectionControlled,
		selectedAssetKeys,
		selectedAssetKeysPersisted,
		selectedGenerationAssets,
	]);
	const effectiveSelectedAssetKeys = useMemo(
		() => selectionKeysWithOverrides(authoritativeSelectedAssetKeys, assetSelectionOverrides),
		[authoritativeSelectedAssetKeys, assetSelectionOverrides],
	);
	useEffect(() => {
		if (!selectedAssetKeysPersisted || isAssetSelectionControlled) return;
		const selectedKeys = new Set(authoritativeSelectedAssetKeys);
		setAssetSelectionOverrides((current) => {
			const remaining = Object.fromEntries(
				Object.entries(current).filter(([key, selected]) => selectedKeys.has(key) !== selected),
			);
			return Object.keys(remaining).length === Object.keys(current).length ? current : remaining;
		});
	}, [authoritativeSelectedAssetKeys, isAssetSelectionControlled, selectedAssetKeysPersisted]);
	const activeGenerationEntry =
		historyEntries.find((entry) => entry.id === ws.activeEntryId) ?? historyEntries[0] ?? null;
	const highlightedHistoryEntryId =
		tabbedView && currentViewMode === "edit" ? null : (activeGenerationEntry?.id ?? null);
	const renderedPromptExtras =
		typeof promptExtras === "function" ? promptExtras(ws.prompt) : promptExtras;
	const resolvedReferenceBadges =
		typeof referenceBadges === "function" ? referenceBadges(ws.prompt) : referenceBadges;
	const externalReferencePreviewAssets =
		typeof referencePreviewAssets === "function"
			? referencePreviewAssets(ws.prompt)
			: (referencePreviewAssets ?? []);
	const resolvedReferencePreviewAssets = useMemo(
		() => mergeReferencePreviewAssets(externalReferencePreviewAssets, inlineReferenceAssets),
		[externalReferencePreviewAssets, inlineReferenceAssets],
	);
	const canSelectReferenceImages =
		ws.hasConfiguredRoutesForKind && ws.selectedRoute.supportsReferenceUrls;
	const maxReferenceUrls = maxReferenceUrlsForRoute(ws.selectedRoute);
	const routeParamGroups = useMemo(() => resolveParamGroups(ws.selectedRoute), [ws.selectedRoute]);
	const sizeGroupParams = useMemo(
		() => routeParamGroups.find((group) => group.id === "size")?.params ?? [],
		[routeParamGroups],
	);
	const countGroupParams = useMemo(
		() => routeParamGroups.find((group) => group.id === "count")?.params ?? [],
		[routeParamGroups],
	);
	const otherParamGroup = useMemo(
		() => routeParamGroups.find((group) => group.id === "other") ?? null,
		[routeParamGroups],
	);
	const imageSpec = useMemo(
		() =>
			resolveImageGenerationSpec(sizeGroupParams, ws.selectedParams, ws.selectedRoute.paramCombos, {
				referenceCount: ws.referenceCount,
			}),
		[sizeGroupParams, ws.referenceCount, ws.selectedParams, ws.selectedRoute.paramCombos],
	);
	const imageSpecNormalizationUpdates = useMemo(
		() => imageGenerationSpecNormalizationUpdates(imageSpec, ws.selectedParams),
		[imageSpec, ws.selectedParams],
	);
	useEffect(() => {
		for (const update of imageSpecNormalizationUpdates) {
			ws.updateParam(update.name, update.value);
		}
	}, [imageSpecNormalizationUpdates, ws.updateParam]);
	const { generationCountControl } = useGenerationCountControl({
		hasConfiguredRoutesForKind: ws.hasConfiguredRoutesForKind,
		onParamChange: ws.updateParam,
		params: countGroupParams,
		selectedParams: ws.selectedParams,
	});
	const generationCountParamName = useMemo(
		() => countGroupParams.find((param) => param.name === "n" && param.type === "number")?.name,
		[countGroupParams],
	);
	const voicePreviewRouteIds = useMemo(() => {
		const routeIds = new Set<string>();
		if (ws.selectedRoute.kind !== "audio") return routeIds;

		routeIds.add(ws.selectedRoute.id);
		for (const route of ws.visibleFamilyRoutes) {
			if (route.kind === "audio" && route.familyId === ws.selectedRoute.familyId) {
				routeIds.add(route.id);
			}
		}
		return routeIds;
	}, [
		ws.selectedRoute.familyId,
		ws.selectedRoute.id,
		ws.selectedRoute.kind,
		ws.visibleFamilyRoutes,
	]);
	const voicePreviewAssetsByVoiceId = useMemo(() => {
		const assets = new Map<string, NonNullable<typeof ws.catalog.voicePreviews>[number]>();
		for (const preview of ws.catalog?.voicePreviews ?? []) {
			if (!voicePreviewRouteIds.has(preview.routeId)) continue;
			const current = assets.get(preview.voiceId);
			if (!current || preview.routeId === ws.selectedRoute.id) {
				assets.set(preview.voiceId, preview);
			}
		}
		return assets;
	}, [voicePreviewRouteIds, ws.catalog?.voicePreviews, ws.selectedRoute.id]);
	const previewableVoiceIds = useMemo(
		() => new Set(voicePreviewAssetsByVoiceId.keys()),
		[voicePreviewAssetsByVoiceId],
	);
	useEffect(() => {
		if (ws.selectedRoute.kind !== "audio" || voicePreviewAssetsByVoiceId.size > 0) return;
		if (voicePreviewCatalogRefreshRef.current === ws.selectedRoute.id) return;

		voicePreviewCatalogRefreshRef.current = ws.selectedRoute.id;
		void mutateSWR(generationModelsKey);
	}, [voicePreviewAssetsByVoiceId.size, ws.selectedRoute.id, ws.selectedRoute.kind]);
	const stopVoicePreview = useCallback((voiceID?: string) => {
		voicePreviewAudioRef.current?.pause();
		if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.onended = null;
		voicePreviewAudioRef.current = null;
		setPlayingVoiceId((current) => (!voiceID || current === voiceID ? null : current));
	}, []);
	const playVoicePreviewSource = useCallback(
		async (source: string, voiceID: string) => {
			stopVoicePreview();
			const audio = new Audio(source);
			audio.onended = () => {
				if (voicePreviewAudioRef.current !== audio) return;

				voicePreviewAudioRef.current = null;
				setPlayingVoiceId((current) => (current === voiceID ? null : current));
			};
			voicePreviewAudioRef.current = audio;
			try {
				await audio.play();
				setPlayingVoiceId(voiceID);
			} catch (err) {
				if (voicePreviewAudioRef.current === audio) {
					audio.onended = null;
					voicePreviewAudioRef.current = null;
				}
				setPlayingVoiceId((current) => (current === voiceID ? null : current));
				throw err;
			}
		},
		[stopVoicePreview],
	);
	const previewVoice = useCallback(
		async (voiceID: string) => {
			const normalizedVoiceID = voiceID.trim();
			if (!normalizedVoiceID) return;
			if (playingVoiceId === normalizedVoiceID) {
				stopVoicePreview(normalizedVoiceID);
				return;
			}
			if (!ws.hasConfiguredRoutesForKind || ws.selectedRoute.kind !== "audio") {
				toast.warning("当前模型不支持音色预览。");
				return;
			}
			const previewAsset = voicePreviewAssetsByVoiceId.get(normalizedVoiceID);
			if (!previewAsset) {
				toast.warning("这个音色暂无本地试听。");
				return;
			}

			const cacheKey = JSON.stringify({
				routeId: previewAsset.routeId,
				voiceId: normalizedVoiceID,
			});
			const cachedSource = voicePreviewSourceCacheRef.current.get(cacheKey);
			if (cachedSource) {
				try {
					await playVoicePreviewSource(cachedSource, normalizedVoiceID);
				} catch (err) {
					const message = errorMessage(err);
					toast.error("音色预览失败", {
						description: message || "浏览器暂时无法播放这个试听音频。",
					});
				}
				return;
			}

			setPreviewingVoiceId(normalizedVoiceID);
			try {
				const response = await previewGenerationVoice({
					routeId: previewAsset.routeId,
					voiceId: normalizedVoiceID,
				});
				const source = generationAssetSource(response.asset);
				if (!source) throw new Error("音色预览未返回可播放音频。");

				voicePreviewSourceCacheRef.current.set(cacheKey, source);
				try {
					await playVoicePreviewSource(source, normalizedVoiceID);
				} catch (err) {
					if (isPlaybackBlockedError(err)) {
						toast.warning("试听已生成", {
							description: voicePreviewPlaybackBlockedMessage,
						});
						return;
					}
					throw err;
				}
			} catch (err) {
				const message = errorMessage(err);
				toast.error("音色预览失败", {
					description: message || "这个音色暂无可播放的本地试听文件。",
				});
			} finally {
				setPreviewingVoiceId((current) => (current === normalizedVoiceID ? null : current));
			}
		},
		[
			playingVoiceId,
			playVoicePreviewSource,
			stopVoicePreview,
			voicePreviewAssetsByVoiceId,
			toast,
			ws.hasConfiguredRoutesForKind,
			ws.selectedRoute.kind,
		],
	);
	const imageSpecControlledParamNames = useMemo(
		() => new Set(imageSpec?.controlledParamNames ?? []),
		[imageSpec],
	);
	const primaryParamGroups = useMemo(
		() =>
			routeParamGroups.filter(
				(group) =>
					group.id !== "size" &&
					group.id !== "count" &&
					group.id !== "other" &&
					group.params.length === 1 &&
					group.params[0]?.type === "select" &&
					// 视频的比例/清晰度/时长/音频由共享面板统一渲染，别再画第二份。
					!(kind === "video" && isVideoSettingParam(group.params[0]?.name ?? "")),
			),
		[kind, routeParamGroups],
	);
	const renderedPrimaryParamNames = useMemo(() => {
		const names = new Set(imageSpecControlledParamNames);
		if (generationCountParamName) names.add(generationCountParamName);
		for (const group of primaryParamGroups) {
			const param = group.params[0];
			if (param) names.add(param.name);
		}
		return names;
	}, [generationCountParamName, imageSpecControlledParamNames, primaryParamGroups]);
	const secondaryRouteParams = useMemo(
		() =>
			filterImageGenerationSpecParams(
				[
					...(otherParamGroup?.params ?? []),
					...routeParamGroups.flatMap((group) =>
						group.id === "other"
							? []
							: group.params.filter((param) => !renderedPrimaryParamNames.has(param.name)),
					),
				],
				imageSpec,
			).filter((param) => !isVideoSettingParam(param.name)),
		[imageSpec, otherParamGroup, renderedPrimaryParamNames, routeParamGroups],
	);
	const primaryParamControls = useMemo(
		() =>
			primaryParamGroups.map((group) => {
				const param = group.params[0];
				if (!param) return null;

				return (
					<PrimaryParamControl
						key={`${group.id}:${param.name}`}
						label={group.label}
						param={param}
						playingVoiceId={param.name === "voiceId" ? playingVoiceId : undefined}
						previewableVoiceIds={param.name === "voiceId" ? previewableVoiceIds : undefined}
						previewingVoiceId={previewingVoiceId}
						value={ws.selectedParams[param.name]}
						onChange={(value) => ws.updateParam(param.name, value)}
						onPreviewVoice={previewVoice}
					/>
				);
			}),
		[
			previewVoice,
			playingVoiceId,
			previewableVoiceIds,
			previewingVoiceId,
			primaryParamGroups,
			ws.selectedParams,
			ws.updateParam,
		],
	);
	const secondaryParamControls = useMemo(
		() =>
			secondaryRouteParams.length > 0 ? (
				<SecondaryParamsDropdown
					label={otherParamGroup?.label}
					params={secondaryRouteParams}
					values={ws.selectedParams}
					onChange={ws.updateParam}
				/>
			) : null,
		[otherParamGroup?.label, secondaryRouteParams, ws.selectedParams, ws.updateParam],
	);
	// 视频的这几项（比例/清晰度/时长/音频）统一交给共享面板，避免和「参数」行式控件重复。
	const applyVideoParams = useCallback(
		(patch: Record<string, unknown>) => {
			for (const [name, value] of Object.entries(patch)) ws.updateParam(name, value);
		},
		[ws.updateParam],
	);
	const videoRouteParams = useMemo(
		() => routeParamGroups.flatMap((group) => group.params),
		[routeParamGroups],
	);
	const videoSettingsControl = useMemo(
		() =>
			kind === "video" && hasVideoSettingContent(videoRouteParams) ? (
				<VideoGenerationSettings
					params={videoRouteParams}
					values={ws.selectedParams}
					disabled={ws.isSubmitting}
					onChange={applyVideoParams}
				/>
			) : null,
		[applyVideoParams, kind, videoRouteParams, ws.isSubmitting, ws.selectedParams],
	);
	const previewReferenceAssets = useMemo(
		() => mergeReferencePreviewAssets(ws.selectedReferenceAssets, resolvedReferencePreviewAssets),
		[resolvedReferencePreviewAssets, ws.selectedReferenceAssets],
	);
	// 名额里被“不是自己勾的”参考占掉多少：@ 引用、内联引用和直链都算，手选的那部分由自己取消。
	const externalReferenceCount = Math.max(0, ws.referenceCount - ws.selectedReferenceAssets.length);
	const showReferencePreviewStrip = !canSelectReferenceImages || previewReferenceAssets.length > 0;
	// 软首帧只对“纯参考图”的视频路由开放：声明了首尾帧模式的地方走字段，不需要这段提示词。
	const canMarkSoftFirstFrame = supportsSoftFirstFrame(ws.selectedRoute);
	// 参考条上的 id 可能是文档图片 id，提交时用的是素材库 id 或直链，判定时两边一起看。
	const referenceIdentity = useMemo(
		() =>
			uniqueStrings([
				...ws.selectedReferenceAssetIds,
				...previewReferenceAssets.map((asset) => asset.id),
				...previewReferenceAssets.map((asset) => asset.url),
				...workspaceExtraReferenceUrls(ws.prompt),
			]),
		[previewReferenceAssets, workspaceExtraReferenceUrls, ws.prompt, ws.selectedReferenceAssetIds],
	);
	const effectiveSoftFirstFrame = useMemo(
		() => activeSoftFirstFrame(softFirstFrame, referenceIdentity, ws.selectedRoute),
		[referenceIdentity, softFirstFrame, ws.selectedRoute],
	);
	// 标记存的是“参考条上的那张”，开关要按同一套身份回落到具体素材上，否则按钮状态和徽标会对不上。
	const softFirstFrameAsset = useMemo(() => {
		if (!effectiveSoftFirstFrame) return null;

		return (
			previewReferenceAssets.find(
				(asset) =>
					asset.id === effectiveSoftFirstFrame.ref ||
					sameReferenceSource(asset.url, effectiveSoftFirstFrame.url) ||
					sameReferenceSource(asset.url, effectiveSoftFirstFrame.ref),
			) ?? null
		);
	}, [effectiveSoftFirstFrame, previewReferenceAssets]);
	const toggleSoftFirstFrame = useCallback(
		(asset: MediaAsset) => {
			const marked =
				sameReferenceSource(asset.url, softFirstFrame?.ref) ||
				sameReferenceSource(asset.url, softFirstFrame?.url) ||
				softFirstFrame?.ref === asset.id;
			if (marked) {
				setSoftFirstFrame(softFirstFrameScope, null);
				return;
			}
			const fromShot = continuityShotLabel?.trim();
			const url = referenceUrlFromGenerationSource(asset.url);
			setSoftFirstFrame(softFirstFrameScope, {
				ref: asset.id,
				...(url ? { url } : {}),
				...(fromShot ? { fromShot } : {}),
			});
		},
		[continuityShotLabel, setSoftFirstFrame, softFirstFrame, softFirstFrameScope],
	);
	// 标记复用参考条已有的徽标通道，不再加一套样式；按素材 id 与地址两路对上同一张图。
	const badgesWithSoftFirstFrame = useMemo(() => {
		if (!softFirstFrameAsset) return resolvedReferenceBadges;

		return { ...resolvedReferenceBadges, [softFirstFrameAsset.id]: softFirstFrameBadge };
	}, [resolvedReferenceBadges, softFirstFrameAsset]);
	const selectedReferenceAssetIds = useMemo(
		() => new Set(ws.selectedReferenceAssetIds),
		[ws.selectedReferenceAssetIds],
	);
	const inlineReferenceAssetIds = useMemo(
		() => new Set(inlineReferenceAssets.map((asset) => asset.id)),
		[inlineReferenceAssets],
	);
	const canAddReferenceAssetId = useCallback(
		(assetId: string) => {
			if (!maxReferenceUrls) return true;
			if (selectedReferenceAssetIds.has(assetId) || inlineReferenceAssetIds.has(assetId)) {
				return true;
			}
			if (ws.referenceCount < maxReferenceUrls) return true;

			const referenceLimitUnit = kind === "image" ? "张参考图" : "个参考素材";
			toast.warning(`当前模型最多支持 ${maxReferenceUrls} ${referenceLimitUnit}。`);
			return false;
		},
		[
			inlineReferenceAssetIds,
			kind,
			maxReferenceUrls,
			selectedReferenceAssetIds,
			toast,
			ws.referenceCount,
		],
	);
	const removePreviewReferenceAsset = useCallback(
		(asset: MediaAsset) => {
			if (selectedReferenceAssetIds.has(asset.id)) {
				ws.toggleReferenceAsset(asset);
				return;
			}

			if (inlineResultReferences.some((reference) => reference.id === asset.id)) {
				setInlineResultReferences((current) =>
					current.filter((reference) => reference.id !== asset.id),
				);
				return;
			}

			if (inlineHistoryReferences.some((reference) => reference.id === asset.id)) {
				setInlineHistoryReferences((current) =>
					current.filter((reference) => reference.id !== asset.id),
				);
				return;
			}

			if (inlineShortcutReferences.some((reference) => reference.id === asset.id)) {
				setInlineShortcutReferences((current) =>
					current.filter((reference) => reference.id !== asset.id),
				);
				return;
			}

			onRemoveReferencePreview?.(asset);
		},
		[
			inlineHistoryReferences,
			inlineResultReferences,
			inlineShortcutReferences,
			onRemoveReferencePreview,
			selectedReferenceAssetIds,
			ws,
		],
	);
	const useAssetAsReference = useCallback(
		(asset: GenerationAsset) => {
			if (!canSelectReferenceImages) {
				toast.warning(`当前供应商不支持${referenceButtonLabel}`, {
					description:
						kind === "video"
							? "请切换到支持参考素材的视频供应商后再使用参考。"
							: "请切换到支持图生图的供应商后再使用参考图。",
				});
				return;
			}

			const source = generationAssetSource(asset);
			if (!source) return;

			const mediaAssetId = mediaAssetIdFromGeneratedSource(source);
			const mediaAsset = mediaAssetId
				? ws.mediaAssets.find((item) => item.id === mediaAssetId && item.kind === "image")
				: null;
			if (mediaAsset) {
				if (!canAddReferenceAssetId(mediaAsset.id)) return;
				ws.selectReferenceAsset(mediaAsset);
			} else {
				const referenceAsset = createInlineResultReferenceAsset(asset, source);
				if (!canAddReferenceAssetId(referenceAsset.id)) return;
				setInlineResultReferences((current) =>
					current.some((item) => item.id === referenceAsset.id)
						? current
						: [...current, referenceAsset],
				);
			}

			if (!showTabbedHistory) onViewModeChange?.("edit");
			window.requestAnimationFrame(() => focusGenerationPromptEditor(rightPaneRef.current));
		},
		[
			canSelectReferenceImages,
			onViewModeChange,
			showTabbedHistory,
			toast,
			kind,
			referenceButtonLabel,
			canAddReferenceAssetId,
			ws.mediaAssets,
			ws.selectReferenceAsset,
		],
	);
	const setGeneratedAssetSelectionOverride = useCallback(
		(selectionKey: string, selected: boolean) => {
			setAssetSelectionOverrides((current) => {
				const next = { ...current, [selectionKey]: selected };
				if (selected) {
					for (const entry of generationEntries) {
						for (const asset of entry.assets ?? []) {
							if (asset.kind !== kind) continue;
							const key = generationAssetSelectionKey(asset);
							if (key && key !== selectionKey) next[key] = false;
						}
					}
				}
				return next;
			});
			if (selected) syncedDocumentSelectionKeysRef.current.add(selectionKey);
			else syncedDocumentSelectionKeysRef.current.delete(selectionKey);
		},
		[generationEntries, kind],
	);
	const persistGeneratedAssetSelection = useCallback(
		async (
			asset: GenerationAsset,
			selected: boolean,
			sourceType: "edited" | "generated" = "generated",
		) => {
			const persistTarget = resolveGeneratedAssetTaskSlot(asset, generationEntries);
			const sourceEntry =
				generationEntries.find((entry) => entry.assets?.includes(asset)) ??
				generationEntries.find(
					(entry) =>
						persistTarget && taskIdFromGenerationEntryId(entry.id) === persistTarget.taskId,
				);
			const resolvedSourceType =
				sourceType === "generated" && sourceEntry && isImportedMaterialEntry(sourceEntry)
					? "imported"
					: sourceType;
			const mediaAssetId = asset.assetId?.trim();
			const normalizedProjectId = projectId?.trim();
			const resourceId = selectedAssetResourceId?.trim();
			const resourceType = resolvedSelectedAssetResourceType;
			const selectableKind = isSelectableGenerationAssetKind(asset.kind);
			if (
				!normalizedProjectId ||
				!resourceId ||
				!selectableKind ||
				(!mediaAssetId && !persistTarget) ||
				!resourceType
			) {
				// 新历史优先使用稳定的素材 ID；旧历史回退到任务槽位。
				// 两者都缺失时显式失败，避免只更新弹窗勾选而不回流资源列表。
				if (
					normalizedProjectId &&
					resourceId &&
					resourceType &&
					selectableKind &&
					!mediaAssetId &&
					!persistTarget
				) {
					warnSkippedAssetSelectionPersistence(asset, { resourceId, resourceType });
					toast.error("图片选择保存失败：历史记录缺少资源 ID。");
				}
				return false;
			}

			const persistedTitle = asset.title?.trim() || selectedAssetTitle?.trim() || undefined;

			try {
				const selectedRecord = !selected
					? selectedGenerationAssets.find(
							(item) =>
								Boolean(mediaAssetId && item.mediaAssetId === mediaAssetId) ||
								Boolean(
									persistTarget &&
									(item.sourceTaskId || item.taskId) === persistTarget.taskId &&
									(item.sourceAssetIndex ?? item.assetIndex) === persistTarget.slotIndex,
								),
						)
					: undefined;
				if (selectedRecord) {
					const result = await deleteSelectedGenerationAsset(
						normalizedProjectId,
						selectedRecord.id,
					);
					if (!result.deleted) throw new Error("主图已变化，请刷新后重试。");
					try {
						await removeSelectedGenerationAssetFromCache(
							normalizedProjectId,
							selectedRecord.id,
							mutateSWRCache,
						);
					} catch {
						toast.error("主图已取消，但界面刷新失败，请刷新页面核对。");
					}
					void ws.mutateTasks();
					refreshSelectedGenerationAssetDependents(normalizedProjectId, undefined, mutateSWRCache);
					onAssetSelectionPersisted?.();
					return true;
				}
				const response = await updateSelectedGenerationAsset(normalizedProjectId, {
					...(!mediaAssetId && persistTarget
						? {
								assetIndex: persistTarget.slotIndex,
								sourceAssetIndex: persistTarget.slotIndex,
								sourceTaskId: persistTarget.taskId,
								taskId: persistTarget.taskId,
							}
						: {}),
					base64: asset.base64,
					kind: asset.kind,
					mediaAssetId,
					mimeType: asset.mimeType,
					resourceId,
					resourceTitle: selectedAssetTitle?.trim() || asset.title?.trim() || undefined,
					resourceType,
					selected,
					sourceDocumentId: selectedAssetSourceDocumentId?.trim() || undefined,
					sourceType: resolvedSourceType,
					title: persistedTitle,
					url: asset.url,
				});
				if (!selected && !response.deleted) throw new Error("主图已变化，请刷新后重试。");
				if (selected && !response.asset) throw new Error("服务器未返回主图，请刷新后重试。");
				void ws.mutateTasks();
				refreshSelectedGenerationAssetDependents(
					normalizedProjectId,
					response.asset,
					mutateSWRCache,
				);
				onAssetSelectionPersisted?.();
				return true;
			} catch (err) {
				const message = err instanceof Error ? err.message : "已选资源保存失败。";
				toast.error(message);
				return false;
			}
		},
		[
			generationEntries,
			projectId,
			selectedAssetResourceId,
			selectedAssetSourceDocumentId,
			selectedGenerationAssets,
			selectedAssetTitle,
			resolvedSelectedAssetResourceType,
			onAssetSelectionPersisted,
			toast,
			mutateSWRCache,
			ws.mutateTasks,
		],
	);
	const toggleGeneratedAsset = useCallback(
		(asset: GenerationAsset, selected: boolean) => {
			const selectionKey = generationAssetSelectionKey(asset);
			const previousSelected = selectionKey
				? effectiveSelectedAssetKeys.includes(selectionKey)
				: false;
			const persistRequestId =
				selectionKey && shouldPersistGeneratedAssetSelection
					? (assetSelectionPersistRequestIdsRef.current[selectionKey] ?? 0) + 1
					: null;
			if (selectionKey) {
				if (persistRequestId !== null) {
					assetSelectionPersistRequestIdsRef.current[selectionKey] = persistRequestId;
				}
				setGeneratedAssetSelectionOverride(selectionKey, selected);
			}

			onToggleAsset?.(asset, selected);
			if (shouldPersistGeneratedAssetSelection) {
				void persistGeneratedAssetSelection(asset, selected).then((persisted) => {
					if (persisted || !selectionKey || persistRequestId === null) return;
					if (assetSelectionPersistRequestIdsRef.current[selectionKey] !== persistRequestId) return;

					delete assetSelectionPersistRequestIdsRef.current[selectionKey];
					setGeneratedAssetSelectionOverride(selectionKey, previousSelected);
					onToggleAsset?.(asset, previousSelected);
				});
			}
		},
		[
			effectiveSelectedAssetKeys,
			onToggleAsset,
			persistGeneratedAssetSelection,
			setGeneratedAssetSelectionOverride,
			shouldPersistGeneratedAssetSelection,
		],
	);
	const confirmMaterialAssets = useCallback(
		async (selectedAssets: MediaAsset[]) => {
			let lastEntryId: string | null = null;
			let existingCount = 0;
			const assetsToImport: MediaAsset[] = [];

			for (const asset of selectedAssets) {
				if (asset.kind !== materialImportAssetKind) continue;

				const existing = findImportedMaterialAsset(generationEntries, asset);
				if (existing) {
					existingCount += 1;
					lastEntryId = existing.entry.id;
					continue;
				}

				assetsToImport.push(asset);
			}

			let addedCount = 0;
			try {
				const importedTasks =
					assetsToImport.length > 0
						? await ws.importMediaAssetsToHistory(assetsToImport, {
								assetTitle: selectedAssetTitle?.trim() || undefined,
							})
						: [];
				addedCount = importedTasks.length;
				lastEntryId = importedTasks.at(-1)?.id ?? lastEntryId;

				if (lastEntryId) ws.setActiveEntryId(lastEntryId);
				if (tabbedView) onViewModeChange?.("history");
				onMaterialLibraryImportOpenChange?.(false);

				toast.success(addedCount > 0 ? "已加入生成记录" : "生成记录未变化", {
					description: materialSelectionToastDescription({
						addedCount,
						existingCount,
						totalCount: selectedAssets.length,
					}),
				});
			} catch (error) {
				toast.error("导入失败", {
					description: apiErrorMessage(
						error,
						`素材库${materialImportAssetKindLabel(materialImportAssetKind)}加入生成记录失败。`,
					),
				});
			}
		},
		[
			generationEntries,
			materialImportAssetKind,
			onMaterialLibraryImportOpenChange,
			onViewModeChange,
			selectedAssetTitle,
			tabbedView,
			toast,
			ws.importMediaAssetsToHistory,
			ws.setActiveEntryId,
		],
	);
	const generatedAssetToggleHandler =
		onToggleAsset || canPersistGeneratedAssetSelection ? toggleGeneratedAsset : undefined;

	useEffect(() => {
		if (historyUnavailable) return;
		if (
			selectedAssetKeysPersisted ||
			isAssetSelectionControlled ||
			!projectId?.trim() ||
			selectedAssetKeys.length === 0
		)
			return;

		const selectedKeys = new Set(selectedAssetKeys);
		for (const entry of generationEntries) {
			for (const asset of entry.assets ?? []) {
				if (asset.kind !== "image" || asset.selected) continue;

				const selectionKey = generationAssetSelectionKey(asset);
				if (!selectionKey || !selectedKeys.has(selectionKey)) continue;
				if (selectionKey in assetSelectionOverrides) continue;
				if (syncedDocumentSelectionKeysRef.current.has(selectionKey)) continue;

				const persistRequestId =
					(assetSelectionPersistRequestIdsRef.current[selectionKey] ?? 0) + 1;
				assetSelectionPersistRequestIdsRef.current[selectionKey] = persistRequestId;
				syncedDocumentSelectionKeysRef.current.add(selectionKey);
				void persistGeneratedAssetSelection(asset, true).then((persisted) => {
					if (persisted) return;
					if (assetSelectionPersistRequestIdsRef.current[selectionKey] !== persistRequestId) return;

					delete assetSelectionPersistRequestIdsRef.current[selectionKey];
					syncedDocumentSelectionKeysRef.current.delete(selectionKey);
				});
			}
		}
	}, [
		assetSelectionOverrides,
		generationEntries,
		historyUnavailable,
		isAssetSelectionControlled,
		persistGeneratedAssetSelection,
		projectId,
		selectedAssetKeys,
		selectedAssetKeysPersisted,
	]);
	const releaseEditingImageObjectUrl = useCallback(() => {
		if (!editingImageObjectUrlRef.current) return;
		URL.revokeObjectURL(editingImageObjectUrlRef.current);
		editingImageObjectUrlRef.current = null;
	}, []);
	const openImageEditor = useCallback(
		async (entry: GenerationEntry, asset: GenerationAsset) => {
			if (asset.kind !== "image") return;
			const source = generationAssetSource(asset);
			if (!source) {
				toast.error("无法编辑图片", { description: "找不到可编辑的图片源。" });
				return;
			}
			const editableSource = sameOriginDevApiSource(source);
			const requestId = editingImageRequestIdRef.current + 1;
			editingImageRequestIdRef.current = requestId;
			releaseEditingImageObjectUrl();
			let editorSource = editableSource;
			try {
				const file = await generationAssetFile(
					asset,
					editableSource,
					asset.title?.trim() || "编辑图片.png",
				);
				if (editingImageRequestIdRef.current !== requestId) return;
				const objectUrl = URL.createObjectURL(file);
				editingImageObjectUrlRef.current = objectUrl;
				editorSource = objectUrl;
			} catch {
				if (editingImageRequestIdRef.current !== requestId) return;
			}
			setEditingImageTarget({ asset, entry, source: editorSource });
		},
		[releaseEditingImageObjectUrl, toast],
	);
	const closeImageEditor = useCallback(
		(open: boolean) => {
			if (open) return;
			editingImageRequestIdRef.current += 1;
			setEditingImageTarget(null);
			releaseEditingImageObjectUrl();
		},
		[releaseEditingImageObjectUrl],
	);
	const saveEditedImage = useCallback(
		async (result: ImageStickerEditorSaveResult) => {
			if (!editingImageTarget) return;
			const baseTitle =
				editingImageTarget.asset.title?.trim() || selectedAssetTitle?.trim() || "编辑图片";
			const editedTitle = `${baseTitle} 编辑版`;
			try {
				const file = renameFile(result.file, `${editedTitle}.png`, result.mimeType);
				const mediaAsset = await uploadMediaAsset(file, resolvedMediaAssetProjectId);
				await ws.mutateMediaAssets();
				const importedTasks = await ws.importMediaAssetsToHistory([mediaAsset], {
					assetTitle: editedTitle,
					prompt: editingImageTarget.entry.prompt,
				});
				const editedTask = importedTasks.at(-1);
				if (editedTask?.id) ws.setActiveEntryId(editedTask.id);
				setEditingImageTarget(null);
				releaseEditingImageObjectUrl();
				toast.success("已保存编辑版", { description: "编辑后的图片已加入历史记录。" });
			} catch (error) {
				toast.error("保存失败", {
					description: apiErrorMessage(error, "编辑图片上传失败。"),
				});
				throw error;
			}
		},
		[
			editingImageTarget,
			releaseEditingImageObjectUrl,
			resolvedMediaAssetProjectId,
			selectedAssetTitle,
			toast,
			ws,
		],
	);
	const toggleShortcutReference = useCallback(
		(asset: MediaAsset) => {
			if (!canSelectReferenceImages) {
				toast.warning(`当前供应商不支持${referenceButtonLabel}`, {
					description:
						kind === "video"
							? "请切换到支持参考素材的视频供应商后再使用参考。"
							: "请切换到支持图生图的供应商后再使用参考图。",
				});
				return;
			}
			if (!ws.selectableReferenceKinds.has(asset.kind)) return;
			if (
				!inlineShortcutReferences.some((reference) => reference.id === asset.id) &&
				!canAddReferenceAssetId(asset.id)
			) {
				return;
			}

			setInlineShortcutReferences((current) =>
				current.some((reference) => reference.id === asset.id)
					? current.filter((reference) => reference.id !== asset.id)
					: [...current, asset],
			);
		},
		[
			canAddReferenceAssetId,
			canSelectReferenceImages,
			inlineShortcutReferences,
			kind,
			referenceButtonLabel,
			toast,
			ws.selectableReferenceKinds,
		],
	);

	useEffect(() => {
		if (historyEntries.length === 0) return;
		if (ws.activeEntryId && historyEntries.some((entry) => entry.id === ws.activeEntryId)) return;

		ws.setActiveEntryId(historyEntries[0].id);
	}, [historyEntries, ws.activeEntryId, ws.setActiveEntryId]);

	useEffect(() => () => releaseEditingImageObjectUrl(), [releaseEditingImageObjectUrl]);

	useEffect(() => {
		if (!historyUnavailable) onHistoryCountChange?.(historyEntries.length);
	}, [historyEntries.length, historyUnavailable, onHistoryCountChange]);

	useEffect(() => {
		if (tabbedView) return;
		if (!activeGenerationEntry) return;
		if (syncedPromptEntryIdRef.current === activeGenerationEntry.id) return;

		syncedPromptEntryIdRef.current = activeGenerationEntry.id;
		ws.setPrompt(
			activeGenerationEntry.projectStyleBasePrompt ?? entryPromptText(activeGenerationEntry),
		);
	}, [activeGenerationEntry, tabbedView, ws.setPrompt]);

	useEffect(() => {
		if (!historyUnavailable) syncGenerationEntries(historyEntries);
	}, [historyEntries, historyUnavailable, syncGenerationEntries]);

	useEffect(() => {
		if (historyUnavailable) return;
		const asset = pendingDefaultSelectedAssetRef.current;
		if (!asset) return;

		pendingDefaultSelectedAssetRef.current = null;
		if (!generatedAssetToggleHandler || effectiveSelectedAssetKeys.length > 0) return;

		generatedAssetToggleHandler(asset, true);
	}, [effectiveSelectedAssetKeys.length, generatedAssetToggleHandler, historyUnavailable]);

	const deleteEntry = useCallback(
		async (entry: GenerationEntry) => {
			const deleted = await ws.deleteGenerationEntry(entry.id);
			if (!deleted) return;

			clearDeletedEntry(entry);
		},
		[clearDeletedEntry, ws.deleteGenerationEntry],
	);
	const deleteEntryAsset = useCallback(
		async (entry: GenerationEntry, _asset: GenerationAsset, assetIndex: number) => {
			if (isImportedMaterialEntry(entry)) {
				await deleteEntry(entry);
				return;
			}

			try {
				const deleted = await ws.deleteGenerationEntryAsset(entry.id, assetIndex);
				if (!deleted) {
					toast.error("删除失败", { description: `找不到可删除的生成${mediaKindLabel}。` });
				}
			} catch (error) {
				toast.error("删除失败", {
					description: apiErrorMessage(error, `生成${mediaKindLabel}删除失败。`),
				});
			}
		},
		[deleteEntry, mediaKindLabel, toast, ws.deleteGenerationEntryAsset],
	);
	const deleteEntryAssetPlaceholder = useCallback(
		async (entry: GenerationEntry, assetIndex: number) => {
			try {
				const deleted = await ws.deleteGenerationEntryAssetPlaceholder(entry.id, assetIndex);
				if (!deleted) {
					toast.error("删除失败", { description: `找不到可删除的生成${mediaKindLabel}。` });
				}
			} catch (error) {
				toast.error("删除失败", {
					description: apiErrorMessage(error, `生成${mediaKindLabel}删除失败。`),
				});
			}
		},
		[mediaKindLabel, toast, ws.deleteGenerationEntryAssetPlaceholder],
	);

	const selectHistoryEntry = useCallback(
		(entry: GenerationEntry) => {
			ws.setActiveEntryId(entry.id);
			if (kind === "image") {
				setProjectStyle(entry.projectStyle ?? { mode: "none" });
				setStyleHistoryNote(
					entry.projectStyle ? "沿用原图的风格快照。" : "原图风格未记录，本次默认不使用项目风格。",
				);
				styleSelectionEdited.current = true;
			}
			if (tabbedView) {
				onViewModeChange?.("history");
				return;
			}

			syncedPromptEntryIdRef.current = entry.id;
			ws.setPrompt(entry.projectStyleBasePrompt ?? entryPromptText(entry));
		},
		[kind, onViewModeChange, tabbedView, ws.setActiveEntryId, ws.setPrompt],
	);

	const useHistoryPrompt = useCallback(
		(entry: GenerationEntry) => {
			const prompt = entry.projectStyleBasePrompt ?? entryPromptText(entry);
			if (kind === "image") {
				setProjectStyle(entry.projectStyle ?? { mode: "none" });
				setStyleHistoryNote(
					entry.projectStyle ? "沿用原图的风格快照。" : "原图风格未记录，本次默认不使用项目风格。",
				);
				styleSelectionEdited.current = true;
			}
			syncedPromptEntryIdRef.current = entry.id;
			setInlineHistoryReferences(historyReferencePreviewAssetsFromEntry(entry));
			ws.setPrompt(prompt);
			if (!showTabbedHistory) onViewModeChange?.("edit");
			window.requestAnimationFrame(() => focusGenerationPromptEditor(rightPaneRef.current));
		},
		[kind, onViewModeChange, showTabbedHistory, ws.setPrompt],
	);
	const promptSlashItems = ws.promptInsertItems;
	const promptEditorClassName = showTabbedHistory
		? generationComposerPromptInputFillClassName
		: generationComposerPromptInputClassName;

	const promptEditor = renderPromptEditor ? (
		renderPromptEditor({
			value: ws.prompt,
			placeholder: resolvedPromptPlaceholder,
			onChange: ws.setPrompt,
			onInsertItem: ws.addPromptSource,
			className: promptEditorClassName,
			slashItems: promptSlashItems,
		})
	) : (
		<PromptEditor
			value={ws.prompt}
			onChange={ws.setPrompt}
			onInsertItem={ws.addPromptSource}
			placeholder={resolvedPromptPlaceholder}
			className={promptEditorClassName}
			slashItems={promptSlashItems}
		/>
	);
	const showSidebarHistory = !tabbedView;
	const editorResultEntries =
		!showTabbedHistory && showHistoryResult && activeGenerationEntry ? [activeGenerationEntry] : [];
	const editorPane = (
		<section
			ref={rightPaneRef}
			aria-label="编辑"
			className={cn(
				showTabbedHistory
					? "h-full min-h-0 min-w-0 bg-card"
					: "grid h-full min-h-0 min-w-0 bg-card",
			)}
			style={
				showTabbedHistory
					? undefined
					: {
							gridTemplateRows: "minmax(0, 1fr) auto",
						}
			}
		>
			{showTabbedHistory ? null : (
				<section className="flex min-h-0 min-w-0 flex-col bg-card">
					<div className="min-h-0 flex-1 overflow-hidden px-4">
						<GenerationResultGallery
							emptyText={currentViewMode === "edit" ? "" : resolvedEmptyResultText}
							entries={editorResultEntries}
							kind={kind}
							pendingActivity={pendingSectionActivity}
							selectedAssetKeys={effectiveSelectedAssetKeys}
							onSaveAsset={resultActions.saveAsset}
							onToggleAsset={generatedAssetToggleHandler}
							onUseAssetAsReference={useAssetAsReference}
							savedAssetKeys={resultActions.savedKeys}
							savingAssetKeys={resultActions.savingKeys}
						/>
					</div>
				</section>
			)}

			<MediaGenerationInputPanel
				canSelectReferenceImages={canSelectReferenceImages}
				canCopyPrompt={Boolean(ws.fullPrompt.trim())}
				canSubmit={ws.canSubmit}
				error={ws.error}
				fillHeight={showTabbedHistory}
				generationCountControl={generationCountControl}
				imageSpecControl={
					// 视频的大小/比例/清晰度统一由「生成设置」共享面板渲染，
					// 这里再画一份就是底部工具栏重复（16:9 + 768p + 摘要三份）。
					imageSpec && kind !== "video" ? (
						<ImageGenerationSpecControl
							label="图片大小"
							showSizePreview={kind === "image"}
							spec={imageSpec}
							onChange={ws.updateParam}
						/>
					) : null
				}
				isSubmitting={ws.isSubmitting}
				modelControls={modelControls}
				modelSummary={modelSummary}
				previewReferenceAssets={previewReferenceAssets}
				referenceDisabledMessage={
					referenceCapabilityOf(ws.selectedRoute) === "unknown"
						? "参考能力未验证；提交时会传入所选素材，上游可能拒绝。"
						: undefined
				}
				referenceWarning={
					referenceCapabilityOf(ws.selectedRoute) === "unknown"
						? "参考能力未验证；会尝试一次并展示上游结果。"
						: undefined
				}
				primaryParamControls={primaryParamControls}
				promptActions={
					showTabbedHistory ? (
						<Button
							type="button"
							variant="outline"
							size="sm"
							aria-label={promptExpanded ? "还原提示词区域" : "放大提示词区域"}
							title={promptExpanded ? "还原提示词区域" : "放大提示词区域"}
							aria-pressed={promptExpanded}
							className={generationComposerToolbarButtonClassName(
								"w-[var(--generation-control-height)] px-0",
							)}
							onClick={togglePromptExpanded}
						>
							{promptExpanded ? <Minimize2 /> : <Maximize2 />}
						</Button>
					) : null
				}
				promptHistoryControl={
					optimizationHistoryScope ? (
						<PromptOptimizationHistory
							key={JSON.stringify(optimizationHistoryScope)}
							scope={optimizationHistoryScope}
							currentPrompt={ws.prompt}
							initialPrompt={initialPrompt}
							onApply={ws.setPrompt}
						/>
					) : null
				}
				promptOptimizeControl={
					<PromptOptimizeControl
						styleEditorOpen={styleEditorOpen}
						projectStyleControl={
							kind === "image" && resolvedMediaAssetProjectId ? (
								<>
									<ProjectStylePicker
										compact
										projectId={resolvedMediaAssetProjectId}
										onEditorOpenChange={setStyleEditorOpen}
										value={projectStyle}
										onChange={(selection) => {
											styleSelectionEdited.current = true;
											setProjectStyle(selection);
											setStyleHistoryNote("");
										}}
										supportsReferences={
											canSelectReferenceImages &&
											referenceCapabilityOf(ws.selectedRoute) !== "unknown" &&
											referenceCapabilityOf(ws.selectedRoute) !== "unsupported"
										}
										supplements={[
											...appendItemIds
												.flatMap(
													(id) => ws.promptReferenceItems.find((item) => item.id === id) ?? [],
												)
												.map((item) => ({ referencePrompt: item.prompt })),
											...(appendText.trim() ? [{ referencePrompt: appendText }] : []),
										]}
									/>
									{styleHistoryNote ? (
										<p className="text-xs text-muted-foreground">{styleHistoryNote}</p>
									) : null}
								</>
							) : undefined
						}
						appendItemIds={appendItemIds}
						appendText={appendText}
						onAppendItemIdsChange={setAppendItemIds}
						onAppendTextChange={setAppendText}
						allowEmptyReference={kind === "video"}
						canOptimize={canOptimizePrompt}
						onCancel={
							promptOptimizeDelegate && promptOptimizeTargetKey
								? () => promptOptimizeDelegate.cancel(promptOptimizeTargetKey)
								: cancelLocalPromptOptimize
						}
						optimizingStartedAt={
							promptOptimizeDelegate && promptOptimizeTargetKey
								? promptOptimizeDelegate.startedAt(promptOptimizeTargetKey)
								: undefined
						}
						canGenerate={canSubmitWithPromptOptimization}
						canReferencePreviousShot={canReferencePreviousShot}
						codexAvailable={codexPromptOptimizeAvailable}
						disabled={ws.isSubmitting}
						isOptimizing={isPromptOptimizing}
						items={ws.promptReferenceItems}
						modelOptions={promptOptimizeModelOptions}
						onOptimize={handlePromptOptimizeSelect}
						onOptimizeAndSubmit={handlePromptOptimizeAndSubmitSelect}
						onReferencePreviousShotChange={setReferencePreviousShot}
						onSelectModel={setSelectedPromptOptimizeRouteId}
						referencePreviousShot={referencePreviousShot}
						selectedModelRouteId={selectedPromptOptimizeModel?.id}
					/>
				}
				referenceButtonLabel={referenceButtonLabel}
				promptEditor={promptEditor}
				promptExtras={renderedPromptExtras}
				referenceBadges={badgesWithSoftFirstFrame}
				firstFrameAssetId={softFirstFrameAsset?.id ?? effectiveSoftFirstFrame?.ref}
				onToggleFirstFrame={canMarkSoftFirstFrame ? toggleSoftFirstFrame : undefined}
				requiresReference={false}
				secondaryParamControls={secondaryParamControls}
				videoSettingsControl={videoSettingsControl}
				showReferencePreviewStrip={showReferencePreviewStrip}
				submitLabel={resolvedSubmitLabel}
				submitTone={kind === "video" ? "video" : "image"}
				onCopyPrompt={() => void resultActions.copyText(ws.fullPrompt, "没有可复制的完整提示词")}
				onOpenReferenceDialog={() => setReferenceDialogOpen(true)}
				promptLibraryButton={
					<PromptLibraryTrigger onInsert={(text) => ws.setPrompt(appendPrompt(ws.prompt, text))} />
				}
				onRemoveReferencePreview={removePreviewReferenceAsset}
			/>
		</section>
	);

	return (
		<form
			ref={workspaceRef}
			onSubmit={handleWorkspaceSubmit}
			className={cn(
				showTabbedHistory
					? "relative grid h-full min-h-0 bg-card text-card-foreground"
					: showSidebarHistory
						? "relative grid h-full min-h-0 grid-rows-[minmax(13rem,34%)_minmax(0,1fr)] bg-card text-card-foreground lg:grid-cols-[var(--generation-history-width)_var(--generation-history-resize-width)_minmax(0,1fr)] lg:grid-rows-none"
						: "relative grid h-full min-h-0 bg-card text-card-foreground",
				className,
			)}
			style={
				{
					"--generation-history-resize-width": `${historyResizeHandleWidth}px`,
					"--generation-history-width": `${historyWidth}px`,
					"--generation-input-panel-height": `${inputPanelHeight}px`,
					...(showTabbedHistory
						? {
								gridTemplateRows: promptExpanded
									? "minmax(0, 1fr)"
									: `minmax(0, 1fr) ${resizeHandleHeight}px var(--generation-input-panel-height)`,
							}
						: {}),
				} as React.CSSProperties
			}
		>
			{showTabbedHistory ? (
				<>
					{!promptExpanded && (
						<>
							<section
								aria-label="历史记录"
								className="flex h-full min-h-0 min-w-0 flex-col bg-card"
							>
								{(!showMaterialLibraryImportCard || historyUnavailable) && historyStatus}
								{!historyUnavailable && (
									<HistoryGenerationList
										activeEntryId={highlightedHistoryEntryId}
										deletedAssetPlaceholderCounts={ws.deletedAssetPlaceholderCounts}
										deletingEntryIds={ws.deletingEntryIds}
										defaultSourceLabel={defaultHistorySourceLabel}
										entries={historyEntries}
										kind={kind}
										pendingActivity={pendingSectionActivity}
										deletingAssetKeys={ws.deletingAssetKeys}
										selectedAssetKeys={effectiveSelectedAssetKeys}
										onDeleteEntry={deleteEntry}
										onDeleteAsset={deleteEntryAsset}
										onDeletePlaceholder={deleteEntryAssetPlaceholder}
										onCopyPrompt={resultActions.copyPrompt}
										onOpenMaterialLibrary={
											showMaterialLibraryImportCard && onMaterialLibraryImportOpenChange
												? () => onMaterialLibraryImportOpenChange(true)
												: undefined
										}
										onEditAsset={openImageEditor}
										onSaveAsset={resultActions.saveAsset}
										onSelectEntry={selectHistoryEntry}
										onToggleAsset={generatedAssetToggleHandler}
										onUseAssetAsReference={useAssetAsReference}
										onUsePrompt={useHistoryPrompt}
										savedAssetKeys={resultActions.savedKeys}
										savingAssetKeys={resultActions.savingKeys}
										variant="list"
									/>
								)}
							</section>
							<div
								role="separator"
								aria-label="调整提示词区域高度"
								aria-orientation="horizontal"
								aria-valuemax={Math.round(inputPanelMaxHeight)}
								aria-valuemin={inputPanelMinHeight}
								aria-valuenow={Math.round(inputPanelHeight)}
								tabIndex={0}
								title="拖动调整提示词区域高度，双击放大/还原提示词"
								className="group relative z-10 flex h-2.5 cursor-row-resize touch-none items-center justify-center bg-card focus-visible:outline-2 focus-visible:outline-ring"
								onDoubleClick={togglePromptExpanded}
								onPointerDown={startInputPanelResize}
								onKeyDown={(event) => {
									if (event.key === "ArrowUp") {
										event.preventDefault();
										nudgeInputPanelHeight(resizeKeyboardStep);
									}
									if (event.key === "ArrowDown") {
										event.preventDefault();
										nudgeInputPanelHeight(-resizeKeyboardStep);
									}
								}}
							>
								<span className="h-px w-full bg-border transition-colors group-hover:bg-muted-foreground/70" />
								<span className="pointer-events-none absolute h-1 w-10 rounded-full bg-muted-foreground/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
							</div>
						</>
					)}
					{editorPane}
				</>
			) : (
				<>
					{showSidebarHistory ? (
						<>
							<section className="flex min-h-0 min-w-0 flex-col border-b border-border bg-card lg:border-b-0">
								{historyStatus}
								{!historyUnavailable && (
									<HistoryGenerationList
										activeEntryId={highlightedHistoryEntryId}
										deletingEntryIds={ws.deletingEntryIds}
										defaultSourceLabel={defaultHistorySourceLabel}
										entries={historyEntries}
										kind={kind}
										pendingActivity={pendingSectionActivity}
										selectedAssetKeys={effectiveSelectedAssetKeys}
										onDeleteEntry={deleteEntry}
										onCopyPrompt={resultActions.copyPrompt}
										onSelectEntry={selectHistoryEntry}
									/>
								)}
							</section>

							<div
								role="separator"
								aria-label="调整历史生成宽度"
								aria-orientation="vertical"
								aria-valuemax={historyPanelWidth.max}
								aria-valuemin={historyPanelWidth.min}
								aria-valuenow={Math.round(historyWidth)}
								tabIndex={0}
								className="group relative z-10 -mx-[5.5px] hidden w-3 cursor-col-resize touch-none items-stretch justify-center bg-transparent lg:flex"
								onPointerDown={startHistoryResize}
								onKeyDown={(event) => {
									if (event.key === "ArrowLeft") {
										event.preventDefault();
										nudgeHistoryWidth(-resizeKeyboardStep);
									}
									if (event.key === "ArrowRight") {
										event.preventDefault();
										nudgeHistoryWidth(resizeKeyboardStep);
									}
								}}
							>
								<span className="h-full w-px bg-border transition-colors group-hover:bg-muted-foreground/70" />
							</div>
						</>
					) : null}

					{editorPane}
				</>
			)}

			<MediaGenerationWorkspaceDialogs
				externalReferenceCount={externalReferenceCount}
				generationEntries={historyEntries}
				inlineReferenceAssetIds={inlineShortcutReferenceIds}
				referenceBadges={badgesWithSoftFirstFrame}
				referenceDialogOpen={referenceDialogOpen}
				referencePreviews={previewReferenceAssets}
				referenceShortcutGroups={referenceShortcutGroups}
				workspace={ws}
				onReferenceDialogOpenChange={setReferenceDialogOpen}
				onRemoveReference={removePreviewReferenceAsset}
				onToggleInlineReference={toggleShortcutReference}
			/>
			{onMaterialLibraryImportOpenChange ? (
				<MaterialLibraryImportDialog
					assetKind={materialImportAssetKind}
					confirmLabel={showMaterialLibraryImportCard ? "加入生成列表" : undefined}
					confirming={ws.isImportingMediaAssets}
					mediaAssets={ws.mediaAssets}
					open={Boolean(materialLibraryImportOpen)}
					onOpenChange={onMaterialLibraryImportOpenChange}
					onRefreshAssets={() => {
						void ws.mutateMediaAssets();
					}}
					onUploadAsset={uploadMaterialImportAsset}
					onConfirmSelection={confirmMaterialAssets}
				/>
			) : null}
			<ImageStickerEditorDialog
				open={Boolean(editingImageTarget)}
				source={editingImageTarget?.source ?? ""}
				title={editingImageTarget?.asset.title?.trim() || "图片编辑工作台"}
				onOpenChange={closeImageEditor}
				onSave={saveEditedImage}
			/>
		</form>
	);
};

const inlineReferenceTimestamp = "1970-01-01T00:00:00.000Z";

type MaterialImportAssetKind = Extract<MediaAsset["kind"], "image" | "video">;

const materialImportAssetKindForGenerationKind = (kind: GenerationKind): MaterialImportAssetKind =>
	kind === "video" ? "video" : "image";

const materialImportAssetKindLabel = (kind: MaterialImportAssetKind) =>
	kind === "video" ? "视频" : "图片";

const generationSelectionBaseKeys = (entries: GenerationEntry[], selectedAssetKeys: string[]) => {
	const keys = new Set(selectedAssetKeys);
	for (const entry of entries) {
		for (const asset of entry.assets ?? []) {
			if (!asset.selected) continue;
			const key = generationAssetSelectionKey(asset);
			if (key) keys.add(key);
		}
	}
	return Array.from(keys);
};

const selectionKeysWithOverrides = (
	selectedAssetKeys: string[],
	overrides: Record<string, boolean>,
) => {
	const keys = new Set(selectedAssetKeys);
	for (const [key, selected] of Object.entries(overrides)) {
		if (selected) keys.add(key);
		else keys.delete(key);
	}
	return Array.from(keys);
};

const renameFile = (file: File, filename: string, mimeType: string) => {
	const sanitizedFilename = sanitizeEditedImageFilename(filename);
	if (file.name === sanitizedFilename && file.type === mimeType) return file;
	return new File([file], sanitizedFilename, { type: mimeType || file.type || "image/png" });
};

const sanitizeEditedImageFilename = (value: string) => {
	const withoutExtension = value.trim().replace(/\.(png|jpe?g|webp)$/iu, "");
	const sanitized = withoutExtension
		.replace(/[\\/:*?"<>|]+/gu, " ")
		.replace(/\s+/gu, " ")
		.trim();
	return `${sanitized || "编辑图片"}.png`;
};

const selectedGenerationResourceTypeForTaskType = (
	taskType?: GenerationTaskType,
): SelectedGenerationResourceType | undefined => {
	switch (taskType) {
		case "character":
		case "scene":
		case "storyboard":
		case "prop":
			return taskType;
		default:
			return undefined;
	}
};

const isSelectableGenerationAssetKind = (kind?: string) =>
	kind === "audio" || kind === "image" || kind === "video";

const warnSkippedAssetSelectionPersistence = (
	asset: GenerationAsset,
	context: { resourceId: string; resourceType: SelectedGenerationResourceType },
) => {
	if (!import.meta.env.DEV) return;
	console.warn("[generation] 选中未持久化：缺少资源 ID，且解析不到任务槽位（taskId/slotIndex）。", {
		resourceId: context.resourceId,
		resourceType: context.resourceType,
		kind: asset.kind,
		taskId: asset.taskId,
		slotIndex: asset.slotIndex,
	});
};

const resolveGeneratedAssetTaskSlot = (
	asset: GenerationAsset,
	entries: GenerationEntry[],
): { slotIndex: number; taskId: string } | null => {
	const directTaskId = asset.taskId?.trim();
	const directSlotIndex = normalizedGeneratedAssetSlotIndex(asset.slotIndex);
	if (directTaskId && directSlotIndex !== null) {
		return { slotIndex: directSlotIndex, taskId: directTaskId };
	}

	const source = generationAssetSource(asset);
	if (!source) return null;

	for (const entry of entries) {
		const entryTaskId = directTaskId || taskIdFromGenerationEntryId(entry.id);
		if (!entryTaskId) continue;

		const entryAssets = entry.assets ?? [];
		for (const [index, candidate] of entryAssets.entries()) {
			if (candidate.kind !== asset.kind) continue;
			const candidateSource = generationAssetSource(candidate);
			if (candidate !== asset && candidateSource !== source) continue;

			const slotIndex = normalizedGeneratedAssetSlotIndex(candidate.slotIndex) ?? index;
			const taskId = candidate.taskId?.trim() || entryTaskId;
			return { slotIndex, taskId };
		}
	}

	return null;
};

const normalizedGeneratedAssetSlotIndex = (value: number | undefined) =>
	typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;

const historyReferencePreviewAssetsFromEntry = (entry: GenerationEntry): MediaAsset[] =>
	(entry.requestAssets ?? []).flatMap((asset, index) => {
		if (asset.kind !== "image" && asset.kind !== "video") return [];

		const source = generationAssetSource(asset);
		if (!source) return [];

		const kindLabel = asset.kind === "image" ? "图" : "视频";
		return [
			{
				createdAt: entry.createdAt ?? inlineReferenceTimestamp,
				filename: `历史参考${kindLabel} ${index + 1}`,
				id: `history-reference:${entry.id}:${generationAssetSelectionKey(asset) ?? source}:${index}`,
				kind: asset.kind,
				mimeType: asset.mimeType ?? (asset.kind === "image" ? "image/*" : "video/*"),
				posterUrl: asset.posterUrl,
				sizeBytes: 0,
				sourceUrl: source,
				updatedAt: entry.updatedAt ?? entry.createdAt ?? inlineReferenceTimestamp,
				url: source,
			},
		];
	});

const createInlineResultReferenceAsset = (asset: GenerationAsset, source: string): MediaAsset => ({
	createdAt: inlineReferenceTimestamp,
	filename: "参考图",
	id: `inline-result-reference:${generationAssetSelectionKey(asset) ?? source}`,
	kind: "image",
	mimeType: asset.mimeType ?? "image/*",
	sizeBytes: 0,
	sourceUrl: source,
	updatedAt: inlineReferenceTimestamp,
	url: source,
});

const findImportedMaterialAsset = (entries: GenerationEntry[], mediaAsset: MediaAsset) => {
	const generated = mediaAssetGenerationAsset(mediaAsset);
	// 3D 模型不是生成结果，永远对不上生成条目里的资产。
	if (!generated) return null;
	const targetKey = generationAssetSelectionKey(generated);
	const targetSource = generationAssetSource(generated);

	for (const entry of entries) {
		for (const asset of entry.assets ?? []) {
			if (asset.kind !== mediaAsset.kind) continue;
			const assetKey = generationAssetSelectionKey(asset);
			const assetSource = generationAssetSource(asset);
			if ((targetKey && assetKey === targetKey) || (targetSource && assetSource === targetSource)) {
				return { asset, entry };
			}
		}
	}

	return null;
};

const isImportedMaterialEntry = (entry: GenerationEntry) =>
	entry.id.startsWith("media-library:") || entry.id.startsWith("media-library-");

/** 素材库资产 → 生成资产；3D 模型没有对应的生成种类，返回 `null`。 */
const mediaAssetGenerationAsset = (asset: MediaAsset): GenerationAsset | null =>
	asset.kind === "model"
		? null
		: {
				kind: asset.kind,
				mimeType: asset.mimeType,
				posterUrl: asset.posterUrl,
				url: asset.url,
			};

const materialSelectionToastDescription = ({
	addedCount,
	existingCount,
	totalCount,
}: {
	addedCount: number;
	existingCount: number;
	totalCount: number;
}) => {
	const parts: string[] = [];
	if (addedCount > 0) parts.push(`新增 ${addedCount} 张`);
	if (existingCount > 0) parts.push(`已有 ${existingCount} 张`);
	if (parts.length > 0) return parts.join("，");
	return totalCount > 0 ? `已有 ${totalCount} 张在生成记录中` : "当前未选择素材";
};

const referenceUrlFromGenerationSource = (source: string) => {
	if (/^(data|https?):/iu.test(source)) return source;
	if (typeof window === "undefined") return source;

	try {
		return new URL(source, window.location.origin).toString();
	} catch {
		return source;
	}
};

const sameOriginDevApiSource = (source: string) => {
	if (typeof window === "undefined") return source;
	if (!/^https?:\/\//iu.test(source)) return source;
	if (!/^https?:$/iu.test(window.location.protocol)) return source;

	try {
		const url = new URL(source);
		const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
		if (!localHosts.has(url.hostname) || !localHosts.has(window.location.hostname)) {
			return source;
		}
		if (!url.pathname.startsWith("/api/")) return source;
		if (url.origin === window.location.origin) return source;
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return source;
	}
};

const resolveStringArrayExtraValue = (
	value: GenerationExtraValue<string[]>,
	prompt: string,
): string[] => (typeof value === "function" ? value(prompt) : value);

const resolveArrayExtraValue = <T,>(value: GenerationExtraValue<T[]>, prompt: string): T[] =>
	typeof value === "function" ? value(prompt) : value;

const apiErrorMessage = (error: unknown, fallback: string) => {
	if (error instanceof Error && error.message.trim()) return error.message;
	if (error && typeof error === "object" && "message" in error) {
		const message = (error as { message?: unknown }).message;
		if (typeof message === "string" && message.trim()) return message;
	}

	return fallback;
};

const uniqueStrings = (values: string[]) => {
	const seen = new Set<string>();
	const unique: string[] = [];
	for (const value of values) {
		const trimmed = value.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		unique.push(trimmed);
	}
	return unique;
};

const focusGenerationPromptEditor = (container: HTMLElement | null) => {
	const target = container?.querySelector<HTMLElement>(
		"textarea, [contenteditable='true'], .ProseMirror",
	);
	target?.focus();
};

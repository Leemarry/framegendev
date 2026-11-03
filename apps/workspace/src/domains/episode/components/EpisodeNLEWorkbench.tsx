import * as Dialog from "@radix-ui/react-dialog";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import {
	Clapperboard,
	Film,
	Music2,
	Search,
	X,
	Undo2,
	Redo2,
	Save,
	Plus,
	Download,
	Trash2,
	Copy,
	Camera,
	Magnet,
	Scissors,
	Upload,
	LayoutGrid,
	List,
	Star,
	RotateCcw,
	ChevronLeft,
	ChevronRight,
	Languages,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
	CSSProperties,
	MouseEvent as ReactMouseEvent,
	PointerEvent as ReactPointerEvent,
} from "react";
import type { Episode, TimelineClip } from "@/domains/episode/lib/sample";
import { formatTimelineTime } from "@/domains/episode/lib/sample";
import type { MediaAsset } from "@/domains/workspace/api/media";
import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";
import { libraryFolderOptions } from "@/domains/workspace/lib/library-folders";
import { FrameCaptureDialog } from "@/shared/components/media/FrameCaptureDialog";
import { EpisodeNLEInspector } from "./EpisodeNLEInspector";
import { EpisodeNLEPlayer, type EpisodeNLEPlayerHandle } from "./EpisodeNLEPlayer";
import { EpisodeNLEExportDialog } from "./EpisodeNLEExportDialog";
import { EpisodeNLEVideoExportDialog } from "./EpisodeNLEVideoExportDialog";
import { EpisodeNLECaptionInspector } from "./EpisodeNLECaptionInspector";
import { EpisodeNLEWaveform } from "./EpisodeNLEWaveform";
import type {
	ExportWorkspaceEpisodeJianyingDraftRequest,
	ExportWorkspaceEpisodeJianyingDraftResponse,
	WorkspaceEpisodeVideoExportResult,
	WorkspaceEpisodeVideoResolution,
} from "@/domains/workspace/api/workspace";
import {
	clipAtTime,
	defaultClipEdit,
	frameTime,
	moveNLEClip,
	moveNLEClipToTrack,
	replaceNLEClip,
	slideNLEClip,
	trimNLEClip,
	formatFrameTime,
	addNLEClip,
	addCaptionTrack,
	addVideoTrack,
	setCaptionTrackLanguage,
	setCaptionTrackDefaultStyle,
	duplicateCaptionTrack,
	applyCaptionStyleToLanguage,
	applyCaptionStyleToTrack,
	removeNLEClip,
	duplicateNLEClip,
	restoreNLEClipSource,
	snapTimelineTime,
	splitNLEClip,
	sourceTimeForClip,
	timelineSnapPoints,
	NLE_FPS,
} from "../lib/nle-editing";
import { jianyingExportPreflight } from "../lib/jianying-preflight";
import { captionLaneMap } from "../lib/caption-layout";
import { captionStylePresets } from "../lib/caption-style-presets";
import { getEpisodeVideoClips, mediaAssetIdFromContentURL } from "../lib/media-assets";
import { parseSrt, toSrt } from "../lib/srt-captions";
import type { AssetFolderLoadFailure } from "../lib/asset-folder-load";
import {
	buildCaptionTranslationPrompt,
	captionTranslationSystemInstruction,
	parseCaptionTranslationResponse,
} from "../lib/caption-translation";
import { completeCaptionTranslation } from "../api/caption-translation";
import {
	applyNLEEditProposal,
	suggestNLEEditPlan,
	type NLEEditProposal,
	type NLEEditProposalId,
} from "../lib/nle-edit-plan";
import {
	applyNLEEditPlanModelSelection,
	buildNLEEditPlanPrompt,
	nleEditAssistantSystemInstruction,
	parseNLEEditPlanResponse,
} from "../lib/nle-edit-plan-assistant";
import { completeEpisodeText } from "../api/text-completion";
import {
	captionTranslationTemplateId,
	nleEditAssistantTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";
import "./episode-nle.css";

const captionLanguageOptions = ["中文", "英文", "日文", "韩文", "西班牙文", "法文"] as const;
const timelineLabelWidth = 110;
const timelineZoomStorageKey = "nle-timeline-zoom.v1";

function clampTimelineZoom(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.round(Math.min(4, Math.max(1, value)) * 100) / 100;
}

function readTimelineZoom(): number {
	try {
		const stored = Number(window.localStorage.getItem(timelineZoomStorageKey));
		return Number.isFinite(stored) ? clampTimelineZoom(stored) : 1;
	} catch {
		return 1;
	}
}

function clampAssetPreviewZoom(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.round(Math.min(3, Math.max(0.5, value)) * 100) / 100;
}

function timelineScrollForPointer(input: {
	scrollLeft: number;
	pointerOffset: number;
	viewportWidth: number;
	oldZoom: number;
	newZoom: number;
}): number {
	const oldTrackWidth = Math.max(600, input.viewportWidth - timelineLabelWidth) * input.oldZoom;
	const newTrackWidth = Math.max(600, input.viewportWidth - timelineLabelWidth) * input.newZoom;
	const maxScroll = Math.max(0, timelineLabelWidth + newTrackWidth - input.viewportWidth);
	const pointerInTrack = input.scrollLeft + input.pointerOffset - timelineLabelWidth;
	if (oldTrackWidth <= 0 || pointerInTrack <= 0) return Math.min(input.scrollLeft, maxScroll);
	const ratio = pointerInTrack / oldTrackWidth;
	const next = ratio * newTrackWidth - input.pointerOffset + timelineLabelWidth;
	return Math.round(Math.min(maxScroll, Math.max(0, next)));
}

interface EpisodeNLEWorkbenchProps {
	episode: Episode;
	assets?: MediaAsset[];
	assetsError?: boolean;
	allAssets?: MediaAsset[];
	allAssetsError?: boolean;
	assetProjects?: Array<{ id: string; name: string }>;
	folders?: AssetLibraryFolder[];
	allFolders?: AssetLibraryFolder[];
	allFoldersFailures?: AssetFolderLoadFailure[];
	onRetryAllFolders?: () => void;
	projectId?: string;
	selectedClipId: string;
	onSelectClip: (id: string) => void;
	onClose: () => void;
	onRestoreFocus?: () => void;
	onSave?: (episode: Episode) => Promise<void>;
	onExport?: (
		request: ExportWorkspaceEpisodeJianyingDraftRequest,
	) => Promise<ExportWorkspaceEpisodeJianyingDraftResponse>;
	onExportVideo?: (
		episode: Episode,
		resolution: WorkspaceEpisodeVideoResolution,
		signal: AbortSignal,
	) => Promise<WorkspaceEpisodeVideoExportResult>;
	onExportAllStoryboards?: () => Promise<void>;
	onExportAllStoryboardsZip?: () => Promise<void>;
	exportAllProgress?: { current: number; total: number } | null;
	draftsRoot?: string;
}

const bins = ["分镜", "素材", "音频", "字幕"] as const;
const panels = ["画面", "音频", "变速"] as const;

type ClipDragState = {
	id: string;
	mode: "move" | "slide" | "trim-start" | "trim-end" | "fade-in" | "fade-out";
	pointerId: number;
	startX: number;
	startY: number;
	trackWidth: number;
	timelineDuration: number;
	sourceTrackId: string;
	targetTrackId: string;
	crossTrack: boolean;
	originalIndex: number;
	originalStart: number;
	originalEnd: number;
	originalFullEnd?: number;
	originalSourceDuration?: number;
	originalFadeIn: number;
	originalFadeOut: number;
	targetIndex: number;
	previewStart: number;
	previewEnd: number;
	previewFadeIn: number;
	previewFadeOut: number;
	deltaX: number;
	moved: boolean;
};

export function EpisodeNLEWorkbench({
	episode: initialEpisode,
	assets,
	assetsError,
	allAssets,
	allAssetsError,
	assetProjects = [],
	folders = [],
	allFolders = [],
	allFoldersFailures = [],
	onRetryAllFolders,
	projectId,
	selectedClipId,
	onSelectClip,
	onClose,
	onRestoreFocus,
	onSave,
	onExport,
	onExportVideo,
	onExportAllStoryboards,
	onExportAllStoryboardsZip,
	exportAllProgress,
	draftsRoot = "",
}: EpisodeNLEWorkbenchProps) {
	const [history, setHistory] = useState<{ past: Episode[]; present: Episode; future: Episode[] }>({
		past: [],
		present: initialEpisode,
		future: [],
	});
	const episode = history.present;
	const [selectedId, setSelectedId] = useState(selectedClipId);
	const [playhead, setPlayhead] = useState(0);
	const [snapEnabled, setSnapEnabled] = useState(true);
	const [snapGuide, setSnapGuide] = useState<number | null>(null);
	const [timelineZoom, setTimelineZoom] = useState(readTimelineZoom);
	const [timelineWidth, setTimelineWidth] = useState(0);
	const [frameCaptureOpen, setFrameCaptureOpen] = useState(false);
	const [seekRequest, setSeekRequest] = useState({ time: 0, nonce: 0 });
	const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(initialEpisode));
	const [saving, setSaving] = useState(false);
	const [exportAllBusy, setExportAllBusy] = useState(false);
	const [saveError, setSaveError] = useState("");
	const [discardOpen, setDiscardOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [videoExportOpen, setVideoExportOpen] = useState(false);
	const [captionError, setCaptionError] = useState("");
	const [captionTrackId, setCaptionTrackId] = useState(
		() => initialEpisode.tracks.find((track) => track.type === "caption")?.id ?? "",
	);
	const [captionTranslationTarget, setCaptionTranslationTarget] = useState(() =>
		initialEpisode.tracks.find((track) => track.type === "caption")?.language === "英文"
			? "中文"
			: "英文",
	);
	const [captionTranslationBusy, setCaptionTranslationBusy] = useState(false);
	const [captionTranslationError, setCaptionTranslationError] = useState("");
	const [dramiPrompt, setDramiPrompt] = useState("");
	const [dramiMaxShotSeconds, setDramiMaxShotSeconds] = useState(4);
	const [dramiPlan, setDramiPlan] = useState<NLEEditProposal[]>([]);
	const [dramiGenerated, setDramiGenerated] = useState(false);
	const [dramiError, setDramiError] = useState("");
	const [dramiBusy, setDramiBusy] = useState(false);
	const [dramiSource, setDramiSource] = useState<"local" | "model" | null>(null);
	const [dramiSummary, setDramiSummary] = useState("");
	const [dramiNotice, setDramiNotice] = useState("");
	const [dramiApplied, setDramiApplied] = useState<
		Partial<Record<NLEEditProposalId, { before: Episode; after: Episode; label: string }>>
	>({});
	const nleEditAssistantInstruction = useSystemPromptText(
		nleEditAssistantTemplateId,
		nleEditAssistantSystemInstruction,
	);
	const captionTranslationInstruction = useSystemPromptText(
		captionTranslationTemplateId,
		captionTranslationSystemInstruction,
	);
	const [clipDrag, setClipDrag] = useState<ClipDragState | null>(null);
	const savingRef = useRef(false);
	const autoSaveFailedRef = useRef(false);
	const clipDragRef = useRef<ClipDragState | null>(null);
	const episodeRef = useRef(episode);
	const dramiAbortRef = useRef<AbortController | null>(null);
	const dramiRequestRef = useRef(0);
	const suppressClipClickRef = useRef(false);
	const srtInputRef = useRef<HTMLInputElement>(null);
	const timelineRef = useRef<HTMLElement>(null);
	const playerRef = useRef<EpisodeNLEPlayerHandle>(null);
	const dirty = JSON.stringify(episode) !== savedSnapshot;
	useEffect(() => {
		episodeRef.current = episode;
	}, [episode]);
	useEffect(
		() => () => {
			dramiAbortRef.current?.abort();
			dramiAbortRef.current = null;
		},
		[],
	);
	const change = (next: Episode) => {
		setHistory((current) => ({
			past: [...current.past.slice(-99), current.present],
			present: next,
			future: [],
		}));
		if (!autoSaveFailedRef.current) setSaveError("");
	};
	const undo = () => {
		setHistory((current) => ({
			past: current.past.slice(0, -1),
			present: current.past.at(-1) ?? current.present,
			future: [current.present, ...current.future],
		}));
	};
	const redo = () => {
		setHistory((current) => ({
			past: [...current.past, current.present],
			present: current.future[0] ?? current.present,
			future: current.future.slice(1),
		}));
	};
	const requestClose = () => {
		if (saving || savingRef.current) return;
		if (dirty) setDiscardOpen(true);
		else onClose();
	};
	const persist = useCallback(
		async (target: Episode, mode: "manual" | "auto") => {
			if (!onSave || savingRef.current) return false;
			savingRef.current = true;
			setSaving(true);
			if (mode === "manual") setSaveError("");
			try {
				await onSave(target);
				setSavedSnapshot(JSON.stringify(target));
				autoSaveFailedRef.current = false;
				setSaveError("");
				return true;
			} catch (error) {
				const message =
					typeof error === "object" && error && "message" in error
						? String(error.message)
						: "保存失败，请重试";
				if (mode === "auto") autoSaveFailedRef.current = true;
				setSaveError(mode === "auto" ? `自动保存失败：${message}` : message);
				return false;
			} finally {
				savingRef.current = false;
				setSaving(false);
			}
		},
		[onSave],
	);
	const save = async () => {
		if (!onSave || savingRef.current) return;
		await persist(episode, "manual");
	};
	useEffect(() => {
		if (!onSave || !dirty || saving || autoSaveFailedRef.current) return;
		const timer = setTimeout(() => {
			if (savingRef.current || autoSaveFailedRef.current) return;
			void persist(episode, "auto");
		}, 1200);
		return () => clearTimeout(timer);
	}, [dirty, episode, onSave, persist, saving]);
	useEffect(() => {
		const element = timelineRef.current;
		if (!element) return;
		const update = () => setTimelineWidth(element.clientWidth);
		update();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(update);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		try {
			window.localStorage.setItem(timelineZoomStorageKey, String(timelineZoom));
		} catch {
			// Preference persistence is best-effort; private mode may reject storage.
		}
	}, [timelineZoom]);
	const applyTimelineZoom = useCallback(
		(value: number, clientX?: number) => {
			const nextZoom = clampTimelineZoom(value);
			if (nextZoom === timelineZoom) return;
			const element = timelineRef.current;
			if (element) {
				const viewportWidth = element.clientWidth;
				if (viewportWidth > 0) {
					const rect = element.getBoundingClientRect();
					element.scrollLeft = timelineScrollForPointer({
						scrollLeft: element.scrollLeft,
						pointerOffset:
							clientX === undefined ? viewportWidth / 2 : Math.max(0, clientX - rect.left),
						viewportWidth,
						oldZoom: timelineZoom,
						newZoom: nextZoom,
					});
				}
			}
			setTimelineZoom(nextZoom);
		},
		[timelineZoom],
	);
	const applyTimelineWheel = useCallback(
		(
			event: Pick<
				WheelEvent,
				"ctrlKey" | "metaKey" | "deltaY" | "clientX" | "defaultPrevented" | "preventDefault"
			>,
		) => {
			if (!event.ctrlKey && !event.metaKey) return;
			if (event.defaultPrevented) return;
			event.preventDefault();
			const step = event.deltaY > 0 ? -0.1 : 0.1;
			applyTimelineZoom(timelineZoom + step, event.clientX);
		},
		[applyTimelineZoom, timelineZoom],
	);
	useEffect(() => {
		const element = timelineRef.current;
		if (!element) return;
		const handleWheel = (event: WheelEvent) => applyTimelineWheel(event);
		element.addEventListener("wheel", handleWheel, { passive: false });
		return () => element.removeEventListener("wheel", handleWheel);
	}, [applyTimelineWheel]);
	const timelineTrackWidth = Math.max(600, timelineWidth - timelineLabelWidth) * timelineZoom;
	const [bin, setBin] = useState<(typeof bins)[number]>("分镜");
	const [panel, setPanel] = useState<(typeof panels)[number]>("画面");
	const [query, setQuery] = useState("");
	const [assetView, setAssetView] = useState<"grid" | "list">("grid");
	const [assetUsage, setAssetUsage] = useState<"all" | "used" | "unused">("all");
	const [assetKindFilter, setAssetKindFilter] = useState<"all" | "video" | "image">("all");
	const [assetSourceFilter, setAssetSourceFilter] = useState<
		"all" | "upload" | "generation" | "other"
	>("all");
	const [assetRatingFilter, setAssetRatingFilter] = useState<"all" | "3" | "4" | "5">("all");
	const [assetFavoriteOnly, setAssetFavoriteOnly] = useState(false);
	const [assetFolderFilter, setAssetFolderFilter] = useState("all");
	const [assetProjectFilter, setAssetProjectFilter] = useState("current");
	const [inspectedAsset, setInspectedAsset] = useState<MediaAsset | null>(null);
	const [assetPreviewOpen, setAssetPreviewOpen] = useState(false);
	const [assetPreviewZoom, setAssetPreviewZoom] = useState(1);
	const [assetPreviewFit, setAssetPreviewFit] = useState<"fit" | "actual">("fit");
	const [audioTrack, setAudioTrack] = useState<"voiceover" | "music">("voiceover");
	const [audioDurations, setAudioDurations] = useState<Record<string, number>>({});
	const inspectedDuration =
		inspectedAsset?.durationSeconds ??
		(inspectedAsset ? audioDurations[inspectedAsset.url] : undefined);
	const selected = episode.tracks
		.flatMap((track) => track.clips)
		.find((clip) => clip.id === selectedId);
	const selectedTrack = episode.tracks.find((track) =>
		track.clips.some((clip) => clip.id === selectedId),
	);
	const sourceDurationForClip = (clip: TimelineClip) =>
		assets?.find((asset) => asset.url === (clip.audioUrl ?? clip.videoUrl))?.durationSeconds ??
		audioDurations[clip.audioUrl ?? ""];
	const selectedSourceDuration =
		selected && selectedTrack?.type !== "caption" ? sourceDurationForClip(selected) : undefined;
	const canRestoreSource =
		typeof selectedSourceDuration === "number" &&
		Number.isFinite(selectedSourceDuration) &&
		selectedSourceDuration > 0;
	const seekTo = (value: number) => {
		const next = frameTime(Math.max(0, Math.min(value, episode.duration)));
		setPlayhead(next);
		setSeekRequest((current) => ({ time: next, nonce: current.nonce + 1 }));
	};
	const storyboardCount = getEpisodeVideoClips(episode).length;
	const generateDramiPlan = async () => {
		const maxShotSeconds = dramiMaxShotSeconds;
		const localPlan = suggestNLEEditPlan(episode, dramiPrompt, { maxShotSeconds });
		const requestId = dramiRequestRef.current + 1;
		dramiRequestRef.current = requestId;
		dramiAbortRef.current?.abort();
		dramiAbortRef.current = null;
		setDramiBusy(false);
		setDramiPlan(localPlan);
		setDramiGenerated(true);
		setDramiError("");
		setDramiNotice("");
		setDramiSummary("");
		setDramiSource(localPlan.length > 0 ? "local" : null);
		const instruction = dramiPrompt.trim();
		if (localPlan.length === 0 || !instruction) return;
		const candidates = suggestNLEEditPlan(episode, "", { maxShotSeconds });
		if (candidates.length === 0) return;
		const snapshot = episode;
		const controller = new AbortController();
		dramiAbortRef.current = controller;
		setDramiBusy(true);
		try {
			const request = buildNLEEditPlanPrompt(
				snapshot,
				instruction,
				candidates,
				nleEditAssistantInstruction,
			);
			const raw = await completeEpisodeText(
				request.prompt,
				request.systemInstruction,
				controller.signal,
			);
			if (
				controller.signal.aborted ||
				requestId !== dramiRequestRef.current ||
				episodeRef.current !== snapshot
			) {
				return;
			}
			const result = parseNLEEditPlanResponse(raw, candidates);
			setDramiPlan(applyNLEEditPlanModelSelection(candidates, result));
			setDramiSummary(result.summary);
			setDramiSource("model");
		} catch {
			if (
				controller.signal.aborted ||
				requestId !== dramiRequestRef.current ||
				episodeRef.current !== snapshot
			) {
				return;
			}
			setDramiPlan(localPlan);
			setDramiSource("local");
			setDramiNotice("模型未返回可用方案，已保留本地规则方案");
		} finally {
			if (!controller.signal.aborted && requestId === dramiRequestRef.current) setDramiBusy(false);
			if (dramiAbortRef.current === controller) dramiAbortRef.current = null;
		}
	};
	const applyDramiProposal = (proposal: NLEEditProposal) => {
		if (dramiApplied[proposal.id]) return;
		const next = applyNLEEditProposal(episode, proposal.id, {
			maxShotSeconds: dramiMaxShotSeconds,
		});
		if (next === episode) return;
		setDramiApplied((current) => ({
			...current,
			[proposal.id]: { before: episode, after: next, label: proposal.label },
		}));
		setDramiError("");
		change(next);
	};
	const undoDramiProposal = (id: NLEEditProposalId) => {
		const applied = dramiApplied[id];
		if (!applied) return;
		if (episode !== applied.after) {
			setDramiError("应用后已有其它修改，请使用顶部撤销，避免覆盖后续编辑");
			return;
		}
		setDramiApplied((current) => {
			const next = { ...current };
			delete next[id];
			return next;
		});
		setDramiError("");
		change(applied.before);
	};
	const applyAllDrami = () => {
		let next = episode;
		const applied: Partial<
			Record<NLEEditProposalId, { before: Episode; after: Episode; label: string }>
		> = {};
		for (const proposal of dramiPlan) {
			if (dramiApplied[proposal.id]) continue;
			const candidate = applyNLEEditProposal(next, proposal.id, {
				maxShotSeconds: dramiMaxShotSeconds,
			});
			if (candidate === next) continue;
			applied[proposal.id] = { before: next, after: candidate, label: proposal.label };
			next = candidate;
		}
		if (next === episode) return;
		setDramiApplied((current) => ({ ...current, ...applied }));
		setDramiError("");
		change(next);
	};
	const select = (id: string) => {
		setInspectedAsset(null);
		setSelectedId(id);
		onSelectClip(id);
		const target = episode.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id);
		if (target) seekTo(target.start);
	};
	const removeSelected = () => {
		if (!selected || saving) return;
		try {
			change(removeNLEClip(episode, selected.id));
			select("");
			setSaveError("");
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "删除片段失败");
		}
	};
	const duplicateSelected = () => {
		if (!selected || saving) return;
		try {
			const result = duplicateNLEClip(episode, selected.id);
			change(result.episode);
			select(result.newId);
			setSaveError("");
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "创建副本失败");
		}
	};
	const restoreSelectedSource = () => {
		if (!selected || saving || selectedTrack?.type === "caption") return;
		if (!canRestoreSource || selectedSourceDuration === undefined) {
			setSaveError("无法读取素材原始时长，暂不能恢复");
			return;
		}
		try {
			change(restoreNLEClipSource(episode, selected.id, selectedSourceDuration));
			setSaveError("");
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "恢复原始时长失败");
		}
	};
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (assetPreviewOpen) return;
			if (saving || discardOpen || exportOpen || videoExportOpen || frameCaptureOpen) return;
			const target = event.target;
			if (
				target instanceof HTMLElement &&
				target.closest("input, textarea, select, [contenteditable='true']")
			) {
				return;
			}
			if (target instanceof HTMLElement && target.closest(".nle-player")) return;
			if (event.isComposing || event.altKey) return;
			const modifier = event.metaKey || event.ctrlKey;
			const key = event.key.toLowerCase();
			if (!modifier && (event.key === " " || event.code === "Space")) {
				if (event.repeat) return;
				if (
					target instanceof HTMLElement &&
					target.closest("button, a, [role='button']") &&
					!target.closest(".nle-track-clips")
				)
					return;
				event.preventDefault();
				playerRef.current?.togglePlayback();
				return;
			}
			if (!modifier && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
				event.preventDefault();
				playerRef.current?.stepFrames(event.key === "ArrowLeft" ? -1 : 1);
				return;
			}
			if (modifier && key === "z") {
				event.preventDefault();
				if (event.shiftKey) redo();
				else undo();
				return;
			}
			if (modifier && key === "y") {
				event.preventDefault();
				redo();
				return;
			}
			if (modifier && key === "d") {
				if (selected && !saving) event.preventDefault();
				duplicateSelected();
				return;
			}
			if (!modifier && (event.key === "Delete" || event.key === "Backspace")) {
				if (selected && !saving) event.preventDefault();
				removeSelected();
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [
		assetPreviewOpen,
		discardOpen,
		duplicateSelected,
		episode,
		exportOpen,
		frameCaptureOpen,
		redo,
		removeSelected,
		saving,
		selected,
		undo,
		videoExportOpen,
	]);
	const moveSelectedCaptionToTrack = (targetTrackId: string) => {
		if (!selected || selectedTrack?.type !== "caption") return;
		const next = moveNLEClipToTrack(episode, selected.id, targetTrackId);
		if (next !== episode) change(next);
		setCaptionTrackId(targetTrackId);
	};
	const trackForClip = (id: string) =>
		episode.tracks.find((track) => track.clips.some((clip) => clip.id === id));
	const startClipDrag = (event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip) => {
		if (event.button !== 0 || saving) return;
		const track = trackForClip(clip.id);
		if (!track) return;
		const trackElement = event.currentTarget.closest(".nle-track-clips");
		if (!(trackElement instanceof HTMLElement)) return;
		const trackWidth = trackElement.getBoundingClientRect().width;
		if (trackWidth <= 0) return;
		const fadeTarget = (event.target as HTMLElement).closest("[data-nle-fade]");
		const fadeEdge = fadeTarget?.getAttribute("data-nle-fade");
		const trimTarget = (event.target as HTMLElement).closest("[data-nle-trim]");
		const trimEdge = trimTarget?.getAttribute("data-nle-trim");
		const mode =
			fadeEdge === "in"
				? "fade-in"
				: fadeEdge === "out"
					? "fade-out"
					: trimEdge === "end"
						? "trim-end"
						: trimEdge === "start"
							? "trim-start"
							: track.type === "video"
								? "move"
								: "slide";
		const sourceDuration = sourceDurationForClip(clip);
		const speed = Math.max(clip.edit?.speed ?? 1, 0.01);
		const sourceIn = Math.max(clip.edit?.sourceIn ?? 0, 0);
		const originalDuration =
			sourceDuration !== undefined && sourceDuration > sourceIn
				? frameTime((sourceDuration - sourceIn) / speed)
				: undefined;
		const originalFullEnd =
			originalDuration === undefined ? undefined : frameTime(clip.start + originalDuration);
		const next: ClipDragState = {
			id: clip.id,
			mode,
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			trackWidth,
			timelineDuration: Math.max(episode.duration, originalFullEnd ?? 0),
			sourceTrackId: track.id,
			targetTrackId: track.id,
			crossTrack:
				(mode === "move" || mode === "slide") &&
				(track.type === "video" ||
					track.type === "caption" ||
					track.type === "voiceover" ||
					track.type === "music"),
			originalIndex: track.clips.findIndex((candidate) => candidate.id === clip.id),
			originalStart: clip.start,
			originalEnd: clip.end,
			originalFullEnd,
			originalSourceDuration: sourceDuration,
			originalFadeIn: clip.edit?.fadeIn ?? 0,
			originalFadeOut: clip.edit?.fadeOut ?? 0,
			targetIndex: track.clips.findIndex((candidate) => candidate.id === clip.id),
			previewStart: clip.start,
			previewEnd: clip.end,
			previewFadeIn: clip.edit?.fadeIn ?? 0,
			previewFadeOut: clip.edit?.fadeOut ?? 0,
			deltaX: 0,
			moved: false,
		};
		clipDragRef.current = next;
		setClipDrag(next);
		setSnapGuide(null);
		event.currentTarget.setPointerCapture?.(event.pointerId);
		event.stopPropagation();
	};
	const moveClipDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
		const active = clipDragRef.current;
		if (!active || active.pointerId !== event.pointerId) return;
		const deltaX = event.clientX - active.startX;
		if (!active.moved && Math.abs(deltaX) < 4 && Math.abs(event.clientY - active.startY) < 4)
			return;
		const track = trackForClip(active.id);
		const trackElement = event.currentTarget.closest(".nle-track-clips");
		if (!track || !(trackElement instanceof HTMLElement) || active.trackWidth <= 0) return;
		const rect = trackElement.getBoundingClientRect();
		const time = Math.max(
			0,
			Math.min(
				active.timelineDuration,
				((event.clientX - rect.left) / Math.max(active.trackWidth, 1)) * active.timelineDuration,
			),
		);
		const targetIndex =
			active.mode === "move"
				? track.clips.filter((clip) => (clip.start + clip.end) / 2 < time).length
				: active.targetIndex;
		const activeClip = track.clips.find((clip) => clip.id === active.id);
		const activeSpeed = Math.max(activeClip?.edit?.speed ?? 1, 0.01);
		const activeSourceIn = Math.max(activeClip?.edit?.sourceIn ?? 0, 0);
		const originalDuration =
			active.originalSourceDuration !== undefined && active.originalSourceDuration > activeSourceIn
				? frameTime((active.originalSourceDuration - activeSourceIn) / activeSpeed)
				: undefined;
		const originalFullEnd =
			originalDuration === undefined
				? undefined
				: frameTime(active.originalStart + originalDuration);
		const maxPreviewEnd = Math.max(episode.duration, originalFullEnd ?? 0);
		const previewStart =
			active.mode === "trim-start"
				? frameTime(
						Math.max(
							active.originalStart,
							Math.min(
								active.originalEnd - 1 / NLE_FPS,
								active.originalStart + (deltaX / Math.max(active.trackWidth, 1)) * episode.duration,
							),
						),
					)
				: active.mode === "slide"
					? frameTime(
							Math.max(
								0,
								Math.min(
									active.originalStart +
										(deltaX / Math.max(active.trackWidth, 1)) * episode.duration,
									episode.duration - (active.originalEnd - active.originalStart),
								),
							),
						)
					: active.originalStart;
		const previewEnd =
			active.mode === "trim-end"
				? frameTime(
						Math.max(
							active.originalStart + 1 / NLE_FPS,
							Math.min(
								maxPreviewEnd,
								active.originalEnd + (deltaX / Math.max(active.trackWidth, 1)) * episode.duration,
							),
						),
					)
				: active.mode === "slide"
					? frameTime(previewStart + (active.originalEnd - active.originalStart))
					: active.originalEnd;
		const clipDuration = frameTime(active.originalEnd - active.originalStart);
		const fadeDelta = (deltaX / Math.max(active.trackWidth, 1)) * episode.duration;
		const previewFadeIn =
			active.mode === "fade-in"
				? frameTime(
						Math.max(
							0,
							Math.min(active.originalFadeIn + fadeDelta, clipDuration - active.originalFadeOut),
						),
					)
				: active.previewFadeIn;
		const previewFadeOut =
			active.mode === "fade-out"
				? frameTime(
						Math.max(
							0,
							Math.min(active.originalFadeOut - fadeDelta, clipDuration - active.originalFadeIn),
						),
					)
				: active.previewFadeOut;
		let targetTrackId = active.targetTrackId;
		if (active.crossTrack) {
			const sourceType = episode.tracks.find((track) => track.id === active.sourceTrackId)?.type;
			const selector =
				sourceType === "video"
					? '.nle-track-clips[data-nle-track-type="video"]'
					: sourceType === "caption"
						? '.nle-track-clips[data-nle-track-type="caption"]'
						: '.nle-track-clips[data-nle-track-type="voiceover"], .nle-track-clips[data-nle-track-type="music"]';
			for (const candidate of document.querySelectorAll<HTMLElement>(selector)) {
				const bounds = candidate.getBoundingClientRect();
				if (bounds.height <= 0) continue;
				if (event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
					targetTrackId = candidate.getAttribute("data-nle-track-id") ?? targetTrackId;
					break;
				}
			}
		}
		let nextPreviewStart = previewStart;
		let nextPreviewEnd = previewEnd;
		let nextSnapGuide: number | null = null;
		if (snapEnabled && active.mode !== "move") {
			const points = timelineSnapPoints(episode, [playhead]);
			if (active.mode === "trim-end" && originalFullEnd !== undefined) {
				points.push(originalFullEnd);
			}
			if (active.mode === "trim-start" || active.mode === "slide") {
				const snappedStart = snapTimelineTime(previewStart, points);
				if (snappedStart !== previewStart && snappedStart < previewEnd - 1 / NLE_FPS) {
					nextPreviewStart = snappedStart;
					nextSnapGuide = snappedStart;
					if (active.mode === "slide") {
						nextPreviewEnd = frameTime(snappedStart + (active.originalEnd - active.originalStart));
					}
				}
			} else if (active.mode === "trim-end") {
				const snappedEnd = snapTimelineTime(previewEnd, points);
				if (snappedEnd !== previewEnd && snappedEnd > previewStart + 1 / NLE_FPS) {
					nextPreviewEnd = snappedEnd;
					nextSnapGuide = snappedEnd;
				}
			}
		}
		const next: ClipDragState = {
			...active,
			deltaX,
			moved: true,
			targetIndex,
			targetTrackId,
			previewStart: nextPreviewStart,
			previewEnd: nextPreviewEnd,
			previewFadeIn,
			previewFadeOut,
		};
		clipDragRef.current = next;
		setClipDrag(next);
		setSnapGuide(nextSnapGuide);
		event.preventDefault();
	};
	const finishClipDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
		const active = clipDragRef.current;
		if (!active || active.pointerId !== event.pointerId) return;
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture?.(event.pointerId);
		}
		clipDragRef.current = null;
		setClipDrag(null);
		setSnapGuide(null);
		if (!active.moved) return;
		suppressClipClickRef.current = true;
		window.setTimeout(() => {
			suppressClipClickRef.current = false;
		}, 0);
		try {
			if (active.mode === "move") {
				if (active.targetTrackId !== active.sourceTrackId) {
					change(moveNLEClipToTrack(episode, active.id, active.targetTrackId));
					select(active.id);
					const movedClip = episode.tracks
						.flatMap((track) => track.clips)
						.find((clip) => clip.id === active.id);
					if (movedClip) seekTo(movedClip.start);
				} else if (active.targetIndex !== active.originalIndex) {
					const nextEpisode = moveNLEClip(episode, active.id, active.targetIndex);
					change(nextEpisode);
					select(active.id);
					const movedClip = nextEpisode.tracks
						.flatMap((track) => track.clips)
						.find((clip) => clip.id === active.id);
					if (movedClip) seekTo(movedClip.start);
				} else {
					select(active.id);
				}
			} else if (
				active.mode === "slide" &&
				(active.previewStart !== active.originalStart ||
					active.targetTrackId !== active.sourceTrackId)
			) {
				if (active.targetTrackId !== active.sourceTrackId) {
					change(moveNLEClipToTrack(episode, active.id, active.targetTrackId, active.previewStart));
					const targetTrack = episode.tracks.find((track) => track.id === active.targetTrackId);
					if (targetTrack?.type === "caption") setCaptionTrackId(active.targetTrackId);
					if (targetTrack?.type === "voiceover" || targetTrack?.type === "music") {
						setAudioTrack(targetTrack.type);
					}
				} else {
					change(slideNLEClip(episode, active.id, active.previewStart));
				}
				select(active.id);
				seekTo(active.previewStart);
			} else if (
				(active.mode === "fade-in" || active.mode === "fade-out") &&
				(active.previewFadeIn !== active.originalFadeIn ||
					active.previewFadeOut !== active.originalFadeOut)
			) {
				const track = trackForClip(active.id);
				const clip = track?.clips.find((candidate) => candidate.id === active.id);
				if (!clip) throw new Error("片段不存在");
				change(
					replaceNLEClip(episode, active.id, {
						edit: {
							...defaultClipEdit,
							...clip.edit,
							fadeIn: active.previewFadeIn,
							fadeOut: active.previewFadeOut,
						},
					}),
				);
				select(active.id);
			} else if (active.mode === "trim-start" && active.previewStart > active.originalStart) {
				const track = trackForClip(active.id);
				if (!track) throw new Error("片段不存在");
				if (track.type !== "video") {
					change(trimNLEClip(episode, active.id, "start", active.previewStart));
				} else {
					const currentClip = track.clips.find((clip) => clip.id === active.id);
					if (!currentClip) throw new Error("片段不存在");
					const delta = frameTime(active.previewStart - active.originalStart);
					const baseEdit = { ...defaultClipEdit, ...currentClip.edit };
					change(
						replaceNLEClip(episode, active.id, {
							end: frameTime(active.originalEnd - delta),
							edit: {
								...baseEdit,
								sourceIn: frameTime(baseEdit.sourceIn + delta * baseEdit.speed),
							},
						}),
					);
				}
				select(active.id);
				seekTo(active.originalStart);
			} else if (active.mode === "trim-end" && active.previewEnd !== active.originalEnd) {
				const track = trackForClip(active.id);
				if (!track) throw new Error("片段不存在");
				change(
					track.type === "video"
						? replaceNLEClip(episode, active.id, { end: active.previewEnd })
						: trimNLEClip(episode, active.id, "end", active.previewEnd),
				);
				select(active.id);
			} else {
				select(active.id);
			}
		} catch (error) {
			setSaveError(
				typeof error === "object" && error && "message" in error
					? String(error.message)
					: "无法调整片段",
			);
		}
	};
	const cancelClipDrag = () => {
		clipDragRef.current = null;
		setClipDrag(null);
		setSnapGuide(null);
	};
	const captionTracks = episode.tracks.filter((track) => track.type === "caption");
	const activeCaptionTrack =
		captionTracks.find((track) => track.id === captionTrackId) ?? captionTracks[0];
	const captionClips = activeCaptionTrack?.clips ?? [];
	const captionLanes = captionLaneMap(captionTracks.flatMap((track) => track.clips));
	const captionLaneCount = Math.max(0, ...captionLanes.values()) + 1;
	const readyVideoClipCount = getEpisodeVideoClips(episode).filter(
		(clip) => clip.status === "ready" && Boolean(clip.videoUrl),
	).length;
	const jianyingPreflight = jianyingExportPreflight(episode);
	const hasCaption = captionTracks.some((track) =>
		track.clips.some((clip) => clip.content.trim() && clip.end > clip.start),
	);
	const importSrt = async (file: File) => {
		setCaptionError("");
		try {
			if (file.size > 2 * 1024 * 1024) throw new Error("SRT 文件不能超过 2MB");
			const cues = parseSrt(await file.text());
			let next = episode;
			let targetTrackId = activeCaptionTrack?.id;
			if (!targetTrackId) {
				const added = addCaptionTrack(next);
				next = added.episode;
				targetTrackId = added.trackId;
				setCaptionTrackId(added.trackId);
			}
			for (const cue of cues) {
				const content = cue.content.trim();
				next = addNLEClip(
					next,
					"caption",
					{
						id: `caption-srt-${crypto.randomUUID()}`,
						title: content.slice(0, 24),
						content,
						start: frameTime(cue.start),
						end: frameTime(cue.end),
						status: "ready",
					},
					targetTrackId,
				);
			}
			change(next);
			setBin("字幕");
			const track = next.tracks.find((candidate) => candidate.id === targetTrackId);
			const first = track?.clips[Math.max(0, track.clips.length - cues.length)];
			if (first) {
				select(first.id);
				seekTo(first.start);
			}
		} catch (error) {
			setCaptionError(error instanceof Error ? error.message : "SRT 导入失败");
		} finally {
			if (srtInputRef.current) srtInputRef.current.value = "";
		}
	};
	const exportSrt = () => {
		setCaptionError("");
		const cues = captionClips
			.filter((clip) => clip.content.trim() && clip.end > clip.start)
			.map((clip) => ({ start: clip.start, end: clip.end, content: clip.content }));
		if (!cues.length) {
			setCaptionError("当前没有可导出的字幕");
			return;
		}
		const blob = new Blob([toSrt(cues)], { type: "application/x-subrip;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		anchor.href = url;
		const languageLabel = activeCaptionTrack?.language?.replace(/[\\/:*?"<>|]/g, "_") ?? "";
		anchor.download = `${episode.title.replace(/[\\/:*?"<>|]/g, "_") || "字幕"}${
			captionTracks.length > 1 ? `-${activeCaptionTrack?.label ?? "字幕"}` : ""
		}${languageLabel ? `-${languageLabel}` : ""}.srt`;
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	};
	const translateActiveCaptionTrack = async () => {
		const sourceTrack = activeCaptionTrack;
		if (!sourceTrack || captionTranslationBusy || saving) return;
		const sourceCues = sourceTrack.clips
			.filter((clip) => clip.content.trim())
			.map((clip) => ({ id: clip.id, text: clip.content }));
		if (!sourceCues.length) {
			setCaptionTranslationError("当前字幕轨没有可翻译的字幕");
			return;
		}
		const sourceSignature = JSON.stringify(
			sourceTrack.clips.map((clip) => [clip.id, clip.content]),
		);
		setCaptionTranslationBusy(true);
		setCaptionTranslationError("");
		try {
			const { systemInstruction, prompt } = buildCaptionTranslationPrompt(
				{
					sourceLanguage: sourceTrack.language ?? "",
					targetLanguage: captionTranslationTarget,
					cues: sourceCues,
				},
				captionTranslationInstruction,
			);
			const raw = await completeCaptionTranslation(prompt, systemInstruction);
			const translations = parseCaptionTranslationResponse(
				raw,
				sourceCues.map((cue) => cue.id),
			);
			const currentEpisode = episodeRef.current;
			const currentSource = currentEpisode.tracks.find((track) => track.id === sourceTrack.id);
			const currentSignature = currentSource
				? JSON.stringify(currentSource.clips.map((clip) => [clip.id, clip.content]))
				: "";
			if (!currentSource || currentSignature !== sourceSignature) {
				throw new Error("翻译期间字幕轨已修改，请重试");
			}
			const duplicated = duplicateCaptionTrack(currentEpisode, sourceTrack.id);
			const copyTrack = duplicated.episode.tracks.find((track) => track.id === duplicated.trackId);
			if (!copyTrack) throw new Error("无法创建译文轨道");
			const translatedClips = copyTrack.clips.map((clip, index) => {
				const sourceClip = currentSource.clips[index];
				const translated = sourceClip ? translations.get(sourceClip.id) : undefined;
				return translated ? { ...clip, content: translated, status: "ready" as const } : clip;
			});
			const next = setCaptionTrackLanguage(
				{
					...duplicated.episode,
					tracks: duplicated.episode.tracks.map((track) =>
						track.id === duplicated.trackId ? { ...track, clips: translatedClips } : track,
					),
				},
				duplicated.trackId,
				captionTranslationTarget,
			);
			change(next);
			setCaptionTrackId(duplicated.trackId);
			setBin("字幕");
			const first = translatedClips.find((clip) => clip.content.trim());
			if (first) {
				select(first.id);
				seekTo(first.start);
			}
		} catch (error) {
			const message =
				error instanceof Error
					? error.message
					: error && typeof error === "object" && "message" in error
						? String((error as { message: unknown }).message)
						: "";
			setCaptionTranslationError(message || "字幕翻译失败，请稍后重试");
		} finally {
			setCaptionTranslationBusy(false);
		}
	};
	/** 时间轴点击定位；开启吸附时对齐到播放头或相邻片段边界。 */
	const handleTimelineSeek = (event: ReactMouseEvent<HTMLDivElement>) => {
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width <= 0) return;
		const raw = ((event.clientX - rect.left) / rect.width) * episode.duration;
		seekTo(
			snapEnabled ? snapTimelineTime(raw, timelineSnapPoints(episode, [playhead])) : frameTime(raw),
		);
	};
	const splitPoint =
		snapEnabled && selected ? snapTimelineTime(playhead, [selected.start, selected.end]) : playhead;
	const canSplit = Boolean(
		selected &&
		splitPoint > selected.start + 1 / 30 - 1e-6 &&
		splitPoint < selected.end - 1 / 30 + 1e-6,
	);
	const splitSelected = () => {
		if (!selected || !canSplit || saving) return;
		const result = splitNLEClip(episode, selected.id, splitPoint, `clip-${crypto.randomUUID()}`);
		change(result.episode);
		select(result.rightId);
	};
	const captureClip =
		clipAtTime(episode, "video", playhead) ??
		(selectedTrack?.type === "video" ? selected : undefined);
	const captureSeconds = captureClip ? sourceTimeForClip(captureClip, playhead) : 0;
	const matchingClips = episode.tracks
		.filter((track) => (bin === "字幕" ? track.type === "caption" : track.type === "video"))
		.flatMap((track) => track.clips)
		.filter((clip) => `${clip.title} ${clip.content}`.toLowerCase().includes(query.toLowerCase()));
	const usedAssetIds = new Set(
		episode.tracks.flatMap((track) =>
			track.clips.flatMap((clip) =>
				[clip.videoUrl, clip.audioUrl, clip.posterUrl, clip.thumbnailUrl]
					.map((url) => (url ? mediaAssetIdFromContentURL(url) : null))
					.filter((id): id is string => Boolean(id)),
			),
		),
	);
	const matchingAssets = (assetProjectFilter === "current" ? assets : allAssets)?.filter(
		(asset) => {
			const matchesKind =
				bin === "音频"
					? asset.kind === "audio"
					: assetKindFilter === "all"
						? asset.kind === "image" || asset.kind === "video"
						: asset.kind === assetKindFilter;
			const matchesQuery = asset.filename.toLowerCase().includes(query.toLowerCase());
			const matchesProject =
				assetProjectFilter === "current" ||
				assetProjectFilter === "all" ||
				asset.projectId === assetProjectFilter;
			const matchesUsage =
				assetUsage === "all" ||
				(assetUsage === "used" ? usedAssetIds.has(asset.id) : !usedAssetIds.has(asset.id));
			const matchesSource =
				assetSourceFilter === "all" ||
				(assetSourceFilter === "other"
					? asset.source !== "upload" && asset.source !== "generation"
					: asset.source === assetSourceFilter);
			const matchesRating =
				assetRatingFilter === "all" || (asset.rating ?? 0) >= Number(assetRatingFilter);
			const matchesFavorite = !assetFavoriteOnly || asset.favorite === true;
			const folderId = asset.folderId?.trim() ?? "";
			const matchesFolder =
				assetFolderFilter === "all" ||
				(assetFolderFilter === "root" ? !folderId : folderId === assetFolderFilter);
			return (
				matchesKind &&
				matchesQuery &&
				matchesProject &&
				matchesUsage &&
				matchesSource &&
				matchesRating &&
				matchesFavorite &&
				matchesFolder
			);
		},
	);
	const assetPool = assetProjectFilter === "current" ? assets : allAssets;
	const assetPoolError = assetProjectFilter === "current" ? assetsError : allAssetsError;
	const assetProjectOptions = assetProjects.filter((project) => project.id !== projectId);
	const assetFolderPool =
		assetProjectFilter === "current"
			? folders
			: assetProjectFilter === "all"
				? Array.from(
						new Map([...allFolders, ...folders].map((folder) => [folder.id, folder])).values(),
					)
				: allFolders.filter((folder) => folder.projectId === assetProjectFilter);
	const assetFolderOptions = libraryFolderOptions(assetFolderPool).map(({ folder, path }) => {
		const pathLabel = path.map((entry) => entry.name).join(" / ");
		const projectName =
			assetProjectFilter === "all"
				? (assetProjects.find((project) => project.id === folder.projectId)?.name ?? "未分项目")
				: "";
		return { folder, label: projectName ? `${projectName} / ${pathLabel}` : pathLabel };
	});
	const previewTitle = inspectedAsset?.filename ?? selected?.title;
	const canPreviewAsset = Boolean(
		inspectedAsset && ["image", "video", "audio"].includes(inspectedAsset.kind),
	);
	const canZoomAsset = inspectedAsset?.kind === "image" || inspectedAsset?.kind === "video";
	const assetPreviewList = matchingAssets ?? [];
	const assetPreviewIndex = inspectedAsset
		? assetPreviewList.findIndex((asset) => asset.id === inspectedAsset.id)
		: -1;
	const stepInspectedAsset = useCallback(
		(direction: -1 | 1) => {
			if (!inspectedAsset || assetPreviewList.length === 0) return;
			const index = assetPreviewList.findIndex((asset) => asset.id === inspectedAsset.id);
			if (index < 0) return;
			const next =
				assetPreviewList[(index + direction + assetPreviewList.length) % assetPreviewList.length];
			if (next) {
				setInspectedAsset(next);
				setAssetPreviewZoom(1);
				setAssetPreviewFit("fit");
			}
		},
		[assetPreviewList, inspectedAsset],
	);
	useEffect(() => {
		if (!assetPreviewOpen) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape" || event.key === " ") {
				event.preventDefault();
				setAssetPreviewOpen(false);
				return;
			}
			if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
				event.preventDefault();
				stepInspectedAsset(event.key === "ArrowLeft" ? -1 : 1);
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [assetPreviewOpen, stepInspectedAsset]);
	useEffect(() => {
		if (!inspectedAsset) setAssetPreviewOpen(false);
	}, [inspectedAsset]);

	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open) requestClose();
			}}
		>
			<Dialog.Portal>
				<Dialog.Overlay className="nle-overlay" />
				<Dialog.Content
					className="nle-workbench"
					aria-describedby={undefined}
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						onRestoreFocus?.();
					}}
					onPointerDownOutside={(event) => event.preventDefault()}
					onEscapeKeyDown={(event) => {
						if (!assetPreviewOpen) return;
						event.preventDefault();
						setAssetPreviewOpen(false);
					}}
				>
					<header className="nle-header">
						<Dialog.Title className="flex items-center gap-2 font-semibold">
							<Clapperboard size={20} />
							剪辑工作台
						</Dialog.Title>
						<span className="nle-title">{episode.title}</span>
						<select
							className="h-8 rounded border border-border bg-background px-2 text-xs"
							aria-label="画幅"
							value={episode.aspectRatio}
							disabled={saving}
							onChange={(event) =>
								change({ ...episode, editVersion: 1, aspectRatio: event.target.value })
							}
						>
							<option>16:9</option>
							<option>9:16</option>
							<option>1:1</option>
						</select>
						<span className="font-mono text-xs">
							{formatFrameTime(playhead)} / {formatFrameTime(episode.duration)}
						</span>
						<button
							className="nle-icon"
							type="button"
							aria-label="撤销"
							title="撤销"
							aria-keyshortcuts="Control+Z Meta+Z"
							disabled={saving || history.past.length === 0}
							onClick={undo}
						>
							<Undo2 size={17} />
						</button>
						<button
							className="nle-icon"
							type="button"
							aria-label="重做"
							title="重做"
							aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
							disabled={saving || history.future.length === 0}
							onClick={redo}
						>
							<Redo2 size={17} />
						</button>
						<button
							className="nle-command"
							type="button"
							aria-label="分割片段"
							title="在播放头分割片段"
							disabled={saving || !canSplit}
							onClick={splitSelected}
						>
							<Scissors size={15} />
							分割片段
						</button>
						<button
							className="nle-command"
							type="button"
							aria-label="吸附"
							title="吸附到播放头/相邻片段"
							aria-pressed={snapEnabled}
							onClick={() => setSnapEnabled((current) => !current)}
						>
							<Magnet size={15} />
							吸附
						</button>
						<button
							className="nle-command"
							type="button"
							aria-label="截帧"
							title="截取当前视频画面"
							disabled={saving || !captureClip?.videoUrl}
							onClick={() => setFrameCaptureOpen(true)}
						>
							<Camera size={15} />
							截帧
						</button>
						<button
							className="nle-command ml-auto"
							type="button"
							disabled={!dirty || saving || !onSave}
							onClick={() => void save()}
						>
							<Save size={15} />
							{saving ? "保存中" : "保存草稿"}
						</button>
						<span className="text-xs text-muted-foreground" role="status" aria-live="polite">
							{saving
								? "保存中"
								: dirty
									? autoSaveFailedRef.current
										? "自动保存失败"
										: "未保存"
									: "已保存"}
						</span>
						{onExportAllStoryboards && (
							<button
								className="nle-command"
								type="button"
								disabled={dirty || saving || exportAllBusy || readyVideoClipCount === 0}
								title={
									dirty
										? "请先保存草稿"
										: readyVideoClipCount === 0
											? "暂无可导出的分镜视频"
											: "导出全部已生成分镜视频"
								}
								onClick={async () => {
									setExportAllBusy(true);
									try {
										await onExportAllStoryboards();
									} catch (error) {
										setSaveError(
											typeof error === "object" && error && "message" in error
												? String(error.message)
												: "导出全部分镜失败",
										);
									} finally {
										setExportAllBusy(false);
									}
								}}
							>
								<Download size={15} />
								{exportAllBusy
									? exportAllProgress
										? `导出中 ${exportAllProgress.current}/${exportAllProgress.total}`
										: "导出中"
									: "导出全部分镜"}
							</button>
						)}
						{onExportAllStoryboardsZip && (
							<button
								className="nle-command"
								type="button"
								disabled={dirty || saving || exportAllBusy || readyVideoClipCount === 0}
								title={
									dirty
										? "请先保存草稿"
										: readyVideoClipCount === 0
											? "暂无可打包的分镜视频"
											: "把全部已生成分镜打包为 ZIP"
								}
								onClick={async () => {
									setExportAllBusy(true);
									try {
										await onExportAllStoryboardsZip();
									} catch (error) {
										setSaveError(
											typeof error === "object" && error && "message" in error
												? String(error.message)
												: "打包分镜失败",
										);
									} finally {
										setExportAllBusy(false);
									}
								}}
							>
								<Download size={15} />
								{exportAllBusy
									? exportAllProgress
										? `打包中 ${exportAllProgress.current}/${exportAllProgress.total}`
										: "打包中"
									: "打包分镜 ZIP"}
							</button>
						)}
						<button
							className="nle-command"
							type="button"
							disabled={saving || !onExportVideo}
							title="导出 MP4 成片（使用当前时间线，未保存修改也会导出）"
							onClick={() => setVideoExportOpen(true)}
						>
							<Film size={15} />
							导出成片
						</button>
						<button
							className="nle-command"
							type="button"
							disabled={dirty || saving || !onExport}
							title={dirty ? "请先保存草稿" : "导出剪映草稿"}
							onClick={() => setExportOpen(true)}
						>
							<Download size={15} />
							导出剪映
						</button>
						<button
							className="nle-icon"
							type="button"
							disabled={saving}
							onClick={requestClose}
							aria-label="关闭剪辑工作台"
							title="关闭"
						>
							<X size={18} />
						</button>
					</header>
					{saveError && (
						<p className="px-4 py-2 text-xs text-error-foreground" role="alert">
							{saveError}
						</p>
					)}
					<div className="nle-main">
						<aside className="nle-bin" aria-label="剪辑素材区">
							<div className="nle-tabs" role="tablist" aria-label="素材分类">
								{bins.map((item) => (
									<button
										key={item}
										type="button"
										role="tab"
										aria-selected={bin === item}
										onClick={() => {
											setBin(item);
											setQuery("");
										}}
									>
										{item}
									</button>
								))}
							</div>
							<label className="nle-search">
								<Search size={16} />
								<input
									aria-label="搜索剪辑素材"
									placeholder="搜索素材"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
							</label>
							<div className="mx-3 mb-2 flex flex-wrap items-center gap-2" aria-label="素材视图">
								<button
									type="button"
									className={`nle-icon ${assetView === "grid" ? "text-primary" : "text-muted-foreground"}`}
									aria-label="网格视图"
									aria-pressed={assetView === "grid"}
									title="网格视图"
									onClick={() => setAssetView("grid")}
								>
									<LayoutGrid size={15} />
								</button>
								<button
									type="button"
									className={`nle-icon ${assetView === "list" ? "text-primary" : "text-muted-foreground"}`}
									aria-label="列表视图"
									aria-pressed={assetView === "list"}
									title="列表视图"
									onClick={() => setAssetView("list")}
								>
									<List size={15} />
								</button>
								{(bin === "素材" || bin === "音频") && (
									<>
										<select
											aria-label="筛选素材项目"
											className="h-8 rounded border border-border bg-background px-2 text-xs"
											value={assetProjectFilter}
											onChange={(event) => {
												setAssetProjectFilter(event.target.value);
												setAssetFolderFilter("all");
												setInspectedAsset(null);
											}}
										>
											<option value="current">当前项目</option>
											<option value="all">全部项目</option>
											{assetProjectOptions.map((project) => (
												<option key={project.id} value={project.id}>
													{project.name}
												</option>
											))}
										</select>
										{bin === "素材" && (
											<select
												aria-label="筛选素材类型"
												className="h-8 rounded border border-border bg-background px-2 text-xs"
												value={assetKindFilter}
												onChange={(event) =>
													setAssetKindFilter(event.target.value as "all" | "video" | "image")
												}
											>
												<option value="all">全部类型</option>
												<option value="video">视频</option>
												<option value="image">图片</option>
											</select>
										)}
										<select
											aria-label="筛选素材来源"
											className="h-8 rounded border border-border bg-background px-2 text-xs"
											value={assetSourceFilter}
											onChange={(event) =>
												setAssetSourceFilter(
													event.target.value as "all" | "upload" | "generation" | "other",
												)
											}
										>
											<option value="all">全部来源</option>
											<option value="upload">本地导入</option>
											<option value="generation">AI 生成</option>
											<option value="other">其他来源</option>
										</select>
										{assetFolderPool.length > 0 && (
											<select
												aria-label="筛选素材文件夹"
												className="h-8 rounded border border-border bg-background px-2 text-xs"
												value={assetFolderFilter}
												onChange={(event) => setAssetFolderFilter(event.target.value)}
											>
												<option value="all">全部文件夹</option>
												<option value="root">未归档</option>
												{assetFolderOptions.map(({ folder, label }) => (
													<option key={folder.id} value={folder.id}>
														{label}
													</option>
												))}
											</select>
										)}
										{allFoldersFailures.length > 0 && (
											<div className="nle-folder-warning">
												<span role="status">
													部分文件夹未加载（{allFoldersFailures.length}）：
													{Array.from(
														new Set(allFoldersFailures.map((failure) => failure.projectName)),
													).join("、")}
												</span>
												{onRetryAllFolders && (
													<button
														type="button"
														aria-label="重试加载文件夹"
														onClick={onRetryAllFolders}
													>
														重试
													</button>
												)}
											</div>
										)}
										<select
											aria-label="筛选素材评分"
											className="h-8 rounded border border-border bg-background px-2 text-xs"
											value={assetRatingFilter}
											onChange={(event) =>
												setAssetRatingFilter(event.target.value as "all" | "3" | "4" | "5")
											}
										>
											<option value="all">全部评分</option>
											<option value="3">≥ 3 星</option>
											<option value="4">≥ 4 星</option>
											<option value="5">5 星</option>
										</select>
										<button
											type="button"
											className={`nle-icon ${assetFavoriteOnly ? "text-primary" : "text-muted-foreground"}`}
											aria-label="仅看收藏"
											aria-pressed={assetFavoriteOnly}
											title="仅看收藏"
											onClick={() => setAssetFavoriteOnly((value) => !value)}
										>
											<Star size={15} />
										</button>
										<select
											aria-label="筛选素材"
											className="h-8 rounded border border-border bg-background px-2 text-xs"
											value={assetUsage}
											onChange={(event) =>
												setAssetUsage(event.target.value as "all" | "used" | "unused")
											}
										>
											<option value="all">全部素材</option>
											<option value="used">已使用</option>
											<option value="unused">未使用</option>
										</select>
									</>
								)}
							</div>
							{bin === "字幕" && (
								<>
									{captionTracks.length > 0 && (
										<>
											<label className="mx-3 mb-2 flex items-center gap-2 text-xs text-muted-foreground">
												<span>字幕轨</span>
												<select
													aria-label="当前字幕轨"
													className="min-w-0 flex-1 h-8 rounded border border-border bg-background px-2 text-xs"
													value={activeCaptionTrack?.id ?? ""}
													onChange={(event) => {
														const nextTrack = captionTracks.find(
															(track) => track.id === event.target.value,
														);
														setCaptionTrackId(event.target.value);
														setCaptionTranslationTarget(
															nextTrack?.language === "英文" ? "中文" : "英文",
														);
														setCaptionTranslationError("");
													}}
												>
													{captionTracks.map((track) => (
														<option key={track.id} value={track.id}>
															{track.label}（{track.clips.length}）
															{track.language ? ` · ${track.language}` : ""}
														</option>
													))}
												</select>
											</label>
											<label className="mx-3 mb-2 flex items-center gap-2 text-xs text-muted-foreground">
												<span>语言</span>
												<select
													aria-label="字幕轨语言"
													className="min-w-0 flex-1 h-8 rounded border border-border bg-background px-2 text-xs"
													value={activeCaptionTrack?.language ?? ""}
													disabled={saving}
													onChange={(event) =>
														change(
															setCaptionTrackLanguage(
																episode,
																activeCaptionTrack?.id ?? "",
																event.target.value,
															),
														)
													}
												>
													<option value="">无标记</option>
													{captionLanguageOptions.map((language) => (
														<option key={language} value={language}>
															{language}
														</option>
													))}
												</select>
											</label>
											<label className="mx-3 mb-2 flex items-center gap-2 text-xs text-muted-foreground">
												<span>轨样式</span>
												<select
													aria-label="字幕轨默认样式"
													className="min-w-0 flex-1 h-8 rounded border border-border bg-background px-2 text-xs"
													title="应用到本轨全部字幕，并作为新增或导入字幕的默认样式"
													value={activeCaptionTrack?.captionStyle ? "custom" : ""}
													disabled={saving}
													onChange={(event) => {
														if (!activeCaptionTrack || event.target.value === "custom") return;
														const preset = captionStylePresets.find(
															(candidate) => candidate.id === event.target.value,
														);
														change(
															preset
																? applyCaptionStyleToTrack(
																		episode,
																		activeCaptionTrack.id,
																		preset.style,
																	)
																: setCaptionTrackDefaultStyle(
																		episode,
																		activeCaptionTrack.id,
																		undefined,
																	),
														);
													}}
												>
													<option value="">无默认</option>
													{captionStylePresets.map((preset) => (
														<option key={preset.id} value={preset.id}>
															{preset.label}
														</option>
													))}
													{activeCaptionTrack?.captionStyle && (
														<option value="custom" disabled>
															自定义样式
														</option>
													)}
												</select>
											</label>
											<label className="mx-3 mb-2 flex items-center gap-2 text-xs text-muted-foreground">
												<span>译为</span>
												<select
													aria-label="字幕翻译目标语言"
													className="min-w-0 flex-1 h-8 rounded border border-border bg-background px-2 text-xs"
													value={captionTranslationTarget}
													disabled={saving || captionTranslationBusy}
													onChange={(event) => setCaptionTranslationTarget(event.target.value)}
												>
													{captionLanguageOptions.map((language) => (
														<option key={language} value={language}>
															{language}
														</option>
													))}
												</select>
											</label>
										</>
									)}
									{selected && selectedTrack?.type === "caption" && captionTracks.length > 1 && (
										<label className="mx-3 mb-2 flex items-center gap-2 text-xs text-muted-foreground">
											<span>移动片段</span>
											<select
												aria-label="移动字幕到轨"
												className="min-w-0 flex-1 h-8 rounded border border-border bg-background px-2 text-xs"
												value={selectedTrack.id}
												onChange={(event) => moveSelectedCaptionToTrack(event.target.value)}
											>
												{captionTracks.map((track) => (
													<option key={track.id} value={track.id}>
														{track.label}
													</option>
												))}
											</select>
										</label>
									)}
									<div className="mx-3 mb-2 flex flex-wrap gap-2">
										<button
											type="button"
											className="nle-command"
											disabled={saving}
											onClick={() => srtInputRef.current?.click()}
										>
											<Upload size={15} />
											导入 SRT
										</button>
										<button
											type="button"
											className="nle-command"
											disabled={saving || !hasCaption}
											onClick={exportSrt}
										>
											<Download size={15} />
											导出 SRT
										</button>
										<button
											type="button"
											className="nle-command"
											aria-label="新增字幕轨"
											disabled={saving}
											onClick={() => {
												const added = addCaptionTrack(episode);
												change(added.episode);
												setCaptionTrackId(added.trackId);
											}}
										>
											<Plus size={15} />
											新增字幕轨
										</button>
										<button
											type="button"
											className="nle-command"
											aria-label="复制字幕轨"
											title="复制当前字幕轨的时间、文本、样式和语言"
											disabled={saving || !activeCaptionTrack}
											onClick={() => {
												if (!activeCaptionTrack) return;
												const duplicated = duplicateCaptionTrack(episode, activeCaptionTrack.id);
												change(duplicated.episode);
												setCaptionTrackId(duplicated.trackId);
											}}
										>
											<Copy size={15} />
											复制字幕轨
										</button>
										<button
											type="button"
											className="nle-command"
											aria-label="翻译当前字幕轨"
											title="调用已配置的文本模型，把当前字幕轨翻译后创建一条新字幕轨"
											disabled={
												saving ||
												captionTranslationBusy ||
												!activeCaptionTrack?.clips.some((clip) => clip.content.trim())
											}
											onClick={() => void translateActiveCaptionTrack()}
										>
											<Languages size={15} />
											{captionTranslationBusy ? "翻译中…" : "翻译字幕"}
										</button>
										<input
											ref={srtInputRef}
											hidden
											type="file"
											accept=".srt,text/plain"
											aria-label="选择 SRT 字幕文件"
											onChange={(event) => {
												const file = event.target.files?.[0];
												if (file) void importSrt(file);
											}}
										/>
									</div>
									{captionError && (
										<p role="alert" className="mx-3 mb-2 text-xs text-error-foreground">
											{captionError}
										</p>
									)}
									{captionTranslationError && (
										<p role="alert" className="mx-3 mb-2 text-xs text-error-foreground">
											{captionTranslationError}
										</p>
									)}
									<button
										type="button"
										className="nle-command mx-3 mb-2"
										disabled={saving}
										onClick={() => {
											const start = frameTime(
												Math.max(0, Math.min(selected?.start ?? 0, episode.duration - 1 / 30)),
											);
											const clip: TimelineClip = {
												id: `caption-${crypto.randomUUID()}`,
												title: "新字幕",
												content: "新字幕",
												start,
												end: frameTime(Math.min(episode.duration, start + 2)),
												status: "ready",
											};
											let next = episode;
											let targetTrackId = activeCaptionTrack?.id;
											if (!targetTrackId) {
												const added = addCaptionTrack(next);
												next = added.episode;
												targetTrackId = added.trackId;
												setCaptionTrackId(added.trackId);
											}
											change(addNLEClip(next, "caption", clip, targetTrackId));
											select(clip.id);
										}}
									>
										<Plus size={15} />
										添加字幕
									</button>
								</>
							)}
							<div className={`nle-bin-items${assetView === "list" ? " nle-bin-list" : ""}`}>
								{bin === "分镜" || bin === "字幕" ? (
									<>
										<p className="col-span-full text-xs text-muted-foreground">
											{episode.title}（{matchingClips.length}）
										</p>
										{matchingClips.map((clip) => (
											<button
												className="nle-media"
												aria-pressed={!inspectedAsset && selectedId === clip.id}
												key={clip.id}
												type="button"
												onClick={() => select(clip.id)}
											>
												{bin === "分镜" ? (
													<ClipThumbnail clip={clip} />
												) : (
													<span className="nle-caption-text">{clip.content}</span>
												)}
												<span className="nle-media-title">{clip.title}</span>
												<span className="nle-duration">{(clip.end - clip.start).toFixed(2)}s</span>
											</button>
										))}
										{matchingClips.length === 0 && <p className="nle-empty">没有匹配的片段</p>}
									</>
								) : (
									<>
										{assetPoolError ? (
											<p role="alert" className="nle-empty text-error-foreground">
												素材读取失败，请关闭后重试
											</p>
										) : !assetPool ? (
											<p className="nle-empty">正在读取素材…</p>
										) : (
											<>
												{matchingAssets?.map((asset) => (
													<button
														className="nle-media"
														aria-pressed={inspectedAsset?.id === asset.id}
														key={asset.id}
														type="button"
														onClick={() => setInspectedAsset(asset)}
													>
														{asset.kind === "audio" ? (
															<Music2 className="m-auto" />
														) : asset.posterUrl || asset.kind === "image" ? (
															<img src={asset.posterUrl || asset.url} alt="" />
														) : (
															<Film className="m-auto" />
														)}
														<span className="nle-media-title">{asset.filename}</span>
													</button>
												))}
												{matchingAssets?.length === 0 && (
													<p className="nle-empty">暂无{bin === "音频" ? "音频" : "素材"}</p>
												)}
											</>
										)}
									</>
								)}
							</div>
						</aside>
						<section className="nle-preview" aria-label="剪辑预览">
							{!inspectedAsset ? (
								<EpisodeNLEPlayer
									ref={playerRef}
									episode={episode}
									seekTime={seekRequest.time}
									seekNonce={seekRequest.nonce}
									onTimeChange={setPlayhead}
								/>
							) : (
								<>
									<div
										className="nle-preview-stage"
										style={{ aspectRatio: episode.aspectRatio.replace(":", "/") }}
									>
										<AssetMediaPreview
											asset={inspectedAsset}
											label={previewTitle ?? inspectedAsset.filename}
											onDuration={(duration) =>
												setAudioDurations((current) => ({
													...current,
													[inspectedAsset.url]: duration,
												}))
											}
										/>
									</div>
								</>
							)}
							<div className="nle-preview-toolbar">
								<p className="text-xs text-muted-foreground">{previewTitle ?? "未选择片段"}</p>
								{canPreviewAsset && (
									<button
										type="button"
										className="nle-command"
										aria-label="全屏预览"
										title="全屏预览素材"
										onClick={() => {
											setAssetPreviewOpen(true);
											setAssetPreviewZoom(1);
											setAssetPreviewFit("fit");
										}}
									>
										全屏预览
									</button>
								)}
							</div>
							<div className="nle-drami" aria-label="Drami 剪辑助手">
								<div className="nle-drami-heading">
									<strong>Drami 剪辑助手</strong>
									<span className="nle-drami-meta">
										{dramiSource && (
											<span className="nle-drami-source">
												{dramiSource === "model" ? "模型筛选" : "本地规则"}
											</span>
										)}
										<span>已读取 {storyboardCount} 个分镜</span>
									</span>
								</div>
								<div className="nle-drami-command">
									<input
										aria-label="Drami 剪辑指令"
										value={dramiPrompt}
										onChange={(event) => setDramiPrompt(event.target.value)}
										placeholder="把这段辩论剪得更紧张，保留观众反应"
									/>
									<label className="nle-drami-shot">
										<span>镜头</span>
										<select
											className="h-8 rounded border border-border bg-background px-2 text-xs"
											aria-label="Drami 镜头节奏"
											value={dramiMaxShotSeconds}
											onChange={(event) => setDramiMaxShotSeconds(Number(event.target.value))}
										>
											<option value={2}>2 秒</option>
											<option value={3}>3 秒</option>
											<option value={4}>4 秒</option>
											<option value={5}>5 秒</option>
										</select>
									</label>
									<button
										type="button"
										onClick={() => void generateDramiPlan()}
										disabled={dramiBusy}
									>
										{dramiBusy ? "正在理解…" : "生成剪辑方案"}
									</button>
								</div>
								<p className="nle-drami-hint">
									自然语言指令会先匹配本地可执行方案；模型只筛选和排序，不会改写时间线。
								</p>
								{dramiBusy && (
									<p className="nle-drami-status" role="status">
										Drami 正在理解指令并筛选方案…
									</p>
								)}
								{dramiNotice && (
									<p className="nle-drami-status" role="status">
										{dramiNotice}
									</p>
								)}
								{dramiError && (
									<p role="alert" className="px-3 pb-2 text-xs text-error-foreground">
										{dramiError}
									</p>
								)}
								{dramiGenerated && (
									<div className="nle-drami-plan" role="region" aria-label="剪辑方案">
										{dramiSummary && <p className="nle-drami-summary">{dramiSummary}</p>}
										{dramiPlan.length === 0 ? (
											<p className="nle-empty">当前时间线没有可自动执行的剪辑方案。</p>
										) : (
											dramiPlan.map((proposal) => (
												<div
													className="nle-drami-proposal"
													key={proposal.id}
													role="group"
													aria-label={proposal.label}
												>
													<button
														className="nle-drami-proposal-title"
														type="button"
														aria-label={`预览${proposal.label}`}
														onClick={() => seekTo(proposal.start)}
													>
														{proposal.label}
													</button>
													<div className="nle-drami-proposal-copy">
														<span className="nle-drami-proposal-description">
															{proposal.description}
														</span>
														{proposal.reason && (
															<span className="nle-drami-reason">{proposal.reason}</span>
														)}
													</div>
													{dramiApplied[proposal.id] ? (
														<button
															className="nle-command"
															type="button"
															aria-label={`取消应用${proposal.label}`}
															onClick={() => undoDramiProposal(proposal.id)}
														>
															取消应用
														</button>
													) : (
														<button
															className="nle-command"
															type="button"
															aria-label={`应用${proposal.label}`}
															onClick={() => applyDramiProposal(proposal)}
														>
															应用
														</button>
													)}
												</div>
											))
										)}
										{dramiPlan.some((proposal) => !dramiApplied[proposal.id]) && (
											<button
												className="nle-command"
												type="button"
												aria-label="全部应用"
												onClick={applyAllDrami}
											>
												全部应用
											</button>
										)}
									</div>
								)}
							</div>
						</section>
						<aside className="nle-inspector" aria-label="片段检查器">
							<div className="nle-tabs" role="tablist" aria-label="片段参数">
								{panels.map((item) => (
									<button
										key={item}
										type="button"
										role="tab"
										aria-selected={panel === item}
										onClick={() => setPanel(item)}
									>
										{item}
									</button>
								))}
							</div>
							<div className="nle-inspector-body">
								<h2 className="mb-4 text-sm font-medium">{previewTitle ?? "未选择片段"}</h2>
								{inspectedAsset ? (
									<dl>
										<dt>文件</dt>
										<dd>{inspectedAsset.filename}</dd>
										<dt>类型</dt>
										<dd>{inspectedAsset.mimeType}</dd>
										<dt>时长</dt>
										<dd>{inspectedDuration ?? "未知"}</dd>
									</dl>
								) : selected ? (
									<fieldset disabled={saving}>
										{selectedTrack?.type === "caption" ? (
											<EpisodeNLECaptionInspector
												key={JSON.stringify(selected)}
												clip={selected}
												captionLanguage={selectedTrack.language}
												onApply={(clip) => change(replaceNLEClip(episode, clip.id, clip))}
												onApplyStyleToTrack={(style) => {
													if (selectedTrack?.type !== "caption") return;
													change(applyCaptionStyleToTrack(episode, selectedTrack.id, style));
												}}
												onApplyStyleToLanguage={(style) => {
													if (!selectedTrack.language?.trim()) {
														setCaptionError("请先设置字幕轨语言");
														return;
													}
													setCaptionError("");
													change(
														applyCaptionStyleToLanguage(episode, selectedTrack.language, style),
													);
												}}
											/>
										) : (
											<EpisodeNLEInspector
												key={JSON.stringify(selected)}
												clip={selected}
												panel={panel}
												audio={
													selectedTrack?.type === "voiceover" || selectedTrack?.type === "music"
												}
												sourceDuration={selectedSourceDuration}
												onApply={(clip) =>
													change(
														replaceNLEClip(
															episode,
															clip.id,
															clip,
															assets?.find(
																(asset) => asset.url === (clip.audioUrl ?? clip.videoUrl),
															)?.durationSeconds,
														),
													)
												}
											/>
										)}
										<button
											type="button"
											className="nle-command mt-3"
											aria-label="创建副本"
											title="创建副本"
											aria-keyshortcuts="Control+D Meta+D"
											onClick={duplicateSelected}
										>
											<Copy size={15} />
										</button>
										<button
											type="button"
											className="nle-command mt-3"
											aria-label="删除片段"
											title={
												selectedTrack?.type === "video" ? "删除片段，后续片段前移" : "删除片段"
											}
											aria-keyshortcuts="Delete Backspace"
											onClick={removeSelected}
										>
											<Trash2 size={15} />
										</button>
										<button
											type="button"
											className="nle-command mt-3"
											aria-label="恢复原始时长"
											title={
												canRestoreSource
													? `恢复为素材完整时长 ${selectedSourceDuration?.toFixed(3)} s（起点归零、速度 1）`
													: "素材原始时长未知，无法恢复"
											}
											disabled={saving || !canRestoreSource}
											onClick={restoreSelectedSource}
										>
											<RotateCcw size={15} />
											恢复原始时长
										</button>
									</fieldset>
								) : (
									<p className="text-xs text-muted-foreground">未选择片段</p>
								)}
							</div>
						</aside>
					</div>
					<section
						ref={timelineRef}
						className="nle-timeline"
						aria-label="剪辑时间轴"
						onWheel={applyTimelineWheel}
						style={{ "--nle-track-width": `${Math.round(timelineTrackWidth)}px` } as CSSProperties}
					>
						<div
							className="nle-timeline-toolbar"
							aria-label="时间轴缩放工具栏"
							title="Ctrl/Cmd + 滚轮或触控板捏合缩放"
						>
							<span>时间轴缩放</span>
							<button
								type="button"
								aria-label="缩小时间轴"
								disabled={timelineZoom <= 1}
								onClick={() => applyTimelineZoom(timelineZoom - 0.25)}
							>
								−
							</button>
							<input
								type="range"
								aria-label="时间轴缩放"
								min={1}
								max={4}
								step={0.25}
								value={timelineZoom}
								onChange={(event) => applyTimelineZoom(Number(event.currentTarget.value))}
							/>
							<button
								type="button"
								aria-label="放大时间轴"
								disabled={timelineZoom >= 4}
								onClick={() => applyTimelineZoom(timelineZoom + 0.25)}
							>
								+
							</button>
							<span className="nle-timeline-zoom-value">{Math.round(timelineZoom * 100)}%</span>
							<button
								type="button"
								aria-label="新增视频轨"
								title="新增空视频轨，可把视频片段拖入"
								disabled={saving}
								onClick={() => change(addVideoTrack(episode).episode)}
							>
								<Plus size={12} />
								新增视频轨
							</button>
						</div>
						<div className="nle-track">
							<span>时间</span>
							<div className="nle-ruler">
								{Array.from({ length: 7 }, (_, index) => (
									<span key={index}>{formatTimelineTime((episode.duration * index) / 6)}</span>
								))}
							</div>
						</div>
						{episode.tracks.map((track) => (
							<div className="nle-track" key={track.id}>
								<span>{track.label}</span>
								<div
									className={`nle-track-clips${
										clipDrag?.crossTrack &&
										clipDrag.targetTrackId === track.id &&
										clipDrag.sourceTrackId !== track.id
											? " nle-drop-target"
											: ""
									}`}
									data-nle-track-id={track.id}
									data-nle-track-type={track.type}
									onClick={handleTimelineSeek}
									title="点击定位播放头"
									style={
										track.type === "caption"
											? { height: 46 + Math.max(0, captionLaneCount - 1) * 24 }
											: undefined
									}
								>
									{snapGuide !== null && (
										<span
											className="nle-snap-guide"
											aria-hidden="true"
											style={{
												left: `${(snapGuide / Math.max(episode.duration, 1 / 30)) * 100}%`,
											}}
										/>
									)}
									{track.clips.map((clip) => {
										const dragging = clipDrag?.id === clip.id;
										const captionLane =
											track.type === "caption" ? (captionLanes.get(clip.id) ?? 0) : 0;
										const previewStart =
											dragging && (clipDrag.mode === "trim-start" || clipDrag.mode === "slide")
												? clipDrag.previewStart
												: clip.start;
										const previewEnd =
											dragging && (clipDrag.mode === "trim-end" || clipDrag.mode === "slide")
												? clipDrag.previewEnd
												: clip.end;
										const dragOffset = dragging && clipDrag.mode === "move" ? clipDrag.deltaX : 0;
										const fadeIn =
											dragging && clipDrag.mode === "fade-in"
												? clipDrag.previewFadeIn
												: (clip.edit?.fadeIn ?? 0);
										const fadeOut =
											dragging && clipDrag.mode === "fade-out"
												? clipDrag.previewFadeOut
												: (clip.edit?.fadeOut ?? 0);
										const clipDuration = Math.max(previewEnd - previewStart, 1 / NLE_FPS);
										const fadeInPercent = Math.min(100, (fadeIn / clipDuration) * 100);
										const fadeOutPercent = Math.min(100, (fadeOut / clipDuration) * 100);
										const showFadeHandles =
											track.type === "video" ||
											track.type === "voiceover" ||
											track.type === "music";
										return (
											<button
												type="button"
												key={clip.id}
												aria-label={`${track.label}：${clip.title}`}
												aria-pressed={!inspectedAsset && selectedId === clip.id}
												data-nle-draggable="true"
												data-nle-dragging={dragging ? "true" : undefined}
												title={`${clip.title} ${(clip.end - clip.start).toFixed(2)}s${
													track.type === "video"
														? " · 拖拽排序，拖到另一条视频轨可跨轨搬移；拖动两侧边缘裁剪；顶部圆点调整淡入/淡出"
														: track.type === "caption"
															? " · 拖动移动时间，拖动两侧边缘裁剪；可拖到同类字幕轨"
															: track.type === "voiceover" || track.type === "music"
																? " · 拖动移动时间，拖动两侧边缘裁剪；顶部圆点调整淡入/淡出；可拖到同类音轨"
																: " · 拖动移动时间"
												}`}
												onPointerDown={(event) => startClipDrag(event, clip)}
												onPointerMove={moveClipDrag}
												onPointerUp={finishClipDrag}
												onPointerCancel={cancelClipDrag}
												onClick={(event) => {
													event.stopPropagation();
													if (suppressClipClickRef.current) return;
													select(clip.id);
												}}
												style={{
													top: track.type === "caption" ? captionLane * 24 : undefined,
													height: track.type === "caption" ? 22 : undefined,
													bottom: track.type === "caption" ? "auto" : undefined,
													left: `${Math.min(99.5, (previewStart / Math.max(episode.duration, 1 / 30)) * 100)}%`,
													width: `${Math.max(((Math.min(previewEnd, episode.duration) - previewStart) / Math.max(episode.duration, 1 / 30)) * 100, 0.5)}%`,
													transform: dragOffset ? `translateX(${dragOffset}px)` : undefined,
													zIndex: dragging ? 2 : undefined,
													opacity: dragging ? 0.78 : undefined,
												}}
											>
												{track.type === "video" && <ClipThumbnail clip={clip} />}
												{clip.audioUrl && <EpisodeNLEWaveform clip={clip} />}
												<span>
													{track.type === "caption" ? clip.content : clip.title}
													{track.type !== "video" &&
													track.type !== "caption" &&
													!clip.audioUrl &&
													!clip.videoUrl
														? "【待生成】"
														: ""}
												</span>
												{showFadeHandles && fadeIn > 0 && (
													<span
														className="nle-fade-region nle-fade-region-in"
														style={{ width: `${fadeInPercent}%` }}
														aria-hidden="true"
													/>
												)}
												{showFadeHandles && fadeOut > 0 && (
													<span
														className="nle-fade-region nle-fade-region-out"
														style={{ width: `${fadeOutPercent}%` }}
														aria-hidden="true"
													/>
												)}
												{track.type === "video" && (
													<>
														<span
															className="nle-trim-handle nle-trim-handle-start"
															data-nle-trim="start"
															aria-hidden="true"
														/>
														<span
															className="nle-trim-handle nle-trim-handle-end"
															data-nle-trim="end"
															aria-hidden="true"
														/>
													</>
												)}
												{(track.type === "caption" ||
													track.type === "voiceover" ||
													track.type === "music") && (
													<>
														<span
															className="nle-trim-handle nle-trim-handle-start"
															data-nle-trim="start"
															aria-hidden="true"
														/>
														<span
															className="nle-trim-handle nle-trim-handle-end"
															data-nle-trim="end"
															aria-hidden="true"
														/>
													</>
												)}
												{showFadeHandles && (
													<>
														<span
															className="nle-fade-handle nle-fade-handle-in"
															data-nle-fade="in"
															title="拖动调整淡入"
															aria-hidden="true"
														/>
														<span
															className="nle-fade-handle nle-fade-handle-out"
															data-nle-fade="out"
															title="拖动调整淡出"
															aria-hidden="true"
														/>
													</>
												)}
											</button>
										);
									})}
									<div
										className="nle-playhead"
										style={{ left: `${Math.min(100, (playhead / episode.duration) * 100)}%` }}
									/>
								</div>
							</div>
						))}
						<p className="nle-timeline-hint">
							视频轨：按住片段拖动排序，拖到另一条视频轨可跨轨搬移；拖动两侧边缘裁剪，顶部圆点调整原声淡入/淡出；字幕/音频轨：拖动片段移动时间或拖动两侧边缘裁剪，音频片段顶部圆点可拖淡入/淡出；快捷键：Space
							播放/暂停，←/→ 逐帧，Delete 删除，Ctrl/Cmd+D 副本，Ctrl/Cmd+Z 撤销
						</p>
					</section>
					{exportOpen && onExport && (
						<EpisodeNLEExportDialog
							initialRoot={draftsRoot}
							title={episode.title}
							preflight={jianyingPreflight}
							onExport={onExport}
							onClose={() => setExportOpen(false)}
						/>
					)}
					{captureClip?.videoUrl && (
						<FrameCaptureDialog
							open={frameCaptureOpen}
							src={captureClip.videoUrl}
							title={captureClip.title}
							projectId={projectId}
							initialTime={captureSeconds}
							onClose={() => setFrameCaptureOpen(false)}
						/>
					)}
					{inspectedAsset?.kind === "audio" && (
						<div className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-2">
							<select
								className="h-8 rounded border border-border bg-background px-2 text-xs"
								aria-label="音频目标轨道"
								value={audioTrack}
								onChange={(event) =>
									setAudioTrack(event.target.value === "music" ? "music" : "voiceover")
								}
							>
								<option value="voiceover">旁白</option>
								<option value="music">音乐</option>
							</select>
							<button
								type="button"
								className="nle-command"
								disabled={
									saving || inspectedAsset.storageStatus === "missing" || !inspectedDuration
								}
								onClick={() => {
									const start = selected?.start ?? 0;
									const clip: TimelineClip = {
										id: `audio-${crypto.randomUUID()}`,
										title: inspectedAsset.filename,
										content: "",
										start,
										end: frameTime(start + (inspectedDuration ?? 0)),
										status: "ready",
										audioUrl: inspectedAsset.url,
										edit: { ...defaultClipEdit },
									};
									change(addNLEClip(episode, audioTrack, clip));
									select(clip.id);
								}}
							>
								<Plus size={15} />
								添加到音轨
							</button>
						</div>
					)}
					{inspectedAsset?.kind === "video" && selected && selectedTrack?.type === "video" && (
						<button
							type="button"
							className="nle-command"
							disabled={saving || inspectedAsset.storageStatus === "missing"}
							onClick={() => {
								const duration = frameTime(
									inspectedAsset.durationSeconds ?? selected.end - selected.start,
								);
								change(
									replaceNLEClip(
										episode,
										selected.id,
										{
											videoUrl: inspectedAsset.url,
											posterUrl: inspectedAsset.posterUrl,
											status: "ready",
											end: selected.start + duration,
											edit: { ...defaultClipEdit },
										},
										inspectedAsset.durationSeconds,
									),
								);
								setInspectedAsset(null);
							}}
						>
							<Plus size={15} />
							替换选中分镜素材
						</button>
					)}
					{assetPreviewOpen && inspectedAsset && canPreviewAsset && (
						<div
							className="nle-asset-preview"
							role="dialog"
							aria-modal="true"
							aria-label="素材全屏预览"
							onMouseDown={(event) => {
								if (event.target === event.currentTarget) setAssetPreviewOpen(false);
							}}
						>
							<div className="nle-asset-preview-toolbar">
								<strong>{inspectedAsset.filename}</strong>
								<span className="nle-asset-preview-count">
									{assetPreviewIndex >= 0
										? `${assetPreviewIndex + 1} / ${assetPreviewList.length}`
										: ""}
								</span>
								{canZoomAsset && (
									<div className="nle-asset-preview-zoom-controls">
										<button
											type="button"
											className="nle-command"
											aria-label="缩小预览"
											disabled={assetPreviewZoom <= 0.5}
											onClick={() => {
												setAssetPreviewFit("fit");
												setAssetPreviewZoom((current) => clampAssetPreviewZoom(current - 0.25));
											}}
										>
											−
										</button>
										<span aria-label="预览缩放" aria-live="polite">
											{Math.round(assetPreviewZoom * 100)}%
										</span>
										<button
											type="button"
											className="nle-command"
											aria-label="放大预览"
											disabled={assetPreviewZoom >= 3}
											onClick={() => {
												setAssetPreviewFit("fit");
												setAssetPreviewZoom((current) => clampAssetPreviewZoom(current + 0.25));
											}}
										>
											+
										</button>
										<button
											type="button"
											className="nle-command"
											aria-pressed={assetPreviewFit === "fit"}
											onClick={() => {
												setAssetPreviewFit("fit");
												setAssetPreviewZoom(1);
											}}
										>
											适应窗口
										</button>
										<button
											type="button"
											className="nle-command"
											aria-pressed={assetPreviewFit === "actual"}
											onClick={() => {
												setAssetPreviewFit("actual");
												setAssetPreviewZoom(1);
											}}
										>
											原始尺寸
										</button>
									</div>
								)}
								<a
									className="nle-command"
									href={inspectedAsset.url}
									download={inspectedAsset.filename}
									aria-label="下载当前素材"
									title="下载当前素材"
								>
									<Download size={16} />
								</a>
								<button
									type="button"
									className="nle-command"
									aria-label="上一个素材"
									disabled={assetPreviewList.length <= 1}
									onClick={() => stepInspectedAsset(-1)}
								>
									<ChevronLeft size={16} />
								</button>
								<button
									type="button"
									className="nle-command"
									aria-label="下一个素材"
									disabled={assetPreviewList.length <= 1}
									onClick={() => stepInspectedAsset(1)}
								>
									<ChevronRight size={16} />
								</button>
								<button
									type="button"
									className="nle-command"
									aria-label="关闭素材预览"
									onClick={() => setAssetPreviewOpen(false)}
								>
									<X size={16} />
								</button>
							</div>
							<div className="nle-asset-preview-stage">
								<div
									className={`nle-asset-preview-media${assetPreviewFit === "actual" ? " is-actual" : ""}`}
									style={{ transform: `scale(${assetPreviewZoom})` }}
								>
									<AssetMediaPreview
										asset={inspectedAsset}
										label={inspectedAsset.filename}
										onDuration={(duration) =>
											setAudioDurations((current) => ({
												...current,
												[inspectedAsset.url]: duration,
											}))
										}
									/>
								</div>
							</div>
						</div>
					)}
					{videoExportOpen && onExportVideo && (
						<EpisodeNLEVideoExportDialog
							title={episode.title}
							onExport={(resolution, signal) => onExportVideo(episode, resolution, signal)}
							onClose={() => setVideoExportOpen(false)}
						/>
					)}
					<AlertDialog.Root open={discardOpen} onOpenChange={setDiscardOpen}>
						<AlertDialog.Portal>
							<AlertDialog.Overlay className="nle-confirm-overlay" />
							<AlertDialog.Content className="nle-confirm">
								<AlertDialog.Title>放弃未保存的剪辑？</AlertDialog.Title>
								<AlertDialog.Description className="my-3 text-xs text-muted-foreground">
									尚未保存的参数将被丢弃。
								</AlertDialog.Description>
								<div className="flex justify-end gap-3">
									<AlertDialog.Cancel className="nle-command">继续编辑</AlertDialog.Cancel>
									<AlertDialog.Action className="nle-command" onClick={onClose}>
										放弃更改
									</AlertDialog.Action>
								</div>
							</AlertDialog.Content>
						</AlertDialog.Portal>
					</AlertDialog.Root>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

function AssetMediaPreview({
	asset,
	label,
	onDuration,
}: {
	asset: MediaAsset;
	label: string;
	onDuration?: (duration: number) => void;
}) {
	if (asset.kind === "video") {
		return (
			<video
				key={asset.url}
				src={asset.url}
				poster={asset.posterUrl}
				controls
				preload="metadata"
				aria-label={label}
			/>
		);
	}
	if (asset.kind === "image") return <img src={asset.url} alt={label} />;
	if (asset.kind === "audio") {
		return (
			<audio
				key={asset.url}
				src={asset.url}
				controls
				aria-label={label}
				onLoadedMetadata={(event) => {
					const duration = event.currentTarget.duration;
					if (Number.isFinite(duration) && duration > 0) onDuration?.(duration);
				}}
			/>
		);
	}
	if (asset.posterUrl) return <img src={asset.posterUrl} alt={label} />;
	return <p className="text-sm text-muted-foreground">当前素材暂无可预览媒体</p>;
}

function ClipThumbnail({ clip }: { clip: TimelineClip }) {
	const url = clip.posterUrl || clip.thumbnailUrl;
	return url ? (
		<img src={url} alt="" />
	) : (
		<Film className="m-auto text-muted-foreground" size={24} />
	);
}

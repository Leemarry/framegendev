import type { MediaPlayerInstance } from "@vidstack/react";
import { Clapperboard, Download, Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
	getWorkspaceResolvedEpisode,
	updateWorkspaceEpisode,
	exportWorkspaceEpisodeJianyingDraft,
	exportWorkspaceEpisodeVideo,
	workspaceEpisodePreviewStreamURL,
	workspaceResolvedEpisodeKey,
} from "@/domains/workspace/api/workspace";
import {
	getJianyingDraftSettings,
	jianyingDraftSettingsKey,
} from "@/domains/settings/api/settings";
import { getMediaAssets } from "@/domains/workspace/api/media";
import { getLibraryFolders, libraryFoldersKey } from "@/domains/workspace/api/library-folders";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import { EpisodeCanvasView } from "@/domains/episode/components/EpisodeCanvasView";
import { EpisodeTimelineEditor } from "@/domains/episode/components/EpisodeTimelineEditor";
import { EpisodeNLEWorkbench } from "@/domains/episode/components/EpisodeNLEWorkbench";
import { EpisodeNLEPlayer } from "@/domains/episode/components/EpisodeNLEPlayer";
import { EpisodePreviewPlayer } from "@/domains/episode/components/EpisodePreviewPlayer";
import {
	buildEpisodeVideoContext,
	episodeVideoGenerationTitleId,
	findEpisodeVideoSourceSection,
	firstVideoAssetSource,
	useEpisodeVideoGenerationRequest,
} from "@/domains/episode/components/EpisodeVideoGenerationDialog";
import { downloadGeneratedAssetToDirectory } from "@/domains/generation/components/generatedResultActions";
import { pickDownloadDirectory } from "@/domains/workspace/lib/downloads";
import { createZipBlob } from "@/domains/episode/lib/zip";
import {
	summarizeAssetFolderLoads,
	type AssetFolderLoadSummary,
} from "@/domains/episode/lib/asset-folder-load";
import {
	generationTasksQueryKey,
	getGenerationTasks,
	projectGenerationConversation,
	type GenerationTask,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { useSelectedGenerationAssets } from "@/domains/generation/hooks/useSelectedGenerationAssets";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/hooks/useToast";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import { findDocumentById, selectDocumentById } from "@/domains/documents/lib/filters";
import { latestMarkdownSectionContextFromDocuments } from "@/domains/documents/lib/markdown-section-context";
import { findEpisodeClip, findEpisodeTrackForClip } from "@/domains/episode/lib/filters";
import {
	buildEpisodeClipMedia,
	buildEpisodeVideoClipPlaybackRanges,
	episodeClipPosterUrl,
	findEpisodeClipPlaybackRange,
	findEpisodeClipPlaybackRangeAtTime,
	isEpisodeVideoClipPlayable,
} from "@/domains/episode/lib/media-assets";
import type { Episode, TimelineClip } from "@/domains/episode/lib/sample";
import { useDocumentsStore } from "@/domains/documents/stores";
import { useEpisodeStore } from "@/domains/episode/stores";
import type { AgentDocumentWorkbench } from "@/domains/workspace/lib/workbench-route";
import { VideoGenerationDialog } from "@/shared/components/generation-dialogs/VideoGenerationDialog";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";

interface EpisodeTimelineViewProps {
	// 所在 tab 是否可见。隐藏时暂停预览播放器、画布跳过 fitView；用于 tab 常驻挂载（forceMount）时。
	active?: boolean;
	documentId?: string;
	workbench?: AgentDocumentWorkbench;
}

const isJianyingDraftExportButtonVisible =
	import.meta.env.VITE_ENABLE_JIANYING_DRAFT_EXPORT === "true";
const emptySelectedGenerationAssets: SelectedGenerationAsset[] = [];

export const EpisodeTimelineView: React.FC<EpisodeTimelineViewProps> = ({
	active = true,
	documentId,
	workbench,
}) => {
	const toast = useToast();
	const episode = useEpisodeStore((state) => state.episode);
	const currentTime = useEpisodeStore((state) => state.currentTime);
	const isPlaying = useEpisodeStore((state) => state.isPlaying);
	const selectedClipId = useEpisodeStore((state) => state.selectedClipId);
	const zoom = useEpisodeStore((state) => state.zoom);
	const setZoom = useEpisodeStore((state) => state.setZoom);
	const documents = useDocumentsStore((state) => state.documents);
	const assets = useDocumentsStore((state) => state.assets);
	const activeDocumentId = useDocumentsStore((state) => state.activeDocumentId);
	const projectId = useDocumentsStore((state) => state.projectId);
	const selectClip = useEpisodeStore((state) => state.selectClip);
	const setCurrentTime = useEpisodeStore((state) => state.setCurrentTime);
	const setEpisode = useEpisodeStore((state) => state.setEpisode);
	const setVideoClipVideoUrl = useEpisodeStore((state) => state.setVideoClipVideoUrl);
	const pause = useEpisodeStore((state) => state.pause);
	const play = useEpisodeStore((state) => state.play);
	const openGenerationDialog = useMediaGenerationStore((state) => state.open);
	const [videoGenerationOpen, setVideoGenerationOpen] = useState(false);
	const [nleOpen, setNleOpen] = useState(false);
	const nleEntryRef = useRef<HTMLButtonElement>(null);
	const [downloadingVideoClipIds, setDownloadingVideoClipIds] = useState<string[]>([]);
	const [isExportingAllStoryboards, setIsExportingAllStoryboards] = useState(false);
	const [exportAllProgress, setExportAllProgress] = useState<{
		current: number;
		total: number;
	} | null>(null);
	const [isExportingJianyingDraft, setIsExportingJianyingDraft] = useState(false);
	const [previewPlaybackActive, setPreviewPlaybackActive] = useState(false);
	const [isSavingTaskSyncedEpisode, setIsSavingTaskSyncedEpisode] = useState(false);
	const previewPlayerRef = useRef<MediaPlayerInstance | null>(null);
	const lastPreviewErrorKey = useRef("");
	const activeWorkbench = workbench ?? "timeline";
	const isCanvasWorkbench = activeWorkbench === "canvas";
	const activeDocument = documentId
		? findDocumentById(documents, documentId)
		: selectDocumentById(documents, activeDocumentId);
	const episodeDocumentId = activeDocument?.id ?? "";
	const mediaAssetProjectId = projectId?.trim() ?? "";
	const {
		data: resolvedEpisodeState,
		error: resolvedEpisodeError,
		isValidating: isEpisodeValidating,
		mutate: mutateEpisodeState,
	} = useSWR(
		episodeDocumentId ? workspaceResolvedEpisodeKey(episodeDocumentId, projectId) : null,
		() => getWorkspaceResolvedEpisode(episodeDocumentId, projectId),
	);
	const {
		data: mediaAssetsData,
		error: mediaAssetsError,
		mutate: mutateMediaAssets,
	} = useSWR(["episode-media-assets", mediaAssetProjectId], () =>
		getMediaAssets({ projectId: mediaAssetProjectId || undefined }),
	);
	const { data: libraryFoldersData } = useSWR(
		nleOpen ? libraryFoldersKey(mediaAssetProjectId) : null,
		() => getLibraryFolders(mediaAssetProjectId || undefined),
	);
	const { data: allMediaAssetsData, error: allMediaAssetsError } = useSWR(
		nleOpen ? ["episode-media-assets", "all-projects"] : null,
		() => getMediaAssets(),
	);
	const { data: projectsData } = useSWR(nleOpen ? projectsKey : null, () => getProjects());
	const allFolderProjectIds = (projectsData?.projects ?? []).map((project) => project.id);
	const allFolderScopeProjectIds = allFolderProjectIds.filter(
		(projectId) => projectId !== mediaAssetProjectId,
	);
	const { data: allLibraryFoldersData, mutate: mutateAllLibraryFolders } =
		useSWR<AssetFolderLoadSummary>(
			nleOpen && allFolderScopeProjectIds.length > 0
				? ["episode-library-folders", mediaAssetProjectId, ...allFolderProjectIds]
				: null,
			async () => {
				const projectNames = new Map(
					(projectsData?.projects ?? []).map((project) => [project.id, project.name]),
				);
				const scopes = [
					{ projectId: "", projectName: "跨项目汇总" },
					...allFolderScopeProjectIds.map((projectId) => ({
						projectId,
						projectName: projectNames.get(projectId) ?? projectId,
					})),
				];
				const results = await Promise.allSettled(
					scopes.map((scope) => getLibraryFolders(scope.projectId || undefined)),
				);
				return summarizeAssetFolderLoads(scopes, results);
			},
		);
	const { data: selectedGenerationAssetsData } = useSelectedGenerationAssets(mediaAssetProjectId);
	const { data: jianyingDraftSettings } = useSWR(
		jianyingDraftSettingsKey,
		getJianyingDraftSettings,
	);
	const storyboardVideoConversation = useMemo(
		() => projectGenerationConversation(projectId, "video"),
		[projectId],
	);
	const { data: storyboardVideoTasksData } = useSWR(
		storyboardVideoConversation && mediaAssetProjectId
			? generationTasksQueryKey(
					storyboardVideoConversation.conversationId,
					"video",
					storyboardVideoConversation.conversationScopeId,
					mediaAssetProjectId,
				)
			: null,
		() =>
			getGenerationTasks(
				storyboardVideoConversation?.conversationId,
				"video",
				storyboardVideoConversation?.conversationScopeId,
				mediaAssetProjectId,
			),
	);
	const selectedStoryboardVideoFilters = useMemo(
		() => ({
			kind: "video",
			resourceType: "storyboard",
			sourceDocumentId: episodeDocumentId,
		}),
		[episodeDocumentId],
	);
	const { data: selectedStoryboardVideosData, mutate: mutateSelectedStoryboardVideos } =
		useSelectedGenerationAssets(mediaAssetProjectId, {
			enabled: Boolean(episodeDocumentId),
			filters: selectedStoryboardVideoFilters,
		});
	const resolvedEpisode =
		resolvedEpisodeState?.documentId === episodeDocumentId &&
		resolvedEpisodeState.projectId === projectId
			? resolvedEpisodeState.episode
			: null;
	// 只要 SWR 还有可用的 resolved 数据，就继续渲染当前时间轴；后台 revalidate 不再整块
	// 替换成 loading。这样 isEpisodeValidating 的 true/false 不会改变返回树结构，弹窗保持挂载。
	const hasResolvedEpisode = Boolean(
		!resolvedEpisodeError && resolvedEpisode && episode.id === resolvedEpisode.id,
	);
	const selectedGenerationAssets =
		selectedGenerationAssetsData?.assets ?? emptySelectedGenerationAssets;

	const selectedClip = useMemo(
		() => findEpisodeClip(episode, selectedClipId),
		[episode, selectedClipId],
	);
	const openReferenceSectionGeneration = useCallback(
		(section: MarkdownSectionContext) =>
			openGenerationDialog({
				kind: "image",
				projectId: projectId ?? undefined,
				section: latestMarkdownSectionContextFromDocuments(documents, section),
			}),
		[documents, openGenerationDialog, projectId],
	);
	const clipMedia = useMemo(
		() => buildEpisodeClipMedia(episode, mediaAssetsData?.assets),
		[episode, mediaAssetsData?.assets],
	);
	const clipPlaybackRanges = useMemo(
		() => buildEpisodeVideoClipPlaybackRanges(episode, clipMedia),
		[clipMedia, episode],
	);
	const actualTimelineDuration = useMemo(() => {
		if (clipPlaybackRanges.length === 0) return undefined;
		return clipPlaybackRanges.at(-1)?.end ?? 0;
	}, [clipPlaybackRanges]);
	const playablePreviewRanges = useMemo(
		() => clipPlaybackRanges.filter((range) => isEpisodeVideoClipPlayable(range.clip)),
		[clipPlaybackRanges],
	);
	const previewStreamVersion = useMemo(
		() =>
			playablePreviewRanges
				.map((range) => `${range.clip.id}:${range.clip.videoUrl ?? ""}`)
				.join("|"),
		[playablePreviewRanges],
	);
	const previewStreamUrl = useMemo(() => {
		if (
			!episodeDocumentId ||
			!projectId?.trim() ||
			isSavingTaskSyncedEpisode ||
			playablePreviewRanges.length < 1
		) {
			return "";
		}
		return workspaceEpisodePreviewStreamURL(
			episodeDocumentId,
			projectId,
			previewStreamVersion || undefined,
		);
	}, [
		episodeDocumentId,
		isSavingTaskSyncedEpisode,
		playablePreviewRanges.length,
		previewStreamVersion,
		projectId,
	]);
	const playbackVideoUrl = previewStreamUrl || undefined;
	const playbackPosterUrl = useMemo(() => {
		const posterClip = previewStreamUrl ? playablePreviewRanges[0]?.clip : selectedClip;
		const posterMedia = posterClip ? clipMedia?.[posterClip.id] : undefined;
		return episodeClipPosterUrl(posterClip, posterMedia);
	}, [clipMedia, playablePreviewRanges, previewStreamUrl, selectedClip]);
	const playbackTitle = episode.title;
	const playbackTime = previewPlaybackActive ? currentTime : 0;
	const downloadingVideoClipIdSet = useMemo(
		() => new Set(downloadingVideoClipIds),
		[downloadingVideoClipIds],
	);
	const storyboardVideoClips = useMemo(
		() => clipPlaybackRanges.map((range) => range.clip),
		[clipPlaybackRanges],
	);
	const exportableStoryboardVideoClips = useMemo(
		() => storyboardVideoClips.filter(hasClipVideoUrl),
		[storyboardVideoClips],
	);
	const clipIdByGenerationSectionId = useMemo(() => {
		const sections = new Map<string, string>();
		for (const clip of storyboardVideoClips) {
			const sourceSection = findEpisodeVideoSourceSection(
				activeDocument?.content ?? "",
				clip,
				activeDocument?.id ?? episodeDocumentId,
			);
			const context = buildEpisodeVideoContext(episode, clip, sourceSection);
			if (context.blockId.trim()) sections.set(context.blockId.trim(), clip.id);
		}
		return sections;
	}, [
		activeDocument?.content,
		activeDocument?.id,
		episode,
		episodeDocumentId,
		storyboardVideoClips,
	]);
	const latestStoryboardVideoTaskByClipId = useMemo(
		() =>
			latestStoryboardVideoTasksByClip(
				storyboardVideoTasksData?.tasks ?? [],
				clipIdByGenerationSectionId,
				episodeDocumentId,
			),
		[clipIdByGenerationSectionId, episodeDocumentId, storyboardVideoTasksData?.tasks],
	);
	const selectedStoryboardVideoByClipId = useMemo(
		() =>
			selectedStoryboardVideosByClipId(
				selectedStoryboardVideosData?.assets ?? [],
				clipIdByGenerationSectionId,
			),
		[selectedStoryboardVideosData?.assets, clipIdByGenerationSectionId],
	);
	const markVideoClipDownloading = useCallback((clipId: string, downloading: boolean) => {
		setDownloadingVideoClipIds((current) => {
			if (downloading) return current.includes(clipId) ? current : [...current, clipId];
			return current.filter((item) => item !== clipId);
		});
	}, []);
	const handleGeneratedVideoReady = useCallback(
		async (clipId: string, videoUrl: string | null) => {
			const previousEpisode = useEpisodeStore.getState().episode;
			const nextEpisode = setVideoClipVideoUrl(clipId, videoUrl);
			if (!nextEpisode || !episodeDocumentId) return;

			try {
				const saved = await updateWorkspaceEpisode(episodeDocumentId, nextEpisode, projectId);
				const savedEpisode = saved.episode ?? nextEpisode;
				setEpisode(savedEpisode);
				if (resolvedEpisodeState) {
					await mutateEpisodeState(
						{ ...resolvedEpisodeState, episode: savedEpisode },
						{ revalidate: false },
					);
				}
				await mutateMediaAssets();
				await mutateSelectedStoryboardVideos();
			} catch (error) {
				setEpisode(previousEpisode);
				toast.error(videoUrl ? "视频素材保存失败" : "视频素材取消失败", {
					description: toErrorMessage(error),
				});
			}
		},
		[
			episodeDocumentId,
			mutateEpisodeState,
			mutateMediaAssets,
			mutateSelectedStoryboardVideos,
			projectId,
			resolvedEpisodeState,
			setEpisode,
			setVideoClipVideoUrl,
			toast,
		],
	);
	const handleTimelineClipSelect = useCallback(
		(clipId: string) => {
			setPreviewPlaybackActive(false);
			selectClip(clipId);
			const range = findEpisodeClipPlaybackRange(clipPlaybackRanges, clipId);
			if (range) setCurrentTime(range.start);
		},
		[clipPlaybackRanges, selectClip, setCurrentTime],
	);
	const handleTimelineClipGenerate = useCallback(
		(clipId: string) => {
			setPreviewPlaybackActive(false);
			selectClip(clipId);
			const range = findEpisodeClipPlaybackRange(clipPlaybackRanges, clipId);
			if (range) setCurrentTime(range.start);
			const track = findEpisodeTrackForClip(episode, clipId);
			if (track?.type === "video") setVideoGenerationOpen(true);
		},
		[clipPlaybackRanges, episode, selectClip, setCurrentTime],
	);
	const handleTimelineClipDownload = useCallback(
		async (clip: TimelineClip) => {
			if (downloadingVideoClipIdSet.has(clip.id)) return;

			const videoUrl = clip.videoUrl?.trim();
			if (!videoUrl) {
				toast.warning("暂无可下载视频", { description: "当前分镜还没有生成视频。" });
				return;
			}

			markVideoClipDownloading(clip.id, true);
			try {
				const savedPath = await downloadGeneratedAssetToDirectory(
					{
						kind: "video",
						url: videoUrl,
						mimeType: "video/mp4",
						downloadPath: clipMedia?.[clip.id]?.downloadPath,
					},
					videoUrl,
					episodeClipVideoFilename(clip),
				);
				if (!savedPath) return;

				toast.success("文件已保存", { description: savedPath });
			} catch (error) {
				toast.error("保存失败", { description: toErrorMessage(error) });
			} finally {
				markVideoClipDownloading(clip.id, false);
			}
		},
		[clipMedia, downloadingVideoClipIdSet, markVideoClipDownloading, toast],
	);
	const handleExportAllStoryboards = useCallback(async () => {
		if (isExportingAllStoryboards) return;

		const clips = exportableStoryboardVideoClips;
		const skippedCount = Math.max(storyboardVideoClips.length - clips.length, 0);
		if (clips.length === 0) {
			toast.warning("暂无可导出分镜", {
				description: "生成视频后再导出全部分镜。",
			});
			return;
		}

		const directory = await pickDownloadDirectory();
		if (!directory) return;

		setIsExportingAllStoryboards(true);
		setExportAllProgress({ current: 0, total: clips.length });
		try {
			let savedCount = 0;
			const failedTitles: string[] = [];
			for (const [index, clip] of clips.entries()) {
				const videoUrl = clip.videoUrl?.trim();
				if (!videoUrl) continue;

				try {
					const savedPath = await downloadGeneratedAssetToDirectory(
						{
							kind: "video",
							url: videoUrl,
							mimeType: "video/mp4",
							downloadPath: clipMedia?.[clip.id]?.downloadPath,
						},
						videoUrl,
						episodeClipVideoFilename(clip, index),
						{ directory },
					);
					if (!savedPath) continue;
					savedCount += 1;
				} catch {
					failedTitles.push(clip.title || `第 ${index + 1} 个分镜`);
				} finally {
					setExportAllProgress({ current: index + 1, total: clips.length });
				}
			}

			if (savedCount === 0 && failedTitles.length > 0) {
				toast.error("导出失败", {
					description: exportStoryboardsSummary(savedCount, skippedCount, failedTitles),
				});
				return;
			}

			const description = exportStoryboardsSummary(savedCount, skippedCount, failedTitles);
			if (failedTitles.length > 0) {
				toast.warning("部分分镜已导出", { description });
				return;
			}

			toast.success(skippedCount > 0 ? "可用分镜已导出" : "全部分镜已导出", {
				description,
			});
		} catch (error) {
			toast.error("导出失败", { description: toErrorMessage(error) });
		} finally {
			setIsExportingAllStoryboards(false);
			setExportAllProgress(null);
		}
	}, [
		clipMedia,
		exportableStoryboardVideoClips,
		isExportingAllStoryboards,
		storyboardVideoClips.length,
		toast,
	]);
	const handleExportAllStoryboardsZip = useCallback(async () => {
		if (isExportingAllStoryboards) return;

		const clips = exportableStoryboardVideoClips;
		const skippedCount = Math.max(storyboardVideoClips.length - clips.length, 0);
		if (clips.length === 0) {
			toast.warning("暂无可导出分镜", {
				description: "生成视频后再打包分镜。",
			});
			return;
		}

		setIsExportingAllStoryboards(true);
		setExportAllProgress({ current: 0, total: clips.length });
		try {
			const entries: { name: string; data: Uint8Array }[] = [];
			const failedTitles: string[] = [];
			for (const [index, clip] of clips.entries()) {
				const videoUrl = clip.videoUrl?.trim();
				if (!videoUrl) continue;

				try {
					const response = await fetch(videoUrl);
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					entries.push({
						name: `${episodeClipVideoFilename(clip, index)}.mp4`,
						data: new Uint8Array(await response.arrayBuffer()),
					});
				} catch {
					failedTitles.push(clip.title || `第 ${index + 1} 个分镜`);
				} finally {
					setExportAllProgress({ current: index + 1, total: clips.length });
				}
			}

			if (entries.length === 0) {
				toast.error("导出失败", {
					description: exportStoryboardsSummary(0, skippedCount, failedTitles),
				});
				return;
			}

			const blob = createZipBlob(entries);
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = `${(episode.title || "分镜视频")
				.replace(/[\\/:*?"<>|]+/g, " ")
				.trim()
				.slice(0, 40)}-分镜.zip`;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 0);

			const description = exportStoryboardsSummary(entries.length, skippedCount, failedTitles);
			if (failedTitles.length > 0) {
				toast.warning("部分分镜已打包", { description });
				return;
			}
			toast.success(skippedCount > 0 ? "可用分镜已打包" : "全部分镜已打包", {
				description,
			});
		} catch (error) {
			toast.error("打包失败", { description: toErrorMessage(error) });
		} finally {
			setIsExportingAllStoryboards(false);
			setExportAllProgress(null);
		}
	}, [
		episode.title,
		exportableStoryboardVideoClips,
		isExportingAllStoryboards,
		storyboardVideoClips.length,
		toast,
	]);
	const handleExportJianyingDraft = useCallback(async () => {
		if (isExportingJianyingDraft) return;
		if (!projectId || !episodeDocumentId) return;

		const clips = exportableStoryboardVideoClips;
		if (clips.length === 0) {
			toast.warning("暂无可导出分镜", {
				description: "生成视频后再导出剪映草稿。",
			});
			return;
		}
		if (!jianyingDraftSettings?.draftsRoot?.trim()) {
			toast.warning("未设置剪映草稿文件夹", {
				description: "在设置里的“剪映草稿”选择文件夹后再导出。",
			});
			return;
		}

		setIsExportingJianyingDraft(true);
		try {
			const result = await exportWorkspaceEpisodeJianyingDraft(episodeDocumentId, {}, projectId);
			const skipped = result.skippedCount > 0 ? `，跳过 ${result.skippedCount} 个未生成分镜` : "";
			toast.success("剪映草稿已导出", {
				description: `${result.draftName} · ${result.shotCount} 个分镜${skipped}`,
			});
		} catch (error) {
			toast.error("导出剪映草稿失败", { description: toJianyingDraftErrorMessage(error) });
		} finally {
			setIsExportingJianyingDraft(false);
		}
	}, [
		episodeDocumentId,
		exportableStoryboardVideoClips,
		isExportingJianyingDraft,
		jianyingDraftSettings?.draftsRoot,
		projectId,
		toast,
	]);
	const handleTimelineSeek = useCallback(
		(time: number) => {
			const range = findEpisodeClipPlaybackRangeAtTime(clipPlaybackRanges, time);
			if (range) selectClip(range.clip.id);
			setCurrentTime(time);
		},
		[clipPlaybackRanges, selectClip, setCurrentTime],
	);
	const handlePreviewPlaybackError = useCallback(
		(message: string) => {
			setPreviewPlaybackActive(false);
			pause();
			const description = message.trim() || "整条时间轴预览暂时无法播放，请稍后重试。";
			const errorKey = `${previewStreamUrl}:${description}`;
			if (lastPreviewErrorKey.current === errorKey) return;
			lastPreviewErrorKey.current = errorKey;
			toast.error("预览播放失败", { description });
		},
		[pause, previewStreamUrl, toast],
	);
	const startPreviewPlaybackAt = useCallback(
		(startTime: number, event?: React.MouseEvent<HTMLButtonElement>) => {
			const player = previewPlayerRef.current;
			setPreviewPlaybackActive(true);
			setCurrentTime(startTime);
			if (!player) {
				handlePreviewPlaybackError("预览播放器尚未准备好");
				return;
			}
			if (Math.abs(player.currentTime - startTime) > 0.3) {
				player.currentTime = startTime;
			}
			const nativeVideo = mediaPlayerVideoElement(player);
			const playbackRequest =
				nativeVideo?.play() ?? player.provider?.play() ?? player.play(event?.nativeEvent);
			void playbackRequest.catch((error: unknown) => {
				handlePreviewPlaybackError(toErrorMessage(error));
			});
			play();
		},
		[handlePreviewPlaybackError, play, setCurrentTime],
	);
	const handleTimelinePlaybackToggle = useCallback(
		(event?: React.MouseEvent<HTMLButtonElement>) => {
			if (isPlaying) {
				const player = previewPlayerRef.current;
				const nativeVideo = player ? mediaPlayerVideoElement(player) : null;
				nativeVideo?.pause();
				if (!nativeVideo) void player?.pause(event?.nativeEvent);
				pause();
				return;
			}

			if (previewStreamUrl) {
				const shouldRestart =
					typeof actualTimelineDuration === "number" &&
					actualTimelineDuration > 0 &&
					currentTime >= actualTimelineDuration - 0.05;
				const playbackStartTime = shouldRestart || !previewPlaybackActive ? 0 : currentTime;
				startPreviewPlaybackAt(playbackStartTime, event);
				return;
			}

			pause();
		},
		[
			actualTimelineDuration,
			currentTime,
			isPlaying,
			pause,
			previewPlaybackActive,
			previewStreamUrl,
			startPreviewPlaybackAt,
		],
	);
	const handleTimelineClipPlay = useCallback(
		(clipId: string) => {
			selectClip(clipId);
			const range = findEpisodeClipPlaybackRange(clipPlaybackRanges, clipId);
			const startTime = range?.start ?? 0;
			if (range && previewStreamUrl && isEpisodeVideoClipPlayable(range.clip)) {
				startPreviewPlaybackAt(startTime);
				return;
			}
			setPreviewPlaybackActive(false);
			pause();
			setCurrentTime(startTime);
		},
		[
			clipPlaybackRanges,
			pause,
			previewStreamUrl,
			selectClip,
			setCurrentTime,
			startPreviewPlaybackAt,
		],
	);
	const handlePreviewPlayingChange = useCallback(
		(playing: boolean) => {
			if (playing) {
				if (!previewPlaybackActive && currentTime > 0.05) setCurrentTime(0);
				setPreviewPlaybackActive(true);
				play();
				return;
			}
			pause();
		},
		[currentTime, pause, play, previewPlaybackActive, setCurrentTime],
	);
	const handlePreviewTimeUpdate = useCallback(
		(localTime: number) => {
			setCurrentTime(localTime);
		},
		[setCurrentTime],
	);
	const handlePreviewEnded = useCallback(() => {
		if (typeof actualTimelineDuration === "number") setCurrentTime(actualTimelineDuration);
		setPreviewPlaybackActive(false);
		pause();
	}, [actualTimelineDuration, pause, setCurrentTime]);
	useEffect(() => {
		if (!resolvedEpisode) return;
		setEpisode(resolvedEpisode);
		setPreviewPlaybackActive(false);
	}, [resolvedEpisode, setEpisode]);

	useEffect(() => () => pause(), [pause]);
	useEffect(() => {
		if (episodeDocumentId) void mutateEpisodeState();
	}, [activeDocument?.updatedAt, episodeDocumentId, mutateEpisodeState]);

	useEffect(() => {
		if (!resolvedEpisode || resolvedEpisodeError || isEpisodeValidating) return;
		if (
			latestStoryboardVideoTaskByClipId.size === 0 &&
			selectedStoryboardVideoByClipId.size === 0
		) {
			return;
		}

		const currentEpisode = useEpisodeStore.getState().episode;
		if (nleOpen || currentEpisode.editVersion === 1) return;
		const syncedEpisode = reconcileEpisodeStoryboardVideoState(
			currentEpisode,
			latestStoryboardVideoTaskByClipId,
			selectedStoryboardVideoByClipId,
		);
		if (!syncedEpisode.changed) return;

		setEpisode(syncedEpisode.episode);
		if (!episodeDocumentId || !syncedEpisode.hasReadyVideo) return;

		setIsSavingTaskSyncedEpisode(true);
		void updateWorkspaceEpisode(episodeDocumentId, syncedEpisode.episode, projectId)
			.then(async () => {
				await mutateEpisodeState();
				await mutateMediaAssets();
			})
			.catch((error) => {
				toast.error("剪辑台视频状态同步失败", {
					description: toErrorMessage(error),
				});
			})
			.finally(() => {
				setIsSavingTaskSyncedEpisode(false);
			});
	}, [
		episodeDocumentId,
		latestStoryboardVideoTaskByClipId,
		nleOpen,
		mutateEpisodeState,
		mutateMediaAssets,
		projectId,
		resolvedEpisode,
		resolvedEpisodeError,
		isEpisodeValidating,
		selectedStoryboardVideoByClipId,
		setEpisode,
		toast,
	]);

	useEffect(() => {
		if (previewStreamUrl) return;
		setPreviewPlaybackActive(false);
	}, [previewStreamUrl]);

	useEffect(() => {
		lastPreviewErrorKey.current = "";
	}, [previewStreamUrl]);

	useEffect(() => {
		if (typeof actualTimelineDuration !== "number") return;
		if (currentTime <= actualTimelineDuration) return;
		setCurrentTime(actualTimelineDuration);
	}, [actualTimelineDuration, currentTime, setCurrentTime]);

	const episodeVideoRequest = useEpisodeVideoGenerationRequest({
		documentId: episodeDocumentId,
		documentTitle: activeDocument?.title ?? episode.title,
		episode,
		open: videoGenerationOpen,
		projectId: projectId ?? undefined,
		selectedClip,
		onGeneratedVideoReady: handleGeneratedVideoReady,
		onOpenChange: setVideoGenerationOpen,
		onOpenReferenceGeneration: openReferenceSectionGeneration,
	});

	const videoGenerationDialog = (
		<VideoGenerationDialog
			activeTargetId={selectedClip?.id}
			targets={episode.tracks
				.filter((track) => track.type === "video")
				.flatMap((track) =>
					track.clips.map((clip) => ({
						id: clip.id,
						title: clip.title,
						thumbnailUrl: clip.thumbnailUrl ?? clip.posterUrl,
					})),
				)}
			onSelectTarget={handleTimelineClipGenerate}
			open={episodeVideoRequest.open}
			title={episodeVideoRequest.title}
			titleId={episodeVideoGenerationTitleId}
			workspaceProps={episodeVideoRequest.workspaceProps}
			onOpenChange={episodeVideoRequest.onOpenChange}
		/>
	);
	const episodeLoadingFallback = (
		<div className="grid h-full min-h-0 place-items-center p-4">
			{resolvedEpisodeError ? (
				<div role="alert" className="space-y-3 text-center text-sm">
					<p className="text-error-foreground">时间轴读取失败，请重试。</p>
					<Button variant="outline" size="sm" onClick={() => void mutateEpisodeState()}>
						重试
					</Button>
				</div>
			) : (
				<p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
					<Loader2 className="size-4 animate-spin" />
					正在读取时间轴
				</p>
			)}
		</div>
	);

	const timelineContent = (
		<>
			<div className="flex justify-end border-b border-border px-3 py-1">
				<Button
					ref={nleEntryRef}
					size="sm"
					variant="ghost"
					disabled={!resolvedEpisode}
					onClick={() => {
						pause();
						setNleOpen(true);
					}}
				>
					<Clapperboard size={16} />
					剪辑工作台
				</Button>
			</div>
			{nleOpen && (
				<EpisodeNLEWorkbench
					episode={episode}
					assets={mediaAssetsData?.assets}
					assetsError={Boolean(mediaAssetsError)}
					allAssets={allMediaAssetsData?.assets}
					allAssetsError={Boolean(allMediaAssetsError)}
					assetProjects={projectsData?.projects}
					folders={libraryFoldersData?.folders}
					allFolders={allLibraryFoldersData?.folders}
					allFoldersFailures={allLibraryFoldersData?.failures}
					onRetryAllFolders={() => {
						void mutateAllLibraryFolders().catch(() => undefined);
					}}
					projectId={projectId ?? undefined}
					selectedClipId={selectedClipId}
					onSelectClip={handleTimelineClipSelect}
					onClose={() => setNleOpen(false)}
					onRestoreFocus={() => nleEntryRef.current?.focus()}
					onSave={async (next) => {
						await updateWorkspaceEpisode(episodeDocumentId, next, projectId);
						setEpisode(next);
						await mutateEpisodeState(
							resolvedEpisodeState ? { ...resolvedEpisodeState, episode: next } : undefined,
							{ revalidate: false },
						);
					}}
					draftsRoot={jianyingDraftSettings?.draftsRoot}
					onExport={(request) =>
						exportWorkspaceEpisodeJianyingDraft(episodeDocumentId, request, projectId)
					}
					onExportVideo={(currentEpisode, resolution, signal) =>
						exportWorkspaceEpisodeVideo(
							episodeDocumentId,
							currentEpisode,
							resolution,
							projectId,
							signal,
						)
					}
					onExportAllStoryboards={handleExportAllStoryboards}
					onExportAllStoryboardsZip={handleExportAllStoryboardsZip}
					exportAllProgress={exportAllProgress}
				/>
			)}
			<main className="flex min-h-0 flex-1 flex-col overflow-hidden">
				{isCanvasWorkbench ? (
					<EpisodeCanvasView
						active={active}
						activeDocument={activeDocument ?? null}
						assets={assets}
						documents={documents}
						episode={episode}
						selectedGenerationAssets={selectedGenerationAssets}
						selectedClipId={selectedClipId}
						storyboardMarkdown={activeDocument?.content ?? ""}
						onGenerateClip={handleTimelineClipGenerate}
						onOpenReferenceGeneration={openReferenceSectionGeneration}
						onSelectClip={handleTimelineClipSelect}
					/>
				) : (
					<section className="grid min-h-0 flex-1 grid-cols-1 border-b border-border">
						<div className="flex min-h-0 flex-1 flex-col gap-2 bg-ide-preview p-2">
							<div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden border border-border bg-ide-editor">
								<div className="absolute right-4 top-4 z-20 flex max-w-[calc(100%-2rem)] flex-wrap justify-end gap-2">
									{isJianyingDraftExportButtonVisible ? (
										<Button
											type="button"
											variant="secondary"
											size="sm"
											className="h-8 px-3 shadow-sm max-sm:px-2"
											disabled={
												isExportingJianyingDraft || exportableStoryboardVideoClips.length === 0
											}
											aria-label="导出剪映草稿"
											title={
												exportableStoryboardVideoClips.length > 0
													? "导出剪映草稿"
													: "暂无可导出的分镜视频"
											}
											onClick={handleExportJianyingDraft}
										>
											{isExportingJianyingDraft ? (
												<Loader2 className="animate-spin" />
											) : (
												<Clapperboard />
											)}
											<span className="hidden sm:inline">
												{isExportingJianyingDraft ? "导出中" : "导出剪映草稿"}
											</span>
										</Button>
									) : null}
									<Button
										type="button"
										variant="secondary"
										size="sm"
										className="h-8 px-3 shadow-sm max-sm:px-2"
										disabled={
											isExportingAllStoryboards || exportableStoryboardVideoClips.length === 0
										}
										aria-label="导出全部分镜"
										title={
											exportableStoryboardVideoClips.length > 0
												? "导出全部已生成分镜视频"
												: "暂无可导出的分镜视频"
										}
										onClick={handleExportAllStoryboards}
									>
										{isExportingAllStoryboards ? (
											<Loader2 className="animate-spin" />
										) : (
											<Download />
										)}
										<span className="hidden sm:inline">
											{isExportingAllStoryboards
												? exportAllProgress
													? `导出中 ${exportAllProgress.current}/${exportAllProgress.total}`
													: "导出中"
												: "导出全部分镜"}
										</span>
									</Button>
									<Button
										type="button"
										variant="secondary"
										size="sm"
										className="h-8 px-3 shadow-sm max-sm:px-2"
										disabled={
											isExportingAllStoryboards || exportableStoryboardVideoClips.length === 0
										}
										aria-label="打包分镜 ZIP"
										title={
											exportableStoryboardVideoClips.length > 0
												? "把全部已生成分镜打包为 ZIP"
												: "暂无可打包的分镜视频"
										}
										onClick={handleExportAllStoryboardsZip}
									>
										{isExportingAllStoryboards ? (
											<Loader2 className="animate-spin" />
										) : (
											<Download />
										)}
										<span className="hidden sm:inline">
											{isExportingAllStoryboards
												? exportAllProgress
													? `打包中 ${exportAllProgress.current}/${exportAllProgress.total}`
													: "打包中"
												: "打包分镜 ZIP"}
										</span>
									</Button>
								</div>
								{nleOpen ? null : episode.editVersion === 1 ? (
									<EpisodeNLEPlayer episode={episode} seekTime={selectedClip?.start ?? 0} />
								) : (
									<EpisodePreviewPlayer
										videoUrl={playbackVideoUrl}
										posterUrl={playbackPosterUrl}
										title={playbackTitle}
										currentTime={playbackTime}
										isPlaying={active && isPlaying && Boolean(playbackVideoUrl)}
										onEnded={handlePreviewEnded}
										onPlayingChange={handlePreviewPlayingChange}
										onPlaybackError={handlePreviewPlaybackError}
										onTimeUpdate={handlePreviewTimeUpdate}
										playerRef={previewPlayerRef}
									/>
								)}
							</div>
						</div>
					</section>
				)}

				<EpisodeTimelineEditor
					episode={episode}
					clipMedia={clipMedia}
					currentTime={currentTime}
					isPlaying={isPlaying}
					selectedClipId={selectedClipId}
					timelineDuration={actualTimelineDuration}
					downloadingClipIds={downloadingVideoClipIds}
					zoom={zoom}
					onZoomChange={setZoom}
					onDownloadClip={handleTimelineClipDownload}
					onGenerateClip={handleTimelineClipGenerate}
					onPlayClip={handleTimelineClipPlay}
					onSeek={handleTimelineSeek}
					onSelectClip={handleTimelineClipSelect}
					onTogglePlayback={handleTimelinePlaybackToggle}
				/>
			</main>
		</>
	);

	return (
		<div className="flex h-full min-h-0 flex-col bg-ide-editor text-ide-editor-foreground">
			{hasResolvedEpisode ? timelineContent : episodeLoadingFallback}
			{videoGenerationDialog}
		</div>
	);
};

const episodeClipVideoFilename = (clip: TimelineClip, index?: number) => {
	const title = clip.title
		.replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const prefix = typeof index === "number" ? `${String(index + 1).padStart(2, "0")}-` : "";
	return `${prefix}${(title || "分镜视频").slice(0, 40)}-video`;
};

const hasClipVideoUrl = (clip: TimelineClip) => Boolean(clip.videoUrl?.trim());

const latestStoryboardVideoTasksByClip = (
	tasks: GenerationTask[],
	clipIdBySectionId: Map<string, string>,
	documentId: string,
) => {
	const latestByClipId = new Map<string, GenerationTask>();
	const normalizedDocumentId = documentId.trim();

	for (const task of tasks) {
		if (task.kind !== "video") continue;
		if (normalizedDocumentId && task.documentId?.trim() !== normalizedDocumentId) continue;

		const sectionId = task.sectionId?.trim() ?? "";
		const clipId = sectionId ? clipIdBySectionId.get(sectionId) : undefined;
		if (!clipId) continue;

		const current = latestByClipId.get(clipId);
		if (!current || generationTaskTime(task) >= generationTaskTime(current)) {
			latestByClipId.set(clipId, task);
		}
	}

	return latestByClipId;
};

const selectedStoryboardVideosByClipId = (
	assets: SelectedGenerationAsset[],
	clipIdBySectionId: Map<string, string>,
) => {
	const next = new Map<string, SelectedGenerationAsset>();
	for (const asset of assets) {
		if (asset.kind !== "video") continue;
		const resourceId = asset.resourceId?.trim();
		if (!resourceId) continue;
		const clipId = clipIdBySectionId.get(resourceId);
		if (!clipId) continue;
		if (!firstVideoAssetSource([asset])) continue;
		next.set(clipId, asset);
	}
	return next;
};

const reconcileEpisodeStoryboardVideoState = (
	episode: Episode,
	taskByClipId: Map<string, GenerationTask>,
	assetByClipId: Map<string, SelectedGenerationAsset>,
) => {
	let changed = false;
	let hasReadyVideo = false;
	const tracks = episode.tracks.map((track) => {
		if (track.type !== "video") return track;

		let trackChanged = false;
		const clips = track.clips.map((clip) => {
			const task = taskByClipId.get(clip.id);
			const asset = assetByClipId.get(clip.id);
			let nextClip = task ? clipWithStoryboardVideoTask(clip, task) : clip;
			// 已选素材是当前可播放成片。即使最近一次重试失败，它也应覆盖任务的临时状态；
			// 两路状态在同一次更新中合并，避免 ready/error 两个 effect 互相回写。
			if (asset) nextClip = clipWithSelectedStoryboardVideo(nextClip, asset);
			if (sameTimelineClipGenerationState(clip, nextClip)) return clip;

			trackChanged = true;
			changed = true;
			if (asset && nextClip.status === "ready" && nextClip.videoUrl?.trim()) {
				hasReadyVideo = true;
			}
			return nextClip;
		});

		return trackChanged ? { ...track, clips } : track;
	});

	return {
		changed,
		episode: changed ? { ...episode, tracks } : episode,
		hasReadyVideo,
	};
};

const clipWithSelectedStoryboardVideo = (clip: TimelineClip, asset: SelectedGenerationAsset) => {
	const videoUrl = firstVideoAssetSource([asset]);
	if (!videoUrl) return clip;

	const nextClip: TimelineClip = {
		...clip,
		status: "ready",
		videoUrl,
		...(asset.posterUrl ? { posterUrl: asset.posterUrl } : {}),
	};
	return sameTimelineClipGenerationState(clip, nextClip) ? clip : nextClip;
};

const clipWithStoryboardVideoTask = (clip: TimelineClip, task: GenerationTask) => {
	if (!isPendingGenerationTaskStatus(task.status) && !isFailedGenerationTaskStatus(task.status)) {
		return clip;
	}
	const nextStatus = isFailedGenerationTaskStatus(task.status) ? "error" : "generating";
	const nextClip: TimelineClip = {
		...clip,
		status: nextStatus,
	};

	return sameTimelineClipGenerationState(clip, nextClip) ? clip : nextClip;
};

const isPendingGenerationTaskStatus = (status: string) =>
	["loading", "submitting", "submitted", "running", "pending", "processing", "queued"].includes(
		status.toLowerCase(),
	);

const isFailedGenerationTaskStatus = (status: string) =>
	// timeout 是「软超时」：上游迟迟不回，界面按失败提示，但后台仍在查询，
	// 成片晚到会自动补上，所以不能引导用户重新生成（会重复扣费）。
	["failed", "error", "cancelled", "canceled", "timeout"].includes(status.toLowerCase());

const generationTaskTime = (task: Pick<GenerationTask, "createdAt" | "updatedAt">) => {
	const time = Date.parse(task.updatedAt || task.createdAt || "");
	return Number.isNaN(time) ? 0 : time;
};

const sameTimelineClipGenerationState = (left: TimelineClip, right: TimelineClip) =>
	left.status === right.status &&
	(left.videoUrl ?? "") === (right.videoUrl ?? "") &&
	(left.posterUrl ?? "") === (right.posterUrl ?? "") &&
	(left.thumbnailUrl ?? "") === (right.thumbnailUrl ?? "");

const exportStoryboardsSummary = (
	savedCount: number,
	skippedCount: number,
	failedTitles: string[],
) => {
	const parts = [`已保存 ${savedCount} 个视频`];
	if (skippedCount > 0) parts.push(`跳过 ${skippedCount} 个未生成分镜`);
	if (failedTitles.length > 0) {
		const names = failedTitles.slice(0, 2).join("、");
		parts.push(
			`${failedTitles.length} 个保存失败${names ? `（${names}${failedTitles.length > 2 ? " 等" : ""}）` : ""}`,
		);
	}
	return `${parts.join("，")}。`;
};

const mediaPlayerVideoElement = (player: MediaPlayerInstance) => {
	const querySelector = (
		player as unknown as { querySelector?: (selector: string) => Element | null }
	).querySelector;
	const element = querySelector?.call(player, "video");
	return element instanceof HTMLVideoElement ? element : null;
};

const toErrorMessage = (error: unknown) => {
	if (error instanceof Error) return error.message;
	if (
		typeof error === "object" &&
		error !== null &&
		"message" in error &&
		typeof error.message === "string"
	) {
		return error.message;
	}
	return "请稍后重试，或返回文档后重新进入剪辑工作台。";
};

const toJianyingDraftErrorMessage = (error: unknown) => {
	const message = toErrorMessage(error);
	if (message.includes("draft root is not configured")) {
		return "先在设置里的“剪映草稿”选择草稿文件夹。";
	}
	if (message.includes("draft already exists")) {
		return "同名剪映草稿已存在，请稍后重试或清理目标文件夹。";
	}
	if (message.includes("no exportable storyboard videos")) {
		return "当前没有已生成的视频分镜。";
	}
	if (message.includes("unsupported media asset url")) {
		return "分镜视频不是本地媒体库素材，无法写入剪映草稿。";
	}
	return message;
};

import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
	AudioLines,
	Check,
	ChevronLeft,
	ChevronRight,
	Copy,
	Download,
	File,
	FileText,
	Film,
	FolderOpen,
	FolderTree,
	Image as ImageIcon,
	Images,
	LayoutGrid,
	LibraryBig,
	Loader2,
	MoveRight,
	PencilLine,
	RotateCcw,
	Search,
	Star,
	Trash2,
	UploadCloud,
	X,
	ArrowUp,
	FolderPlus,
	Info,
	RefreshCw,
	SlidersHorizontal,
	Sparkles,
	Box,
	Maximize2,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Link, useLocation } from "react-router-dom";
import { AudioPlayer } from "@/components/AudioPlayer";
import { VideoPlayer } from "@/components/VideoPlayer";
import {
	deleteSelectedGenerationAsset,
	getSelectedGenerationAssets,
	selectedGenerationAssetsQueryKey,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { selectedGenerationResourceDescriptorMap } from "@/domains/generation/lib/selected-resources";
import { generationKindCopyOf } from "@/domains/generation/lib/generation-kind-copy";
import {
	fetchTextAsset,
	formatBytes,
	truncateTextPreview,
} from "@/domains/documents/components/project-asset-preview.helpers";
import {
	deleteMediaAsset,
	getAssetCatalogAnalysis,
	getMediaAssetReferences,
	getMediaAssets,
	mediaAssetReferencesPath,
	mediaAssetsKey,
	restoreMediaAsset,
	scanMediaAssets,
	trashMediaAsset,
	updateMediaAsset,
	updateMediaAssetMetadata,
	updateMediaAssetFields,
	type MediaAsset,
	type MediaAssetMetadataUpdate,
	uploadMediaAsset,
} from "@/domains/workspace/api/media";
import {
	type AssetLibraryItem,
	type AssetLibraryKind,
	type AssetLibraryKindFilter,
	type AssetLibraryFavoriteFilter,
	type AssetLibraryProvenanceFilter,
	type AssetLibraryRatingFilter,
	type AssetLibraryResourceFilter,
	type AssetLibraryResourceType,
	type AssetLibrarySource,
	type AssetLibrarySourceFilter,
	type AssetLibraryUsageFilter,
	type AssetLibrarySort,
	buildAssetLibraryItems,
	filterAssetLibraryItems,
} from "@/domains/workspace/lib/asset-library";
import { saveDownloadedFile } from "@/domains/workspace/lib/downloads";
import { revealNativePath } from "@/shared/desktop/actions";
import { isElectronRuntime } from "@/shared/desktop/runtime";
import {
	getWorkspaceDocumentMetadata,
	workspaceDocumentMetadataKey,
} from "@/domains/workspace/api/workspace";
import { getRouteProjectId } from "@/domains/workspace/lib/workbench-route";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";
import { DialogClose } from "@/shared/components/ui/dialog-dismiss";
import { dialogContentMotion } from "@/shared/components/ui/dialog-motion";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/shared/components/ui/tooltip";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";
import { AssetLibraryMetadataEditor } from "./AssetLibraryMetadataEditor";
import { AssetLibraryContextMenu } from "./AssetLibraryContextMenu";
import { ASSET_LIBRARY_DRAG_MIME, useAssetLibraryDrag } from "./AssetLibraryDragContext";
import { AssetLibraryBulkPanel } from "./AssetLibraryBulkPanel";
import { AssetLibraryCompareDialog } from "./AssetLibraryCompareDialog";
import { AssetLibraryUseDialog } from "./AssetLibraryUseDialog";
import { SidebarNavContent, sidebarNavRowClassName } from "./SidebarNavButton";
import { AssetLibraryMove, type AssetLibraryFolderControls } from "./AssetLibraryFolders";
import { libraryFolderPath } from "@/domains/workspace/lib/library-folders";
import {
	mediaReferenceKindLabel,
	mediaReferencePath,
	mediaReferenceTitle,
} from "@/domains/workspace/lib/library-references";
import { libraryScrollKey } from "@/domains/workspace/lib/library-scroll";
import {
	applyLibraryTagDiff,
	type LibrarySelectionModifiers,
	librarySelectionClick,
	selectAllLibraryKeys,
} from "@/domains/workspace/lib/library-selection";
import {
	type LibraryRouteController,
	useLibraryFilters,
} from "@/domains/workspace/hooks/use-library-route-filters";
import {
	maxLibraryThumbnailSize,
	minLibraryThumbnailSize,
	useLibraryPreferencesStore,
} from "@/lib/stores/library-preferences";

const kindOptions: Array<{ label: string; value: AssetLibraryKindFilter }> = [
	{ label: "全部", value: "all" },
	{ label: "图片", value: "image" },
	{ label: "视频", value: "video" },
	{ label: "音频", value: "audio" },
	{ label: "文本", value: "text" },
	{ label: "文件", value: "binary" },
];

const projectSourceOptions: Array<{ label: string; value: AssetLibrarySourceFilter }> = [
	{ label: "全部", value: "all" },
	{ label: "媒体素材", value: "media" },
	{ label: "已选资源", value: "selected" },
];

const provenanceOptions: Array<{
	label: string;
	value: AssetLibraryProvenanceFilter;
	disabled?: boolean;
}> = [
	{ label: "全部素材", value: "all" },
	{ label: "本地导入", value: "local" },
	{ label: "浏览器采集（待接入）", value: "browser", disabled: true },
	{ label: "生成结果", value: "generated" },
	{ label: "其他来源", value: "other" },
	{ label: "来源未记录", value: "unrecorded" },
];

const ratingOptions: Array<{ label: string; value: AssetLibraryRatingFilter }> = [
	{ label: "全部", value: "all" },
	{ label: "已评分", value: "rated" },
	{ label: "1星及以上", value: "1" },
	{ label: "2星及以上", value: "2" },
	{ label: "3星及以上", value: "3" },
	{ label: "4星及以上", value: "4" },
	{ label: "5星", value: "5" },
];

const favoriteOptions: Array<{ label: string; value: AssetLibraryFavoriteFilter }> = [
	{ label: "全部", value: "all" },
	{ label: "收藏", value: "favorite" },
];

const resourceOptions: Array<{ label: string; value: AssetLibraryResourceFilter }> = [
	{ label: "全部", value: "all" },
	{ label: "剧本", value: "screenplay" },
	{ label: "角色", value: "character" },
	{ label: "场景", value: "scene" },
	{ label: "分镜", value: "storyboard" },
	{ label: "道具", value: "prop" },
	{ label: "资料", value: "reference" },
];

const globalProjectValue = "__global__";

const usageOptions: Array<{ label: string; value: AssetLibraryUsageFilter }> = [
	{ label: "全部素材", value: "all" },
	{ label: "已选用", value: "selected" },
	{ label: "候选", value: "candidate" },
	{ label: "用作参考", value: "reference" },
	{ label: "未使用", value: "unused" },
];

export const AssetLibraryButton: React.FC<{ variant?: "icon" | "navigation"; label?: string }> = ({
	variant = "icon",
	label = "素材库",
}) => {
	const [open, setOpen] = useState(false);
	const projectId = getRouteProjectId(browserLocationSearch());
	if (variant === "navigation")
		return <ProjectAssetLibraryLink projectId={projectId} label={label} />;

	return (
		<div className="relative shrink-0">
			<TooltipProvider delayDuration={180}>
				<Tooltip>
					<TooltipTrigger asChild>
						<button
							type="button"
							aria-label={open ? "关闭素材库" : "打开素材库"}
							aria-expanded={open}
							className={cn(
								"flex size-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-ide-list-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
								open && "bg-ide-list-active text-ide-list-active-foreground",
							)}
							onClick={() => setOpen((current) => !current)}
						>
							<LibraryBig className="size-4" />
						</button>
					</TooltipTrigger>
					<TooltipContent side="top">素材库</TooltipContent>
				</Tooltip>
			</TooltipProvider>
			<AssetLibraryWorkspace open={open} projectId={projectId} onOpenChange={setOpen} />
		</div>
	);
};

const browserLocationSearch = () => (typeof window === "undefined" ? "" : window.location.search);

const ProjectAssetLibraryLink = ({
	projectId,
	label,
}: {
	projectId: string | null;
	label: string;
}) => {
	const location = useLocation();
	return (
		<Link
			className={sidebarNavRowClassName}
			to={projectId ? `/library?projectId=${encodeURIComponent(projectId)}` : "/library?scope=all"}
			state={{
				assetReturnTo: location.pathname + location.search,
				assetReturnState: location.state,
			}}
			aria-label={projectId ? "打开项目素材库" : "打开全局素材库"}
		>
			<SidebarNavContent icon={<LibraryBig />} label={label} />
		</Link>
	);
};

export const AssetLibraryWorkspace: React.FC<{
	onOpenChange: (open: boolean) => void;
	open: boolean;
	projectId: string | null;
	presentation?: "dialog" | "page";
	folderControls?: AssetLibraryFolderControls;
	filtersController?: LibraryRouteController | null;
}> = ({
	onOpenChange,
	open,
	projectId,
	presentation = "dialog",
	folderControls,
	filtersController = null,
}) => {
	const toast = useToast();
	const mediaUploadRef = useRef<HTMLInputElement | null>(null);
	const gridRef = useRef<HTMLElement | null>(null);
	const [activeKey, setActiveKey] = useState("");
	const [busyKey, setBusyKey] = useState("");
	const [selectedProjectId, setSelectedProjectId] = useState(projectId ?? "");
	const isPage = presentation === "page";
	// The page keeps every filter in the URL; the dialog keeps them in local state.
	const { filters, patchFilters } = useLibraryFilters(
		isPage ? filtersController : null,
		isPage ? "createdDesc" : "updatedDesc",
	);
	const kindFilter = filters.kind;
	const hideText = filters.hideText;
	const setKindFilter = (value: AssetLibraryKindFilter) => patchFilters({ kind: value });
	const setHideText = (value: boolean) =>
		patchFilters({ hideText: value, ...(value && kindFilter === "text" ? { kind: "all" } : {}) });
	const query = filters.q;
	const setQuery = (value: string) => patchFilters({ q: value });
	const tagFilter = filters.tag;
	const setTagFilter = (value: string) => patchFilters({ tag: value });
	const includeSubfolders = filters.includeSubfolders;
	const setIncludeSubfolders = (value: boolean) => patchFilters({ includeSubfolders: value });
	const browseScope = filters.browseScope;
	const setBrowseScope = (value: "directory" | "all") => patchFilters({ browseScope: value });
	const ratingFilter = filters.rating;
	const setRatingFilter = (value: AssetLibraryRatingFilter) => patchFilters({ rating: value });
	const favoriteFilter = filters.favorite;
	const setFavoriteFilter = (value: AssetLibraryFavoriteFilter) =>
		patchFilters({ favorite: value });
	const resourceFilter = filters.resource;
	const setResourceFilter = (value: AssetLibraryResourceFilter) =>
		patchFilters({ resource: value });
	const sourceFilter = filters.source;
	const setSourceFilter = (value: AssetLibrarySourceFilter) => patchFilters({ source: value });
	const usageFilter = filters.usage;
	const setUsageFilter = (value: AssetLibraryUsageFilter) => patchFilters({ usage: value });
	const provenanceFilter = filters.provenance;
	const setProvenanceFilter = (value: AssetLibraryProvenanceFilter) =>
		patchFilters({ provenance: value });
	const [uploading, setUploading] = useState<"media" | null>(null);
	const [useForCreationAssets, setUseForCreationAssets] = useState<MediaAsset[] | null>(null);
	const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set<string>());
	const [contextMenu, setContextMenu] = useState<{
		key: string;
		x: number;
		y: number;
	} | null>(null);
	const [moveItems, setMoveItems] = useState<AssetLibraryItem[] | null>(null);
	const assetDrag = useAssetLibraryDrag();
	const [bulkBusy, setBulkBusy] = useState(false);
	const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
	const [compareAssets, setCompareAssets] = useState<[MediaAsset, MediaAsset] | null>(null);
	const selectionAnchorRef = useRef(-1);
	const [importQueue, setImportQueue] = useState<ImportQueueEntry[]>([]);
	const [importing, setImporting] = useState(false);
	const patchImportEntry = (id: string, patch: Partial<ImportQueueEntry>) =>
		setImportQueue((previous) =>
			previous.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
		);
	const [refreshing, setRefreshing] = useState(false);
	const [refreshError, setRefreshError] = useState<unknown>(null);
	const sort = filters.sort;
	const setSort = (value: AssetLibrarySort) => patchFilters({ sort: value });
	const status = filters.status;
	void status;
	const setStatus = (value: "ready" | "trashed") => patchFilters({ status: value });
	const thumbnailSize = useLibraryPreferencesStore((state) => state.thumbnailSize);
	const setThumbnailSize = useLibraryPreferencesStore((state) => state.setThumbnailSize);
	const [showDetails, setShowDetails] = useState(!isPage);
	const projectMode = Boolean(selectedProjectId);
	const mediaProjectId = selectedProjectId;
	const { data: projectsData, isLoading: isProjectsLoading } = useSWR(
		open ? projectsKey : null,
		() => getProjects(),
	);
	const includeUsage = usageFilter !== "all";
	const trashMode = filters.status === "trashed";
	const mediaQueryKey = open
		? trashMode
			? [mediaAssetsKey, mediaProjectId, "trashed"]
			: includeUsage
				? [mediaAssetsKey, mediaProjectId, "usage"]
				: [mediaAssetsKey, mediaProjectId]
		: null;
	const documentsQueryKey =
		open && selectedProjectId && !trashMode
			? workspaceDocumentMetadataKey(selectedProjectId)
			: null;
	const selectedQueryKey =
		open && selectedProjectId && !trashMode
			? selectedGenerationAssetsQueryKey(selectedProjectId)
			: null;
	const {
		data: mediaData,
		error: mediaError,
		isLoading: isMediaLoading,
		mutate: mutateMediaAssets,
	} = useSWR(mediaQueryKey, () =>
		getMediaAssets({
			projectId: selectedProjectId || undefined,
			...(trashMode ? { status: "trashed" as const } : {}),
			...(includeUsage && !trashMode ? { includeUsage: true } : {}),
		}),
	);
	const {
		data: selectedData,
		error: selectedError,
		isLoading: isSelectedLoading,
		mutate: mutateSelectedAssets,
	} = useSWR(selectedQueryKey, () => getSelectedGenerationAssets(selectedProjectId));
	const {
		data: documentsData,
		error: documentsError,
		isLoading: isDocumentsLoading,
		mutate: mutateDocuments,
	} = useSWR(documentsQueryKey, () => getWorkspaceDocumentMetadata(selectedProjectId));
	const projects = useMemo(() => projectsData?.projects ?? [], [projectsData?.projects]);
	const selectedProject = useMemo(
		() => projects.find((project) => project.id === selectedProjectId) ?? null,
		[projects, selectedProjectId],
	);
	const projectOptions = useMemo(
		() => [
			{ label: "全局素材", value: globalProjectValue },
			...projects.map((project) => ({
				label: project.name || project.id,
				value: project.id,
			})),
		],
		[projects],
	);
	const items = useMemo(
		() =>
			buildAssetLibraryItems({
				documents: projectMode ? (documentsData?.documents ?? []) : [],
				mediaAssets: mediaData?.assets ?? [],
				selectedAssets: projectMode ? (selectedData?.assets ?? []) : [],
			}),
		[documentsData?.documents, mediaData?.assets, projectMode, selectedData?.assets],
	);
	const folderId = folderControls?.folderId || "";
	const libraryScrollStorageKey = libraryScrollKey({
		folderId: folderId || null,
		projectId: mediaProjectId ?? null,
		status: filters.status,
	});
	const rememberLibraryScroll = useLibraryPreferencesStore((state) => state.setScrollPosition);
	const restoredLibraryScrollKey = useRef("");
	const pendingLibraryScroll = useRef<{ key: string; offset: number } | null>(null);
	const libraryScrollTimer = useRef<number | undefined>(undefined);
	const flushLibraryScroll = () => {
		const pending = pendingLibraryScroll.current;
		if (!pending) return;
		pendingLibraryScroll.current = null;
		rememberLibraryScroll(pending.key, pending.offset);
	};
	const scheduleLibraryScrollSave = (offset: number) => {
		const pending = pendingLibraryScroll.current;
		if (pending && pending.key !== libraryScrollStorageKey) flushLibraryScroll();
		pendingLibraryScroll.current = { key: libraryScrollStorageKey, offset };
		window.clearTimeout(libraryScrollTimer.current);
		libraryScrollTimer.current = window.setTimeout(flushLibraryScroll, 200);
	};
	const attachLibraryScroll = useCallback(
		(element: HTMLDivElement | null) => {
			if (!element) {
				restoredLibraryScrollKey.current = "";
				return;
			}
			if (restoredLibraryScrollKey.current === libraryScrollStorageKey) return;
			restoredLibraryScrollKey.current = libraryScrollStorageKey;
			const offset =
				useLibraryPreferencesStore.getState().scrollPositions[libraryScrollStorageKey] ?? 0;
			if (offset > 0) element.scrollTop = offset;
		},
		[libraryScrollStorageKey],
	);
	useEffect(
		() => () => {
			window.clearTimeout(libraryScrollTimer.current);
			flushLibraryScroll();
		},
		[],
	);
	const visibleFolderIds = useMemo(() => {
		const ids = new Set([folderId]);
		if (includeSubfolders && folderControls) {
			for (const folder of folderControls.folders) {
				if (
					!folderId ||
					libraryFolderPath(folderControls.folders, folder.id).some(
						(entry) => entry.id === folderId,
					)
				)
					ids.add(folder.id);
			}
		}
		return ids;
	}, [folderControls, folderId, includeSubfolders]);
	const folderItems = useMemo(
		() =>
			folderControls && browseScope === "directory"
				? items.filter((item) => {
						const asset = item.mediaAsset;
						if (!asset || (asset.projectId || "") !== selectedProjectId) return !folderId;
						return visibleFolderIds.has(asset.folderId || "");
					})
				: items,
		[browseScope, folderControls, folderId, items, selectedProjectId, visibleFolderIds],
	);
	const hiddenTextCount = useMemo(
		() => (hideText ? folderItems.filter((item) => item.kind === "text").length : 0),
		[folderItems, hideText],
	);
	const folderPath = libraryFolderPath(folderControls?.folders ?? [], folderId);
	const childFolders = (folderControls?.folders ?? []).filter(
		(folder) =>
			browseScope === "directory" &&
			folder.parentId === folderId &&
			(!query || folder.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())),
	);
	const folderUnavailable = Boolean(
		folderControls && (folderControls.loading || folderControls.error),
	);
	const filteredItems = useMemo(
		() =>
			filterAssetLibraryItems(folderItems, {
				hideText,
				kind: kindFilter,
				query,
				provenance: provenanceFilter,
				rating: ratingFilter,
				favorite: favoriteFilter,
				resourceType: projectMode ? resourceFilter : "all",
				source: sourceFilter,
				sort,
				tag: tagFilter,
				usage: usageFilter,
			}),
		[
			folderItems,
			hideText,
			kindFilter,
			projectMode,
			query,
			ratingFilter,
			favoriteFilter,
			resourceFilter,
			sourceFilter,
			provenanceFilter,
			sort,
			tagFilter,
			usageFilter,
		],
	);
	const isLoading =
		refreshing ||
		isMediaLoading ||
		folderControls?.loading ||
		(projectMode && (isSelectedLoading || isDocumentsLoading));
	const error =
		refreshError ?? mediaError ?? selectedError ?? documentsError ?? folderControls?.error;
	const activeItem = useMemo(
		() =>
			isLoading || error
				? null
				: (filteredItems.find((item) => item.key === activeKey) ?? filteredItems[0] ?? null),
		[activeKey, error, filteredItems, isLoading],
	);
	const activeIndex = activeItem
		? filteredItems.findIndex((item) => item.key === activeItem.key)
		: -1;
	const previousItem = activeIndex > 0 ? filteredItems[activeIndex - 1] : null;
	const nextItem =
		activeIndex >= 0 && activeIndex < filteredItems.length - 1
			? filteredItems[activeIndex + 1]
			: null;
	const selectedItems = useMemo(
		() => filteredItems.filter((item) => selectedKeys.has(item.key)),
		[filteredItems, selectedKeys],
	);
	const bulkAssets = useMemo(
		() =>
			selectedItems
				.map((item) => item.mediaAsset)
				.filter((asset): asset is MediaAsset => Boolean(asset)),
		[selectedItems],
	);
	const bulkSelectionActive = bulkAssets.length > 1;
	const contextItem = contextMenu
		? (filteredItems.find((item) => item.key === contextMenu.key) ?? null)
		: null;
	const contextAssets =
		contextItem?.mediaAsset && contextMenu
			? selectedKeys.size > 1 && selectedKeys.has(contextMenu.key)
				? bulkAssets
				: [contextItem.mediaAsset]
			: [];
	const contextMoveItems =
		contextAssets.length > 1
			? selectedItems.filter(
					(item) =>
						item.mediaAsset && contextAssets.some((asset) => asset.id === item.mediaAsset?.id),
				)
			: [];
	const contextFavorite =
		contextAssets.length > 0 && contextAssets.every((asset) => asset.favorite);
	const comparableAssets =
		bulkAssets.length === 2 && bulkAssets.every((asset) => asset.kind === "image")
			? ([bulkAssets[0], bulkAssets[1]] as [MediaAsset, MediaAsset])
			: null;

	useEffect(() => {
		if (!open) return;
		setSelectedProjectId(projectId ?? "");
	}, [open, projectId]);

	// Effects below patch filters from callbacks that change identity on every URL
	// edit, so they read the latest one through a ref instead of re-running.
	const patchFiltersRef = useRef(patchFilters);
	patchFiltersRef.current = patchFilters;

	useEffect(() => {
		// The page owns its filters through the URL, so only the dialog resets them.
		if (!open || isPage) return;
		patchFiltersRef.current({
			browseScope: "directory",
			favorite: "all",
			hideText: true,
			includeSubfolders: false,
			provenance: "all",
			rating: "all",
			resource: "all",
			source: "all",
			tag: "",
			usage: "all",
		});
		setActiveKey("");
		setRefreshError(null);
	}, [isPage, open, selectedProjectId]);

	const previousFolderIdRef = useRef(folderId);
	useEffect(() => {
		if (previousFolderIdRef.current === folderId) return;
		previousFolderIdRef.current = folderId;
		patchFiltersRef.current({ browseScope: "directory" });
	}, [folderId]);

	useEffect(() => {
		setSelectedKeys(new Set<string>());
		selectionAnchorRef.current = -1;
	}, [libraryScrollStorageKey]);
	useEffect(() => {
		setSelectedKeys((previous) => {
			if (!previous.size) return previous;
			const visible = new Set(filteredItems.map((item) => item.key));
			const next = new Set([...previous].filter((key) => visible.has(key)));
			return next.size === previous.size ? previous : next;
		});
	}, [filteredItems]);

	useEffect(() => {
		if (!activeItem) {
			setActiveKey("");
			return;
		}
		if (activeItem.key !== activeKey) setActiveKey(activeItem.key);
	}, [activeItem, activeKey]);

	const uploadMediaFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const files = Array.from(event.currentTarget.files ?? []);
		event.currentTarget.value = "";
		if (!files.length || importing || folderUnavailable) return;

		const entries: ImportQueueEntry[] = files.map((file, index) => ({
			file,
			filename: file.name,
			id: `${Date.now()}-${index}-${file.name}`,
			progress: 0,
			status: "queued",
		}));
		setImportQueue((previous) => [...previous, ...entries]);
		await runImportQueue(entries);
	};

	const runImportQueue = async (entries: ImportQueueEntry[]) => {
		setImporting(true);
		setUploading("media");
		let succeeded = 0;

		for (const entry of entries) {
			patchImportEntry(entry.id, { error: undefined, progress: 0, status: "uploading" });
			try {
				const onProgress = (percent: number) => patchImportEntry(entry.id, { progress: percent });
				const asset = folderControls
					? await uploadMediaAsset(entry.file, selectedProjectId || null, folderId, onProgress)
					: await uploadMediaAsset(entry.file, selectedProjectId || null, undefined, onProgress);

				patchImportEntry(entry.id, { progress: 100, status: "succeeded" });
				setActiveKey(`media:${asset.id}`);
				succeeded += 1;
			} catch (err) {
				patchImportEntry(entry.id, {
					error: errorMessage(err, "媒体素材上传失败。"),
					status: "failed",
				});
			}
		}

		await mutateMediaAssets();
		setImporting(false);
		setUploading(null);

		if (succeeded > 0) {
			toast.success(projectMode ? "媒体素材已上传" : "素材已上传", {
				description: `共 ${succeeded} 个文件`,
			});
		}
		const failed = entries.length - succeeded;
		if (failed > 0) {
			toast.error("上传失败", {
				description: `${failed} 个文件未导入，可在导入队列中重试。`,
			});
		}
	};

	const retryImport = (id: string) => {
		const entry = importQueue.find((item) => item.id === id);
		if (!entry || importing) return;
		void runImportQueue([entry]);
	};

	const clearCompletedImports = () =>
		setImportQueue((previous) => previous.filter((entry) => entry.status !== "succeeded"));

	const deleteItem = async (item: AssetLibraryItem) => {
		if (busyKey) return;
		const confirmed = await confirmDialog({
			confirmIcon: <Trash2 className="size-4" />,
			confirmLabel: item.sourceType === "selected" ? "取消选入" : "移到回收站",
			description:
				item.sourceType === "selected"
					? "会从已选生成资源中移除，不会删除原始生成记录。"
					: `“${item.title}”会移到回收站，可以随时恢复。`,
			title: item.sourceType === "selected" ? "取消选入该资源？" : "移到回收站？",
			variant: "destructive",
		});
		if (!confirmed) return;

		setBusyKey(item.key);
		try {
			if (item.sourceType === "media" && item.mediaAsset) {
				await trashMediaAsset(item.mediaAsset.id, item.mediaAsset.projectId || undefined);
				await mutateMediaAssets();
			} else {
				await unselectGenerationAssets(item.selectedAssets);
			}
			toast.success(item.sourceType === "selected" ? "已取消选入" : "已移到回收站", {
				description: item.title,
			});
		} catch (err) {
			toast.error(item.sourceType === "selected" ? "取消选入失败" : "移到回收站失败", {
				description: errorMessage(err, "素材操作失败。"),
			});
		} finally {
			setBusyKey("");
		}
	};

	const purgeItem = async (item: AssetLibraryItem) => {
		const asset = item.mediaAsset;
		if (!asset || busyKey) return;
		const confirmed = await confirmDialog({
			confirmIcon: <Trash2 className="size-4" />,
			confirmLabel: "彻底删除",
			description: `将永久删除“${item.title}”及其文件，此操作不可撤销。`,
			title: "彻底删除该素材？",
			variant: "destructive",
		});
		if (!confirmed) return;

		setBusyKey(item.key);
		try {
			await deleteMediaAsset(asset.id, asset.projectId || undefined);
			await mutateMediaAssets();
			toast.success("素材已彻底删除", { description: item.title });
		} catch (err) {
			toast.error("彻底删除失败", { description: errorMessage(err, "素材操作失败。") });
		} finally {
			setBusyKey("");
		}
	};

	const restoreItem = async (item: AssetLibraryItem) => {
		const asset = item.mediaAsset;
		if (!asset || busyKey) return;

		setBusyKey(item.key);
		try {
			await restoreMediaAsset(asset.id, asset.projectId || undefined);
			await mutateMediaAssets();
			toast.success("素材已恢复", { description: item.title });
		} catch (err) {
			toast.error("恢复失败", { description: errorMessage(err, "素材恢复失败。") });
		} finally {
			setBusyKey("");
		}
	};

	const downloadItem = async (item: AssetLibraryItem) => {
		if (busyKey) return;
		setBusyKey(item.key);
		try {
			const saved = await saveDownloadedFile({
				fallback: item.title,
				kind: item.kind,
				mimeType: item.mimeType,
				sourcePath: item.downloadPath,
				sourceURL: assetLibraryItemSource(item),
				title: item.title,
			});
			if (!saved) return;
			toast.success(saved.path ? "文件已下载" : "已开始下载", {
				description: saved.path ?? saved.filename,
			});
		} catch (err) {
			toast.error("下载失败", {
				description: errorMessage(err, "文件下载失败。"),
			});
		} finally {
			setBusyKey("");
		}
	};

	const renameItem = async (item: AssetLibraryItem, filename: string) => {
		const asset = item.mediaAsset;
		const trimmed = filename.trim();
		if (!asset || !trimmed) return false;
		if (trimmed === item.title) return true;
		if (busyKey) return false;
		setBusyKey(item.key);
		try {
			await updateMediaAsset(asset.id, trimmed, asset.projectId || undefined);
			await mutateMediaAssets();
			toast.success("素材已重命名", { description: trimmed });
			return true;
		} catch (err) {
			toast.error("重命名失败", { description: errorMessage(err, "素材重命名失败。") });
			return false;
		} finally {
			setBusyKey("");
		}
	};

	const unselectGenerationAssets = async (assets: SelectedGenerationAsset[]) => {
		if (!selectedProjectId) return;
		await Promise.all(
			assets.map((asset) => deleteSelectedGenerationAsset(selectedProjectId, asset.id)),
		);
		await mutateSelectedAssets();
	};

	const saveMetadata = async (item: AssetLibraryItem, payload: MediaAssetMetadataUpdate) => {
		const asset = item.mediaAsset;
		if (!asset || busyKey) throw new Error("素材暂时无法编辑，请稍后重试。");
		setBusyKey(item.key);
		try {
			await updateMediaAssetMetadata(asset.id, payload, asset.projectId || undefined);
			await mutateMediaAssets();
			toast.success("素材元数据已保存");
		} finally {
			setBusyKey("");
		}
	};
	const toggleFavorite = async (item: AssetLibraryItem) => {
		const asset = item.mediaAsset;
		if (!asset || busyKey) throw new Error("素材暂时无法收藏，请稍后重试。");
		setBusyKey(item.key);
		try {
			await updateMediaAssetFields(
				asset.id,
				{ favorite: !asset.favorite },
				asset.projectId || undefined,
			);
			await mutateMediaAssets();
			toast.success(asset.favorite ? "已取消收藏" : "已收藏素材");
		} finally {
			setBusyKey("");
		}
	};
	const moveItem = async (item: AssetLibraryItem, destination: string) => {
		const asset = item.mediaAsset;
		if (!asset || busyKey || folderUnavailable || (asset.projectId || "") !== selectedProjectId)
			throw new Error("素材暂时无法移动，请稍后重试。");
		setBusyKey(item.key);
		try {
			await updateMediaAssetFields(
				asset.id,
				{ folderId: destination },
				asset.projectId || undefined,
			);
			await mutateMediaAssets();
			toast.success("素材已移动");
		} finally {
			setBusyKey("");
		}
	};

	const selectOnly = (key: string) => {
		selectionAnchorRef.current = filteredItems.findIndex((item) => item.key === key);
		setSelectedKeys(new Set([key]));
	};

	const openContextMenu = (item: AssetLibraryItem, event: React.MouseEvent<HTMLElement>) => {
		event.preventDefault();
		if (!selectedKeys.has(item.key)) selectOnly(item.key);
		setContextMenu({ key: item.key, x: event.clientX, y: event.clientY });
	};

	const selectItem = (item: AssetLibraryItem, modifiers: LibrarySelectionModifiers) => {
		const result = librarySelectionClick({
			anchorIndex: selectionAnchorRef.current,
			index: filteredItems.findIndex((entry) => entry.key === item.key),
			key: item.key,
			keys: filteredItems.map((entry) => entry.key),
			modifiers,
			selected: selectedKeys,
		});
		selectionAnchorRef.current = result.anchorIndex;
		setSelectedKeys(result.selected);
		if (result.selected.size > 1) setShowDetails(true);
	};

	const runBulkAssetAction = async (
		successLabel: string,
		apply: (asset: MediaAsset) => Promise<unknown>,
		undo?: (assets: MediaAsset[]) => Promise<void>,
		targetItems: AssetLibraryItem[] = selectedItems,
	) => {
		if (bulkBusy || !targetItems.length) return;
		const total = targetItems.length;
		setBulkBusy(true);
		setBulkProgress({ done: 0, total });
		const failed: string[] = [];
		const succeeded: MediaAsset[] = [];
		let done = 0;
		for (const item of targetItems) {
			const asset = item.mediaAsset;
			if (asset) {
				try {
					await apply(asset);
					succeeded.push(asset);
				} catch {
					failed.push(item.key);
				}
			}
			done += 1;
			setBulkProgress({ done, total });
		}
		setBulkBusy(false);
		setBulkProgress(null);
		await Promise.all([mutateMediaAssets(), mutateSelectedAssets()]);
		setSelectedKeys(new Set(failed));
		if (failed.length) {
			toast.error("操作失败，请重试", {
				description: `${failed.length} 项未完成，已保持选中。`,
			});
			return;
		}
		toast.success(successLabel, {
			description: `共 ${succeeded.length} 项`,
			...(undo
				? {
						actionLabel: "撤销",
						duration: 8,
						onClick: () => {
							void (async () => {
								try {
									await undo(succeeded);
									await Promise.all([mutateMediaAssets(), mutateSelectedAssets()]);
									toast.success("已撤销本次操作", {
										description: `共 ${succeeded.length} 项`,
									});
								} catch {
									toast.error("撤销失败，请重试");
								}
							})();
						},
					}
				: {}),
		});
	};

	const bulkToggleFavorite = async () => {
		const favorite = !bulkAssets.every((asset) => asset.favorite);
		await runBulkAssetAction(
			favorite ? "已收藏所选素材" : "已取消收藏",
			(asset) => updateMediaAssetFields(asset.id, { favorite }, asset.projectId || undefined),
			async (assets) => {
				await Promise.all(
					assets.map((asset) =>
						updateMediaAssetFields(
							asset.id,
							{ favorite: Boolean(asset.favorite) },
							asset.projectId || undefined,
						),
					),
				);
			},
		);
	};

	const bulkTrash = async () => {
		const confirmed = await confirmDialog({
			confirmIcon: <Trash2 className="size-4" />,
			confirmLabel: "移入回收站",
			description: "移入回收站后，相关用途仍会保留，可随时恢复。",
			title: `将 ${bulkAssets.length} 项素材移入回收站？`,
			variant: "destructive",
		});
		if (!confirmed) return;
		await runBulkAssetAction(
			"已移入回收站",
			(asset) => trashMediaAsset(asset.id, asset.projectId || undefined),
			async (assets) => {
				await Promise.all(
					assets.map((asset) => restoreMediaAsset(asset.id, asset.projectId || undefined)),
				);
			},
		);
	};

	const bulkRestore = async () => {
		await runBulkAssetAction(
			"素材已恢复",
			(asset) => restoreMediaAsset(asset.id, asset.projectId || undefined),
			async (assets) => {
				await Promise.all(
					assets.map((asset) => trashMediaAsset(asset.id, asset.projectId || undefined)),
				);
			},
		);
	};

	const bulkPurge = async () => {
		const confirmed = await confirmDialog({
			confirmIcon: <Trash2 className="size-4" />,
			confirmLabel: "彻底删除",
			description: "彻底删除后无法恢复，素材文件也会被移除。",
			title: `彻底删除 ${bulkAssets.length} 项素材？`,
			variant: "destructive",
		});
		if (!confirmed) return;
		await runBulkAssetAction("已彻底删除", (asset) =>
			deleteMediaAsset(asset.id, asset.projectId || undefined),
		);
	};

	const bulkMove = async (destination: string, targetItems: AssetLibraryItem[] = selectedItems) => {
		const folderName = destination
			? ((folderControls?.folders ?? []).find((folder) => folder.id === destination)?.name ??
				"文件夹")
			: "素材库根目录";
		const targetCount = targetItems.length;
		await runBulkAssetAction(
			`已将 ${targetCount} 项素材移至「${folderName}」`,
			(asset) =>
				updateMediaAssetFields(asset.id, { folderId: destination }, asset.projectId || undefined),
			async (assets) => {
				await Promise.all(
					assets.map((asset) =>
						updateMediaAssetFields(
							asset.id,
							{ folderId: asset.folderId ?? "" },
							asset.projectId || undefined,
						),
					),
				);
			},
			targetItems,
		);
	};

	useEffect(() => {
		if (!assetDrag || !folderControls || folderUnavailable) return;
		return assetDrag.registerDropHandler((folderId, keys) => {
			const targetItems = filteredItems.filter((item) => keys.includes(item.key));
			if (!targetItems.length || targetItems.some((item) => !item.mediaAsset)) return;
			if (targetItems.some((item) => (item.mediaAsset?.projectId || "") !== selectedProjectId))
				return;
			if (targetItems.every((item) => (item.mediaAsset?.folderId || "") === folderId)) return;
			setSelectedKeys(new Set(targetItems.map((item) => item.key)));
			void bulkMove(folderId, targetItems);
		});
	}, [assetDrag, bulkMove, filteredItems, folderControls, folderUnavailable, selectedProjectId]);

	const restoreAssetMetadata = async (assets: MediaAsset[]) => {
		await Promise.all(
			assets.map((asset) =>
				updateMediaAssetMetadata(
					asset.id,
					{
						tags: asset.tags ?? [],
						note: asset.note ?? "",
						rating: asset.rating ?? 0,
					},
					asset.projectId || undefined,
				),
			),
		);
	};

	const bulkApplyTags = async (added: string[], removed: string[]) => {
		await runBulkAssetAction(
			"已更新标签",
			(asset) =>
				updateMediaAssetMetadata(
					asset.id,
					{
						tags: applyLibraryTagDiff(asset.tags, added, removed),
						note: asset.note ?? "",
						rating: asset.rating ?? 0,
					},
					asset.projectId || undefined,
				),
			restoreAssetMetadata,
		);
	};

	const bulkApplyRating = async (rating: number) => {
		await runBulkAssetAction(
			rating === 0 ? "已清除评分" : `已将评分设为 ${rating} 星`,
			(asset) =>
				updateMediaAssetMetadata(
					asset.id,
					{ tags: asset.tags ?? [], note: asset.note ?? "", rating },
					asset.projectId || undefined,
				),
			restoreAssetMetadata,
		);
	};

	const bulkApplyNote = async (note: string) => {
		await runBulkAssetAction(
			note.trim() ? "已更新备注" : "已清空备注",
			(asset) =>
				updateMediaAssetMetadata(
					asset.id,
					{ tags: asset.tags ?? [], note, rating: asset.rating ?? 0 },
					asset.projectId || undefined,
				),
			restoreAssetMetadata,
		);
	};

	const moveActiveItem = (offset: number) => {
		if (filteredItems.length === 0) return;
		const currentIndex = activeItem
			? filteredItems.findIndex((entry) => entry.key === activeItem.key)
			: -1;
		const nextIndex =
			currentIndex < 0 ? 0 : Math.min(Math.max(currentIndex + offset, 0), filteredItems.length - 1);
		const next = filteredItems[nextIndex];
		if (!next || next.key === activeItem?.key) return;
		setActiveKey(next.key);
		selectOnly(next.key);
		scrollAssetCardIntoView(gridRef.current, next.key);
	};

	const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		if (event.defaultPrevented) return;
		const target = event.target as HTMLElement | null;
		if (
			target?.closest(
				"input, textarea, [contenteditable='true'], [role='combobox'], [role='listbox']",
			)
		) {
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
			event.preventDefault();
			selectionAnchorRef.current = filteredItems.length ? 0 : -1;
			setSelectedKeys(selectAllLibraryKeys(filteredItems.map((item) => item.key)));
			return;
		}
		if (isPage && event.key === "Escape" && selectedKeys.size > 1) {
			event.preventDefault();
			selectionAnchorRef.current = -1;
			setSelectedKeys(new Set<string>());
			return;
		}
		if (event.key === "Delete" || event.key === "Backspace") {
			if (!activeItem || busyKey) return;
			event.preventDefault();
			void deleteItem(activeItem);
			return;
		}
		const offset = arrowKeyOffset(event.key, gridColumnCount(gridRef.current));
		if (offset === 0) return;
		event.preventDefault();
		moveActiveItem(offset);
	};

	const fileInput = (
		<input
			ref={mediaUploadRef}
			type="file"
			aria-label="上传素材"
			accept="image/*,video/*,audio/*,text/*,.txt,.md,.json,.glb,.gltf,.fbx,.obj"
			className="sr-only"
			multiple
			disabled={importing || folderUnavailable}
			onChange={(event) => void uploadMediaFile(event)}
		/>
	);
	const importButton = (
		<Button
			type="button"
			size="sm"
			disabled={importing || folderUnavailable}
			onClick={() => mediaUploadRef.current?.click()}
		>
			{importing ? <Loader2 className="size-4 animate-spin" /> : <UploadCloud className="size-4" />}
			{isPage ? "导入文件" : "上传"}
		</Button>
	);
	const importQueuePanel =
		importQueue.length > 0 ? (
			<section
				aria-label="导入队列"
				className="shrink-0 overflow-y-auto border-b border-border bg-ide-toolbar px-3 py-2"
			>
				<div className="flex items-center justify-between gap-2">
					<p className="text-xs font-medium" role="status">
						已导入 {importQueue.filter((entry) => entry.status === "succeeded").length} /{" "}
						{importQueue.length} 项
					</p>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={importing}
						onClick={clearCompletedImports}
					>
						清除已完成
					</Button>
				</div>
				{importQueue.map((entry) => (
					<div key={entry.id} className="flex items-center gap-2 py-1 text-xs">
						<span className="min-w-0 flex-1 truncate" title={entry.filename}>
							{entry.filename}
						</span>
						{entry.status === "uploading" ? (
							<progress
								aria-label={entry.filename}
								max={100}
								value={entry.progress}
								className="w-20 accent-primary"
							/>
						) : null}
						<span
							className={
								entry.error ? "max-w-64 truncate text-error-foreground" : "text-muted-foreground"
							}
							title={entry.error}
						>
							{entry.error ?? importStatusLabels[entry.status]}
						</span>
						{entry.status === "failed" ? (
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={importing}
								onClick={() => retryImport(entry.id)}
							>
								重试
							</Button>
						) : null}
					</div>
				))}
			</section>
		) : null;
	const refresh = async () => {
		if (refreshing) return;
		setRefreshing(true);
		try {
			const result = await scanMediaAssets(mediaProjectId || undefined);
			const [media, selected, documents] = await Promise.all([
				getMediaAssets({
					projectId: mediaProjectId || undefined,
					...(includeUsage ? { includeUsage: true } : {}),
				}),
				projectMode ? getSelectedGenerationAssets(selectedProjectId) : undefined,
				projectMode ? getWorkspaceDocumentMetadata(selectedProjectId) : undefined,
				...(folderControls ? [folderControls.onRefresh()] : []),
			]);
			await Promise.all([
				mutateMediaAssets(media, { revalidate: false }),
				...(selected ? [mutateSelectedAssets(selected, { revalidate: false })] : []),
				...(documents ? [mutateDocuments(documents, { revalidate: false })] : []),
			]);
			setRefreshError(null);
			toast.success("素材已刷新", {
				description: `新增 ${result.added}，更新 ${result.updated}，共扫描 ${result.scanned}`,
			});
		} catch (err) {
			setRefreshError(err);
			toast.error("刷新失败", { description: errorMessage(err, "素材列表刷新失败。") });
		} finally {
			setRefreshing(false);
		}
	};
	const hasActiveAssetFilter = Boolean(
		query ||
		tagFilter.trim() ||
		kindFilter !== "all" ||
		provenanceFilter !== "all" ||
		sourceFilter !== "all" ||
		usageFilter !== "all" ||
		resourceFilter !== "all" ||
		ratingFilter !== "all" ||
		favoriteFilter !== "all",
	);
	const onlyHiddenText = hideText && !hasActiveAssetFilter && hiddenTextCount > 0;
	// The official empty state offers one action that drops every active filter.
	const clearAssetFilters = () =>
		patchFilters({
			favorite: "all",
			kind: "all",
			provenance: "all",
			q: "",
			rating: "all",
			resource: "all",
			source: "all",
			tag: "",
			usage: "all",
		});
	const content = (
		<>
			{isPage ? (
				<header className="asset-library-header">
					<div className="asset-library-breadcrumb">
						<h1>{projectMode ? "项目素材" : "素材库"}</h1>
						<span>{projectMode ? selectedProject?.name || "加载项目" : "全局素材"} /</span>
						{folderControls ? (
							<nav aria-label="文件夹路径" className="asset-library-folder-path">
								<button type="button" onClick={() => folderControls.onNavigate("")}>
									素材库根目录
								</button>
								{folderPath.map((folder) => (
									<button
										type="button"
										key={folder.id}
										aria-current={folder.id === folderId ? "page" : undefined}
										title={folder.name}
										onClick={() => folderControls.onNavigate(folder.id)}
									>
										<ChevronRight className="size-3 shrink-0" />
										<span>{folder.name}</span>
									</button>
								))}
							</nav>
						) : (
							<span>素材库根目录</span>
						)}
						{folderId && folderControls ? (
							<Button
								size="icon"
								variant="ghost"
								aria-label="返回上级文件夹"
								title="返回上级文件夹"
								onClick={() => folderControls.onNavigate(folderPath.at(-1)?.parentId || "")}
							>
								<ArrowUp className="size-4" />
							</Button>
						) : null}
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="刷新素材"
						title="刷新素材"
						disabled={isLoading || Boolean(uploading)}
						onClick={() => void refresh()}
					>
						<RefreshCw className="size-4" />
					</Button>
					{importButton}
				</header>
			) : (
				<header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
					<div className="min-w-0">
						<DialogPrimitive.Title className="truncate text-sm font-semibold text-foreground">
							{projectMode ? "项目素材库" : "全局素材库"}
						</DialogPrimitive.Title>
						<DialogPrimitive.Description
							id="asset-library-description"
							className="mt-1 truncate text-xs text-muted-foreground"
						>
							{projectMode
								? `管理${selectedProject?.name || "当前项目"}的生成素材、上传素材和已选生成资源。`
								: "管理可在生成历史中复用的全局素材。"}
						</DialogPrimitive.Description>
					</div>
					<DialogClose asChild>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="shrink-0"
							aria-label="关闭素材库"
						>
							<X className="size-4" />
						</Button>
					</DialogClose>
				</header>
			)}

			{isPage ? (
				<div className="asset-library-toolbar">
					{folderControls ? (
						<Button
							type="button"
							variant="ghost"
							size="icon"
							disabled={folderUnavailable}
							aria-label="新建文件夹"
							title="新建文件夹"
							onClick={() => folderControls.onCreate()}
						>
							<FolderPlus className="size-4" />
						</Button>
					) : null}
					{folderControls ? (
						/*
						 * 浏览范围原本藏在筛选弹窗的「浏览范围」下拉里，等于没有；
						 * 提到工具栏做成两态切换，和素材库选择器里的「扁平 / 文件夹」保持一致。
						 */
						<div
							role="group"
							aria-label="素材展示方式"
							className="flex shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5"
						>
							<Button
								type="button"
								variant={browseScope === "all" ? "secondary" : "ghost"}
								size="sm"
								className="h-7 gap-1 rounded-sm px-2 text-xs"
								aria-pressed={browseScope === "all"}
								aria-label="扁平"
								onClick={() => setBrowseScope("all")}
							>
								<LayoutGrid className="size-3.5" />
								扁平
							</Button>
							<Button
								type="button"
								variant={browseScope === "directory" ? "secondary" : "ghost"}
								size="sm"
								className="h-7 gap-1 rounded-sm px-2 text-xs"
								aria-pressed={browseScope === "directory"}
								aria-label="文件夹"
								onClick={() => setBrowseScope("directory")}
							>
								<FolderTree className="size-3.5" />
								文件夹
							</Button>
						</div>
					) : null}
					<div className="asset-library-search">
						<Search className="size-4" />
						<Input
							aria-label="搜索素材"
							placeholder="搜索名称、标签、备注和关联对象"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
						/>
					</div>
					<AssetLibrarySelect
						label="排序"
						value={sort}
						options={[
							{ label: "最近添加", value: "createdDesc" },
							{ label: "最近修改", value: "updatedDesc" },
							{ label: "评分最高", value: "ratingDesc" },
							{ label: "名称", value: "nameAsc" },
							{ label: "文件大小", value: "sizeDesc" },
						]}
						onValueChange={(value) => setSort(value as AssetLibrarySort)}
					/>
					<Button
						type="button"
						variant={trashMode ? "secondary" : "ghost"}
						size="sm"
						aria-pressed={trashMode}
						aria-label="回收站"
						title="回收站"
						onClick={() => setStatus(trashMode ? "ready" : "trashed")}
					>
						<Trash2 className="size-4" />
						回收站
					</Button>
					<Popover>
						<PopoverTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label="筛选素材"
								title="筛选素材"
							>
								<SlidersHorizontal className="size-4" />
							</Button>
						</PopoverTrigger>
						<PopoverContent
							className="grid max-h-[var(--radix-popover-content-available-height)] w-64 gap-2 overflow-y-auto"
							align="end"
							collisionPadding={16}
						>
							{folderControls ? (
								<label className="flex items-center gap-2 text-xs text-muted-foreground">
									<input
										type="checkbox"
										className="accent-primary"
										checked={includeSubfolders}
										disabled={browseScope !== "directory"}
										onChange={(event) => setIncludeSubfolders(event.target.checked)}
									/>
									包含子文件夹
								</label>
							) : null}
							<label
								className="flex items-center gap-2 text-xs text-muted-foreground"
								title="隐藏 TXT、Markdown、JSON 等文本素材"
							>
								<input
									type="checkbox"
									className="accent-primary"
									checked={hideText}
									onChange={(event) => setHideText(event.target.checked)}
								/>
								隐藏文本
							</label>
							<AssetLibrarySelect
								label="类型"
								value={kindFilter}
								options={kindOptions}
								onValueChange={(value) => setKindFilter(value as AssetLibraryKindFilter)}
							/>
							<AssetLibrarySelect
								label="收藏"
								value={favoriteFilter}
								options={favoriteOptions}
								onValueChange={(value) => setFavoriteFilter(value as AssetLibraryFavoriteFilter)}
							/>
							<AssetLibrarySelect
								label="使用状态"
								value={usageFilter}
								options={usageOptions}
								onValueChange={(value) => setUsageFilter(value as AssetLibraryUsageFilter)}
							/>
							<AssetLibrarySelect
								label="来源"
								value={provenanceFilter}
								options={provenanceOptions}
								onValueChange={(value) =>
									setProvenanceFilter(value as AssetLibraryProvenanceFilter)
								}
							/>
							<AssetLibrarySelect
								label="资源记录"
								value={sourceFilter}
								options={projectSourceOptions}
								onValueChange={(value) => setSourceFilter(value as AssetLibrarySourceFilter)}
							/>
							<AssetLibrarySelect
								label="关联对象"
								value={resourceFilter}
								options={resourceOptions}
								onValueChange={(value) => setResourceFilter(value as AssetLibraryResourceFilter)}
							/>
							<AssetLibrarySelect
								label="评分"
								value={ratingFilter}
								options={ratingOptions}
								onValueChange={(value) => setRatingFilter(value as AssetLibraryRatingFilter)}
							/>
							<label className="grid gap-1 text-xs text-muted-foreground">
								<span>标签</span>
								<Input
									aria-label="筛选标签"
									value={tagFilter}
									onChange={(event) => setTagFilter(event.target.value)}
								/>
							</label>
						</PopoverContent>
					</Popover>
					<input
						type="range"
						min={minLibraryThumbnailSize}
						max={maxLibraryThumbnailSize}
						step={10}
						value={thumbnailSize}
						aria-label="缩略图大小"
						onChange={(event) => setThumbnailSize(Number(event.target.value))}
					/>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label={showDetails ? "隐藏素材详情" : "显示素材详情"}
						title={showDetails ? "隐藏素材详情" : "显示素材详情"}
						aria-pressed={showDetails}
						onClick={() => setShowDetails(!showDetails)}
					>
						<Info className="size-4" />
					</Button>
				</div>
			) : (
				<div
					className={cn(
						"grid shrink-0 gap-2 border-b border-border bg-card px-4 py-3",
						projectMode
							? "lg:grid-cols-[minmax(16rem,18rem)_minmax(10rem,14rem)_auto_auto_auto_auto]"
							: "lg:grid-cols-[minmax(16rem,18rem)_minmax(10rem,14rem)_auto_auto]",
					)}
				>
					<div className="relative min-w-0">
						<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
						<Input
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="搜索素材"
							className="h-8 rounded-md pl-8 text-xs text-foreground"
						/>
					</div>
					<AssetLibrarySelect
						label="项目"
						value={selectedProjectId || globalProjectValue}
						options={projectOptions}
						loading={isProjectsLoading}
						onValueChange={(value) =>
							setSelectedProjectId(value === globalProjectValue ? "" : value)
						}
					/>
					<AssetLibrarySelect
						label="类型"
						value={kindFilter}
						options={kindOptions}
						onValueChange={(value) => setKindFilter(value as AssetLibraryKindFilter)}
					/>
					<AssetLibrarySelect
						label="收藏"
						value={favoriteFilter}
						options={favoriteOptions}
						onValueChange={(value) => setFavoriteFilter(value as AssetLibraryFavoriteFilter)}
					/>
					{projectMode ? (
						<>
							<AssetLibrarySelect
								label="资源记录"
								value={sourceFilter}
								options={projectSourceOptions}
								onValueChange={(value) => setSourceFilter(value as AssetLibrarySourceFilter)}
							/>
							<AssetLibrarySelect
								label="标签"
								value={resourceFilter}
								options={resourceOptions}
								onValueChange={(value) => setResourceFilter(value as AssetLibraryResourceFilter)}
							/>
							<AssetLibrarySelect
								label="评分"
								value={ratingFilter}
								options={ratingOptions}
								onValueChange={(value) => setRatingFilter(value as AssetLibraryRatingFilter)}
							/>
						</>
					) : null}
					<Button
						type="button"
						size="sm"
						className="h-8 shrink-0 rounded-md px-2.5 text-xs"
						disabled={Boolean(uploading)}
						onClick={() => mediaUploadRef.current?.click()}
					>
						{uploading ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<UploadCloud className="size-3.5" />
						)}
						<span>上传</span>
					</Button>
					<Popover>
						<PopoverTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label="筛选素材"
								title="筛选素材"
							>
								<SlidersHorizontal className="size-4" />
							</Button>
						</PopoverTrigger>
						<PopoverContent
							className="grid max-h-[var(--radix-popover-content-available-height)] w-64 gap-2 overflow-y-auto"
							align="end"
							collisionPadding={16}
						>
							<label
								className="flex items-center gap-2 text-xs text-muted-foreground"
								title="隐藏 TXT、Markdown、JSON 等文本素材"
							>
								<input
									type="checkbox"
									className="accent-primary"
									checked={hideText}
									onChange={(event) => setHideText(event.target.checked)}
								/>
								隐藏文本
							</label>
						</PopoverContent>
					</Popover>
				</div>
			)}

			{error ? (
				<div className="shrink-0 border-b border-error-border bg-error-surface px-4 py-2 text-xs text-error-foreground">
					素材库加载失败：{errorMessage(error, "请稍后重试。")}
				</div>
			) : null}

			<div
				className={
					isPage
						? "asset-library-body"
						: "grid min-h-0 shrink-0 bg-ide-editor lg:flex-1 lg:shrink lg:grid-cols-[minmax(0,1fr)_22rem]"
				}
				data-details={showDetails}
			>
				<div
					ref={attachLibraryScroll}
					data-library-items
					className={
						isPage ? "asset-library-items" : "max-h-72 min-h-0 overflow-y-auto p-4 lg:max-h-none"
					}
					onScroll={(event) => scheduleLibraryScrollSave(event.currentTarget.scrollTop)}
				>
					{!isLoading && !error && childFolders.length ? (
						<div className="asset-library-child-folders">
							{childFolders.map((folder) => (
								<div key={folder.id} className="asset-library-child-folder">
									<button
										type="button"
										aria-label={`打开文件夹 ${folder.name}`}
										onClick={() => folderControls?.onNavigate(folder.id)}
									>
										<FolderOpen className="size-5 shrink-0" />
										<span>{folder.name}</span>
									</button>
									{folderControls?.onReparent ? (
										<Button
											variant="ghost"
											size="icon"
											aria-label={`移动子文件夹 ${folder.name}`}
											title="移动文件夹"
											onClick={() => {
												const fn = folderControls?.onReparent;
												if (fn) fn(folder);
											}}
										>
											<MoveRight className="size-3.5" />
										</Button>
									) : null}
									<Button
										variant="ghost"
										size="icon"
										aria-label={`重命名子文件夹 ${folder.name}`}
										title="重命名文件夹"
										onClick={() => folderControls?.onRename(folder)}
									>
										<PencilLine className="size-3.5" />
									</Button>
								</div>
							))}
						</div>
					) : null}
					{importQueuePanel}
					{selectedItems.length > 0 ? (
						<div
							aria-label="已选素材"
							className="mb-3 flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
						>
							<span className="shrink-0 text-xs text-muted-foreground">
								已选择 {selectedItems.length} 项
							</span>
							<div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
								{selectedItems.map((item) => (
									<span
										key={item.key}
										className="inline-flex max-w-56 shrink-0 items-center gap-1 rounded-full border border-border bg-background py-1 pl-2.5 pr-1 text-xs"
									>
										<span className="truncate">{item.title}</span>
										<button
											type="button"
											aria-label={`取消选择 ${item.title}`}
											className="flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
											onClick={() => {
												setSelectedKeys((previous) => {
													const next = new Set(previous);
													next.delete(item.key);
													return next;
												});
											}}
										>
											<X className="size-3" />
										</button>
									</span>
								))}
							</div>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => setSelectedKeys(new Set())}
							>
								清空
							</Button>
						</div>
					) : null}
					{isLoading ? (
						<div className="asset-library-loading" aria-busy="true">
							<div className="asset-library-loading-grid" aria-hidden="true">
								{Array.from({ length: 8 }, (_, index) => (
									<div key={index} className="asset-library-skeleton">
										<div className="asset-library-skeleton-thumb" />
										<div className="asset-library-skeleton-line w-3/4" />
										<div className="asset-library-skeleton-line w-1/2" />
									</div>
								))}
							</div>
							<p className="sr-only">正在加载素材</p>
						</div>
					) : error ? null : filteredItems.length === 0 && childFolders.length === 0 ? (
						isPage ? (
							<div className="asset-library-page-empty">
								<div className="asset-library-empty-panel">
									<span className="asset-library-empty-icon">
										<Images className="size-6" />
									</span>
									<h2>
										{hasActiveAssetFilter
											? "暂无匹配素材"
											: onlyHiddenText
												? "文本素材已隐藏"
												: "这里还没有素材"}
									</h2>
									{hasActiveAssetFilter ? (
										<Button type="button" variant="outline" onClick={clearAssetFilters}>
											清除筛选
										</Button>
									) : onlyHiddenText ? (
										<Button type="button" variant="outline" onClick={() => setHideText(false)}>
											显示文本
										</Button>
									) : (
										<>
											<p>导入文件，或把文件放入素材目录后刷新。</p>
											<div className="asset-library-empty-actions">
												{folderControls ? (
													<Button
														type="button"
														variant="outline"
														disabled={folderUnavailable}
														onClick={() => folderControls.onCreate()}
													>
														<FolderPlus className="size-4" />
														新建文件夹
													</Button>
												) : null}
												{importButton}
											</div>
										</>
									)}
								</div>
							</div>
						) : (
							<AssetLibraryEmpty projectMode={projectMode} />
						)
					) : (
						<section
							ref={gridRef}
							className="grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-4"
							style={
								isPage
									? {
											gridTemplateColumns: `repeat(auto-fill,minmax(min(${thumbnailSize}px,100%),1fr))`,
										}
									: undefined
							}
						>
							{filteredItems.map((item) => (
								<AssetLibraryCard
									key={item.key}
									active={item.key === activeItem?.key}
									busy={busyKey === item.key}
									item={item}
									selected={selectedKeys.has(item.key)}
									onContextMenu={(event) => openContextMenu(item, event)}
									onSelect={(modifiers) => selectItem(item, modifiers)}
									onDelete={() =>
										trashMode && item.sourceType === "media"
											? void purgeItem(item)
											: void deleteItem(item)
									}
									onDownload={() => void downloadItem(item)}
									onDragEnd={() => assetDrag?.endDrag()}
									onDragStart={
										assetDrag && folderControls && !folderUnavailable && item.mediaAsset
											? (event) => {
													const dragItems = (
														selectedKeys.has(item.key) ? selectedItems : [item]
													).filter((entry) => entry.mediaAsset);
													const keys = dragItems.map((entry) => entry.key);
													event.dataTransfer.setData(ASSET_LIBRARY_DRAG_MIME, JSON.stringify(keys));
													event.dataTransfer.effectAllowed = "move";
													assetDrag.beginDrag(keys);
													if (!selectedKeys.has(item.key)) setSelectedKeys(new Set([item.key]));
												}
											: undefined
									}
									onRestore={
										trashMode && item.sourceType === "media"
											? () => void restoreItem(item)
											: undefined
									}
									onPreview={() => {
										setActiveKey(item.key);
										selectOnly(item.key);
										if (isPage) setShowDetails(true);
									}}
								/>
							))}
						</section>
					)}
				</div>
				{showDetails ? (
					bulkSelectionActive ? (
						<aside
							aria-label="批量操作"
							className="flex min-h-0 flex-col gap-3 overflow-y-auto border-t border-border bg-card p-4 lg:border-l lg:border-t-0"
						>
							<AssetLibraryBulkPanel
								key={`bulk:${bulkAssets.map((asset) => asset.id).join(",")}`}
								assets={bulkAssets}
								busy={bulkBusy}
								progress={bulkProgress ?? undefined}
								trashMode={trashMode}
								onApplyNote={(note) => void bulkApplyNote(note)}
								onApplyRating={(rating) => void bulkApplyRating(rating)}
								onApplyTags={(added, removed) => void bulkApplyTags(added, removed)}
								onCompare={comparableAssets ? () => setCompareAssets(comparableAssets) : undefined}
								onUse={bulkAssets.length ? () => setUseForCreationAssets(bulkAssets) : undefined}
								onToggleFavorite={() => void bulkToggleFavorite()}
								onTrash={() => void bulkTrash()}
								onRestore={() => void bulkRestore()}
								folderActions={
									folderControls &&
									bulkAssets.every((asset) => (asset.projectId || "") === selectedProjectId) &&
									!folderUnavailable ? (
										<AssetLibraryMove
											key={`bulk-move:${bulkAssets[0].folderId || ""}`}
											asset={bulkAssets[0]}
											folders={folderControls.folders}
											busy={bulkBusy}
											onMove={bulkMove}
										/>
									) : undefined
								}
							/>
						</aside>
					) : (
						<AssetLibraryPreview
							onNext={
								nextItem
									? () => {
											setActiveKey(nextItem.key);
											selectOnly(nextItem.key);
										}
									: undefined
							}
							onPrevious={
								previousItem
									? () => {
											setActiveKey(previousItem.key);
											selectOnly(previousItem.key);
										}
									: undefined
							}
							onUseForCreation={
								activeItem?.mediaAsset
									? () => {
											const asset = activeItem?.mediaAsset;
											if (asset) setUseForCreationAssets([asset]);
										}
									: undefined
							}
							onToggleFavorite={() =>
								activeItem ? toggleFavorite(activeItem) : Promise.reject(new Error("请选择素材"))
							}
							onSaveMetadata={(payload) =>
								activeItem
									? saveMetadata(activeItem, payload)
									: Promise.reject(new Error("请选择素材"))
							}
							busy={Boolean(activeItem && busyKey === activeItem.key)}
							folderActions={
								folderControls &&
								activeItem?.mediaAsset &&
								(activeItem.mediaAsset.projectId || "") === selectedProjectId &&
								!folderUnavailable ? (
									<AssetLibraryMove
										key={`move:${activeItem.key}:${activeItem.mediaAsset.folderId || ""}`}
										asset={activeItem.mediaAsset}
										folders={folderControls.folders}
										busy={Boolean(busyKey)}
										onMove={(id) => moveItem(activeItem, id)}
									/>
								) : undefined
							}
							item={activeItem}
							onDelete={() => {
								if (activeItem) void deleteItem(activeItem);
							}}
							onDownload={() => {
								if (activeItem) void downloadItem(activeItem);
							}}
							onRename={(filename) =>
								activeItem ? renameItem(activeItem, filename) : Promise.resolve(false)
							}
						/>
					)
				) : null}
			</div>
			{isPage ? (
				<footer className="asset-library-status">
					{isLoading
						? "正在加载素材"
						: error
							? "素材加载失败"
							: `已加载 ${childFolders.length} 个文件夹，${filteredItems.length} 个文件${hiddenTextCount > 0 ? `（已隐藏 ${hiddenTextCount} 个文本）` : ""}${query ? `（共 ${folderItems.length} 个素材）` : ""}`}
				</footer>
			) : null}
			{useForCreationAssets ? (
				<AssetLibraryUseDialog
					assets={useForCreationAssets}
					onClose={() => setUseForCreationAssets(null)}
					onChanged={() => {
						void mutateMediaAssets();
						void mutateSelectedAssets();
					}}
				/>
			) : null}
			{compareAssets ? (
				<AssetLibraryCompareDialog assets={compareAssets} onClose={() => setCompareAssets(null)} />
			) : null}
			{moveItems && folderControls && moveItems[0]?.mediaAsset ? (
				<DialogPrimitive.Root
					open
					onOpenChange={(nextOpen) => {
						if (!nextOpen) setMoveItems(null);
					}}
				>
					<DialogPrimitive.Portal>
						<DialogPrimitive.Overlay className="fixed inset-0 z-[55] bg-foreground/30 p-4 backdrop-blur-sm" />
						<DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-[60] grid w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-2xl outline-none">
							<DialogPrimitive.Title className="text-sm font-semibold">
								移动 {moveItems.length} 项素材
							</DialogPrimitive.Title>
							<DialogPrimitive.Description className="text-xs text-muted-foreground">
								选择目标文件夹；移动后可再次调整。
							</DialogPrimitive.Description>
							<AssetLibraryMove
								key={`context-move:${moveItems[0].key}:${moveItems[0].mediaAsset.folderId || ""}`}
								asset={moveItems[0].mediaAsset}
								folders={folderControls.folders}
								busy={bulkBusy}
								onMove={async (destination) => {
									await bulkMove(destination, moveItems);
									setMoveItems(null);
								}}
							/>
						</DialogPrimitive.Content>
					</DialogPrimitive.Portal>
				</DialogPrimitive.Root>
			) : null}
			{contextMenu && contextItem && contextAssets.length > 0 ? (
				<AssetLibraryContextMenu
					busy={bulkBusy}
					favorite={contextFavorite}
					selectedCount={contextAssets.length}
					trashMode={trashMode}
					x={contextMenu.x}
					y={contextMenu.y}
					onClearSelection={() => setSelectedKeys(new Set())}
					onClose={() => setContextMenu(null)}
					onCompare={comparableAssets ? () => setCompareAssets(comparableAssets) : undefined}
					onMove={
						folderControls &&
						!folderUnavailable &&
						contextMoveItems.length > 1 &&
						contextAssets.every((asset) => (asset.projectId || "") === selectedProjectId)
							? () => setMoveItems(contextMoveItems)
							: undefined
					}
					onRestore={() => {
						if (contextAssets.length > 1) void bulkRestore();
						else if (contextItem) void restoreItem(contextItem);
					}}
					onToggleFavorite={() => {
						if (contextAssets.length > 1) void bulkToggleFavorite();
						else if (contextItem) void toggleFavorite(contextItem);
					}}
					onTrash={() => {
						if (trashMode) {
							if (contextAssets.length > 1) void bulkPurge();
							else if (contextItem) void purgeItem(contextItem);
						} else if (contextAssets.length > 1) void bulkTrash();
						else if (contextItem) void deleteItem(contextItem);
					}}
					onUse={() => setUseForCreationAssets(contextAssets)}
				/>
			) : null}
		</>
	);
	if (presentation === "page")
		return (
			<section className="asset-library-workspace" onKeyDown={handleDialogKeyDown}>
				{fileInput}
				{content}
			</section>
		);
	return (
		<>
			{" "}
			{fileInput}
			<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
				<DialogPrimitive.Portal>
					<DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/30 p-4 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-200" />
					<DialogPrimitive.Content
						aria-describedby="asset-library-description"
						className={cn(
							"fixed left-1/2 top-1/2 z-50 flex h-[min(46rem,calc(100vh-2rem))] w-[calc(100vw-2rem)] max-w-7xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none lg:overflow-hidden",
							dialogContentMotion,
						)}
						onKeyDown={handleDialogKeyDown}
						onEscapeKeyDown={(event) => {
							if (
								event.target instanceof HTMLElement &&
								event.target.closest("[data-asset-metadata-editor]")
							)
								event.preventDefault();
						}}
					>
						{content}
					</DialogPrimitive.Content>
				</DialogPrimitive.Portal>
			</DialogPrimitive.Root>
		</>
	);
};

const AssetLibraryCard: React.FC<{
	active: boolean;
	busy: boolean;
	item: AssetLibraryItem;
	onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
	onDelete: () => void;
	onDownload: () => void;
	onDragEnd?: () => void;
	onDragStart?: (event: React.DragEvent<HTMLElement>) => void;
	onPreview: () => void;
	onRestore?: () => void;
	onSelect: (modifiers: LibrarySelectionModifiers) => void;
	selected: boolean;
}> = ({
	active,
	busy,
	item,
	onContextMenu,
	onDelete,
	onDownload,
	onDragEnd,
	onDragStart,
	onPreview,
	onRestore,
	onSelect,
	selected,
}) => {
	const thumbnailSource = assetLibraryItemThumbnailSource(item);
	const kindTag = assetLibraryKindTag(item);
	const resourceTags = assetLibraryResourceTags(item);
	const Icon = iconForKind(item.kind);

	return (
		<article
			data-asset-key={item.key}
			draggable={Boolean(onDragStart)}
			className={cn(
				"group relative min-w-0 overflow-hidden rounded-lg border bg-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-md",
				active ? "border-primary" : "border-border hover:border-input",
			)}
			onContextMenu={onContextMenu}
			onDragEnd={onDragEnd}
			onDragStart={onDragStart}
		>
			{selected ? (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 z-10 rounded ring-2 ring-inset ring-primary"
				/>
			) : null}
			<button
				type="button"
				className="block w-full min-w-0 text-left"
				aria-pressed={selected}
				onClick={(event) => {
					if (event.metaKey || event.ctrlKey || event.shiftKey) {
						event.preventDefault();
						onSelect({
							ctrl: event.ctrlKey,
							meta: event.metaKey,
							shift: event.shiftKey,
						});
						return;
					}
					onPreview();
				}}
				aria-label={`预览 ${item.title}`}
			>
				<div className="relative aspect-[4/3] overflow-hidden bg-ide-toolbar">
					{thumbnailSource ? (
						<img
							src={thumbnailSource}
							alt=""
							className="size-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
						/>
					) : (
						<div className="grid size-full place-items-center">
							<Icon className="size-8 text-muted-foreground" />
						</div>
					)}
					<AssetCornerTags tags={resourceTags} />
				</div>
				<div className="grid gap-1 px-3 py-2">
					<MiddleTruncatedText
						className="text-xs font-semibold text-foreground"
						text={item.title}
					/>
					<div className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
						<AssetTagBadge tag={kindTag} className="px-1 py-0 text-2xs shadow-none" />
						<span aria-hidden="true">·</span>
						<span className="truncate">{formatBytes(item.sizeBytes)}</span>
					</div>
				</div>
			</button>
			<div className="flex items-center justify-between gap-1 border-t border-border bg-background/20 px-2 py-1.5">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-7 px-2"
					disabled={busy}
					onClick={onDownload}
					aria-label={`下载 ${item.title}`}
				>
					<Download className="size-3.5" />
				</Button>
				<div className="flex items-center gap-1">
					{onRestore ? (
						<Button
							type="button"
							size="sm"
							variant="ghost"
							className="h-7 px-2"
							disabled={busy}
							onClick={onRestore}
							aria-label={`恢复 ${item.title}`}
						>
							<RotateCcw className="size-3.5" />
						</Button>
					) : null}
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="h-7 px-2 text-muted-foreground hover:text-error-foreground"
						disabled={busy}
						onClick={onDelete}
						aria-label={
							onRestore
								? `彻底删除 ${item.title}`
								: item.sourceType === "selected"
									? `取消选入 ${item.title}`
									: `删除 ${item.title}`
						}
					>
						{busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
					</Button>
				</div>
			</div>
		</article>
	);
};

const AssetLibraryPreview: React.FC<{
	busy: boolean;
	item: AssetLibraryItem | null;
	onDelete: () => void;
	onDownload: () => void;
	onNext?: () => void;
	onPrevious?: () => void;
	onRename: (filename: string) => Promise<boolean>;
	onSaveMetadata: (payload: MediaAssetMetadataUpdate) => Promise<void>;
	onToggleFavorite: () => Promise<void>;
	onUseForCreation?: () => void;
	folderActions?: React.ReactNode;
}> = ({
	busy,
	item,
	onDelete,
	onDownload,
	onNext,
	onPrevious,
	onRename,
	onSaveMetadata,
	onToggleFavorite,
	onUseForCreation,
	folderActions,
}) => {
	const toast = useToast();
	const [draftName, setDraftName] = useState<string | null>(null);
	const [zoomed, setZoomed] = useState(false);
	const [fullOpen, setFullOpen] = useState(false);
	const analysisAsset = item?.mediaAsset ?? null;
	const analysisKey = analysisAsset
		? ["asset-analysis", analysisAsset.id, analysisAsset.updatedAt]
		: null;
	const {
		data: analysis,
		error: analysisError,
		isLoading: analysisLoading,
		mutate: retryAnalysis,
	} = useSWR(analysisKey, () =>
		getAssetCatalogAnalysis(analysisAsset?.id ?? "", analysisAsset?.projectId),
	);
	const source = item ? assetLibraryItemSource(item) : "";
	const posterSource = item ? assetLibraryItemPosterSource(item) : "";
	const tags = item ? assetLibraryResourceTags(item) : [];
	const textKey = item?.kind === "text" && source ? source : null;
	const {
		data: text,
		error,
		isLoading,
	} = useSWR(textKey, fetchTextAsset, { revalidateOnFocus: false });
	const itemKey = item?.key ?? "";

	useEffect(() => {
		setDraftName(null);
		// The official previewer drops its zoom level whenever the asset changes.
		setZoomed(false);
	}, [itemKey]);
	useEffect(() => {
		if (!item) setFullOpen(false);
	}, [item]);

	if (!item) {
		return (
			<aside className="hidden min-h-0 border-l border-border bg-card p-4 lg:grid lg:place-items-center">
				<div className="grid justify-items-center gap-2 text-center">
					<Images className="size-6 text-muted-foreground" />
					<p className="text-sm text-foreground">选择素材查看预览</p>
				</div>
			</aside>
		);
	}

	const canRename = item.sourceType === "media" && Boolean(item.mediaAsset);
	const localPath = item.downloadPath?.trim() ?? "";
	const displayPath = item.mediaAsset?.relativePath?.trim() || localPath;
	const canReveal = Boolean(localPath) && isElectronRuntime();

	const submitRename = async () => {
		if (draftName === null) return;
		const saved = await onRename(draftName);
		if (saved) setDraftName(null);
	};

	const copyPath = async () => {
		const value = localPath || displayPath;
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			toast.success("路径已复制", { description: value });
		} catch {
			toast.error("复制失败", { description: "无法访问剪贴板，请手动复制。" });
		}
	};

	const revealInFolder = async () => {
		if (!localPath) return;
		try {
			await revealNativePath(localPath);
		} catch (err) {
			toast.error("无法在文件夹中显示", {
				description: errorMessage(err, "打开所在文件夹失败。"),
			});
		}
	};

	return (
		<aside
			aria-label="素材详情"
			className="flex min-h-0 flex-col gap-3 overflow-y-auto border-t border-border bg-card p-4 lg:border-l lg:border-t-0"
		>
			<div className="flex shrink-0 items-center gap-1">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-7 w-7 p-0"
					disabled={!onPrevious || busy}
					aria-label="上一个素材"
					title="上一个素材"
					onClick={onPrevious}
				>
					<ChevronLeft className="size-4" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-7 w-7 p-0"
					disabled={!onNext || busy}
					aria-label="下一个素材"
					title="下一个素材"
					onClick={onNext}
				>
					<ChevronRight className="size-4" />
				</Button>
				{item.kind === "image" && source ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="ml-auto h-7 rounded-sm px-2 text-xs"
						aria-label={zoomed ? "适应窗口" : "原始尺寸"}
						title={zoomed ? "适应窗口" : "原始尺寸"}
						onClick={() => setZoomed(!zoomed)}
					>
						{zoomed ? "适应窗口" : "原始尺寸"}
					</Button>
				) : null}
				<Button
					type="button"
					size="sm"
					variant="outline"
					className={cn("h-7 rounded-sm px-2 text-xs", item.kind !== "image" && "ml-auto")}
					aria-label="全屏预览"
					title="全屏预览"
					onClick={() => setFullOpen(true)}
				>
					<Maximize2 className="size-3.5" />
					<span>全屏预览</span>
				</Button>
			</div>
			<div className="min-w-0 shrink-0">
				{draftName === null ? (
					<MiddleTruncatedText
						className="text-sm font-semibold text-foreground"
						text={item.title}
					/>
				) : (
					<div className="flex items-center gap-1">
						<Input
							autoFocus
							value={draftName}
							disabled={busy}
							aria-label="重命名素材"
							className="h-7 min-w-0 flex-1 rounded-sm text-xs"
							onChange={(event) => setDraftName(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									void submitRename();
								}
								if (event.key === "Escape") {
									event.preventDefault();
									event.stopPropagation();
									setDraftName(null);
								}
							}}
						/>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							className="h-7 w-7 shrink-0 p-0"
							disabled={busy}
							aria-label="保存名称"
							onClick={() => void submitRename()}
						>
							{busy ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<Check className="size-3.5" />
							)}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							className="h-7 w-7 shrink-0 p-0"
							disabled={busy}
							aria-label="取消重命名"
							onClick={() => setDraftName(null)}
						>
							<X className="size-3.5" />
						</Button>
					</div>
				)}
				<p className="mt-1 truncate text-xs text-muted-foreground">
					{kindLabel(item.kind)} · {sourceTypeLabel(item.sourceType)} ·{" "}
					{formatBytes(item.sizeBytes)}
				</p>
			</div>
			<div
				className={cn(
					"flex min-h-64 min-w-0 flex-1 flex-col rounded-sm border border-border bg-ide-editor lg:min-h-32",
					zoomed ? "overflow-auto" : "overflow-hidden",
				)}
			>
				<AssetPreviewMedia
					error={error}
					isTextLoading={isLoading}
					item={item}
					posterSource={posterSource}
					source={source}
					text={text}
					zoomed={zoomed}
				/>
			</div>
			<div className="flex shrink-0 flex-wrap items-center gap-1.5">
				{item.mediaAsset && onUseForCreation ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-7 rounded-sm px-2 text-xs"
						disabled={busy}
						onClick={onUseForCreation}
					>
						<Sparkles className="size-3.5" />
						<span>用于创作</span>
					</Button>
				) : null}
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="h-7 rounded-sm px-2 text-xs"
					disabled={busy}
					onClick={onDownload}
				>
					<Download className="size-3.5" />
					<span>下载</span>
				</Button>
				{canRename ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-7 rounded-sm px-2 text-xs"
						disabled={busy || draftName !== null}
						onClick={() => setDraftName(item.title)}
					>
						<PencilLine className="size-3.5" />
						<span>重命名</span>
					</Button>
				) : null}
				{item.mediaAsset ? (
					<Button
						type="button"
						size="sm"
						variant="outline"
						className={cn(
							"h-7 rounded-sm px-2 text-xs",
							item.mediaAsset.favorite && "text-warning-foreground",
						)}
						disabled={busy}
						aria-label={item.mediaAsset.favorite ? "取消收藏素材" : "收藏素材"}
						onClick={() => void onToggleFavorite()}
					>
						<Star className={cn("size-3.5", item.mediaAsset.favorite && "fill-current")} />
						<span>{item.mediaAsset.favorite ? "已收藏" : "收藏"}</span>
					</Button>
				) : null}
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="ml-auto h-7 rounded-sm px-2 text-xs text-muted-foreground hover:text-error-foreground"
					disabled={busy}
					onClick={onDelete}
				>
					<Trash2 className="size-3.5" />
					<span>{item.sourceType === "selected" ? "取消选入" : "删除"}</span>
				</Button>
			</div>
			<div className="grid shrink-0 gap-1 text-xs text-muted-foreground">
				<p>更新：{formatDateTime(item.updatedAt)}</p>
				<p>创建：{formatDateTime(item.createdAt)}</p>
				{item.mimeType ? <p className="break-all">MIME：{item.mimeType}</p> : null}
				{(item.kind === "image" || item.kind === "video") &&
				Number.isFinite(item.mediaAsset?.width) &&
				Number.isFinite(item.mediaAsset?.height) &&
				(item.mediaAsset?.width ?? 0) > 0 &&
				(item.mediaAsset?.height ?? 0) > 0 ? (
					<p>
						尺寸：{item.mediaAsset?.width} x {item.mediaAsset?.height} px
					</p>
				) : null}
				{item.mediaAsset?.source ? (
					<p>来源：{mediaAssetSourceLabel(item.mediaAsset.source)}</p>
				) : null}
				{displayPath ? (
					<div className="flex min-w-0 items-center gap-1">
						<span className="shrink-0">路径：</span>
						<MiddleTruncatedText className="min-w-0 flex-1" text={displayPath} />
						<Button
							type="button"
							size="sm"
							variant="ghost"
							className="h-6 w-6 shrink-0 p-0"
							aria-label="复制路径"
							title="复制路径"
							onClick={() => void copyPath()}
						>
							<Copy className="size-3" />
						</Button>
						{canReveal ? (
							<Button
								type="button"
								size="sm"
								variant="ghost"
								className="h-6 w-6 shrink-0 p-0"
								aria-label="在文件夹中显示"
								title="在文件夹中显示"
								onClick={() => void revealInFolder()}
							>
								<FolderOpen className="size-3" />
							</Button>
						) : null}
					</div>
				) : null}
			</div>
			<AssetTagList tags={tags} className="shrink-0 gap-1.5" />
			{item.mediaAsset ? (
				<AssetLibraryReferences
					key={`references:${item.mediaAsset.id}`}
					assetId={item.mediaAsset.id}
					projectId={item.mediaAsset.projectId}
				/>
			) : null}
			{folderActions}
			{item.mediaAsset ? (
				<AssetLibraryMetadataEditor
					key={`metadata:${item.key}`}
					tags={item.mediaAsset.tags ?? []}
					note={item.mediaAsset.note ?? ""}
					rating={item.mediaAsset.rating ?? 0}
					favorite={item.mediaAsset.favorite ?? false}
					colors={item.mediaAsset.colors}
					analysis={analysis}
					analysisError={
						analysisError ? errorMessage(analysisError, "分析素材失败，请重试。") : undefined
					}
					analysisLoading={analysisLoading}
					onRetryAnalysis={() => void retryAnalysis()}
					sourceUrl={item.mediaAsset.sourceUrl}
					modifiedAt={item.mediaAsset.updatedAt}
					folderPath={item.mediaAsset.relativePath}
					disabled={busy}
					onSave={onSaveMetadata}
				/>
			) : null}
			{fullOpen ? (
				<DialogPrimitive.Root
					open
					onOpenChange={(nextOpen) => {
						if (!nextOpen) setFullOpen(false);
					}}
				>
					<DialogPrimitive.Portal>
						<DialogPrimitive.Overlay className="fixed inset-0 z-[65] bg-foreground/30 backdrop-blur-sm" />
						<DialogPrimitive.Content
							aria-describedby={undefined}
							className="fixed inset-0 z-[66] flex flex-col gap-3 bg-ide-editor p-4 text-foreground outline-none"
							onEscapeKeyDown={(event) => {
								event.preventDefault();
								event.stopPropagation();
								setFullOpen(false);
							}}
							onKeyDown={(event) => {
								if (event.key === " ") {
									event.preventDefault();
									setFullOpen(false);
									return;
								}
								if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
									event.preventDefault();
									if (event.key === "ArrowLeft") onPrevious?.();
									else onNext?.();
								}
							}}
						>
							<div className="flex shrink-0 items-center gap-2">
								<DialogPrimitive.Title className="min-w-0 flex-1 truncate text-sm font-semibold">
									{item.title}
								</DialogPrimitive.Title>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									className="h-7 w-7 p-0"
									disabled={!onPrevious || busy}
									aria-label="上一个素材"
									title="上一个素材"
									onClick={onPrevious}
								>
									<ChevronLeft className="size-4" />
								</Button>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									className="h-7 w-7 p-0"
									disabled={!onNext || busy}
									aria-label="下一个素材"
									title="下一个素材"
									onClick={onNext}
								>
									<ChevronRight className="size-4" />
								</Button>
								{item.kind === "image" && source ? (
									<Button
										type="button"
										size="sm"
										variant="outline"
										className="h-7 rounded-sm px-2 text-xs"
										aria-label={zoomed ? "适应窗口" : "原始尺寸"}
										title={zoomed ? "适应窗口" : "原始尺寸"}
										onClick={() => setZoomed(!zoomed)}
									>
										{zoomed ? "适应窗口" : "原始尺寸"}
									</Button>
								) : null}
								{canReveal ? (
									<Button
										type="button"
										size="sm"
										variant="ghost"
										className="h-7 w-7 p-0"
										aria-label="在文件夹中显示"
										title="在文件夹中显示"
										onClick={() => void revealInFolder()}
									>
										<FolderOpen className="size-4" />
									</Button>
								) : null}
								<Button
									type="button"
									size="sm"
									variant="ghost"
									className="h-7 w-7 p-0"
									aria-label="关闭全屏预览"
									title="关闭全屏预览"
									onClick={() => setFullOpen(false)}
								>
									<X className="size-4" />
								</Button>
							</div>
							<div
								className={cn(
									"flex min-h-0 flex-1 flex-col rounded-sm border border-border bg-ide-editor p-2",
									zoomed ? "overflow-auto" : "overflow-hidden",
								)}
							>
								<AssetPreviewMedia
									error={error}
									isTextLoading={isLoading}
									item={item}
									posterSource={posterSource}
									source={source}
									text={text}
									zoomed={zoomed}
								/>
							</div>
						</DialogPrimitive.Content>
					</DialogPrimitive.Portal>
				</DialogPrimitive.Root>
			) : null}
		</aside>
	);
};

const AssetLibraryReferences: React.FC<{ assetId: string; projectId?: string }> = ({
	assetId,
	projectId,
}) => {
	const referencesKey = mediaAssetReferencesPath(assetId, projectId);
	const { data, error, isLoading } = useSWR(referencesKey, () =>
		getMediaAssetReferences(assetId, projectId),
	);
	const references = data?.references ?? [];

	return (
		<div className="shrink-0 grid gap-1 border-t border-border pt-3">
			<p className="text-xs font-medium text-foreground">
				用途{references.length > 0 ? `（${references.length}）` : ""}
			</p>
			{isLoading ? (
				<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
					<Loader2 className="size-3 animate-spin" />
					<span>正在读取用途</span>
				</p>
			) : error ? (
				<p className="text-xs text-error-foreground">{errorMessage(error, "读取用途失败。")}</p>
			) : references.length === 0 ? (
				<p className="text-xs text-muted-foreground">尚未用于项目</p>
			) : (
				<ul className="grid gap-1">
					{references.map((reference, index) => {
						const title = mediaReferenceTitle(reference);
						const path = mediaReferencePath(reference);
						return (
							<li
								key={reference.id || `${reference.projectId}:${index}`}
								className="min-w-0 break-words text-xs text-muted-foreground"
								title={reference.projectId}
							>
								{path ? (
									<Link className="text-primary underline underline-offset-2" to={path}>
										{title}
									</Link>
								) : (
									<span className="text-foreground">{title}</span>
								)}
								{` · ${mediaReferenceKindLabel(reference.kind)}`}
								{reference.projectName && reference.projectName !== title
									? ` · ${reference.projectName}`
									: ""}
								{reference.removed ? " · 已移除的用途" : ""}
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
};

const AssetPreviewMedia: React.FC<{
	error: unknown;
	isTextLoading: boolean;
	item: AssetLibraryItem;
	posterSource: string;
	source: string;
	text?: string;
	zoomed?: boolean;
}> = ({ error, isTextLoading, item, posterSource, source, text, zoomed = false }) => {
	const [imageFailed, setImageFailed] = useState(false);
	const [mediaError, setMediaError] = useState<string | null>(null);

	useEffect(() => {
		setImageFailed(false);
		setMediaError(null);
	}, [item.key, source]);

	if (item.kind === "image" && source) {
		if (imageFailed) {
			return (
				<AssetPreviewFailure
					icon={<ImageIcon className="size-8 text-muted-foreground" />}
					title="无法预览此素材"
					description="文件可能已被移动或删除。"
				/>
			);
		}

		return (
			<img
				src={source}
				alt={item.title}
				onError={() => setImageFailed(true)}
				className={cn(
					"m-auto",
					zoomed ? "max-h-none max-w-none" : "max-h-full max-w-full object-contain",
				)}
			/>
		);
	}
	if (item.kind === "video" && source) {
		if (mediaError) {
			return (
				<AssetPreviewFailure
					icon={<Film className="size-8 text-muted-foreground" />}
					title="无法播放此视频"
					description={mediaError}
					onRetry={() => setMediaError(null)}
				/>
			);
		}
		return (
			<VideoPlayer
				src={source}
				poster={posterSource || undefined}
				mimeType={item.mimeType || "video/mp4"}
				title={item.title}
				showTitleInControls={false}
				className="min-h-0 w-full flex-1"
				onPlaybackError={setMediaError}
			/>
		);
	}
	if (item.kind === "audio" && source) {
		if (mediaError) {
			return (
				<AssetPreviewFailure
					icon={<AudioLines className="size-8 text-muted-foreground" />}
					title="无法播放此音频"
					description={mediaError}
					onRetry={() => setMediaError(null)}
				/>
			);
		}
		return (
			<div className="my-auto grid w-full content-center gap-3 p-4">
				<div className="flex items-center gap-2 text-sm font-medium text-foreground">
					<span className="flex size-8 shrink-0 items-center justify-center rounded-sm border border-border bg-ide-toolbar text-muted-foreground">
						<AudioLines className="size-4" />
					</span>
					<span className="min-w-0 truncate">{item.title}</span>
				</div>
				<AudioPlayer
					src={source}
					mimeType={item.mimeType || "audio/mpeg"}
					title={item.title}
					onPlaybackError={setMediaError}
				/>
			</div>
		);
	}
	if (item.kind === "text") {
		if (isTextLoading) {
			return (
				<div className="grid flex-1 place-items-center text-sm text-muted-foreground">
					<Loader2 className="mb-2 size-4 animate-spin" />
					<span>正在读取文本</span>
				</div>
			);
		}
		if (error) {
			return (
				<div className="p-4 text-sm text-error-foreground">
					{errorMessage(error, "文本读取失败。")}
				</div>
			);
		}
		return (
			<pre className="min-h-0 flex-1 overflow-auto p-4 text-xs leading-5 text-foreground">
				{truncateTextPreview(text ?? "")}
			</pre>
		);
	}

	const Icon = iconForKind(item.kind);
	return (
		<div className="grid flex-1 place-items-center p-6 text-center">
			<div className="grid justify-items-center gap-2">
				<Icon className="size-8 text-muted-foreground" />
				<p className="text-sm font-medium text-foreground">无法内联预览此文件</p>
				<p className="text-xs text-muted-foreground">可下载后用本地应用打开。</p>
			</div>
		</div>
	);
};

const AssetPreviewFailure: React.FC<{
	description: string;
	icon: React.ReactNode;
	onRetry?: () => void;
	title: string;
}> = ({ description, icon, onRetry, title }) => (
	<div role="alert" className="grid flex-1 place-items-center p-6 text-center">
		<div className="grid justify-items-center gap-2">
			{icon}
			<p className="text-sm font-medium text-foreground">{title}</p>
			<p className="max-w-sm text-xs text-muted-foreground">{description}</p>
			{onRetry ? (
				<Button type="button" size="sm" variant="outline" onClick={onRetry}>
					重试
				</Button>
			) : null}
		</div>
	</div>
);

const AssetLibrarySelect: React.FC<{
	label: string;
	loading?: boolean;
	onValueChange: (value: string) => void;
	options: Array<{ label: string; value: string; disabled?: boolean }>;
	value: string;
}> = ({ label, loading, onValueChange, options, value }) => (
	<Select value={value} onValueChange={onValueChange}>
		<SelectTrigger className="h-8 min-w-32 rounded-md text-xs text-foreground" aria-label={label}>
			<span className="flex min-w-0 items-center gap-1">
				<span className="shrink-0 text-muted-foreground">{label}:</span>
				<span className="min-w-0 truncate">
					<SelectValue placeholder={loading ? "加载中..." : undefined} />
				</span>
			</span>
		</SelectTrigger>
		<SelectContent align="start">
			{options.map((option) => (
				<SelectItem key={option.value} value={option.value} disabled={option.disabled}>
					{option.label}
				</SelectItem>
			))}
		</SelectContent>
	</Select>
);

const AssetLibraryEmpty: React.FC<{ projectMode: boolean }> = ({ projectMode }) => (
	<div className="grid min-h-56 place-items-center border border-dashed border-border bg-card p-6 text-center">
		<div className="grid justify-items-center gap-2">
			<Images className="size-6 text-muted-foreground" />
			<p className="text-sm font-medium text-foreground">暂无匹配素材</p>
			<p className="max-w-sm text-xs leading-5 text-muted-foreground">
				{projectMode
					? "可上传素材，或从生成结果中选入资源。"
					: "可上传图片、视频、音频或文本素材，供生成历史复用。"}
			</p>
		</div>
	</div>
);

type AssetLibraryTag = {
	className: string;
	key: string;
	label: string;
};

type ImportQueueStatus = "queued" | "uploading" | "succeeded" | "failed";

interface ImportQueueEntry {
	error?: string;
	file: File;
	filename: string;
	id: string;
	progress: number;
	status: ImportQueueStatus;
}

const importStatusLabels: Record<ImportQueueStatus, string> = {
	failed: "导入失败",
	queued: "等待导入",
	succeeded: "已导入",
	uploading: "正在导入",
};

const AssetCornerTags: React.FC<{ tags: AssetLibraryTag[] }> = ({ tags }) => {
	if (tags.length === 0) return null;
	return (
		<div className="absolute left-2 right-2 top-2 flex flex-wrap gap-1">
			{tags.map((tag) => (
				<AssetTagBadge key={tag.key} tag={tag} />
			))}
		</div>
	);
};

const AssetTagList: React.FC<{
	className?: string;
	tagClassName?: string;
	tags: AssetLibraryTag[];
}> = ({ className, tagClassName, tags }) => {
	if (tags.length === 0) return null;
	return (
		<div className={cn("flex flex-wrap", className)}>
			{tags.map((tag) => (
				<AssetTagBadge key={tag.key} tag={tag} className={tagClassName} />
			))}
		</div>
	);
};

const AssetTagBadge: React.FC<{ className?: string; tag: AssetLibraryTag }> = ({
	className,
	tag,
}) => (
	<span
		className={cn(
			"inline-flex max-w-[9rem] items-center rounded-sm border px-1.5 py-0.5 text-2xs font-medium shadow-sm",
			tag.className,
			className,
		)}
		title={tag.label}
	>
		<span className="min-w-0 truncate">{tag.label}</span>
	</span>
);

const MiddleTruncatedText: React.FC<{ className?: string; text: string }> = ({
	className,
	text,
}) => {
	const { head, tail } = splitTextForMiddleTruncation(text);
	if (!tail) {
		return (
			<span className={cn("block min-w-0 truncate", className)} title={text}>
				{text}
			</span>
		);
	}
	return (
		<span className={cn("flex min-w-0", className)} title={text}>
			<span className="min-w-0 truncate">{head}</span>
			<span className="shrink-0 whitespace-pre">{tail}</span>
		</span>
	);
};

// 生成类文件名多为「相同前缀 + 尾部序号/版本」，溢出时省略中段、保住尾部才能区分同批素材。
const splitTextForMiddleTruncation = (text: string) => {
	if (textDisplayWidthUnits(text) <= 20) return { head: text, tail: "" };
	const extension = text.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "";
	const stem = extension ? text.slice(0, -extension.length) : text;
	const tail = stem.slice(-4) + extension;
	if (tail.length >= text.length - 2) return { head: text, tail: "" };
	return { head: text.slice(0, text.length - tail.length), tail };
};

// 粗略估算显示宽度：CJK 等全角字符按 2 个单位计。
const textDisplayWidthUnits = (text: string) => {
	let units = 0;
	for (const char of text) units += (char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1;
	return units;
};

const arrowKeyOffset = (key: string, columns: number) => {
	if (key === "ArrowLeft") return -1;
	if (key === "ArrowRight") return 1;
	if (key === "ArrowUp") return -columns;
	if (key === "ArrowDown") return columns;
	return 0;
};

const gridColumnCount = (grid: HTMLElement | null) => {
	if (!grid || typeof window === "undefined") return 1;
	const template = window.getComputedStyle(grid).gridTemplateColumns;
	const count = template.split(" ").filter((track) => track && track !== "0px").length;
	return Math.max(1, count);
};

const scrollAssetCardIntoView = (grid: HTMLElement | null, key: string) => {
	if (!grid) return;
	for (const card of grid.querySelectorAll<HTMLElement>("[data-asset-key]")) {
		if (card.dataset.assetKey !== key) continue;
		card.scrollIntoView({ block: "nearest" });
		return;
	}
};

const assetLibraryItemSource = (item: AssetLibraryItem) => {
	if (item.sourceType === "media" && item.mediaAsset) {
		return apiResourceURL(item.mediaAsset.url);
	}
	if (item.sourceType === "selected") {
		const asset = item.selectedAssets[0];
		if (asset) return generationAssetSource(asset);
	}
	return apiResourceURL(item.url);
};

const assetLibraryItemThumbnailSource = (item: AssetLibraryItem) => {
	if (item.kind === "image") return assetLibraryItemSource(item);
	return assetLibraryItemPosterSource(item);
};

const assetLibraryItemPosterSource = (item: AssetLibraryItem) => {
	if (item.kind !== "video") return "";
	const posterURL = item.mediaAsset?.posterUrl?.trim();
	return posterURL ? apiResourceURL(posterURL) : "";
};

const assetLibraryResourceTags = (item: AssetLibraryItem): AssetLibraryTag[] =>
	item.selectedResourceTypes.map((type) => ({
		className: resourceTypeBadgeClassName(type),
		key: `resource-${type}`,
		label: resourceTypeLabel(type),
	}));

const assetLibraryKindTag = (item: AssetLibraryItem): AssetLibraryTag => ({
	className: kindBadgeClassName(item.kind),
	key: `kind-${item.kind}`,
	label: kindLabel(item.kind),
});

const resourceTypeBadgeClassName = (type: AssetLibraryResourceType) => {
	const className = resourceTypeBadgeClassNames[type];
	return className ?? fallbackBadgeClassName;
};

const kindBadgeClassName = (kind: AssetLibraryKind) => {
	const className = kindBadgeClassNames[kind];
	return className ?? fallbackBadgeClassName;
};

const resourceTypeBadgeClassNames: Record<AssetLibraryResourceType, string> = {
	character: "border-fuchsia-200 bg-fuchsia-50/95 text-fuchsia-800 shadow-fuchsia-900/5",
	prop: "border-amber-200 bg-amber-50/95 text-amber-800 shadow-amber-900/5",
	scene: "border-emerald-200 bg-emerald-50/95 text-emerald-800 shadow-emerald-900/5",
	screenplay: "border-sky-200 bg-sky-50/95 text-sky-800 shadow-sky-900/5",
	reference: "border-stone-200 bg-stone-50/95 text-stone-800 shadow-stone-900/5",
	storyboard: "border-indigo-200 bg-indigo-50/95 text-indigo-800 shadow-indigo-900/5",
};

const kindBadgeClassNames: Record<AssetLibraryKind, string> = {
	audio: "border-rose-200 bg-rose-50/95 text-rose-800 shadow-rose-900/5",
	binary: "border-zinc-200 bg-zinc-50/95 text-zinc-700 shadow-zinc-900/5",
	image: "border-cyan-200 bg-cyan-50/95 text-cyan-800 shadow-cyan-900/5",
	model: "border-teal-200 bg-teal-50/95 text-teal-800 shadow-teal-900/5",
	text: "border-slate-200 bg-slate-50/95 text-slate-700 shadow-slate-900/5",
	video: "border-violet-200 bg-violet-50/95 text-violet-800 shadow-violet-900/5",
};

const fallbackBadgeClassName = "border-border bg-card/90 text-foreground";

const iconForKind = (kind: AssetLibraryKind) => {
	if (kind === "image") return ImageIcon;
	if (kind === "video") return Film;
	if (kind === "audio") return AudioLines;
	if (kind === "text") return FileText;
	if (kind === "model") return Box;
	return File;
};

const resourceTypeLabel = (type: AssetLibraryResourceType) => {
	if (type === "screenplay") return "剧本";
	if (type === "reference") return "资料";
	return selectedGenerationResourceDescriptorMap[type]?.label ?? type;
};

// 四种媒体种类的叫法取自 lib/generation-kind-copy.ts 的 assetLabel；
// `binary`（无预览的文件）与 `model`（3D 模型）是素材库独有的种类，不在生成种类里，留在本地处理。
const kindLabel = (kind: AssetLibraryKind) =>
	kind === "binary" ? "文件" : kind === "model" ? "模型" : generationKindCopyOf(kind).assetLabel;

const sourceTypeLabel = (source: AssetLibrarySource) => {
	if (source === "selected") return "已选资源";
	return "媒体素材";
};

const mediaAssetSourceLabel = (source: string) => {
	if (source === "upload") return "上传";
	if (source === "toolbox") return "生成历史";
	if (source === "generation") return "项目生成";
	if (source === "preview") return "预览";
	if (source === "imported") return "导入";
	return source;
};

const formatDateTime = (value: string) => {
	if (!value) return "未知";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return date.toLocaleString("zh-CN", {
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
};

const errorMessage = (error: unknown, fallback: string) => {
	if (error instanceof Error && error.message.trim()) return error.message;
	if (error && typeof error === "object" && "message" in error) {
		const message = (error as { message?: unknown }).message;
		if (typeof message === "string" && message.trim()) return message;
	}
	return fallback;
};

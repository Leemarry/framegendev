import {
	AudioLines,
	Check,
	Folder as FolderIcon,
	FolderTree,
	Inbox,
	LayoutGrid,
	Loader2,
	UploadCloud,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useReducer, useRef } from "react";
import useSWR from "swr";
import { GenerationDialogShell } from "@/domains/generation/components/GenerationDialogShell";
import type { MediaAsset } from "@/domains/workspace/api/media";
import {
	type AssetLibraryFolder,
	getLibraryFolders,
	libraryFoldersKey,
} from "@/domains/workspace/api/library-folders";
import { Button } from "@/shared/components/ui/button";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import { Input } from "@/shared/components/ui/input";
import { apiResourceURL } from "@/shared/lib/api-base";
import { formatBytes } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { cn } from "@/shared/lib/utils";

export interface MaterialLibraryImportDialogProps {
	assetKind?: MaterialImportAssetKind;
	/** Optional content rendered above the library grid; receives the draft selection. */
	beforeGrid?: (
		selectedAssets: MediaAsset[],
		toggleSelection: (assetId: string) => void,
	) => React.ReactNode;
	confirming?: boolean;
	confirmLabel?: string;
	/** 叠在其它弹窗之上时用（例如放在提示词库里选封面），把内容层抬到父弹窗之上。 */
	contentClassName?: string;
	description?: string;
	/** Keep already selected assets out of the grid (the caller renders a selected section). */
	hideSelectedAssets?: boolean;
	mediaAssets: MediaAsset[];
	onConfirmSelection: (assets: MediaAsset[]) => Promise<void> | void;
	onOpenChange: (open: boolean) => void;
	onRefreshAssets?: () => void;
	/**
	 * 上传一个文件；文件夹模式下会带上当前选中的文件夹，
	 * 让新素材直接落在该文件夹里，而不是永远进「未归档」。
	 */
	onUploadAsset?: (file: File, folderId?: string) => Promise<MediaAsset>;
	open: boolean;
	/** 叠在其它弹窗之上时用，把遮罩层抬到父弹窗之上。 */
	overlayClassName?: string;
	/** 素材库文件夹所属项目；缺省时从素材自身的 projectId 推断。 */
	projectId?: string | null;
	selectionMode?: "multiple" | "single";
	selectedAssetIds?: string[];
}

type MaterialImportAssetKind = Extract<MediaAsset["kind"], "audio" | "image" | "video">;

/**
 * 素材展示方式：
 * - `flat`：所有素材一个网格（默认，和以前一致）；
 * - `folder`：左侧按素材库文件夹分组，右侧仍是扁平网格。
 */
type MaterialImportViewMode = "flat" | "folder";

/** 文件夹筛选：`null` 表示全部，「未归档」用空字符串表示。 */
type MaterialImportFolderFilter = string | null;

type MaterialImportState =
	| {
			folderFilter: MaterialImportFolderFilter;
			phase: "editing" | "uploading";
			query: string;
			selectedAssetIds: string[];
			uploadedAssets: MediaAsset[];
			viewMode: MaterialImportViewMode;
	  }
	| {
			folderFilter: MaterialImportFolderFilter;
			message: string;
			phase: "error";
			query: string;
			selectedAssetIds: string[];
			uploadedAssets: MediaAsset[];
			viewMode: MaterialImportViewMode;
	  };

type MaterialImportAction =
	| { selectedAssetIds: string[]; type: "opened" }
	| { query: string; type: "queryChanged" }
	| { type: "viewChanged"; viewMode: MaterialImportViewMode }
	| { folderFilter: MaterialImportFolderFilter; type: "folderChanged" }
	| { assetId: string; selectionMode: "multiple" | "single"; type: "selectionToggled" }
	| { type: "uploadStarted" }
	| { assets: MediaAsset[]; selectionMode: "multiple" | "single"; type: "uploadSucceeded" }
	| { message: string; type: "uploadFailed" };

const emptyMaterialImportSelectionIds: string[] = [];

/** 「未归档」在素材上是 `folderId` 为空，用空字符串和「全部」（null）区分。 */
const unfiledFolderFilter = "";

const initialMaterialImportState: MaterialImportState = {
	phase: "editing",
	query: "",
	selectedAssetIds: [],
	uploadedAssets: [],
	viewMode: "flat",
	folderFilter: null,
};

export const MaterialLibraryImportDialog: React.FC<MaterialLibraryImportDialogProps> = ({
	assetKind = "image",
	beforeGrid,
	hideSelectedAssets = false,
	mediaAssets,
	confirming = false,
	confirmLabel,
	contentClassName,
	description,
	onConfirmSelection,
	onOpenChange,
	onRefreshAssets,
	onUploadAsset,
	open,
	overlayClassName,
	projectId,
	selectionMode = "multiple",
	selectedAssetIds = emptyMaterialImportSelectionIds,
}) => {
	const kindCopy = materialImportKindCopy[assetKind];
	const uploadInputRef = useRef<HTMLInputElement | null>(null);
	const [state, dispatch] = useReducer(materialImportReducer, initialMaterialImportState);
	const isUploading = state.phase === "uploading";
	const uploadError = state.phase === "error" ? state.message : "";
	/**
	 * 文件夹属于项目：调用方通常知道 projectId，没传时用素材自带的项目号兜底，
	 * 这样新增的调用方不必为了文件夹视图多传一个参数。
	 */
	const effectiveProjectId =
		projectId ?? mediaAssets.find((asset) => asset.projectId)?.projectId ?? null;
	const folderMode = state.viewMode === "folder";
	const { data: foldersData } = useSWR(
		open && folderMode ? libraryFoldersKey(effectiveProjectId) : null,
		() => getLibraryFolders(effectiveProjectId),
	);
	const availableMediaAssets = useMemo(
		() => mergeMaterialImportAssets(mediaAssets, state.uploadedAssets),
		[mediaAssets, state.uploadedAssets],
	);
	const filteredAssets = useMemo(
		() =>
			availableMediaAssets.filter((asset) => {
				if (asset.kind !== assetKind) return false;
				if (hideSelectedAssets && state.selectedAssetIds.includes(asset.id)) return false;
				const normalizedQuery = state.query.trim().toLowerCase();
				if (!normalizedQuery) return true;
				return asset.filename.toLowerCase().includes(normalizedQuery);
			}),
		[assetKind, availableMediaAssets, hideSelectedAssets, state.query, state.selectedAssetIds],
	);
	const filteredAssetCount = useMemo(
		() =>
			availableMediaAssets.filter(
				(asset) =>
					asset.kind === assetKind &&
					(!hideSelectedAssets || !state.selectedAssetIds.includes(asset.id)),
			).length,
		[assetKind, availableMediaAssets, hideSelectedAssets, state.selectedAssetIds],
	);
	const draftSelectedAssetIdSet = useMemo(
		() => new Set(state.selectedAssetIds),
		[state.selectedAssetIds],
	);
	const selectedAssets = useMemo(
		() =>
			availableMediaAssets.filter(
				(asset) => asset.kind === assetKind && draftSelectedAssetIdSet.has(asset.id),
			),
		[assetKind, availableMediaAssets, draftSelectedAssetIdSet],
	);

	/** 文件夹视图的左侧列表：全部 / 未归档 / 各级文件夹，含当前筛选下的素材数。 */
	const folderEntries = useMemo(
		() => buildMaterialFolderEntries(foldersData?.folders ?? [], filteredAssets),
		[filteredAssets, foldersData?.folders],
	);
	/** 文件夹筛选之后真正显示的素材；扁平视图下该值为全部。 */
	const visibleAssets = useMemo(() => {
		if (!folderMode || state.folderFilter === null) return filteredAssets;
		if (state.folderFilter === unfiledFolderFilter) {
			return filteredAssets.filter((asset) => !asset.folderId);
		}
		return filteredAssets.filter((asset) => asset.folderId === state.folderFilter);
	}, [filteredAssets, folderMode, state.folderFilter]);
	const activeFolderEntry = folderEntries.find((entry) => entry.filter === state.folderFilter);

	useEffect(() => {
		if (!open) return;
		dispatch({ type: "opened", selectedAssetIds });
	}, [open, selectedAssetIds]);

	useEffect(() => {
		if (!open) return;

		onRefreshAssets?.();
	}, [onOpenChange, onRefreshAssets, open]);

	const uploadSelectedFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const input = event.currentTarget;
		const files = Array.from(input.files ?? []).filter((file) =>
			isMaterialUploadFile(file, assetKind),
		);
		input.value = "";
		if (!onUploadAsset) return;
		if (files.length === 0) {
			dispatch({ type: "uploadFailed", message: kindCopy.invalidUploadMessage });
			return;
		}

		dispatch({ type: "uploadStarted" });
		try {
			const uploaded = (
				await Promise.all(files.map((file) => onUploadAsset(file, uploadTargetFolderId(state))))
			).filter((asset) => asset.kind === assetKind);
			if (uploaded.length === 0) {
				dispatch({ type: "uploadFailed", message: kindCopy.noUploadedSelectableMessage });
				return;
			}
			dispatch({ type: "uploadSucceeded", assets: uploaded, selectionMode });
		} catch (error) {
			dispatch({
				type: "uploadFailed",
				message: materialImportErrorMessage(error, kindCopy.uploadFailureMessage),
			});
		}
	};

	const confirmSelection = () => {
		if (confirming || isUploading) return;
		void onConfirmSelection(selectedAssets);
	};

	if (!open) return null;

	return (
		<GenerationDialogShell
			open={open}
			title="从素材库中选择"
			titleId="generation-material-import-title"
			description={description ?? kindCopy.description}
			className={cn("max-h-[min(42rem,calc(100vh-2rem))]", contentClassName)}
			closeDisabled={confirming || isUploading}
			overlayClassName={overlayClassName}
			onOpenChange={onOpenChange}
			toolbar={
				<>
					<div
						role="group"
						aria-label="素材展示方式"
						className="flex h-8 shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5"
					>
						<Button
							type="button"
							variant={folderMode ? "ghost" : "secondary"}
							size="sm"
							className="h-6 gap-1 rounded-sm px-2 text-xs"
							aria-pressed={!folderMode}
							onClick={() => dispatch({ type: "viewChanged", viewMode: "flat" })}
						>
							<LayoutGrid className="size-3.5" />
							扁平
						</Button>
						<Button
							type="button"
							variant={folderMode ? "secondary" : "ghost"}
							size="sm"
							className="h-6 gap-1 rounded-sm px-2 text-xs"
							aria-pressed={folderMode}
							onClick={() => dispatch({ type: "viewChanged", viewMode: "folder" })}
						>
							<FolderTree className="size-3.5" />
							文件夹
						</Button>
					</div>
					<Input
						value={state.query}
						placeholder={kindCopy.searchPlaceholder}
						className="h-8 min-w-0 max-w-sm flex-1 rounded-md text-xs text-foreground"
						onChange={(event) => dispatch({ type: "queryChanged", query: event.target.value })}
					/>
					<input
						ref={uploadInputRef}
						aria-label={kindCopy.uploadInputLabel}
						type="file"
						accept={kindCopy.accept}
						multiple
						className="sr-only"
						disabled={confirming || isUploading || !onUploadAsset}
						onChange={uploadSelectedFiles}
					/>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 shrink-0 rounded-md px-2.5 text-xs"
						disabled={confirming || isUploading || !onUploadAsset}
						onClick={() => uploadInputRef.current?.click()}
					>
						{isUploading ? (
							<Loader2 className="size-4 animate-spin" />
						) : (
							<UploadCloud className="size-4" />
						)}
						<span>{kindCopy.uploadButtonLabel}</span>
					</Button>
					<p className="shrink-0 text-xs text-muted-foreground">
						{kindCopy.label} {filteredAssetCount} 个
					</p>
				</>
			}
			error={uploadError ? <p className="text-xs text-destructive">{uploadError}</p> : undefined}
			footer={
				<>
					<p className="text-xs text-muted-foreground">
						已选 {selectedAssets.length} {kindCopy.unit}
					</p>
					<div className="flex items-center gap-2">
						<DialogDismissButton
							type="button"
							variant="ghost"
							size="sm"
							disabled={confirming || isUploading}
							onClick={() => onOpenChange(false)}
						>
							取消
						</DialogDismissButton>
						<DialogDismissButton
							type="button"
							size="sm"
							disabled={confirming || isUploading}
							onClick={confirmSelection}
						>
							{confirming ? kindCopy.confirmingLabel : (confirmLabel ?? kindCopy.confirmLabel)}
						</DialogDismissButton>
					</div>
				</>
			}
		>
			{beforeGrid?.(selectedAssets, (assetId) =>
				dispatch({ type: "selectionToggled", assetId, selectionMode }),
			)}
			{filteredAssetCount === 0 ? (
				<div className="flex min-h-56 items-center justify-center rounded-sm border border-dashed border-border bg-muted px-4 text-center text-xs text-muted-foreground">
					{kindCopy.emptyMessage}
				</div>
			) : filteredAssets.length === 0 ? (
				<div className="flex min-h-56 items-center justify-center rounded-sm border border-dashed border-border bg-muted px-4 text-center text-xs text-muted-foreground">
					{kindCopy.noMatchMessage}
				</div>
			) : (
				<div className="flex min-h-56 gap-3">
					{folderMode && (
						<nav
							aria-label="素材文件夹"
							className="w-40 shrink-0 space-y-0.5 overflow-y-auto border-r border-border pr-2"
						>
							{folderEntries.map((entry) => {
								const active = entry.filter === state.folderFilter;
								const EntryIcon = entry.icon;
								return (
									<button
										key={entry.key}
										type="button"
										aria-pressed={active}
										className={cn(
											"flex w-full items-center gap-1.5 rounded-sm py-1.5 pr-2 text-left text-xs transition-colors",
											active
												? "bg-muted font-medium text-foreground"
												: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
										)}
										style={{ paddingLeft: 8 + entry.depth * 12 }}
										onClick={() => dispatch({ type: "folderChanged", folderFilter: entry.filter })}
									>
										<EntryIcon className="size-3.5 shrink-0" aria-hidden="true" />
										<span className="min-w-0 flex-1 truncate">{entry.name}</span>
										<span className="shrink-0 tabular-nums text-2xs">{entry.count}</span>
									</button>
								);
							})}
						</nav>
					)}
					<div className="min-w-0 flex-1">
						{visibleAssets.length === 0 ? (
							<div className="flex min-h-48 items-center justify-center rounded-sm border border-dashed border-border bg-muted px-4 text-center text-xs text-muted-foreground">
								「{activeFolderEntry?.name ?? "全部"}」下还没有{kindCopy.label}素材。
							</div>
						) : (
							<div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
								{visibleAssets.map((asset) => (
									<MaterialLibraryImportCard
										key={asset.id}
										asset={asset}
										assetKind={assetKind}
										selected={draftSelectedAssetIdSet.has(asset.id)}
										onSelect={() =>
											dispatch({ type: "selectionToggled", assetId: asset.id, selectionMode })
										}
									/>
								))}
							</div>
						)}
					</div>
				</div>
			)}
		</GenerationDialogShell>
	);
};

const materialImportReducer = (
	state: MaterialImportState,
	action: MaterialImportAction,
): MaterialImportState => {
	switch (action.type) {
		case "opened":
			return {
				phase: "editing",
				query: "",
				selectedAssetIds: action.selectedAssetIds,
				uploadedAssets: [],
				viewMode: "flat",
				folderFilter: null,
			};
		case "queryChanged":
			return { ...state, query: action.query };
		case "viewChanged":
			// 切换展示方式不丢选择，也不重置搜索；回扁平视图时清掉文件夹筛选。
			return {
				...state,
				viewMode: action.viewMode,
				folderFilter: action.viewMode === "flat" ? null : state.folderFilter,
			};
		case "folderChanged":
			return { ...state, folderFilter: action.folderFilter };
		case "selectionToggled":
			if (action.selectionMode === "single") {
				return {
					...state,
					selectedAssetIds: state.selectedAssetIds.includes(action.assetId) ? [] : [action.assetId],
				};
			}

			return {
				...state,
				selectedAssetIds: state.selectedAssetIds.includes(action.assetId)
					? state.selectedAssetIds.filter((id) => id !== action.assetId)
					: [...state.selectedAssetIds, action.assetId],
			};
		case "uploadStarted":
			return { ...state, phase: "uploading" };
		case "uploadSucceeded":
			const lastUploadedAssetId = action.assets.at(-1)?.id;
			return {
				phase: "editing",
				query: state.query,
				selectedAssetIds:
					action.selectionMode === "single"
						? lastUploadedAssetId
							? [lastUploadedAssetId]
							: []
						: uniqueMaterialAssetIds([
								...state.selectedAssetIds,
								...action.assets.map((asset) => asset.id),
							]),
				uploadedAssets: mergeMaterialImportAssets(state.uploadedAssets, action.assets),
				viewMode: state.viewMode,
				folderFilter: state.folderFilter,
			};
		case "uploadFailed":
			return { ...state, phase: "error", message: action.message };
	}
};

const MaterialLibraryImportCard: React.FC<{
	asset: MediaAsset;
	assetKind: MaterialImportAssetKind;
	onSelect: () => void;
	selected: boolean;
}> = ({ asset, assetKind, onSelect, selected }) => (
	<button
		type="button"
		role="checkbox"
		aria-checked={selected}
		className={cn(
			"min-w-0 overflow-hidden rounded-sm border bg-card text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
			selected ? "border-primary" : "border-border hover:border-input",
		)}
		onClick={onSelect}
	>
		<div className="relative aspect-[4/3] bg-muted-foreground/10">
			{assetKind === "image" ? (
				<img src={apiResourceURL(asset.url)} alt="" className="size-full object-contain" />
			) : assetKind === "video" ? (
				<video
					src={apiResourceURL(asset.url)}
					poster={asset.posterUrl ? apiResourceURL(asset.posterUrl) : undefined}
					className="size-full object-contain"
					muted
					preload="metadata"
				/>
			) : (
				<div className="flex size-full items-center justify-center text-muted-foreground">
					<AudioLines className="size-8" />
				</div>
			)}
			{selected ? (
				<span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-sm bg-primary px-1.5 py-1 text-xs font-medium text-primary-foreground shadow-sm">
					<Check className="size-3" />
					已选
				</span>
			) : null}
		</div>
		<div className="grid gap-1 p-2">
			<p className="truncate text-xs font-medium text-foreground">{asset.filename}</p>
			<p className="truncate text-2xs text-muted-foreground">
				{materialImportKindCopy[assetKind].label} · {formatBytes(asset.sizeBytes)}
			</p>
		</div>
	</button>
);

const materialImportKindCopy: Record<
	MaterialImportAssetKind,
	{
		accept: string;
		confirmingLabel: string;
		confirmLabel: string;
		description: string;
		emptyMessage: string;
		invalidUploadMessage: string;
		label: string;
		noMatchMessage: string;
		noUploadedSelectableMessage: string;
		searchPlaceholder: string;
		unit: string;
		uploadButtonLabel: string;
		uploadFailureMessage: string;
		uploadInputLabel: string;
	}
> = {
	audio: {
		accept: "audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm",
		confirmingLabel: "选择中...",
		confirmLabel: "选择音频",
		description: "上传音频，或从当前项目素材中选择。",
		emptyMessage: "当前素材库暂无音频素材。",
		invalidUploadMessage: "请选择音频文件。",
		label: "音频",
		noMatchMessage: "没有匹配的音频素材。",
		noUploadedSelectableMessage: "上传完成，但没有可选择的音频素材。",
		searchPlaceholder: "搜索音频素材",
		unit: "个",
		uploadButtonLabel: "上传音频",
		uploadFailureMessage: "音频上传失败。",
		uploadInputLabel: "上传音频素材",
	},
	image: {
		accept: "image/*",
		confirmingLabel: "加入中...",
		confirmLabel: "加入生成记录",
		description: "确认后加入当前生成记录，再从生成记录中选择是否放入文档。",
		emptyMessage: "当前素材库暂无图片素材。",
		invalidUploadMessage: "请选择图片文件。",
		label: "图片",
		noMatchMessage: "没有匹配的图片素材。",
		noUploadedSelectableMessage: "上传完成，但没有可选择的图片素材。",
		searchPlaceholder: "搜索图片素材",
		unit: "张",
		uploadButtonLabel: "上传图片",
		uploadFailureMessage: "图片上传失败。",
		uploadInputLabel: "上传图片素材",
	},
	video: {
		accept: "video/*,.mp4,.webm,.mov,.m4v",
		confirmingLabel: "加入中...",
		confirmLabel: "加入生成记录",
		description: "确认后加入当前视频生成记录，再从生成记录中选择是否放入分镜。",
		emptyMessage: "当前素材库暂无视频素材。",
		invalidUploadMessage: "请选择视频文件。",
		label: "视频",
		noMatchMessage: "没有匹配的视频素材。",
		noUploadedSelectableMessage: "上传完成，但没有可选择的视频素材。",
		searchPlaceholder: "搜索视频素材",
		unit: "个",
		uploadButtonLabel: "上传视频",
		uploadFailureMessage: "视频上传失败。",
		uploadInputLabel: "上传视频素材",
	},
};

/**
 * 上传目标文件夹：只有「文件夹视图 + 选中了某个真实文件夹」才带 id。
 *
 * 「全部素材」是查看口径不是容器，「未归档」就是没有文件夹，
 * 这两种情况都不传 folderId，交给后端按默认（无文件夹）处理。
 */
const uploadTargetFolderId = (state: MaterialImportState): string | undefined => {
	if (state.viewMode !== "folder") return undefined;
	if (!state.folderFilter || state.folderFilter === unfiledFolderFilter) return undefined;
	return state.folderFilter;
};

/** 文件夹视图左侧列表的一项：文档树 + 两个伪文件夹（全部 / 未归档）。 */
interface MaterialFolderEntry {
	count: number;
	depth: number;
	filter: MaterialImportFolderFilter;
	icon: typeof FolderIcon;
	key: string;
	name: string;
}

/**
 * 把「文件夹树 + 素材」整理成左侧列表。
 *
 * 计数用当前已按类型和搜索过滤过的素材，所以搜索时每个文件夹后面的数字
 * 就是「这个文件夹里有几个匹配项」，和右侧网格一致。
 * 层级按 `parentId` 链算缩进，深度上限防御异常数据造成的环。
 */
const buildMaterialFolderEntries = (
	folders: AssetLibraryFolder[],
	assets: MediaAsset[],
): MaterialFolderEntry[] => {
	const countOf = (filter: MaterialImportFolderFilter) => {
		if (filter === null) return assets.length;
		if (filter === unfiledFolderFilter) return assets.filter((asset) => !asset.folderId).length;
		return assets.filter((asset) => asset.folderId === filter).length;
	};
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const depthOf = (folder: AssetLibraryFolder) => {
		let depth = 0;
		let current: AssetLibraryFolder | undefined = folder;
		while (current?.parentId) {
			const parent = byId.get(current.parentId);
			if (!parent) break;
			depth += 1;
			if (depth > 8) break;
			current = parent;
		}
		return depth;
	};
	const entries: MaterialFolderEntry[] = [
		{
			key: "all",
			name: "全部素材",
			filter: null,
			depth: 0,
			count: countOf(null),
			icon: LayoutGrid,
		},
		{
			key: "unfiled",
			name: "未归档",
			filter: unfiledFolderFilter,
			depth: 0,
			count: countOf(unfiledFolderFilter),
			icon: Inbox,
		},
	];
	// 同一父级下按名字排，父级在前、子级紧随其后，看起来才是一棵树。
	const sorted = [...folders].sort((left, right) => left.name.localeCompare(right.name, "zh-Hans"));
	for (const folder of sorted) {
		entries.push({
			key: folder.id,
			name: folder.name,
			filter: folder.id,
			depth: depthOf(folder),
			count: countOf(folder.id),
			icon: FolderIcon,
		});
	}
	return entries;
};

const mergeMaterialImportAssets = (baseAssets: MediaAsset[], nextAssets: MediaAsset[]) => {
	const seen = new Set<string>();
	const merged: MediaAsset[] = [];
	for (const asset of [...nextAssets, ...baseAssets]) {
		if (!asset.id || seen.has(asset.id)) continue;
		seen.add(asset.id);
		merged.push(asset);
	}
	return merged;
};

const uniqueMaterialAssetIds = (ids: string[]) => {
	const seen = new Set<string>();
	const unique: string[] = [];
	for (const id of ids) {
		const value = id.trim();
		if (!value || seen.has(value)) continue;
		seen.add(value);
		unique.push(value);
	}
	return unique;
};

const isMaterialUploadFile = (file: File, kind: MaterialImportAssetKind) => {
	if (kind === "audio") {
		return file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac|webm)$/iu.test(file.name);
	}
	if (kind === "video") {
		return file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/iu.test(file.name);
	}

	return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/iu.test(file.name);
};

const materialImportErrorMessage = (error: unknown, fallback: string) => {
	if (error instanceof Error && error.message.trim()) return error.message;
	if (error && typeof error === "object" && "message" in error) {
		const message = (error as { message?: unknown }).message;
		if (typeof message === "string" && message.trim()) return message;
	}
	return fallback;
};

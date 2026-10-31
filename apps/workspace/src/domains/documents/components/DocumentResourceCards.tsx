import {
	ArrowUpRight,
	AudioLines,
	Check,
	ImageIcon,
	ImagePlus,
	Loader2,
	Pause,
	Play,
} from "lucide-react";
import type React from "react";
import { PhotoView } from "react-photo-view";
import "react-photo-view/dist/react-photo-view.css";
import type { SelectedGenerationAsset } from "@/domains/generation/api/generation";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import {
	type ResourceGenerationStatus,
	resourceGenerationStatusBadgeClassName,
	resourceGenerationStatusTitle,
	visibleResourceGenerationStatus,
} from "@/domains/generation/lib/resource-generation-status";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";

export interface DocumentResourceSelectedImage {
	src: string;
	title?: string;
}

export interface DocumentResourceSelectedAudio {
	key: string;
	mimeType?: string;
	src: string;
	title: string;
}

export const resourceAssetCount = (
	resource: WorkspaceDocumentResource,
	assets: SelectedGenerationAsset[],
) => resourceSelectedImages(resource, assets).length;

export const resourceSelectedImages = (
	resource: WorkspaceDocumentResource,
	assets: SelectedGenerationAsset[],
) => uniqueSelectedImages(selectedImagesFromAssets(resource, assets));

export const resourceSelectedAudio = (
	resource: WorkspaceDocumentResource,
	assets: SelectedGenerationAsset[],
) => uniqueSelectedAudio(selectedAudioFromAssets(resource, assets))[0] ?? null;

const selectedImagesFromAssets = (
	resource: WorkspaceDocumentResource,
	assets: SelectedGenerationAsset[],
): DocumentResourceSelectedImage[] =>
	assets.flatMap((asset) => {
		if (asset.kind !== "image" || !selectedAssetMatchesDocumentResource(asset, resource)) {
			return [];
		}

		const src = selectedAssetSource(asset);
		return src
			? [
					{
						src,
						title: asset.title?.trim() || resource.title,
					},
				]
			: [];
	});

const selectedAudioFromAssets = (
	resource: WorkspaceDocumentResource,
	assets: SelectedGenerationAsset[],
): DocumentResourceSelectedAudio[] =>
	assets.flatMap((asset) => {
		if (asset.kind !== "audio" || !selectedAssetMatchesDocumentResource(asset, resource)) {
			return [];
		}

		const src = selectedAssetSource(asset);
		return src
			? [
					{
						key: `${asset.id}:${src}`,
						mimeType: asset.mimeType,
						src,
						title: asset.title?.trim() || asset.resourceTitle?.trim() || resource.title,
					},
				]
			: [];
	});

const selectedAssetMatchesDocumentResource = (
	asset: SelectedGenerationAsset,
	resource: WorkspaceDocumentResource,
) =>
	asset.resourceType === resource.type &&
	asset.resourceId === resource.sectionId &&
	(!asset.sourceDocumentId || asset.sourceDocumentId === resource.documentId);

const selectedAssetSource = (asset: SelectedGenerationAsset) =>
	generationAssetSource({
		kind: asset.kind,
		url: asset.url,
		base64: asset.base64,
		mimeType: asset.mimeType,
	});

const uniqueSelectedImages = (images: DocumentResourceSelectedImage[]) => {
	const seen = new Set<string>();
	const next: DocumentResourceSelectedImage[] = [];
	for (const image of images) {
		const key = image.src.trim();
		if (!key || seen.has(key)) continue;
		seen.add(key);
		next.push(image);
	}
	return next;
};

const uniqueSelectedAudio = (items: DocumentResourceSelectedAudio[]) => {
	const seen = new Set<string>();
	const next: DocumentResourceSelectedAudio[] = [];
	for (const item of items) {
		const key = item.src.trim();
		if (!key || seen.has(key)) continue;
		seen.add(key);
		next.push(item);
	}
	return next;
};

export const DocumentResourceCard: React.FC<{
	canSelectAudio: boolean;
	generationStatus?: ResourceGenerationStatus;
	generatedImageCount: number;
	playingAudioKey: string;
	resource: WorkspaceDocumentResource;
	selectedAudio: DocumentResourceSelectedAudio | null;
	selectedImages: DocumentResourceSelectedImage[];
	selected: boolean;
	onGenerate: (resource: WorkspaceDocumentResource) => void;
	onSelectAudio: (resource: WorkspaceDocumentResource) => void;
	onToggleAudioPreview: (audio: DocumentResourceSelectedAudio) => void;
	onToggleSelected: () => void;
}> = ({
	canSelectAudio,
	generationStatus,
	generatedImageCount,
	playingAudioKey,
	resource,
	selectedAudio,
	selectedImages,
	selected,
	onGenerate,
	onSelectAudio,
	onToggleAudioPreview,
	onToggleSelected,
}) => {
	const preview = selectedImages[0];
	const assetCount = selectedImages.length;
	const visibleGenerationStatus = visibleResourceGenerationStatus(generationStatus);
	const audioPlaying = Boolean(selectedAudio && playingAudioKey === selectedAudio.key);

	return (
		<article
			className={cn(
				"flex h-full min-w-0 flex-col overflow-hidden rounded-md border bg-card shadow-sm transition-colors",
				selected ? "border-primary" : "border-border hover:border-muted-foreground/50",
			)}
		>
			<div className="relative flex aspect-video items-center justify-center overflow-hidden border-b border-border bg-muted/50">
				{preview ? (
					<PhotoView src={preview.src}>
						<img
							src={preview.src}
							alt={preview.title || resource.title}
							className="h-full w-full cursor-zoom-in object-contain"
						/>
					</PhotoView>
				) : (
					<div className="flex size-full flex-col items-center justify-center gap-2 px-3 text-center text-xs text-muted-foreground">
						<ImageIcon aria-hidden="true" className="size-6 opacity-50" />
						<span>暂无已选图片</span>
					</div>
				)}
				<ResourceCardSelectionButton
					disabled={!resource.canGenerate}
					label={resource.title}
					selected={selected}
					onToggle={onToggleSelected}
				/>
				{canSelectAudio && selectedAudio ? (
					<ResourceAudioPreviewButton
						audio={selectedAudio}
						playing={audioPlaying}
						onToggle={() => onToggleAudioPreview(selectedAudio)}
					/>
				) : null}
				<ResourceGenerationStatusBadge status={visibleGenerationStatus} />
				{assetCount > 1 ? (
					<div className="absolute bottom-2 right-2 flex max-w-[70%] gap-1">
						{selectedImages.slice(1, 4).map((image) => (
							<PhotoView key={image.src} src={image.src}>
								<img
									src={image.src}
									alt=""
									className="size-10 cursor-zoom-in rounded-sm border border-border bg-card object-cover shadow-sm"
								/>
							</PhotoView>
						))}
					</div>
				) : null}
			</div>
			<div className="flex min-h-0 flex-1 flex-col gap-4 p-3">
				<div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
					<h3 className="min-w-0 max-w-full break-words text-sm font-semibold text-foreground">
						{resource.title}
					</h3>
					<Badge variant="secondary" className="shrink-0">
						已生成 {generatedImageCount} 张
					</Badge>
				</div>
				<div
					className={cn("mt-auto grid gap-2 pt-1", canSelectAudio ? "grid-cols-2" : "grid-cols-1")}
				>
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="h-8 w-full rounded-sm"
						disabled={!resource.canGenerate}
						onClick={() => onGenerate(resource)}
					>
						<ImagePlus className="size-4" />
						<span>生成图片</span>
					</Button>
					{canSelectAudio ? (
						<Button
							type="button"
							size="sm"
							variant="outline"
							className="h-8 w-full rounded-sm"
							disabled={!resource.canGenerate}
							onClick={() => onSelectAudio(resource)}
						>
							<AudioLines className="size-4" />
							<span>选择音频</span>
						</Button>
					) : null}
				</div>
			</div>
		</article>
	);
};

export const BatchSelectionToolbar: React.FC<{
	allSelected: boolean;
	generateLabel: string;
	selectedCount: number;
	totalCount: number;
	onClear: () => void;
	onGenerate: () => void;
	onSelectAll: () => void;
}> = ({
	allSelected,
	generateLabel,
	selectedCount,
	totalCount,
	onClear,
	onGenerate,
	onSelectAll,
}) => (
	<div className="flex shrink-0 flex-col gap-2 border-b border-border bg-card px-4 py-3 sm:px-5 md:flex-row md:items-center md:justify-between">
		<p className="text-xs text-muted-foreground">
			已选择 {selectedCount} / {totalCount} 项
		</p>
		<div className="flex flex-wrap items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="h-8 rounded-sm"
				disabled={totalCount === 0 || allSelected}
				onClick={onSelectAll}
			>
				<Check className="size-4" />
				<span>全选</span>
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="h-8 rounded-sm"
				disabled={selectedCount === 0}
				onClick={onClear}
			>
				<span>清空</span>
			</Button>
			<Button
				type="button"
				size="sm"
				className="h-8 rounded-sm"
				disabled={selectedCount === 0}
				onClick={onGenerate}
			>
				<ArrowUpRight className="size-4" />
				<span>
					{generateLabel}（{selectedCount}）
				</span>
			</Button>
		</div>
	</div>
);

export const ResourceCardSelectionButton: React.FC<{
	disabled?: boolean;
	label: string;
	selected: boolean;
	onToggle: () => void;
}> = ({ disabled = false, label, selected, onToggle }) => (
	<button
		type="button"
		role="checkbox"
		aria-checked={selected}
		aria-label={disabled ? `${label} 暂不可生成` : selected ? `取消选择 ${label}` : `选择 ${label}`}
		title={disabled ? "暂不可生成" : selected ? "取消选择" : "选择"}
		className={cn(
			"absolute left-2 top-2 z-10 flex size-7 items-center justify-center rounded-sm border shadow-sm transition-colors",
			selected
				? "border-primary bg-primary text-primary-foreground"
				: "border-white/80 bg-background/90 text-transparent hover:bg-background",
			disabled ? "cursor-not-allowed opacity-50 hover:bg-background/90" : "",
		)}
		disabled={disabled}
		onClick={(event) => {
			event.preventDefault();
			event.stopPropagation();
			onToggle();
		}}
	>
		<Check className={cn("size-4", selected ? "opacity-100" : "opacity-0")} />
	</button>
);

export const ResourceAudioPreviewButton: React.FC<{
	audio: DocumentResourceSelectedAudio;
	playing: boolean;
	onToggle: () => void;
}> = ({ audio, playing, onToggle }) => {
	const label = playing ? `停止播放 ${audio.title} 音频` : `播放 ${audio.title} 音频`;
	const Icon = playing ? Pause : Play;

	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					type="button"
					size="icon"
					variant="outline"
					aria-label={label}
					title={label}
					className="absolute bottom-2 left-2 z-10 size-8 rounded-sm border-white/80 bg-background/90 text-foreground shadow-sm ring-1 ring-black/10 hover:bg-background"
					onClick={(event) => {
						event.preventDefault();
						event.stopPropagation();
						onToggle();
					}}
				>
					<Icon className={cn("size-4", playing ? "" : "translate-x-px")} />
				</Button>
			</TooltipTrigger>
			<TooltipContent side="top">{label}</TooltipContent>
		</Tooltip>
	);
};

export const ResourceGenerationStatusBadge: React.FC<{ status?: ResourceGenerationStatus }> = ({
	status,
}) => {
	if (!status) return null;

	const icon =
		status.kind === "pending" ? (
			<Loader2 className="size-3 animate-spin" />
		) : status.kind === "completed" ? (
			<Check className="size-3" />
		) : null;

	return (
		<Badge
			variant="outline"
			className={cn(
				"absolute right-2 top-2 z-10 shrink-0 shadow-sm backdrop-blur-sm",
				resourceGenerationStatusBadgeClassName(status.kind),
			)}
			title={resourceGenerationStatusTitle(status)}
		>
			{icon}
			<span>{status.label}</span>
		</Badge>
	);
};

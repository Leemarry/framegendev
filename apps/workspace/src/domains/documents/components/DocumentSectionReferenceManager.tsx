import { ImagePlus, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { PhotoProvider, PhotoView } from "react-photo-view";
import useSWR from "swr";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { MaterialLibraryImportDialog } from "@/domains/generation/components/MaterialLibraryImportDialog";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { documentCategoryDescriptorMap } from "@/domains/documents/lib/categories";
import type { DocumentCategory } from "@/domains/documents/stores";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { getMediaAssets, mediaAssetsKey, uploadMediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";

/**
 * Section-level reference picker. The main image is owned by the
 * selected-generation asset; this component only manages secondary images.
 */
export const DocumentSectionReferenceManager = ({
	bodyReferenceCount = 0,
	category,
	className,
	documentId,
	layout = "strip",
	projectId,
	sectionId,
	selectedAssets,
	referenceAssets,
	onReplace,
}: {
	bodyReferenceCount?: number;
	category?: DocumentCategory | string;
	className?: string;
	documentId: string;
	layout?: "sidecar" | "strip";
	projectId: string;
	sectionId: string;
	selectedAssets: SelectedGenerationAsset[];
	referenceAssets: SectionReferenceImage[];
	onReplace: (sectionId: string, assetIds: string[]) => Promise<void>;
}) => {
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const normalizedCategory = category?.trim();
	const categoryDescriptor = normalizedCategory
		? documentCategoryDescriptorMap[normalizedCategory as DocumentCategory]
		: undefined;
	const main = useMemo(
		() =>
			selectedAssets.find(
				(asset) =>
					asset.kind === "image" &&
					asset.sourceDocumentId === documentId &&
					asset.resourceId === sectionId,
			),
		[documentId, sectionId, selectedAssets],
	);
	const mainSource = main ? generationAssetSource(main) : "";

	const { data: mediaData, mutate: mutateMediaAssets } = useSWR(
		projectId ? [mediaAssetsKey, projectId] : null,
		() => getMediaAssets({ kind: "image", projectId }),
	);
	const pickerAssets = useMemo(() => {
		const assets = new Map<string, MediaAsset>();
		for (const asset of mediaData?.assets ?? []) {
			if (asset.kind === "image" && asset.id !== main?.mediaAssetId) {
				assets.set(asset.id, asset);
			}
		}
		// A saved reference can outlive the media-library query (for example while
		// the library is still loading); keep it visible and selectable instead of
		// silently dropping it when the dialog is confirmed.
		for (const reference of referenceAssets) {
			if (reference.kind !== "image" || assets.has(reference.assetId)) continue;
			if (reference.assetId === main?.mediaAssetId) continue;
			assets.set(reference.assetId, {
				id: reference.assetId,
				kind: "image",
				filename: reference.title || reference.assetId,
				mimeType: reference.mimeType || "image/png",
				sizeBytes: 0,
				url: referenceAssetSource(reference),
				projectId: reference.projectId,
				createdAt: reference.createdAt ?? "",
				updatedAt: reference.updatedAt ?? "",
			});
		}
		return [...assets.values()];
	}, [main?.mediaAssetId, mediaData?.assets, referenceAssets]);

	const replace = async (assetIds: string[]) => {
		if (saving) return false;
		setSaving(true);
		setError("");
		try {
			await onReplace(sectionId, [...new Set(assetIds.filter(Boolean))]);
			return true;
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : "保存参考图失败，请重试");
			return false;
		} finally {
			setSaving(false);
		}
	};

	const saveSelection = async (assets: MediaAsset[]) => {
		const saved = await replace(assets.map((asset) => asset.id));
		if (saved) setOpen(false);
	};

	const uploadAsset = async (file: File, folderId?: string) => {
		const asset = await uploadMediaAsset(file, projectId, folderId);
		void mutateMediaAssets();
		return asset;
	};

	const pickerDialog = (
		<MaterialLibraryImportDialog
			assetKind="image"
			beforeGrid={(draftAssets, toggleSelection) => (
				<div className="mb-3 space-y-2.5">
					<div className="rounded-sm border border-border bg-muted/30 p-2.5">
						<div className="flex items-start gap-3">
							<div className="shrink-0">
								<p className="mb-1 text-[11px] font-medium text-muted-foreground">主图</p>
								{mainSource ? (
									<div className="relative size-20 overflow-hidden rounded-sm border border-border bg-muted">
										<img src={mainSource} alt="当前主图" className="size-full object-cover" />
										<span className="absolute bottom-0 right-0 rounded-tl-sm bg-background/90 px-1 py-0.5 text-[9px] text-foreground">
											主图
										</span>
									</div>
								) : (
									<div className="flex size-20 items-center justify-center rounded-sm border border-dashed border-border text-[10px] text-muted-foreground">
										暂无主图
									</div>
								)}
							</div>
							<div className="min-w-0 flex-1">
								<div className="flex items-baseline justify-between gap-2">
									<p className="text-[11px] font-medium text-muted-foreground">
										已选副图 {draftAssets.length}
									</p>
									<p className="text-[10px] text-muted-foreground">点 × 移除</p>
								</div>
								{draftAssets.length > 0 ? (
									<div className="mt-1 flex flex-wrap gap-1.5">
										{draftAssets.map((asset) => (
											<div
												key={asset.id}
												className="relative size-11 shrink-0 rounded-sm border border-border bg-muted"
												title={asset.filename}
											>
												<img
													src={apiResourceURL(asset.url)}
													alt={asset.filename}
													className="size-full rounded-sm object-cover"
												/>
												<button
													type="button"
													className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm ring-1 ring-border hover:text-error-foreground"
													aria-label={`移除副图 ${asset.filename}`}
													onClick={() => toggleSelection(asset.id)}
												>
													<X className="size-3" />
												</button>
											</div>
										))}
									</div>
								) : (
									<p className="mt-1 text-[11px] text-muted-foreground">
										从下方素材库选择，或上传图片；上传后会进入项目素材库并默认选为副图。
									</p>
								)}
								{error ? <p className="mt-1 text-[11px] text-error-foreground">{error}</p> : null}
							</div>
						</div>
					</div>
					<p className="text-[11px] font-medium text-muted-foreground">未选择素材</p>
				</div>
			)}
			confirmLabel="保存副图"
			confirming={saving}
			description={
				categoryDescriptor
					? `副图会与主图一起作为本段 @ 引用的参考图。当前文档类别为${categoryDescriptor.label}；可从项目素材库选择任意图片，或直接上传。${bodyReferenceCount > 0 ? ` 当前正文自动参考 ${bodyReferenceCount} 张。` : ""}`
					: `副图会与主图一起作为本段 @ 引用的参考图。可从项目素材库选择图片，或直接上传。${bodyReferenceCount > 0 ? ` 当前正文自动参考 ${bodyReferenceCount} 张。` : ""}`
			}
			hideSelectedAssets
			mediaAssets={pickerAssets}
			open={open}
			projectId={projectId}
			selectedAssetIds={referenceAssets.map((asset) => asset.assetId)}
			onConfirmSelection={saveSelection}
			onOpenChange={setOpen}
			onRefreshAssets={() => {
				void mutateMediaAssets();
			}}
			onUploadAsset={uploadAsset}
		/>
	);

	if (layout === "sidecar" && referenceAssets.length === 0) {
		return (
			<div
				className={cn(
					"document-result-reference-sidecar document-result-reference-sidecar-empty flex min-h-0 flex-col border-l border-border bg-card p-1",
					className,
				)}
			>
				<button
					type="button"
					className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-border bg-muted/40 text-muted-foreground hover:border-primary hover:text-primary"
					aria-label="添加副图参考"
					title="添加副图参考"
					onClick={() => setOpen(true)}
				>
					<span className="text-[9px] tracking-widest [writing-mode:vertical-rl]">副图</span>
					<ImagePlus className="size-4" />
				</button>
				{pickerDialog}
			</div>
		);
	}

	if (layout === "sidecar") {
		return (
			<div
				className={cn(
					"document-result-reference-sidecar flex min-h-0 flex-col border-l border-border bg-card p-1.5",
					className,
				)}
			>
				<div className="flex min-h-0 flex-1 flex-col items-center justify-end gap-1 overflow-y-auto">
					<PhotoProvider>
						{referenceAssets.map((asset, index) => {
							const src = referenceAssetSource(asset);
							const label = asset.title ?? `副图 ${index + 1}`;
							return (
								<PhotoView key={asset.id} src={src}>
									<button
										type="button"
										className="size-10 shrink-0 overflow-hidden rounded-sm border border-border bg-muted"
										aria-label={`预览副图 ${index + 1}`}
										title={label}
									>
										<img src={src} alt={label} className="size-full object-cover" loading="lazy" />
									</button>
								</PhotoView>
							);
						})}
					</PhotoProvider>
				</div>
				<button
					type="button"
					className="mt-1 flex h-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-sm border border-dashed border-border bg-muted/40 text-muted-foreground hover:border-primary hover:text-primary"
					aria-label="添加副图参考"
					title="添加副图参考"
					onClick={() => setOpen(true)}
				>
					<span className="text-[9px] tracking-widest">副图</span>
					<ImagePlus className="size-4" />
				</button>
				{pickerDialog}
			</div>
		);
	}

	return (
		<div className={cn("flex flex-wrap items-center gap-1.5", className)}>
			<PhotoProvider>
				{referenceAssets.map((asset, index) => {
					const src = referenceAssetSource(asset);
					const label = asset.title ?? `副图 ${index + 1}`;
					return (
						<div key={asset.id} className="relative">
							<PhotoView src={src}>
								<button
									type="button"
									className="block size-9 overflow-hidden rounded-sm border border-border bg-muted"
									aria-label={`预览副图 ${index + 1}`}
									title={label}
								>
									<img src={src} alt={label} className="size-full object-cover" loading="lazy" />
								</button>
							</PhotoView>
						</div>
					);
				})}
			</PhotoProvider>
			<Button
				type="button"
				variant="outline"
				size="icon"
				className="size-9 rounded-sm"
				aria-label="添加副图参考"
				title="添加副图参考"
				onClick={() => setOpen(true)}
			>
				<Plus className="size-4" />
			</Button>
			{pickerDialog}
		</div>
	);
};

const referenceAssetSource = (asset: SectionReferenceImage) =>
	asset.url ?? `/api/v1/media-assets/${encodeURIComponent(asset.assetId)}/content`;

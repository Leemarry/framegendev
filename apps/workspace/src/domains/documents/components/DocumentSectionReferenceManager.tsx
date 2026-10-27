import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { useMemo, useState } from "react";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { documentCategoryDescriptorMap } from "@/domains/documents/lib/categories";
import type { DocumentCategory } from "@/domains/documents/stores";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";

/**
 * Compact section-level reference picker. The main image stays owned by the
 * selected-generation asset, while this dialog only manages additional images.
 */
export const DocumentSectionReferenceManager = ({
	bodyReferenceCount = 0,
	category,
	className,
	documentId,
	sectionId,
	selectedAssets,
	referenceAssets,
	onReplace,
}: {
	bodyReferenceCount?: number;
	category?: DocumentCategory | string;
	className?: string;
	documentId: string;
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
	const referenceIDs = useMemo(
		() => new Set(referenceAssets.map((asset) => asset.assetId)),
		[referenceAssets],
	);
	const candidates = useMemo(
		() =>
			selectedAssets.filter(
				(asset) =>
					asset.kind === "image" &&
					asset.mediaAssetId &&
					asset.mediaAssetId !== main?.mediaAssetId &&
					asset.id !== main?.id &&
					!referenceIDs.has(asset.mediaAssetId) &&
					(!normalizedCategory || asset.resourceType === normalizedCategory),
			),
		[main?.id, main?.mediaAssetId, normalizedCategory, referenceIDs, selectedAssets],
	);
	const candidateGroups = useMemo(() => {
		const groups = new Map<string, SelectedGenerationAsset[]>();
		for (const asset of candidates) {
			const key = normalizedCategory ?? asset.resourceType ?? "other";
			const group = groups.get(key) ?? [];
			group.push(asset);
			groups.set(key, group);
		}
		return [...groups.entries()];
	}, [candidates, normalizedCategory]);

	const replace = async (assetIds: string[]) => {
		if (saving) return;
		setSaving(true);
		setError("");
		try {
			await onReplace(sectionId, assetIds);
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : "保存参考图失败，请重试");
		} finally {
			setSaving(false);
		}
	};

	const removeReference = (assetId: string) =>
		void replace(
			referenceAssets.filter((item) => item.assetId !== assetId).map((item) => item.assetId),
		);

	return (
		<div className={cn("flex items-center gap-2", className)}>
			<Button
				type="button"
				size="sm"
				variant="secondary"
				className="h-7 gap-1 rounded-sm px-2 text-xs shadow-sm"
				onClick={() => setOpen(true)}
			>
				<ImagePlus className="size-3.5" />
				副图
				{referenceAssets.length > 0 ? (
					<span className="rounded-sm bg-background/70 px-1 text-[10px]">
						{referenceAssets.length}
					</span>
				) : null}
			</Button>
			<AlertDialog open={open} onOpenChange={setOpen}>
				<AlertDialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
					<AlertDialogHeader>
						<AlertDialogTitle className="flex items-center gap-2">
							<ImagePlus className="size-4" />
							副图参考
						</AlertDialogTitle>
						<AlertDialogDescription>
							主图由当前生成结果决定，副图会与主图一起作为本段 @
							引用的参考图。正文图片自动参与本段生成，引用块图片不会自动参与。
							{bodyReferenceCount > 0 ? ` 当前正文自动参考 ${bodyReferenceCount} 张。` : ""}
						</AlertDialogDescription>
					</AlertDialogHeader>

					<section className="space-y-2">
						<p className="text-xs font-medium">当前参考组（主图优先）</p>
						<div className="flex flex-wrap gap-2">
							{main ? (
								<ReferenceChip
									src={generationAssetSource(main)}
									title={main.title ?? main.mediaAssetId ?? "主图"}
									badge="主图"
								/>
							) : null}
							{referenceAssets.map((asset, index) => (
								<ReferenceChip
									key={asset.id}
									src={
										asset.url ?? `/api/v1/media-assets/${encodeURIComponent(asset.assetId)}/content`
									}
									title={asset.title ?? asset.assetId}
									badge={`副图 ${index + 1}`}
									onRemove={() => removeReference(asset.assetId)}
								/>
							))}
							{!main && referenceAssets.length === 0 ? (
								<p className="text-xs text-muted-foreground">
									尚未选定主图或副图，生成时会回退使用本段正文图片。
								</p>
							) : null}
						</div>
					</section>

					<section className="space-y-2 border-t border-border pt-3">
						<p className="text-xs font-medium">
							{categoryDescriptor
								? `从项目已选${categoryDescriptor.label}图加入`
								: "从项目已选图片加入"}
						</p>
						{candidateGroups.length > 0 ? (
							<div className="space-y-3">
								{candidateGroups.map(([groupKey, assets]) => {
									const groupLabel =
										documentCategoryDescriptorMap[groupKey as DocumentCategory]?.label ?? "其他";
									return (
										<div key={groupKey} className="space-y-1.5">
											{!normalizedCategory ? (
												<p className="text-[11px] text-muted-foreground">{groupLabel}</p>
											) : null}
											<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
												{assets.map((asset) => (
													<button
														type="button"
														key={asset.id}
														className="flex min-w-0 items-center gap-2 rounded-sm border border-border px-2 py-1.5 text-left text-xs hover:border-primary hover:bg-muted"
														disabled={saving}
														onClick={() =>
															void replace([
																...referenceAssets.map((item) => item.assetId),
																asset.mediaAssetId ?? "",
															])
														}
													>
														{generationAssetSource(asset) ? (
															<img
																src={generationAssetSource(asset)}
																alt=""
																className="size-9 shrink-0 rounded-sm object-cover"
															/>
														) : null}
														<span className="min-w-0 truncate">{asset.title || "未命名图片"}</span>
														<ImagePlus className="ml-auto size-3.5 shrink-0" />
													</button>
												))}
											</div>
										</div>
									);
								})}
							</div>
						) : (
							<p className="text-xs text-muted-foreground">
								{categoryDescriptor
									? `暂无可加入的${categoryDescriptor.label}图；可先在该类文档生成并选为图片。`
									: "暂无可加入的项目已选图片。"}
							</p>
						)}
					</section>

					{error ? <p className="text-xs text-error-foreground">{error}</p> : null}
					{saving ? (
						<p className="flex items-center gap-1 text-xs text-muted-foreground">
							<Loader2 className="size-3 animate-spin" /> 正在保存参考图…
						</p>
					) : null}
					<AlertDialogFooter>
						<AlertDialogCancel className="rounded-sm">关闭</AlertDialogCancel>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
};

const ReferenceChip = ({
	src,
	title,
	badge,
	onRemove,
}: {
	src: string;
	title: string;
	badge: string;
	onRemove?: () => void;
}) => {
	return (
		<span className="flex max-w-56 items-center gap-2 rounded-sm border border-border px-2 py-1 text-xs">
			{src ? <img src={src} alt="" className="size-8 rounded-sm object-cover" /> : null}
			<span className="min-w-0 truncate">{title || "参考图"}</span>
			<span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
				{badge === "主图" ? <Star className="size-3" /> : null}
				{badge}
			</span>
			{onRemove ? (
				<button
					type="button"
					className="shrink-0 text-muted-foreground hover:text-error-foreground"
					aria-label={`移出参考 ${title}`}
					onClick={onRemove}
				>
					<X className="size-3.5" />
				</button>
			) : null}
		</span>
	);
};

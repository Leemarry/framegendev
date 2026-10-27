import { Loader2, Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { PhotoProvider, PhotoView } from "react-photo-view";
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
 * Section-level reference picker. The main image is owned by the
 * selected-generation asset; this component only manages secondary images.
 */
export const DocumentSectionReferenceManager = ({
	bodyReferenceCount = 0,
	category,
	className,
	documentId,
	layout = "strip",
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
	sectionId: string;
	selectedAssets: SelectedGenerationAsset[];
	referenceAssets: SectionReferenceImage[];
	onReplace: (sectionId: string, assetIds: string[]) => Promise<void>;
}) => {
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const [activeAssetId, setActiveAssetId] = useState(referenceAssets[0]?.assetId ?? "");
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
	const activeReference =
		referenceAssets.find((asset) => asset.assetId === activeAssetId) ?? referenceAssets[0];
	const activeReferenceId = activeReference?.assetId ?? "";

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
	const addReference = (assetId: string) => {
		setActiveAssetId(assetId);
		void replace([...referenceAssets.map((item) => item.assetId), assetId]);
	};

	const addDialog = (
		<AlertDialog open={open} onOpenChange={setOpen}>
			<AlertDialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
				<AlertDialogHeader>
					<AlertDialogTitle className="flex items-center gap-2">
						<Plus className="size-4" />
						添加副图参考
					</AlertDialogTitle>
					<AlertDialogDescription>
						副图会与主图一起作为本段 @
						引用的参考图。正文图片自动参与本段生成，引用块图片不会自动参与。
						{bodyReferenceCount > 0 ? ` 当前正文自动参考 ${bodyReferenceCount} 张。` : ""}
					</AlertDialogDescription>
				</AlertDialogHeader>

				<section className="space-y-2">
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
													onClick={() => addReference(asset.mediaAssetId ?? "")}
												>
													{generationAssetSource(asset) ? (
														<img
															src={generationAssetSource(asset)}
															alt=""
															className="size-9 shrink-0 rounded-sm object-cover"
														/>
													) : null}
													<span className="min-w-0 truncate">{asset.title || "未命名图片"}</span>
													<Plus className="ml-auto size-3.5 shrink-0" />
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
					className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary"
					aria-label="添加副图参考"
					title="添加副图参考"
					onClick={() => setOpen(true)}
				>
					<Plus className="size-3.5" />
					<span className="text-[9px] tracking-widest [writing-mode:vertical-rl]">副图</span>
				</button>
				{addDialog}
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
				<div className="flex shrink-0 items-center justify-between gap-1">
					<span className="text-[10px] font-medium text-muted-foreground">
						副图
						{referenceAssets.length > 0 ? ` ${referenceAssets.length}` : ""}
					</span>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-5 rounded-sm"
						aria-label="添加副图参考"
						title="添加副图参考"
						onClick={() => setOpen(true)}
					>
						<Plus className="size-3" />
					</Button>
				</div>
				<PhotoProvider>
					{activeReference ? (
						<div className="relative mt-1 min-h-0 flex-1 overflow-hidden rounded-sm border border-border bg-muted">
							<PhotoView src={referenceAssetSource(activeReference)}>
								<button
									type="button"
									className="size-full"
									aria-label="预览当前副图"
									title={activeReference.title ?? "预览当前副图"}
								>
									<img
										src={referenceAssetSource(activeReference)}
										alt={activeReference.title ?? "副图"}
										className="size-full object-cover"
										loading="lazy"
									/>
								</button>
							</PhotoView>
							<button
								type="button"
								className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-background/90 text-muted-foreground shadow-sm ring-1 ring-border hover:text-error-foreground"
								aria-label="移出当前副图"
								onClick={() => removeReference(activeReference.assetId)}
							>
								<X className="size-2.5" />
							</button>
						</div>
					) : (
						<button
							type="button"
							className="mt-1 flex min-h-0 flex-1 flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-border text-[10px] text-muted-foreground hover:border-primary hover:text-primary"
							onClick={() => setOpen(true)}
						>
							<Plus className="size-4" />
							添加副图
						</button>
					)}
					{referenceAssets.length > 0 ? (
						<div className="mt-1 flex max-h-[4.5rem] shrink-0 flex-col items-center gap-1 overflow-y-auto">
							{referenceAssets.map((asset, index) => {
								const src = referenceAssetSource(asset);
								return (
									<PhotoView key={asset.id} src={src}>
										<button
											type="button"
											className={cn(
												"size-8 shrink-0 overflow-hidden rounded-sm border bg-muted",
												asset.assetId === activeReferenceId ? "border-primary" : "border-border",
											)}
											aria-label={`预览副图 ${index + 1}`}
											title={asset.title ?? `副图 ${index + 1}`}
											onClickCapture={() => setActiveAssetId(asset.assetId)}
										>
											<img
												src={src}
												alt={asset.title ?? `副图 ${index + 1}`}
												className="size-full object-cover"
												loading="lazy"
											/>
										</button>
									</PhotoView>
								);
							})}
						</div>
					) : null}
				</PhotoProvider>
				{addDialog}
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
						<div key={asset.id} className="group relative">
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
							<button
								type="button"
								className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm ring-1 ring-border hover:text-error-foreground"
								aria-label={`移出副图 ${index + 1}`}
								onClick={() => removeReference(asset.assetId)}
							>
								<X className="size-2.5" />
							</button>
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
			{addDialog}
		</div>
	);
};

const referenceAssetSource = (asset: SectionReferenceImage) =>
	asset.url ?? `/api/v1/media-assets/${encodeURIComponent(asset.assetId)}/content`;

import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { useMemo, useState } from "react";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";

/**
 * Section-level reference manager. It deliberately lives outside the Markdown
 * body: body images participate automatically, quote-block images do not, and
 * explicit additional references are chosen here instead of beside each image.
 */
export const DocumentSectionReferenceManager = ({
	bodyReferenceCount = 0,
	documentId,
	sectionId,
	selectedAssets,
	referenceAssets,
	onReplace,
}: {
	bodyReferenceCount?: number;
	documentId: string;
	sectionId: string;
	selectedAssets: SelectedGenerationAsset[];
	referenceAssets: SectionReferenceImage[];
	onReplace: (sectionId: string, assetIds: string[]) => Promise<void>;
}) => {
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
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
					!referenceIDs.has(asset.mediaAssetId),
			),
		[main?.mediaAssetId, referenceIDs, selectedAssets],
	);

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

	return (
		<div className="rounded-sm border border-border bg-card px-3 py-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
					<ImagePlus className="size-4 shrink-0" />
					<span>
						主图 {main ? 1 : 0} 张 · 附加参考 {referenceAssets.length} 张 · 正文自动{" "}
						{bodyReferenceCount} 张
					</span>
					<span className="truncate">正文图片自动参与本段生成，引用块图片不自动参与。</span>
				</div>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() => setOpen((value) => !value)}
				>
					{open ? "收起参考图" : "管理参考图"}
				</Button>
			</div>
			{open ? (
				<div className="mt-3 space-y-3 border-t border-border pt-3">
					<div>
						<p className="mb-2 text-xs font-medium">当前参考组（主图优先）</p>
						<div className="flex flex-wrap gap-2">
							{main ? (
								<ReferenceChip
									src={generationAssetSource(main)}
									title={main.title ?? main.mediaAssetId ?? "主图"}
									badge="主图"
								/>
							) : null}
							{referenceAssets.map((asset) => (
								<ReferenceChip
									key={asset.id}
									src={
										asset.url ?? `/api/v1/media-assets/${encodeURIComponent(asset.assetId)}/content`
									}
									title={asset.title ?? asset.assetId}
									badge={`附加 ${asset.sortOrder + 1}`}
									onRemove={() =>
										void replace(
											referenceAssets
												.filter((item) => item.assetId !== asset.assetId)
												.map((item) => item.assetId),
										)
									}
								/>
							))}
							{!main && referenceAssets.length === 0 ? (
								<p className="text-xs text-muted-foreground">
									尚未选定主图或附加参考，生成时会回退使用本段正文图片。
								</p>
							) : null}
						</div>
					</div>
					{candidates.length > 0 ? (
						<div>
							<p className="mb-2 text-xs font-medium">从项目已选图片加入</p>
							<div className="flex flex-wrap gap-2">
								{candidates.map((asset) => (
									<button
										type="button"
										key={asset.id}
										className={cn(
											"flex max-w-52 items-center gap-2 rounded-sm border border-border px-2 py-1 text-left text-xs",
											"hover:border-primary hover:bg-muted",
										)}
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
												alt={asset.title}
												className="size-8 rounded-sm object-cover"
											/>
										) : null}
										<span className="min-w-0 truncate">{asset.title || "未命名图片"}</span>
										<ImagePlus className="size-3.5 shrink-0" />
									</button>
								))}
							</div>
						</div>
					) : (
						<p className="text-xs text-muted-foreground">
							暂无可加入的项目已选图片；可先在结果卡片中设为主图，再加入参考组。
						</p>
					)}
					{error ? <p className="text-xs text-error-foreground">{error}</p> : null}
					{saving ? (
						<p className="flex items-center gap-1 text-xs text-muted-foreground">
							<Loader2 className="size-3 animate-spin" /> 正在保存参考组…
						</p>
					) : null}
				</div>
			) : null}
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
			{src ? <img src={src} alt={title} className="size-8 rounded-sm object-cover" /> : null}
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

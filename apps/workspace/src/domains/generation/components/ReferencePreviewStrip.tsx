import { Flag, Music2, X } from "lucide-react";
import type React from "react";
import { PhotoProvider, PhotoView } from "react-photo-view";
import {
	softFirstFrameActionLabel,
	videoReferenceHint,
} from "@/domains/generation/lib/generation-reference-continuity";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { apiResourceURL } from "@/shared/lib/api-base";
import { cn } from "@/shared/lib/utils";

export const ReferencePreviewStrip: React.FC<{
	disabled?: boolean;
	disabledMessage?: string;
	enableImagePreview?: boolean;
	/** 被标记为“上一镜尾帧 / 本镜首帧”的那张素材 id。 */
	firstFrameAssetId?: string;
	notice?: string;
	onRemove?: (asset: MediaAsset) => void;
	onToggleFirstFrame?: (asset: MediaAsset) => void;
	referenceBadges?: Record<string, string>;
	references: MediaAsset[];
	requiresReference?: boolean;
	simple?: boolean;
	tone?: "card" | "ide";
}> = ({
	disabled,
	disabledMessage,
	enableImagePreview,
	firstFrameAssetId,
	notice,
	onRemove,
	onToggleFirstFrame,
	referenceBadges,
	references,
	requiresReference,
	simple,
	tone = "ide",
}) => {
	if (disabled) {
		return (
			<div
				className={cn(
					"rounded-sm border border-dashed border-border p-3 text-xs text-muted-foreground",
					tone === "card" ? "bg-muted" : "bg-ide-toolbar",
				)}
			>
				{disabledMessage ?? "当前模型不支持参考媒体。"}
			</div>
		);
	}

	if (references.length === 0) {
		if (!requiresReference) return null;

		return (
			<div className="rounded-sm border border-dashed border-warning-border bg-warning-surface p-3 text-xs text-warning-foreground">
				请选择至少一个参考图像或视频。
			</div>
		);
	}

	if (simple) {
		return (
			<OptionalPhotoProvider enabled={enableImagePreview}>
				<div className="flex shrink-0 flex-col gap-2">
					{notice ? <p className="text-xs text-warning-foreground">{notice}</p> : null}
					<div className="flex gap-2 overflow-x-auto pb-1">
						{references.map((asset) => (
							<ReferencePreviewItem
								key={asset.id}
								asset={asset}
								badge={referenceBadges?.[asset.id]}
								enableImagePreview={enableImagePreview}
								firstFrame={firstFrameAssetId === asset.id}
								onToggleFirstFrame={onToggleFirstFrame}
								simple
								tone={tone}
								onRemove={onRemove}
							/>
						))}
					</div>
				</div>
			</OptionalPhotoProvider>
		);
	}

	return (
		<div
			className={cn(
				"rounded-sm border border-border p-3",
				tone === "card" ? "bg-card" : "bg-ide-panel",
			)}
		>
			{notice ? <p className="mb-2 text-xs text-warning-foreground">{notice}</p> : null}
			<div className="mb-2 flex items-center justify-between gap-2">
				<p className="text-xs font-medium text-foreground">参考素材</p>
				<p className="text-xs text-muted-foreground">已选择 {references.length} 个</p>
			</div>
			<OptionalPhotoProvider enabled={enableImagePreview}>
				<div className="flex gap-2 overflow-x-auto pb-1">
					{references.map((asset) => (
						<ReferencePreviewItem
							key={asset.id}
							asset={asset}
							badge={referenceBadges?.[asset.id]}
							enableImagePreview={enableImagePreview}
							firstFrame={firstFrameAssetId === asset.id}
							onToggleFirstFrame={onToggleFirstFrame}
							tone={tone}
							onRemove={onRemove}
						/>
					))}
				</div>
			</OptionalPhotoProvider>
		</div>
	);
};

const ReferencePreviewItem: React.FC<{
	asset: MediaAsset;
	badge?: string;
	enableImagePreview?: boolean;
	firstFrame?: boolean;
	onRemove?: (asset: MediaAsset) => void;
	onToggleFirstFrame?: (asset: MediaAsset) => void;
	simple?: boolean;
	tone: "card" | "ide";
}> = ({
	asset,
	badge,
	enableImagePreview,
	firstFrame,
	onRemove,
	onToggleFirstFrame,
	simple,
	tone,
}) => {
	// 首帧衔接只对图片有意义；非图片素材连按钮都不出现，更不会被误标。
	const canToggleFirstFrame = Boolean(onToggleFirstFrame && asset.kind === "image");

	return (
		<div
			className={cn(
				"group relative shrink-0 overflow-hidden rounded-sm",
				simple ? "h-20 w-20" : "h-24 w-24 border border-border",
				"bg-muted-foreground/10",
			)}
		>
			<ReferencePreviewMedia asset={asset} enableImagePreview={enableImagePreview} />
			{badge ? (
				<div
					className={cn(
						"pointer-events-none absolute left-1 right-1 z-10",
						simple ? "bottom-1" : firstFrame ? "top-8" : "top-1",
					)}
				>
					<span className="block truncate rounded-sm bg-background/90 px-1.5 py-0.5 text-2xs font-medium text-foreground shadow-sm">
						{badge}
					</span>
				</div>
			) : null}
			{simple ? null : (
				<div
					className={cn(
						"pointer-events-none absolute inset-x-0 bottom-0 px-2 py-1",
						tone === "card" ? "bg-background/90" : "bg-ide-editor/85",
					)}
				>
					<p className="truncate text-xs text-foreground">{asset.filename}</p>
				</div>
			)}
			{canToggleFirstFrame ? (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					aria-label={firstFrame ? "取消首帧衔接" : softFirstFrameActionLabel}
					aria-pressed={firstFrame}
					title={firstFrame ? "取消首帧衔接" : softFirstFrameActionLabel}
					className={cn(
						"absolute left-1 top-1 h-6 w-6 p-0 text-2xs transition-opacity",
						// 未标记的图片只在悬停/聚焦时才露旗子，避免整条参考看起来“每张都标了首帧”。
						firstFrame
							? "bg-primary text-primary-foreground opacity-100"
							: "bg-background/90 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
						tone === "card" && !firstFrame && "border border-border",
					)}
					onClick={() => onToggleFirstFrame?.(asset)}
				>
					<Flag className="size-3" />
				</Button>
			) : null}
			{onRemove ? (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					aria-label={`移除 ${asset.filename}`}
					title={`移除 ${asset.filename}`}
					className={cn(
						"absolute right-1 top-1 h-6 w-6 p-0",
						tone === "card" ? "bg-background/90" : "bg-ide-editor/85",
					)}
					onClick={() => onRemove(asset)}
				>
					<X className="size-3" />
				</Button>
			) : null}
		</div>
	);
};

const ReferencePreviewMedia: React.FC<{
	asset: MediaAsset;
	enableImagePreview?: boolean;
}> = ({ asset, enableImagePreview }) => {
	const source = apiResourceURL(asset.url);

	if (asset.kind === "video") {
		return (
			<video
				src={source}
				muted
				preload="metadata"
				title={videoReferenceHint}
				className="size-full object-cover"
			/>
		);
	}

	if (asset.kind === "audio") {
		return (
			<div className="flex size-full flex-col items-center justify-center gap-1 bg-muted text-muted-foreground">
				<Music2 className="size-5" />
				<span className="text-2xs font-medium">音频</span>
			</div>
		);
	}

	const image = <img src={source} alt="" className="size-full object-contain" />;

	if (!enableImagePreview) return image;

	return (
		<PhotoView src={source}>
			<button
				type="button"
				className="size-full cursor-zoom-in"
				aria-label={`预览 ${asset.filename}`}
			>
				{image}
			</button>
		</PhotoView>
	);
};

const OptionalPhotoProvider: React.FC<{
	children: React.ReactNode;
	enabled?: boolean;
}> = ({ children, enabled }) =>
	enabled ? <PhotoProvider maskOpacity={0.84}>{children}</PhotoProvider> : <>{children}</>;

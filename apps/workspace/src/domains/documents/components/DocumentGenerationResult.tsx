import { useState } from "react";
import { useSWRConfig } from "swr";
import { AudioLines, ImageIcon, Loader2, RefreshCw, Star } from "lucide-react";
import { PhotoView } from "react-photo-view";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import {
	updateSelectedGenerationAsset,
	deleteSelectedGenerationAsset,
	type SectionReferenceImage,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { extractMarkdownBodyImages } from "@/domains/documents/lib/markdown-image-references";
import { DocumentSectionReferenceManager } from "./DocumentSectionReferenceManager";
import type { DocumentGenerationVersion } from "@/domains/generation/lib/document-generation-history";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import { GenerationCancelTaskButton } from "@/domains/generation/components/GenerationCancelTaskButton";
import {
	refreshSelectedGenerationAssetDependents,
	removeSelectedGenerationAssetFromCache,
} from "@/domains/generation/lib/refresh-selected-assets";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import {
	ResourceCardSelectionButton,
	ResourceAudioPreviewButton,
	resourceSelectedAudio,
} from "./DocumentResourceCards";

export const DocumentGenerationResult = ({
	projectId,
	resource,
	versions,
	partialOutputs,
	selectedAssets,
	checked,
	disabled,
	diagnostic,
	status,
	submissionError,
	onGenerate,
	onToggleChecked,
	onSelectAudio,
	onToggleAudioPreview,
	playingAudioKey,
	sectionReferenceImages = [],
	onReplaceSectionReferences,
}: {
	projectId: string;
	resource: WorkspaceDocumentResource;
	versions: DocumentGenerationVersion[];
	partialOutputs: DocumentGenerationVersion[];
	selectedAssets: SelectedGenerationAsset[];
	checked: boolean;
	disabled: boolean;
	diagnostic?: string;
	status?: ResourceGenerationStatus;
	submissionError?: string;
	onGenerate: () => void;
	onToggleChecked: () => void;
	onSelectAudio?: () => void;
	onToggleAudioPreview?: (
		audio: import("./DocumentResourceCards").DocumentResourceSelectedAudio,
	) => void;
	playingAudioKey?: string;
	sectionReferenceImages?: SectionReferenceImage[];
	onReplaceSectionReferences?: (sectionId: string, assetIds: string[]) => Promise<void>;
}) => {
	const { mutate } = useSWRConfig();
	const [previewChoice, setPreviewChoice] = useState<{ key: string; selectedId: string } | null>(
		null,
	);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const selected = selectedAssets.find(
		(asset) =>
			asset.kind === "image" &&
			asset.sourceDocumentId === resource.documentId &&
			asset.resourceId === resource.sectionId &&
			asset.resourceType === resource.type,
	);
	const selectedVersion = versions.find(
		(version) =>
			Boolean(version.assetId && version.assetId === selected?.mediaAssetId) ||
			(version.taskId === (selected?.sourceTaskId || selected?.taskId) &&
				version.slotIndex === (selected?.sourceAssetIndex ?? selected?.assetIndex)),
	);
	const selectedId = `${selected?.id ?? ""}:${selected?.mediaAssetId ?? ""}:${selected?.sourceTaskId ?? selected?.taskId ?? ""}:${selected?.sourceAssetIndex ?? selected?.assetIndex ?? ""}`;
	const preview =
		versions.find(
			(version) =>
				version.key === (previewChoice?.selectedId === selectedId ? previewChoice.key : null),
		) ?? selectedVersion;
	const index = preview ? versions.indexOf(preview) : -1;
	const current = Boolean(preview && selectedVersion?.key === preview.key);
	const src = selected ? preview?.src || generationAssetSource(selected) : "";
	const audio = resourceSelectedAudio(resource, selectedAssets);
	const bodyReferenceCount = extractMarkdownBodyImages(resource.markdown).length;
	const select = async () => {
		if (!preview || saving) return;
		setSaving(true);
		setError("");
		try {
			const result = await updateSelectedGenerationAsset(projectId, {
				kind: "image",
				resourceType: resource.type,
				resourceId: resource.sectionId,
				resourceTitle: resource.title,
				sourceDocumentId: resource.documentId,
				taskId: preview.taskId,
				assetIndex: preview.slotIndex,
				sourceTaskId: preview.taskId,
				sourceAssetIndex: preview.slotIndex,
				sourceType: "generated",
				selected: true,
			});
			if (!result.asset) throw new Error("服务器未返回选用结果，请刷新核对");
			refreshSelectedGenerationAssetDependents(projectId, result.asset, mutate);
		} catch (reason) {
			setError(
				reason && typeof reason === "object" && "message" in reason
					? String(reason.message)
					: "选用失败，请重试",
			);
		} finally {
			setSaving(false);
		}
	};
	const clearSelection = async () => {
		if (!selected || saving) return;
		setSaving(true);
		setError("");
		try {
			const result = await deleteSelectedGenerationAsset(projectId, selected.id);
			if (!result.deleted) throw new Error("主图已变化，请刷新后重试");
			try {
				await removeSelectedGenerationAssetFromCache(projectId, selected.id, mutate);
			} catch {
				setError("主图已取消，但界面刷新失败，请刷新页面核对");
			}
			refreshSelectedGenerationAssetDependents(projectId, undefined, mutate);
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : "取消主图失败，请重试");
		} finally {
			setSaving(false);
		}
	};
	return (
		<article
			data-generation-result={resource.blockId}
			className={cn("document-result-card", "border-border", checked && "ring-1 ring-primary/10")}
		>
			<div className="document-result-media">
				<div className="document-result-image">
					<ResourceCardSelectionButton
						label={resource.title}
						selected={checked}
						disabled={disabled}
						onToggle={onToggleChecked}
					/>
					{audio && onToggleAudioPreview && (
						<ResourceAudioPreviewButton
							audio={audio}
							playing={playingAudioKey === audio.key}
							onToggle={() => onToggleAudioPreview(audio)}
						/>
					)}
					{src ? (
						<PhotoView src={src}>
							<img
								src={src}
								alt={resource.title}
								className="h-full w-full cursor-zoom-in object-cover"
								loading="lazy"
							/>
						</PhotoView>
					) : (
						<div className="flex flex-col items-center gap-2 text-muted-foreground">
							<ImageIcon className="size-9" />
							<span className="text-xs">{versions.length ? "暂无主图" : "等待生成图片"}</span>
						</div>
					)}
					{onReplaceSectionReferences ? (
						<DocumentSectionReferenceManager
							bodyReferenceCount={bodyReferenceCount}
							category={resource.sourceCategory}
							documentId={resource.documentId}
							layout="overlay"
							projectId={projectId}
							referenceAssets={sectionReferenceImages}
							sectionId={resource.sectionId}
							selectedAssets={selectedAssets}
							showPrimaryBadge={current || (!preview && Boolean(selected))}
							onReplace={onReplaceSectionReferences}
						/>
					) : (
						(current || (!preview && selected)) && (
							<span className="document-result-image-badge document-result-primary">主图</span>
						)
					)}
					{status?.kind === "pending" && (
						<div
							role="status"
							className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/70 text-foreground backdrop-blur-sm"
						>
							<Loader2 className="size-7 animate-spin" />
							<span className="text-xs">
								{status.label === "排队中"
									? "排队中"
									: versions.length === 0
										? "正在生成"
										: "正在生成新版本"}
							</span>
							{/* 批量出图卡住时，能停下来的只有这一条——不牵连同批其他章节。 */}
							<GenerationCancelTaskButton size="xs" taskId={status.taskId} label="取消" />
						</div>
					)}
				</div>
			</div>
			<div className="document-result-title">
				<h3
					className="min-w-0 truncate font-semibold"
					title={`${resource.documentTitle} · ${resource.title}`}
				>
					{resource.title}
				</h3>
				<span className="shrink-0 text-muted-foreground">
					{versions.length
						? index >= 0
							? `版本 ${index + 1} / ${versions.length}`
							: `${versions.length} 个版本`
						: (status?.label ?? "未开始")}
				</span>
			</div>
			{versions.length > 0 && (
				<div className="document-result-versions">
					<div className="document-result-thumbnails">
						{versions.map((version, ordinal) => (
							<button
								type="button"
								key={version.key}
								aria-label={`查看版本 ${ordinal + 1}`}
								aria-pressed={preview?.key === version.key}
								onClick={() => setPreviewChoice({ key: version.key, selectedId })}
								className={cn(
									"document-result-thumbnail",
									preview?.key === version.key ? "border-primary" : "border-transparent",
								)}
							>
								<img
									src={version.src}
									alt={`版本 ${ordinal + 1}`}
									className="size-full object-cover"
									loading="lazy"
								/>
							</button>
						))}
					</div>
				</div>
			)}
			{partialOutputs.length > 0 && (
				<div className="px-3 pt-3">
					<p className="mb-2 text-xs text-warning-foreground">未完成任务留下的图片（不计入版本）</p>
					<div className="flex gap-2 overflow-x-auto">
						{partialOutputs.map((output) => (
							<PhotoView key={output.key} src={output.src}>
								<img
									src={output.src}
									alt="未完成任务的图片"
									className="size-12 shrink-0 cursor-zoom-in rounded-md object-cover"
								/>
							</PhotoView>
						))}
					</div>
				</div>
			)}
			<div className="document-result-controls">
				{diagnostic && <p className="text-xs text-warning-foreground">{diagnostic}</p>}
				{(error || submissionError || status?.kind === "failed") && (
					<p role="alert" className="text-xs text-error-foreground">
						{error || submissionError || status?.message || "生成失败"}
					</p>
				)}
				<div className="document-result-actions">
					<Button size="sm" variant="outline" disabled={disabled} onClick={onGenerate}>
						<RefreshCw className="size-3.5" />
						{versions.length || selected ? "重新生成" : "生成图片"}
					</Button>
					{selected && (current || !preview) && (
						<Button
							size="sm"
							variant="outline"
							disabled={saving}
							onClick={() => void clearSelection()}
						>
							<Star className="size-3.5" />
							{saving ? "正在保存…" : "取消主图"}
						</Button>
					)}
					{!current && (
						<Button
							size="sm"
							variant="outline"
							disabled={!preview || saving}
							onClick={() => void select()}
						>
							<Star className="size-3.5" />
							{saving ? "正在保存…" : "设为主图"}
						</Button>
					)}
					{onSelectAudio && (
						<Button size="sm" variant="outline" onClick={onSelectAudio}>
							<AudioLines className="size-3.5" />
							选择音频
						</Button>
					)}
				</div>
			</div>
		</article>
	);
};

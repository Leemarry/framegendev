import { useState } from "react";
import { useSWRConfig } from "swr";
import { Check, Copy, ImageIcon, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { PhotoView } from "react-photo-view";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import {
	updateSelectedGenerationAsset,
	type SectionReferenceImage,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { extractMarkdownBodyImages } from "@/domains/documents/lib/markdown-image-references";
import { DocumentSectionReferenceManager } from "./DocumentSectionReferenceManager";
import type { DocumentGenerationVersion } from "@/domains/generation/lib/document-generation-history";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import { refreshSelectedGenerationAssetDependents } from "@/domains/generation/lib/refresh-selected-assets";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";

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
	onGenerate: (instruction: string) => void;
	sectionReferenceImages?: SectionReferenceImage[];
	onReplaceSectionReferences?: (sectionId: string, assetIds: string[]) => Promise<void>;
}) => {
	const { mutate } = useSWRConfig();
	const [previewKey, setPreviewKey] = useState<string | null>(null);
	const [regenerating, setRegenerating] = useState(false);
	const [instruction, setInstruction] = useState("");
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
			version.taskId === (selected?.sourceTaskId || selected?.taskId) &&
			version.slotIndex === (selected?.sourceAssetIndex ?? selected?.assetIndex),
	);
	const preview =
		versions.find((version) => version.key === previewKey) ?? selectedVersion ?? versions.at(-1);
	const index = preview ? versions.indexOf(preview) : -1;
	const current = Boolean(preview && selectedVersion?.key === preview.key);
	const src = preview?.src || (selected ? generationAssetSource(selected) : "");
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
	return (
		<article
			data-generation-result={src ? resource.blockId : undefined}
			className={cn("document-result-card", "border-border", checked && "ring-1 ring-primary/10")}
		>
			<div className="document-result-media">
				<div className="document-result-image">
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
							<span className="text-xs">等待生成图片</span>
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
								{versions.length === 0 ? "正在生成" : "正在生成新版本"}
							</span>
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
					{versions.length ? `版本 ${index + 1} / ${versions.length}` : (status?.label ?? "未开始")}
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
								onClick={() => setPreviewKey(version.key)}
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
					<Button
						size="sm"
						variant="outline"
						className={cn(
							"document-result-regenerate",
							!current && "border-primary/20 bg-primary/10 text-primary",
							regenerating && "bg-primary text-primary-foreground",
						)}
						disabled={disabled}
						aria-expanded={regenerating}
						onClick={() => setRegenerating(!regenerating)}
					>
						<RefreshCw className="size-3.5" />
						{src ? "重新生成" : "生成图片"}
					</Button>
					{!current && (
						<Button
							size="sm"
							variant="outline"
							className="document-result-select"
							disabled={!preview || saving}
							onClick={() => void select()}
						>
							{saving ? "正在保存…" : "设为主图"}
						</Button>
					)}
				</div>
				{regenerating && (
					<div className="document-regenerate-panel">
						<div className="document-regenerate-heading">
							<div>
								<h4 className="font-semibold">重新生成</h4>
								<p className="text-muted-foreground">生成结果将追加到历史版本</p>
							</div>
							<button
								type="button"
								aria-label="关闭重新生成"
								onClick={() => setRegenerating(false)}
								className="document-regenerate-close"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="document-regenerate-source">
							<Copy className="size-3 text-primary" />
							关联段落<strong className="ml-auto truncate text-foreground">{resource.title}</strong>
						</div>
						<label className="document-regenerate-label">
							补充修改要求
							<textarea
								value={instruction}
								onChange={(event) => setInstruction(event.target.value)}
								placeholder="例如：保留材质，改为正面视角"
								className="document-regenerate-prompt"
							/>
						</label>
						<p className="document-regenerate-options">
							<Check className="size-3 text-success-foreground" />
							保留历史版本
						</p>
						<Button
							size="sm"
							className="document-regenerate-confirm"
							disabled={disabled}
							onClick={() => onGenerate(instruction)}
						>
							<Sparkles className="size-3.5" />
							生成新版本
						</Button>
					</div>
				)}
			</div>
		</article>
	);
};

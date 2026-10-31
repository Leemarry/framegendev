import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef } from "react";
import { DocumentAutomationRunSummary } from "./DocumentAutomationRunSummary";
import { DocumentBatchToolbar } from "./DocumentBatchToolbar";
import { Check, Copy, ImageIcon, Settings2, X } from "lucide-react";
import { PhotoProvider } from "react-photo-view";
import "react-photo-view/dist/react-photo-view.css";
import type { MarkdownDocument } from "@/domains/documents/stores";
import { documentCategoryDescriptorMap } from "@/domains/documents/lib/categories";
import { imageSpecPromptIdForCategory } from "@/domains/documents/lib/image-spec-prompts";
import { generationPreferenceCategory } from "@/domains/generation/lib/generation-preference-category";
import { automationProfileForCategory } from "@/domains/documents/lib/automation-stages";
import { useDocumentGeneration } from "@/domains/documents/hooks/useDocumentGeneration";
import { documentGenerationVersions } from "@/domains/generation/lib/document-generation-history";
import { sectionAutomationRun } from "@/domains/generation/lib/section-automation-run";
import { BatchGenerationSettingsDialog } from "@/domains/generation/components/BatchGenerationSettingsDialog";
import { Button } from "@/shared/components/ui/button";
import { TooltipProvider } from "@/shared/components/ui/tooltip";
import { DocumentGenerationResult } from "./DocumentGenerationResult";
import { useDocumentResourceAudioPreview } from "@/domains/documents/hooks/useDocumentResourceAudioPreview";
import {
	useDocumentGenerationStore,
	documentGenerationScope,
} from "@/domains/documents/stores/document-generation";
import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";
import { documentResourceToSectionContext } from "@/domains/generation/lib/section-batch-requests";

export const DocumentResourcePanel = ({
	projectId,
	document,
	onClose,
	open,
	onOpen,
	toolbarTarget,
	autoOpen = true,
}: {
	projectId: string;
	document: MarkdownDocument;
	onClose: () => void;
	open: boolean;
	onOpen: () => void;
	toolbarTarget?: HTMLDivElement | null;
	/** 评论栏占用右侧位置时暂停自动展开，避免新结果把评论顶掉。 */
	autoOpen?: boolean;
}) => {
	const controller = useDocumentGeneration(projectId, document);
	const { state, resources, eligible, tasks } = controller;
	const audioPreview = useDocumentResourceAudioPreview(open);
	const openGeneration = useMediaGenerationStore((store) => store.open);
	const locked = state.submitting || state.uncertain;
	const descriptor = document.category
		? documentCategoryDescriptorMap[document.category]
		: undefined;
	const tasksBySection = useMemo(() => {
		const grouped = new Map<string, typeof tasks>();
		for (const task of tasks) {
			if (task.projectId !== projectId || task.documentId !== document.id || !task.sectionId)
				continue;
			const group = grouped.get(task.sectionId) ?? [];
			group.push(task);
			grouped.set(task.sectionId, group);
		}
		return grouped;
	}, [tasks, projectId, document.id]);
	const failedIds = resources
		.filter(
			(resource) =>
				eligible.includes(resource.blockId) &&
				(controller.statusFor(resource.blockId)?.kind === "failed" ||
					[...state.receipts]
						.reverse()
						.flatMap((receipt) => receipt.items)
						.find((item) => item.id === resource.id)?.status === "failed"),
		)
		.map((resource) => resource.blockId);
	const lastReceipt = state.receipts.at(-1);
	const results = resources.map((resource) => ({
		resource,
		versions: documentGenerationVersions(
			tasksBySection.get(resource.sectionId) ?? [],
			projectId,
			document.id,
			resource.sectionId,
		),
		partialOutputs: documentGenerationVersions(
			tasksBySection.get(resource.sectionId) ?? [],
			projectId,
			document.id,
			resource.sectionId,
			"partial",
		),
		status: controller.statusFor(resource.sectionId),
		submissionError: [...state.receipts]
			.reverse()
			.flatMap((receipt) => receipt.items)
			.find((item) => item.id === resource.id)?.error,
	}));
	const completedCount = results.filter(({ versions }) => versions.length > 0).length;
	// This panel is keyed by document in WritingWorkspace. Remember observed work
	// across polling so closing it stays effective until new work arrives.
	const observedGenerations = useRef(new Set<string>());
	const generationKeys = [
		...results.flatMap(({ versions, partialOutputs, status }) => [
			...versions.map((version) => `output:${version.key}`),
			...partialOutputs.map((version) => `partial:${version.key}`),
			...(status?.kind === "pending" ? [`pending:${status.taskId}`] : []),
		]),
		...controller.selected.assets
			.filter(
				(asset) =>
					asset.sourceDocumentId === document.id &&
					asset.kind === "image" &&
					resources.some((resource) => resource.sectionId === asset.resourceId),
			)
			.map(
				(asset) =>
					`selected:${asset.id}:${asset.sourceTaskId ?? asset.taskId ?? ""}:${asset.sourceAssetIndex ?? asset.assetIndex}:${asset.url ?? ""}`,
			),
	];
	useEffect(() => {
		const hasNewGeneration = generationKeys.some((key) => !observedGenerations.current.has(key));
		for (const key of generationKeys) observedGenerations.current.add(key);
		if (autoOpen && hasNewGeneration && !open) onOpen();
	}, [autoOpen, generationKeys, onOpen, open]);
	const automationProfile = automationProfileForCategory(document.category);
	const automationRun = useMemo(
		() =>
			sectionAutomationRun({
				documentId: document.id,
				outputKind: automationProfile.outputKind ?? "image",
				projectId,
				sectionIds: resources.map((resource) => resource.sectionId),
				selectedAssets: controller.selected.assets,
				tasks,
			}),
		[
			automationProfile.outputKind,
			controller.selected.assets,
			document.id,
			projectId,
			resources,
			tasks,
		],
	);
	return (
		<>
			{open && (
				<aside
					aria-label="图片资源预览"
					className="document-resource-panel"
					data-generation-results-scroll=""
				>
					<div className="document-resource-top">
						<header className="document-resource-header">
							<div className="flex-1">
								<p className="document-resource-eyebrow">段落图片</p>
								<h2 className="document-resource-heading">
									生成结果{" "}
									<span className="document-resource-count">
										{results.length > completedCount
											? `${completedCount} / ${results.length}`
											: completedCount}
									</span>
								</h2>
							</div>
							{results.length > 0 &&
								results.every(
									({ status, versions }) =>
										versions.length > 0 && (!status || status.kind === "completed"),
								) && (
									<span className="document-resource-status">
										<Check className="size-3" />
										已完成
									</span>
								)}
							<div className="document-resource-utilities">
								<Button
									size="icon"
									variant="ghost"
									className="size-7"
									aria-label="生成设置"
									disabled={locked}
									onClick={controller.adjust}
								>
									<Settings2 className="size-4" />
								</Button>
								<Button
									size="icon"
									variant="ghost"
									className="size-7"
									aria-label="关闭资源栏"
									onClick={onClose}
								>
									<X className="size-4" />
								</Button>
							</div>
						</header>
						<div className="document-resource-notices">
							{automationProfile.generates && (
								<DocumentAutomationRunSummary
									run={automationRun}
									disabled={locked}
									onRetryFailed={(sectionIds) => controller.start(sectionIds)}
								/>
							)}
							<details className="document-resource-tip">
								<summary className="flex cursor-pointer list-none items-center gap-2">
									<Copy className="size-3.5 text-primary" />
									图片与左侧 Markdown 段落保持关联
								</summary>
								<p className="pt-3 leading-relaxed">
									每个实体生成一个视图；新生成成功后会替换主图，历史图片仍保留。主图表示当前选用，尚不代表已定稿。
								</p>
								<p className="pt-2 font-medium">怎么写才出好图</p>
								<p className="pt-1 leading-relaxed">
									一册对应一集、幕或章，最多 50 个实体；用二级标题命名实体。{descriptor?.guidance}
									三级标题表示变体，暂用单项生成处理。
								</p>
							</details>

							{failedIds.length > 0 && (
								<Button
									size="sm"
									variant="outline"
									disabled={locked}
									onClick={() => controller.start(failedIds)}
								>
									仅重试失败项 {failedIds.length}
								</Button>
							)}
							{lastReceipt && (
								<p role="status" className="text-xs text-muted-foreground">
									最近批次：{lastReceipt.total} 项，已受理 {lastReceipt.accepted}，未受理{" "}
									{lastReceipt.failed}。执行状态见各资源卡。
								</p>
							)}
							{state.error && (
								<p role="alert" className="text-xs text-error-foreground">
									{state.error}
								</p>
							)}
							{state.uncertain && (
								<Button
									size="sm"
									variant="outline"
									onClick={() => controller.patch({ uncertain: false, error: undefined })}
								>
									已核对创作台任务，解除提交保护
								</Button>
							)}
						</div>
					</div>
					<div className="document-results-list">
						{controller.feed.isLoading && (
							<p role="status" className="text-sm text-muted-foreground">
								正在读取文档资源…
							</p>
						)}
						{(controller.feed.error || controller.history.error || controller.selected.error) && (
							<div role="alert" className="text-sm text-error-foreground">
								资源或任务历史读取失败，已保留现有显示。
								<Button
									size="sm"
									variant="ghost"
									onClick={() => {
										void controller.feed.mutate((data) => data, { throwOnError: false });
										void controller.history.mutate((data) => data, { throwOnError: false });
										void controller.selected.mutate((data) => data, { throwOnError: false });
									}}
								>
									重试
								</Button>
							</div>
						)}
						{controller.history.isValidating && (
							<p role="status" className="text-xs text-muted-foreground">
								正在核对任务历史，版本总数以读取完成后为准…
							</p>
						)}
						{!controller.feed.isLoading &&
							!controller.feed.error &&
							!controller.history.isLoading &&
							!controller.history.error &&
							!controller.selected.isLoading &&
							!controller.selected.error &&
							results.length === 0 && (
								<div className="document-resource-empty">
									<div className="document-empty-illustration" aria-hidden="true">
										<div>
											<ImageIcon size={32} />
										</div>
									</div>
									<strong>还没有生成的资源</strong>
									<p>
										勾选文档中的标题段落，然后点击批量生成
										<br />
										图片将在这里与段落保持关联
									</p>
								</div>
							)}
						<TooltipProvider>
							<PhotoProvider>
								{results.map(({ resource, versions, partialOutputs, status, submissionError }) => (
									<DocumentGenerationResult
										key={resource.id}
										projectId={projectId}
										resource={resource}
										versions={versions}
										partialOutputs={partialOutputs}
										selectedAssets={controller.selected.assets}
										checked={state.checked.includes(resource.blockId)}
										disabled={
											locked ||
											!eligible.includes(resource.blockId) ||
											!controller.history.data ||
											Boolean(
												controller.history.error ||
												controller.feed.error ||
												controller.selected.error,
											)
										}
										diagnostic={controller.diagnostics.get(resource.blockId)}
										status={status}
										submissionError={submissionError}
										sectionReferenceImages={
											controller.sectionReferences?.assets.filter(
												(asset) =>
													asset.documentId === resource.documentId &&
													asset.sectionId === resource.sectionId,
											) ?? []
										}
										onReplaceSectionReferences={
											controller.sectionReferences?.replaceSectionReferences
										}
										playingAudioKey={audioPreview.playingAudioKey}
										onToggleAudioPreview={audioPreview.toggleAudioPreview}
										onToggleChecked={() =>
											useDocumentGenerationStore
												.getState()
												.toggle(documentGenerationScope(projectId, document.id), resource.blockId)
										}
										onGenerate={() =>
											openGeneration({
												kind: "image",
												projectId,
												section: documentResourceToSectionContext(resource),
												statusResourceKey: resource.id,
											})
										}
										onSelectAudio={
											resource.type === "character"
												? () =>
														openGeneration({
															kind: "audio",
															projectId,
															section: documentResourceToSectionContext(resource),
															selectedAssetResourceType: resource.type,
															statusResourceKey: resource.id,
														})
												: undefined
										}
									/>
								))}
							</PhotoProvider>
						</TooltipProvider>
					</div>
				</aside>
			)}
			{toolbarTarget &&
				createPortal(
					<DocumentBatchToolbar controller={controller} onGenerate={onOpen} />,
					toolbarTarget,
				)}
			<BatchGenerationSettingsDialog
				imageSpecPromptId={imageSpecPromptIdForCategory(document.category)}
				kind="image"
				preferenceCategory={generationPreferenceCategory(document.category)}
				projectId={projectId}
				open={controller.settingsOpen}
				selectedCount={controller.intent.ids.length}
				onOpenChange={controller.setSettingsOpen}
				settingsOnly={controller.settingsOnly}
				onConfirm={(settings) => {
					if (controller.settingsOnly) controller.setSettingsOpen(false);
					else void controller.submit(settings);
				}}
			/>
		</>
	);
};

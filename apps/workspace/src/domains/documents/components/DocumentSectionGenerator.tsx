import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import type {
	GenerationAsset,
	GenerationKind,
	GenerationMessageResponse,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import {
	getSelectedGenerationAssets,
	selectedGenerationAssetsQueryKey,
} from "@/domains/generation/api/generation";
import type { MediaAsset } from "@/domains/workspace/api/media";
import type { ProjectAsset } from "@/domains/workspace/api/project-assets";
import { DocumentMentionHoverPopover } from "@/domains/documents/components/DocumentMentionHoverPopover";
import { DocumentSectionReferenceManager } from "@/domains/documents/components/DocumentSectionReferenceManager";
import { createDocumentMentionExtension } from "@/domains/documents/components/extensions/document-mention";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import {
	buildDocumentBodyPreviewReferences,
	buildMentionPreviewReferences,
	buildMentionReferenceInputs,
	extractDocumentImageAssets,
	filterMentionReferenceMedia,
	resolveMentionPayloadWithSelectedAssets,
	type MentionPreviewReferences,
	uniqueResolvedMention,
} from "@/domains/documents/lib/mention-generation-references";
import {
	MediaGenerationWorkspace,
	type MediaGenerationWorkspaceViewMode,
	type PromptOptimizeDelegate,
} from "@/domains/generation/components/MediaGenerationWorkspace";
import { selectedGenerationAssetKeysForSection } from "@/domains/generation/lib/selected-asset-keys";
import { useSectionReferenceImages } from "@/domains/generation/hooks/useSectionReferenceImages";
import { useSectionGenerationActivity } from "@/domains/generation/hooks/useSectionGenerationActivity";
import { sectionGenerationActivityOf } from "@/domains/generation/lib/section-generation-activity";
import { PromptEditor, type PromptEditorProps } from "@/domains/generation/components/PromptEditor";
import { parseMentionsFromMarkdown } from "@/domains/documents/lib/mention-resolver";
import { useDocumentSectionGenerationContext } from "@/domains/documents/components/useDocumentSectionGenerationContext";
import { type MarkdownDocument, useDocumentsStore } from "@/domains/documents/stores";
import { resolveSectionGenerationReferences } from "@/domains/documents/lib/section-generation-references";

export interface DocumentSectionGeneratorProps {
	kind?: GenerationKind;
	section: MarkdownSectionContext;
	selectedAssetKeys?: string[];
	materialLibraryImportOpen?: boolean;
	showMaterialLibraryImportCard?: boolean;
	projectId?: string;
	promptDraft?: string;
	onPromptDraftChange?: (prompt: string) => void;
	resolveLatestSection?: boolean;
	/** 优化交给弹窗层执行，切角色不中断。 */
	promptOptimizeDelegate?: PromptOptimizeDelegate;
	promptOptimizeTargetKey?: string;
	onGenerationComplete: (
		pendingId: string,
		assets: GenerationAsset[],
		sourceTaskId: string,
	) => void;
	onGenerationError: (pendingId: string) => void;
	onGenerationResponse?: (pendingId: string, response: GenerationMessageResponse) => void;
	onGenerationStart: (pendingId: string, prompt: string) => void;
	onHistoryCountChange?: (count: number) => void;
	onMaterialLibraryImportOpenChange?: (open: boolean) => void;
	onAssetSelectionPersisted?: () => void;
	onOpenReferenceGeneration?: (section: MarkdownSectionContext) => void;
	onToggleAsset?: (asset: GenerationAsset, selected: boolean) => void;
	onViewModeChange?: (viewMode: MediaGenerationWorkspaceViewMode) => void;
	selectedGenerationAssets?: SelectedGenerationAsset[];
	viewMode?: MediaGenerationWorkspaceViewMode;
}

const emptySelectedGenerationAssets: SelectedGenerationAsset[] = [];

const mentionSearchMarkdown = (sourceMarkdown: string, promptMarkdown: string) =>
	promptMarkdown.trim() ? `${sourceMarkdown}\n\n${promptMarkdown}` : "";

export const DocumentSectionGenerator: React.FC<DocumentSectionGeneratorProps> = ({
	kind = "image",
	materialLibraryImportOpen,
	showMaterialLibraryImportCard,
	onGenerationComplete,
	onGenerationError,
	onGenerationResponse,
	onGenerationStart,
	onHistoryCountChange,
	onMaterialLibraryImportOpenChange,
	onAssetSelectionPersisted,
	onOpenReferenceGeneration,
	onToggleAsset,
	onViewModeChange,
	projectId,
	promptDraft,
	onPromptDraftChange,
	promptOptimizeDelegate,
	promptOptimizeTargetKey,
	resolveLatestSection = true,
	section,
	selectedAssetKeys,
	selectedGenerationAssets,
	viewMode,
}) => {
	const generationKind = kind;
	const {
		activeSection,
		allAssets,
		allDocuments,
		conversationScopeId,
		documentCategory,
		documentContext,
		historyScopeId,
		modelPreferenceScopeId,
		normalizedProjectId,
		notificationTarget,
		projectConversation,
		sectionId,
		taskType,
	} = useDocumentSectionGenerationContext({
		kind: generationKind,
		projectId,
		resolveLatestSection,
		section,
	});
	const [removedMentionMediaKeys, setRemovedMentionMediaKeys] = useState<string[]>([]);
	const removedMentionMediaKeySet = useMemo(
		() => new Set(removedMentionMediaKeys),
		[removedMentionMediaKeys],
	);
	const mediaAssets = useDocumentsMediaAssets();
	const bodyReferencePreview = useMemo(
		() =>
			buildDocumentBodyPreviewReferences(
				activeSection.documentId,
				activeSection.markdown,
				mediaAssets,
			),
		[activeSection.documentId, activeSection.markdown, mediaAssets],
	);
	const latestMentionPreviewRef = useRef<MentionPreviewReferences>({
		assetMediaKeys: {},
		assetMentionKeys: {},
		badges: {},
		references: [],
	});
	const shouldLoadSelectedGenerationAssets =
		selectedGenerationAssets === undefined && Boolean(normalizedProjectId);
	const {
		data: selectedGenerationAssetsData,
		error: selectedAssetsError,
		isLoading: selectedAssetsLoading,
	} = useSWR(
		shouldLoadSelectedGenerationAssets
			? selectedGenerationAssetsQueryKey(normalizedProjectId)
			: null,
		() => getSelectedGenerationAssets(normalizedProjectId),
	);
	const mentionSelectedGenerationAssets =
		selectedGenerationAssets ??
		selectedGenerationAssetsData?.assets ??
		emptySelectedGenerationAssets;
	const referenceSelectedGenerationAssets = useMemo(
		() =>
			generationKind === "image"
				? mentionSelectedGenerationAssets.filter((asset) => asset.kind === "image")
				: mentionSelectedGenerationAssets,
		[generationKind, mentionSelectedGenerationAssets],
	);
	const { assetsBySection: sectionReferenceImagesBySection, replaceSectionReferences } =
		useSectionReferenceImages(normalizedProjectId, activeSection.documentId);
	// 生成活动（含外面发起的批量）按 section 查：弹窗里看到「生成中」，和资源栏是同一件事。
	const sectionActivity = useSectionGenerationActivity({
		kind: generationKind,
		projectId: normalizedProjectId,
	});
	const activeSectionGenerationActivity = sectionGenerationActivityOf(
		sectionActivity,
		activeSection.documentId,
		activeSection.blockId,
	);
	const projectReferences = useSectionReferenceImages(normalizedProjectId);
	const activeSectionReferenceImages = useMemo(
		() => sectionReferenceImagesBySection.get(activeSection.blockId) ?? [],
		[activeSection.blockId, sectionReferenceImagesBySection],
	);
	const resolvedSelectedAssetKeys = useMemo(
		() =>
			selectedAssetKeys ??
			selectedGenerationAssetKeysForSection(
				mentionSelectedGenerationAssets,
				activeSection,
				generationKind,
			),
		[activeSection, generationKind, mentionSelectedGenerationAssets, selectedAssetKeys],
	);
	const ownReferences = useMemo(
		() =>
			resolveSectionGenerationReferences(activeSection, generationKind, {
				allDocuments,
				allAssets,
				selectedGenerationAssets: referenceSelectedGenerationAssets,
				sectionReferenceImages: projectReferences.assets,
			}),
		[
			activeSection,
			generationKind,
			allDocuments,
			allAssets,
			referenceSelectedGenerationAssets,
			projectReferences.assets,
		],
	);
	const validateSectionGeneration = useCallback(() => {
		const current = useDocumentsStore
			.getState()
			.documents.find((document) => document.id === activeSection.documentId);
		if (!current || current.isDirty || current.saveConflict)
			return "正文尚未保存或存在冲突，请保存后再生成";
		if (
			projectReferences.error ||
			projectReferences.isLoading ||
			selectedAssetsError ||
			(shouldLoadSelectedGenerationAssets && selectedAssetsLoading)
		)
			return "参考素材尚未读取成功，请重试";
		return null;
	}, [
		activeSection.documentId,
		projectReferences.error,
		projectReferences.isLoading,
		selectedAssetsError,
		selectedAssetsLoading,
		shouldLoadSelectedGenerationAssets,
	]);

	const resolveAllMentionsFromPrompt = useCallback(
		(promptMarkdown: string) =>
			parseMentionsFromMarkdown(mentionSearchMarkdown(activeSection.markdown, promptMarkdown))
				.map((reference) =>
					resolveMentionPayloadWithSelectedAssets(
						reference,
						allDocuments,
						allAssets,
						referenceSelectedGenerationAssets,
						projectReferences.assets,
					),
				)
				.filter(uniqueResolvedMention),
		[
			activeSection.markdown,
			projectReferences.assets,
			allAssets,
			allDocuments,
			referenceSelectedGenerationAssets,
		],
	);
	const resolveActiveMentionsFromPrompt = useCallback(
		(promptMarkdown: string) =>
			resolveAllMentionsFromPrompt(promptMarkdown).map((mention) =>
				filterMentionReferenceMedia(mention, removedMentionMediaKeySet),
			),
		[removedMentionMediaKeySet, resolveAllMentionsFromPrompt],
	);
	const getMentionPreview = useCallback(
		(promptMarkdown: string) => {
			const mentions = resolveActiveMentionsFromPrompt(promptMarkdown);
			const ownPreview = buildMentionPreviewReferences(ownReferences.mentions, mediaAssets);
			const preview = buildMentionPreviewReferences(
				[...ownReferences.mentions, ...mentions],
				mediaAssets,
			);
			for (const asset of ownPreview.references) {
				preview.badges[asset.id] =
					ownReferences.source === "body" ? "本段图片自动参考" : "本段主图／副图自动参考";
				delete preview.assetMediaKeys[asset.id];
			}
			const mergedPreview = preview;

			latestMentionPreviewRef.current = mergedPreview;

			return { mentions, preview: mergedPreview };
		},
		[ownReferences, mediaAssets, resolveActiveMentionsFromPrompt],
	);
	const getMentionReferenceInputs = useCallback(
		(promptMarkdown: string) =>
			buildMentionReferenceInputs(
				[...ownReferences.mentions, ...resolveActiveMentionsFromPrompt(promptMarkdown)],
				{
					includeSelectedAudios: generationKind === "video",
				},
			),
		[generationKind, ownReferences, resolveActiveMentionsFromPrompt],
	);
	const removePreviewReferenceAsset = useCallback((asset: MediaAsset) => {
		const mediaKey = latestMentionPreviewRef.current.assetMediaKeys[asset.id];
		if (!mediaKey) return;

		setRemovedMentionMediaKeys((current) =>
			current.includes(mediaKey) ? current : [...current, mediaKey],
		);
	}, []);
	useEffect(() => {
		setRemovedMentionMediaKeys([]);
	}, [activeSection.blockId, activeSection.documentId, activeSection.markdown]);

	return (
		<div className="flex h-full min-h-0 flex-col gap-2">
			{generationKind === "image" && normalizedProjectId ? (
				<DocumentSectionReferenceManager
					bodyReferenceCount={bodyReferencePreview.length}
					category={documentCategory}
					documentId={activeSection.documentId}
					projectId={normalizedProjectId}
					referenceAssets={activeSectionReferenceImages}
					sectionId={activeSection.blockId}
					selectedAssets={mentionSelectedGenerationAssets}
					onReplace={replaceSectionReferences}
				/>
			) : null}
			<MediaGenerationWorkspace
				promptOptimizeDelegate={promptOptimizeDelegate}
				promptOptimizeTargetKey={promptOptimizeTargetKey}
				validatePrompt={validateSectionGeneration}
				kind={generationKind}
				defaultHistorySourceLabel={
					sectionGenerationWorkspaceCopy[generationKind].historySourceLabel
				}
				emptyResultText={sectionGenerationWorkspaceCopy[generationKind].emptyResultText}
				assetTitle={activeSection.headingText}
				conversationId={projectConversation?.conversationId}
				conversationScopeId={conversationScopeId}
				conversationTitle={projectConversation?.conversationTitle}
				documentContext={documentContext}
				historyScopeId={historyScopeId}
				sectionId={sectionId}
				sectionGenerationActivity={activeSectionGenerationActivity}
				taskType={taskType}
				initialPrompt={activeSection.prompt}
				promptDraft={promptDraft}
				onPromptDraftChange={onPromptDraftChange}
				modelPreferenceScopeId={modelPreferenceScopeId}
				materialLibraryImportOpen={materialLibraryImportOpen}
				showMaterialLibraryImportCard={showMaterialLibraryImportCard}
				notificationTarget={notificationTarget}
				projectId={normalizedProjectId || undefined}
				// Section history is keyed by (project, document, section), so pull tasks
				// project-wide and let the section scope filter narrow them. This surfaces
				// assets the agent generated in its own conversation, matching the
				// "已生成 N 张" count on the resource card.
				projectHistory={Boolean(normalizedProjectId)}
				promptPlaceholder={sectionGenerationWorkspaceCopy[generationKind].promptPlaceholder}
				extraReferenceAssetIds={(prompt) => getMentionReferenceInputs(prompt).assetIds}
				extraReferenceBindings={(prompt) => getMentionReferenceInputs(prompt).bindings}
				extraReferenceUrls={(prompt) => getMentionReferenceInputs(prompt).urls}
				referenceBadges={(prompt) => getMentionPreview(prompt).preview.badges}
				referencePreviewAssets={(prompt) => getMentionPreview(prompt).preview.references}
				renderPromptEditor={(props) => (
					<PromptMentionEditor
						{...props}
						allAssets={allAssets}
						allDocuments={allDocuments}
						onGenerateReference={onOpenReferenceGeneration}
						projectId={normalizedProjectId || undefined}
						selectedGenerationAssets={referenceSelectedGenerationAssets}
					/>
				)}
				selectedAssetKeys={resolvedSelectedAssetKeys}
				selectedGenerationAssets={mentionSelectedGenerationAssets.filter(
					(asset) =>
						asset.kind === generationKind &&
						asset.resourceId === activeSection.blockId &&
						(!asset.sourceDocumentId || asset.sourceDocumentId === activeSection.documentId),
				)}
				selectedAssetKeysPersisted={selectedAssetKeys === undefined}
				selectedAssetResourceId={activeSection.blockId}
				selectedAssetSourceDocumentId={activeSection.documentId}
				selectedAssetTitle={activeSection.headingText}
				submitLabel={sectionGenerationWorkspaceCopy[generationKind].submitLabel}
				uploadIdPrefix="section-generation"
				onAssetSelectionPersisted={onAssetSelectionPersisted}
				onGenerationComplete={onGenerationComplete}
				onGenerationError={onGenerationError}
				onGenerationResponse={onGenerationResponse}
				onGenerationStart={onGenerationStart}
				onHistoryCountChange={onHistoryCountChange}
				onMaterialLibraryImportOpenChange={onMaterialLibraryImportOpenChange}
				onRemoveReferencePreview={removePreviewReferenceAsset}
				onToggleAsset={onToggleAsset}
				onViewModeChange={onViewModeChange}
				viewMode={viewMode}
			/>
		</div>
	);
};

const sectionGenerationWorkspaceCopy: Record<
	GenerationKind,
	{
		emptyResultText: string;
		historySourceLabel: string;
		promptPlaceholder: string;
		submitLabel: string;
	}
> = {
	audio: {
		emptyResultText: "生成后会在这里显示可试听的语音素材。",
		historySourceLabel: "文章语音",
		promptPlaceholder: "输入要合成的语音文案、语气、角色声线和节奏",
		submitLabel: "生成语音",
	},
	image: {
		emptyResultText: "生成后会在这里显示可选用的章节插图。",
		historySourceLabel: "文章生成",
		promptPlaceholder: "描述要放入当前章节的视觉素材",
		submitLabel: "生成插图",
	},
	text: {
		emptyResultText: "生成后会在这里显示文本结果。",
		historySourceLabel: "文章文本",
		promptPlaceholder: "描述要生成或改写的文本内容",
		submitLabel: "生成文本",
	},
	video: {
		emptyResultText: "生成后会在这里显示可预览的视频素材。",
		historySourceLabel: "文章视频",
		promptPlaceholder: "描述当前章节的视频镜头、运动、机位、时长、画幅和质量",
		submitLabel: "生成视频",
	},
};

const useDocumentsMediaAssets = () => {
	const allDocuments = useDocumentsStore((state) => state.documents);
	return useMemo(
		() =>
			allDocuments.flatMap((document) =>
				extractDocumentImageAssets(document.id, document.content ?? ""),
			),
		[allDocuments],
	);
};

const PromptMentionEditor: React.FC<
	PromptEditorProps & {
		allAssets: ProjectAsset[];
		allDocuments: MarkdownDocument[];
		onGenerateReference?: (section: MarkdownSectionContext) => void;
		projectId?: string;
		selectedGenerationAssets?: SelectedGenerationAsset[];
	}
> = ({
	allAssets,
	allDocuments,
	onGenerateReference,
	projectId,
	selectedGenerationAssets,
	...props
}) => {
	const extensions = useMemo(
		() => [createDocumentMentionExtension({ selectedGenerationAssets })],
		[selectedGenerationAssets],
	);

	return (
		<DocumentMentionHoverPopover
			allAssets={allAssets}
			allDocuments={allDocuments}
			onGenerateReference={onGenerateReference}
			projectId={projectId}
			selectedGenerationAssets={selectedGenerationAssets}
		>
			<PromptEditor
				{...props}
				extensions={extensions}
				editorClassName="section-prompt-prosemirror"
			/>
		</DocumentMentionHoverPopover>
	);
};

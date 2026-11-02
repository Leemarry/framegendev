import { resourceGenerationStatusKind } from "./resource-generation-status";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import {
	buildMentionReferenceInputs,
	resolveMentionPayloadWithSelectedAssets,
	uniqueResolvedMention,
} from "@/domains/documents/lib/mention-generation-references";
import { parseMentionsFromMarkdown } from "@/domains/documents/lib/mention-resolver";
import { resolveSectionGenerationReferences } from "@/domains/documents/lib/section-generation-references";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type {
	GenerationBatchRequest,
	GenerationMessageRequest,
	GenerationNotificationOpenTarget,
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import type { BatchGenerationSettings } from "@/domains/generation/components/BatchGenerationSettingsDialog";
import { uniqueStrings } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { taskTypeForCategory } from "@/domains/generation/lib/prompt-categories";
import type { ProjectAsset } from "@/domains/workspace/api/project-assets";
import type {
	WorkspaceDocumentResource,
	WorkspaceStoryboardVideoDocumentGroup,
	WorkspaceStoryboardVideoReel,
} from "@/domains/workspace/api/workspace";
import type { AgentResourceType } from "@/domains/workspace/lib/workbench-route";

// 按章节批量生成本地请求构造：把「文档资源 / 分镜组」翻译成服务端批量接口需要的
// GenerationBatchRequest["items"]，纯函数、不依赖任何页面状态。
export type SectionBatchGenerationDialogState =
	| {
			kind: "image";
			resources: WorkspaceDocumentResource[];
	  }
	| {
			group: WorkspaceStoryboardVideoDocumentGroup;
			kind: "video";
			reels: WorkspaceStoryboardVideoReel[];
	  };

export interface SectionBatchGenerationReferenceContext {
	allAssets: ProjectAsset[];
	allDocuments: MarkdownDocument[];
	documentVersions?: Record<string, number>;
	sectionReferenceImages?: SectionReferenceImage[];
	selectedGenerationAssets: SelectedGenerationAsset[];
}

export const documentResourceToSectionContext = (
	resource: WorkspaceDocumentResource,
): MarkdownSectionContext => ({
	blockId: resource.blockId,
	documentId: resource.documentId,
	headingLevel: resource.headingLevel,
	headingOccurrence: resource.headingOccurrence,
	headingText: resource.title,
	markdown: resource.markdown,
	plainText: resource.plainText ?? "",
	prompt: resource.prompt ?? resource.title,
});

export const storyboardReelToSectionContext = (
	group: WorkspaceStoryboardVideoDocumentGroup,
	reel: WorkspaceStoryboardVideoReel,
): MarkdownSectionContext => ({
	blockId: reel.blockId || reel.sectionId,
	documentId: group.documentId,
	headingLevel: reel.headingLevel,
	headingOccurrence: reel.headingOccurrence,
	headingText: reel.title,
	markdown: reel.markdown,
	plainText: reel.plainText ?? "",
	prompt: reel.prompt ?? reel.markdown,
});

export const sectionBatchGenerationItems = (
	dialog: SectionBatchGenerationDialogState,
	settings: BatchGenerationSettings,
	projectId: string,
	referenceContext: SectionBatchGenerationReferenceContext,
): GenerationBatchRequest["items"] => {
	if (dialog.kind === "image") {
		return dialog.resources.map((resource) => ({
			id: resource.id,
			request: generationBatchRequestForSection({
				assetTitle: resource.title,
				capabilityId: taskTypeForCategory(resource.sourceCategory),
				documentId: resource.documentId,
				documentTitle: resource.documentTitle,
				kind: "image",
				projectId,
				prompt: resource.prompt ?? resource.title,
				resourceType: resource.type,
				section: documentResourceToSectionContext(resource),
				settings,
				referenceContext,
			}),
		}));
	}

	return dialog.reels.map((reel) => ({
		id: reel.id,
		request: generationBatchRequestForSection({
			assetTitle: reel.title,
			capabilityId: "storyboard",
			documentId: dialog.group.documentId,
			documentTitle: dialog.group.documentTitle,
			kind: "video",
			projectId,
			prompt: reel.prompt ?? reel.markdown,
			resourceType: "storyboard",
			section: storyboardReelToSectionContext(dialog.group, reel),
			settings,
			referenceContext,
		}),
	}));
};

const generationBatchRequestForSection = ({
	assetTitle,
	capabilityId,
	documentId,
	documentTitle,
	kind,
	projectId,
	prompt,
	resourceType,
	section,
	settings,
	referenceContext,
}: {
	assetTitle: string;
	capabilityId: string;
	documentId: string;
	documentTitle: string;
	kind: "image" | "video";
	projectId: string;
	prompt: string;
	resourceType: AgentResourceType;
	section: MarkdownSectionContext;
	settings: BatchGenerationSettings;
	referenceContext: SectionBatchGenerationReferenceContext;
}): GenerationMessageRequest => ({
	assetTitle,
	capabilityId,
	documentContext: {
		documentId,
		documentVersion:
			referenceContext.documentVersions?.[documentId] ??
			referenceContext.allDocuments.find((document) => document.id === documentId)?.version,
		projectId,
		sectionId: section.blockId,
	},
	documentId,
	familyId: settings.family.id,
	kind,
	model: settings.route.model,
	modelId: settings.route.legacyModelId ?? "",
	notificationTarget: generationBatchNotificationTarget(
		projectId,
		documentId,
		documentTitle,
		section,
	),
	params: settings.params,
	projectId,
	prompt,
	promptSupplements: settings.promptSupplements,
	projectStyle:
		kind === "image" && projectId ? (settings.projectStyle ?? { mode: "current" }) : undefined,
	promptOptimization: settings.promptOptimization,
	provider: settings.route.provider,
	...batchGenerationReferences(settings, section, prompt, kind, referenceContext),
	resourceType,
	routeId: settings.route.id,
	sectionId: section.blockId,
	versionId: settings.version.id,
});

const batchGenerationReferences = (
	settings: BatchGenerationSettings,
	section: MarkdownSectionContext,
	prompt: string,
	kind: "image" | "video",
	context: SectionBatchGenerationReferenceContext,
): Pick<GenerationMessageRequest, "referenceAssetIds" | "referenceBindings" | "referenceUrls"> => {
	const mentionReferences = batchMentionReferenceInputs(section, prompt, kind, context);
	return {
		referenceAssetIds: uniqueStrings([
			...(settings.referenceAssetIds ?? []),
			...mentionReferences.assetIds,
		]),
		referenceBindings: mentionReferences.bindings,
		referenceUrls: mentionReferences.urls,
	};
};

const batchMentionReferenceInputs = (
	section: MarkdownSectionContext,
	prompt: string,
	kind: "image" | "video",
	context: SectionBatchGenerationReferenceContext,
) => {
	const mentionMarkdown = prompt.trim() ? `${section.markdown}\n\n${prompt}` : "";
	const mentions = parseMentionsFromMarkdown(mentionMarkdown)
		.map((reference) =>
			resolveMentionPayloadWithSelectedAssets(
				reference,
				context.allDocuments,
				context.allAssets,
				context.selectedGenerationAssets,
				context.sectionReferenceImages ?? [],
			),
		)
		.filter(uniqueResolvedMention);

	return buildMentionReferenceInputs(
		[...resolveSectionGenerationReferences(section, kind, context).mentions, ...mentions],
		{
			includeSelectedAudios: kind === "video",
		},
	);
};

const generationBatchNotificationTarget = (
	projectId: string,
	documentId: string,
	documentTitle: string,
	section: MarkdownSectionContext,
): GenerationNotificationOpenTarget => ({
	documentId,
	documentTitle,
	kind: "document-section",
	projectId,
	section: {
		blockId: section.blockId,
		documentId,
		headingLevel: section.headingLevel,
		headingOccurrence: section.headingOccurrence,
		headingText: section.headingText,
		markdown: section.markdown,
		plainText: section.plainText,
		prompt: section.prompt,
	},
});

export const isFailedGenerationBatchStatus = (status: string) =>
	resourceGenerationStatusKind(status) === "failed";

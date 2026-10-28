import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import { documentCategoryDescriptors } from "@/domains/documents/lib/categories";
import { extractMarkdownBodyImages } from "@/domains/documents/lib/markdown-image-references";
import {
	resolveMentionPayloadWithSelectedAssets,
	type ResolvedMentionWithSelectedAssets,
} from "@/domains/documents/lib/mention-generation-references";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type {
	GenerationKind,
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import type { ProjectAsset } from "@/domains/workspace/api/project-assets";

/** Resolve automatic current-section images identically for single and batch requests. */
export const resolveSectionGenerationReferences = (
	section: MarkdownSectionContext,
	kind: GenerationKind,
	context: {
		allDocuments: MarkdownDocument[];
		allAssets: ProjectAsset[];
		selectedGenerationAssets: SelectedGenerationAsset[];
		sectionReferenceImages?: SectionReferenceImage[];
	},
): { source: "body" | "selected" | null; mentions: ResolvedMentionWithSelectedAssets[] } => {
	const document = context.allDocuments.find((item) => item.id === section.documentId);
	if (
		kind !== "image" ||
		!document ||
		!documentCategoryDescriptors.some(
			(descriptor) =>
				descriptor.key === document.category && descriptor.resourcePanel === "catalog",
		)
	) {
		return { source: null, mentions: [] };
	}
	const reference = {
		kind: "section" as const,
		documentId: section.documentId,
		blockId: section.blockId,
		title: section.headingText,
		category: document.category,
	};
	const bodyImages = extractMarkdownBodyImages(section.markdown);
	if (bodyImages.length > 0) {
		return {
			source: "body",
			mentions: [{ reference, status: "ok", text: section.plainText, images: bodyImages }],
		};
	}
	const resolved = resolveMentionPayloadWithSelectedAssets(
		reference,
		context.allDocuments,
		context.allAssets,
		context.selectedGenerationAssets.filter((asset) => asset.kind === "image"),
		context.sectionReferenceImages,
	);
	return { source: "selected", mentions: [resolved] };
};

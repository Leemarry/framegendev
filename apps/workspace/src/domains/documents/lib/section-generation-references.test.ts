import { describe, expect, it } from "vitest";
import type { MarkdownDocument } from "@/domains/documents/stores";
import { resolveSectionGenerationReferences } from "./section-generation-references";

const section = {
	blockId: "section_a",
	documentId: "d",
	headingLevel: 2,
	headingOccurrence: 1,
	headingText: "角色",
	markdown: "## 角色\n描述",
	plainText: "描述",
	prompt: "描述",
};
const document = {
	id: "d",
	category: "character",
	title: "角色",
	content: `<!-- section-id: section_a -->\n${section.markdown}`,
} as MarkdownDocument;
const context = {
	allDocuments: [document],
	allAssets: [],
	selectedGenerationAssets: [
		{
			id: "main",
			assetIndex: 0,
			kind: "image" as const,
			resourceType: "character" as const,
			sourceDocumentId: "d",
			resourceId: "section_a",
			mediaAssetId: "main",
			url: "/api/v1/media-assets/main/content",
		},
	],
	sectionReferenceImages: [
		{
			id: "extra",
			projectId: "p",
			documentId: "d",
			sectionId: "section_a",
			assetId: "extra",
			kind: "image",
			sortOrder: 0,
			url: "/api/v1/media-assets/extra/content",
		},
	],
};

describe("resolveSectionGenerationReferences", () => {
	it("uses all own body images before the selected group", () => {
		const result = resolveSectionGenerationReferences(
			{
				...section,
				markdown: `${section.markdown}\n![body](/api/v1/media-assets/body/content)\n![external](https://example.com/a.png)`,
			},
			"image",
			context,
		);
		expect(result.source).toBe("body");
		expect(result.mentions[0].images.map((image) => image.mediaAssetId ?? image.url)).toEqual([
			"body",
			"https://example.com/a.png",
		]);
	});
	it("falls back to own main and extra images when only quoted/code images exist", () => {
		const result = resolveSectionGenerationReferences(
			{
				...section,
				markdown: `${section.markdown}\n> ![quote](https://example.com/quote.png)\n\n\`\`\`md\n![code](https://example.com/code.png)\n\`\`\``,
			},
			"image",
			context,
		);
		expect(result.source).toBe("selected");
		expect(result.mentions[0].images.map((image) => image.mediaAssetId)).toEqual(["main", "extra"]);
	});
	it.each(["video", "audio", "text"] as const)("does not inject own images for %s", (kind) => {
		expect(resolveSectionGenerationReferences(section, kind, context).mentions).toEqual([]);
	});
	it("does not inject own images for storyboard documents", () => {
		expect(
			resolveSectionGenerationReferences(section, "image", {
				...context,
				allDocuments: [{ ...document, category: "storyboard" }],
			}).mentions,
		).toEqual([]);
	});
});

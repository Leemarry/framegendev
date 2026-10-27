import { describe, expect, it } from "vitest";
import type { AgentReference } from "@/domains/agent/api/agent";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type {
	SectionReferenceImage,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { createSectionBlockId } from "./sections";
import {
	missingVisualMentionImageTitles,
	resolveMentionPayloadWithSelectedAssets,
} from "./mention-generation-references";

const document: MarkdownDocument = {
	category: "character",
	comments: [],
	content: [
		"## 林书彤",
		"",
		"21 岁女大学生。",
		"",
		"![正文图](/api/v1/media-assets/body-image/content)",
		"",
		"> ![引用图](/api/v1/media-assets/quoted-image/content)",
	].join("\n"),
	id: "character-doc",
	isDirty: false,
	parentId: null,
	sortOrder: 0,
	title: "林书彤",
	updatedAt: "",
	version: 3,
	workbenchDraft: null,
};
const sectionId = createSectionBlockId("character-doc", 2, 1, "林书彤");
const reference: AgentReference = {
	blockId: sectionId,
	category: "character",
	documentId: "character-doc",
	kind: "section",
	title: "林书彤",
};

const selectedAsset = (mediaAssetId: string): SelectedGenerationAsset =>
	({
		kind: "image",
		mediaAssetId,
		resourceId: sectionId,
		resourceType: "character",
		sourceDocumentId: "character-doc",
		url: `/api/v1/media-assets/${mediaAssetId}/content`,
	}) as SelectedGenerationAsset;

const sectionReference = (assetId: string): SectionReferenceImage => ({
	assetId,
	documentId: "character-doc",
	id: `ref-${assetId}`,
	kind: "image",
	projectId: "project-a",
	sectionId,
	sortOrder: 0,
	url: `/api/v1/media-assets/${assetId}/content`,
});

describe("mention generation references", () => {
	it("uses main plus additional references instead of body fallback", () => {
		const mention = resolveMentionPayloadWithSelectedAssets(
			reference,
			[document],
			[],
			[selectedAsset("main-image")],
			[sectionReference("extra-image")],
		);
		expect(mention.images.map((image) => image.mediaAssetId)).toEqual([
			"main-image",
			"extra-image",
		]);
	});

	it("uses the additional group when no main image is selected", () => {
		const mention = resolveMentionPayloadWithSelectedAssets(
			reference,
			[document],
			[],
			[],
			[sectionReference("extra-image")],
		);
		expect(mention.images.map((image) => image.mediaAssetId)).toEqual(["extra-image"]);
	});

	it("falls back to body images only when no selected group exists", () => {
		const mention = resolveMentionPayloadWithSelectedAssets(reference, [document], [], []);
		expect(mention.images.map((image) => image.mediaAssetId)).toEqual(["body-image"]);
	});

	it("reports visual mentions that have no reference image", () => {
		const textOnlyDocument: MarkdownDocument = {
			...document,
			id: "character-text-only",
			title: "周正华",
			content: "## 周正华\n\n35 岁男性，黑色夹克。",
		};
		const textOnlySectionId = createSectionBlockId("character-text-only", 2, 1, "周正华");
		const mention = resolveMentionPayloadWithSelectedAssets(
			{
				...reference,
				blockId: textOnlySectionId,
				documentId: "character-text-only",
				title: "周正华",
			},
			[textOnlyDocument],
			[],
			[],
		);

		expect(missingVisualMentionImageTitles([mention])).toEqual(["周正华"]);
	});

	it("does not report visual mentions that already have a reference image", () => {
		const mention = resolveMentionPayloadWithSelectedAssets(reference, [document], [], []);
		expect(missingVisualMentionImageTitles([mention])).toEqual([]);
	});
	it("binds selected assets when a stale mention id falls back by title", () => {
		const mention = resolveMentionPayloadWithSelectedAssets(
			{ ...reference, blockId: "section_stale" },
			[document],
			[],
			[selectedAsset("main-image")],
		);

		expect(mention.status).toBe("ok");
		expect(mention.reference.blockId).toBe(sectionId);
		expect(mention.images.map((image) => image.mediaAssetId)).toEqual(["main-image"]);
	});
});

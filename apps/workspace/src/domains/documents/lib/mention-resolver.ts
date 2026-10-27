import type { AgentReference } from "@/domains/agent/api/agent";
import { documentCategoryDescriptors } from "@/domains/documents/lib/categories";
import {
	legacySourceMaterialDocumentCategory,
	referenceDocumentCategory,
} from "@/domains/documents/stores";
import {
	createSectionBlockId,
	documentSectionHeadingLevel,
	documentSectionHeadingText,
	findMarkdownSectionEndLine,
	findMarkdownSectionHeadingLine,
	listDocumentSections,
	stripSectionIdCommentLines,
} from "@/domains/documents/lib/sections";
import type { DocumentCategory, MarkdownDocument } from "@/domains/documents/stores";
import {
	extractMarkdownBodyImages,
	stripMarkdownImageSyntax,
} from "@/domains/documents/lib/markdown-image-references";
import type { ProjectAsset } from "@/domains/workspace/api/project-assets";

export { mediaAssetIdFromGeneratedSource } from "@/domains/documents/lib/markdown-image-references";

export interface ResolvedMentionImage {
	mediaAssetId?: string;
	url: string;
}

export interface ResolvedMention {
	images: ResolvedMentionImage[];
	reference: AgentReference;
	status: "ok" | "missing";
	text: string;
}

const mentionLinkPattern = /@\[((?:\\.|[^\]\\])*)\]\((?:<([^>]+)>|([^\s)]+))\)/g;
const documentCategories = new Set<DocumentCategory>(
	documentCategoryDescriptors.map((descriptor) => descriptor.key),
);

export const parseMentionsFromMarkdown = (markdown: string): AgentReference[] => {
	const references: AgentReference[] = [];
	const seen = new Set<string>();

	for (const match of markdown.matchAll(mentionLinkPattern)) {
		const title = unescapeMentionLabel(match[1] ?? "");
		const href = match[2] ?? match[3] ?? "";
		const reference = parseMentionHref(href, title);
		if (!reference) continue;

		const key = mentionReferenceKey(reference);
		if (seen.has(key)) continue;

		seen.add(key);
		references.push(reference);
	}

	return references;
};

export const resolveMentionPayload = (
	reference: AgentReference,
	allDocuments: MarkdownDocument[],
	allAssets: ProjectAsset[] = [],
): ResolvedMention => {
	if (reference.kind === "asset") {
		const assetID = reference.assetId ?? reference.documentId;
		const asset = allAssets.find((item) => item.id === assetID);
		if (!asset) {
			return {
				images: [],
				reference,
				status: "missing",
				text: "",
			};
		}

		return {
			images: asset.kind === "image" ? [{ url: asset.url }] : [],
			reference: {
				...reference,
				assetId: asset.id,
				assetKind: asset.kind,
				category: "reference",
				documentId: asset.id,
				mimeType: asset.mimeType,
				title: reference.title || asset.filename,
				url: asset.url,
			},
			status: "ok",
			text: asset.kind === "text" ? `文件：${asset.filename}\nMIME：${asset.mimeType}` : "",
		};
	}

	const document = allDocuments.find((item) => item.id === reference.documentId);
	if (!document) {
		return {
			images: [],
			reference,
			status: "missing",
			text: "",
		};
	}

	let resolvedReference = normalizeSingleSectionDocumentReference(reference, document);
	let markdown: string | null = document.content;
	if (resolvedReference.kind === "section" && resolvedReference.blockId) {
		const section = resolveSectionReferenceMarkdown(
			document,
			resolvedReference.blockId,
			resolvedReference.title,
		);
		if (!section) {
			return {
				images: [],
				reference: resolvedReference,
				status: "missing",
				text: "",
			};
		}
		resolvedReference = { ...resolvedReference, blockId: section.blockId };
		markdown = section.markdown;
	}

	if (markdown == null) {
		return {
			images: [],
			reference: resolvedReference,
			status: "missing",
			text: "",
		};
	}

	const images = extractMentionImages(markdown);

	return {
		images,
		reference: {
			...resolvedReference,
			category: resolvedReference.category ?? document.category,
		},
		status: "ok",
		text: stripSectionIdCommentLines(stripImageLines(markdown)).trim(),
	};
};

export const parseMentionHref = (href: string, title: string): AgentReference | null => {
	const assetMatch = /^asset:\/\/([^/?#]+)(?:\?([^#]*))?(?:#.*)?$/.exec(href);
	if (assetMatch) {
		const assetId = safeDecodeURIComponent(assetMatch[1] ?? "");
		if (!assetId) return null;

		const params = new URLSearchParams(assetMatch[2] ?? "");
		return {
			kind: "asset",
			documentId: assetId,
			assetId,
			assetKind: params.get("kind") ?? undefined,
			category: "reference",
			mimeType: params.get("mimeType") ?? undefined,
			title,
			url: params.get("url") ?? undefined,
		};
	}

	const match = /^mention:\/\/([^/?#]+)(?:\/([^?#]+))?(?:\?([^#]*))?(?:#.*)?$/.exec(href);
	if (!match) return null;

	const documentId = safeDecodeURIComponent(match[1] ?? "");
	const blockId = match[2] ? safeDecodeURIComponent(match[2]) : undefined;
	if (!documentId) return null;

	const params = new URLSearchParams(match[3] ?? "");
	const kind = params.get("kind") === "section" || blockId ? "section" : "document";
	const category = normalizeCategory(params.get("category"));

	return {
		kind,
		documentId,
		...(kind === "section" && blockId ? { blockId } : {}),
		title,
		...(category ? { category } : {}),
	};
};

export const mentionMarkdownFromReference = (reference: AgentReference) => {
	const label = escapeMentionLabel(reference.title);
	return `@[${label}](${mentionHrefFromReference(reference)})`;
};

export const mentionHrefFromReference = (reference: AgentReference) => {
	if (reference.kind === "asset") {
		const params = new URLSearchParams();
		if (reference.assetKind) params.set("kind", reference.assetKind);
		if (reference.mimeType) params.set("mimeType", reference.mimeType);
		if (reference.url) params.set("url", reference.url);
		const query = params.toString();
		return `asset://${encodeURIComponent(reference.assetId ?? reference.documentId)}${query ? `?${query}` : ""}`;
	}

	const blockPath =
		reference.kind === "section" && reference.blockId
			? `/${encodeURIComponent(reference.blockId)}`
			: "";

	return `mention://${encodeURIComponent(reference.documentId)}${blockPath}`;
};

export const mentionReferenceKey = (reference: AgentReference) =>
	reference.kind === "asset"
		? `asset:${reference.assetId ?? reference.documentId}`
		: `${reference.documentId}:${reference.kind === "section" ? (reference.blockId ?? "") : ""}`;

const sectionMarkdownByBlockId = (document: MarkdownDocument, blockId: string) => {
	const lines = document.content.split("\n");
	let headingIndex = findMarkdownSectionHeadingLine(lines, {
		blockId,
		headingLevel: 0,
		headingOccurrence: 0,
		headingText: "",
	});
	if (headingIndex < 0) headingIndex = findFallbackSectionHeadingLine(document, lines, blockId);
	if (headingIndex < 0) return null;

	return lines
		.slice(
			headingIndex,
			findMarkdownSectionEndLine(lines, headingIndex, documentSectionHeadingLevel),
		)
		.join("\n");
};

/**
 * Mentions store a section id, but older documents can keep an id that was
 * replaced when a chapter was rewritten. Resolve by the unique heading title
 * in that case and return the current id so selected assets still bind.
 */
const resolveSectionReferenceMarkdown = (
	document: MarkdownDocument,
	blockId: string,
	title: string,
) => {
	const exact = sectionMarkdownByBlockId(document, blockId);
	if (exact != null) return { blockId, markdown: exact };

	const normalizedTitle = title.trim();
	if (!normalizedTitle) return null;

	const matches = listDocumentSections(document).filter(
		(section) => section.title === normalizedTitle,
	);
	if (matches.length !== 1) return null;

	const [match] = matches;
	if (!match) return null;
	const markdown = sectionMarkdownByBlockId(document, match.blockId);
	return markdown == null ? null : { blockId: match.blockId, markdown };
};

const findFallbackSectionHeadingLine = (
	document: MarkdownDocument,
	lines: string[],
	blockId: string,
) => {
	const occurrenceByHeading = new Map<string, number>();

	for (let index = 0; index < lines.length; index += 1) {
		const level = documentSectionHeadingLevel;
		const title = documentSectionHeadingText(lines[index]);
		if (!title) continue;
		const occurrenceKey = `${level}|${title}`;
		const occurrence = (occurrenceByHeading.get(occurrenceKey) ?? 0) + 1;
		occurrenceByHeading.set(occurrenceKey, occurrence);

		if (createSectionBlockId(document.id, level, occurrence, title) === blockId) return index;
	}

	return -1;
};

const normalizeSingleSectionDocumentReference = (
	reference: AgentReference,
	document: MarkdownDocument,
): AgentReference => {
	if (reference.kind !== "document") return reference;

	const sections = listDocumentSections(document);
	if (sections.length !== 1) return reference;

	const [section] = sections;
	if (!section) return reference;

	return {
		...reference,
		blockId: section.blockId,
		category: reference.category ?? document.category,
		kind: "section",
		title: reference.title || section.title,
	};
};

const extractMentionImages = (markdown: string): ResolvedMentionImage[] => {
	const images: ResolvedMentionImage[] = [];
	const seen = new Set<string>();

	for (const image of extractMarkdownBodyImages(markdown)) {
		const key = image.mediaAssetId ?? image.url;
		if (seen.has(key)) continue;

		seen.add(key);
		images.push({
			url: image.url,
			...(image.mediaAssetId ? { mediaAssetId: image.mediaAssetId } : {}),
		});
	}

	return images;
};

const stripImageLines = (markdown: string) => stripMarkdownImageSyntax(markdown);

const normalizeCategory = (value: string | null): DocumentCategory | undefined => {
	if (value === legacySourceMaterialDocumentCategory) return referenceDocumentCategory;
	return value && documentCategories.has(value as DocumentCategory)
		? (value as DocumentCategory)
		: undefined;
};

const escapeMentionLabel = (value: string) => value.replace(/[[\]\\]/g, "\\$&");

const unescapeMentionLabel = (value: string) => value.replace(/\\([\\[\]])/g, "$1");

const safeDecodeURIComponent = (value: string) => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

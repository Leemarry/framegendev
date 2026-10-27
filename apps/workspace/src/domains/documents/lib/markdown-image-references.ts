import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRow } from "@tiptap/extension-table-row";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

export interface MarkdownImageReference {
	alt: string;
	inBlockquote: boolean;
	inCodeBlock: boolean;
	mediaAssetId?: string;
	order: number;
	url: string;
}

const placeholderImageAltPrefixes = [
	"mediago-drama-section-image-pending:",
	"media-cli-section-image-pending:",
];
const inlineMarkdownImagePattern = /!\[[^\]]*\]\((?:<[^>]*>|[^)]*)\)/g;
const referenceMarkdownImagePattern = /!\[[^\]]*\]\[[^\]]*\]/g;

let markdownManager: MarkdownManager | null = null;

const getMarkdownManager = () => {
	if (markdownManager) return markdownManager;
	markdownManager = new MarkdownManager({
		extensions: [
			StarterKit.configure({ heading: false, horizontalRule: false }),
			Image.configure({ allowBase64: true }),
			Table.configure({ resizable: false }),
			TableRow,
			TableHeader,
			TableCell,
		],
	});
	return markdownManager;
};

/**
 * Extract image nodes while preserving document order. Blockquotes and code
 * blocks are retained in the result so callers can decide whether to ignore or
 * display them; generation reference extraction filters them out.
 */
export const extractMarkdownImages = (markdown: string): MarkdownImageReference[] => {
	const images: MarkdownImageReference[] = [];
	walkMarkdownNode(
		getMarkdownManager().parse(markdown),
		{ inBlockquote: false, inCodeBlock: false },
		images,
	);
	return images;
};

/** Body images are the only images eligible for implicit section references. */
export const extractMarkdownBodyImages = (markdown: string) =>
	extractMarkdownImages(markdown).filter((image) => !image.inBlockquote && !image.inCodeBlock);

/** Stable fingerprint used to detect image changes that prompt cleanup hides. */
export const markdownImageFingerprint = (markdown: string) =>
	extractMarkdownImages(markdown)
		.map((image) => JSON.stringify([image.alt, image.url, image.inBlockquote, image.inCodeBlock]))
		.join("\n");

/** Remove image syntax while keeping surrounding table/list prose. */
export const stripMarkdownImageSyntax = (markdown: string) =>
	markdown.replace(inlineMarkdownImagePattern, "").replace(referenceMarkdownImagePattern, "");

const walkMarkdownNode = (
	node: { attrs?: Record<string, unknown>; content?: unknown[]; type?: string },
	context: { inBlockquote: boolean; inCodeBlock: boolean },
	images: MarkdownImageReference[],
) => {
	const inBlockquote = context.inBlockquote || node.type === "blockquote";
	const inCodeBlock =
		context.inCodeBlock || node.type === "codeBlock" || node.type === "code_block";
	if (node.type === "image") {
		const url = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
		const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
		if (url && !isPlaceholderImage(alt, url)) {
			images.push({
				alt,
				inBlockquote,
				inCodeBlock,
				mediaAssetId: mediaAssetIdFromGeneratedSource(url) ?? undefined,
				order: images.length,
				url,
			});
		}
	}
	for (const child of node.content ?? []) {
		if (child && typeof child === "object") {
			walkMarkdownNode(
				child as { attrs?: Record<string, unknown>; content?: unknown[]; type?: string },
				{ inBlockquote, inCodeBlock },
				images,
			);
		}
	}
};

export const mediaAssetIdFromGeneratedSource = (source: string) => {
	const match = source.match(
		/\/api(?:\/v1)?\/(?:projects\/[^/]+\/)?(?:media\/assets|media-assets)\/([^/?#]+)\/content/i,
	);
	return match?.[1] ? decodeURIComponent(match[1]) : null;
};

const isPlaceholderImage = (alt: string, url: string) =>
	placeholderImageAltPrefixes.some((prefix) => alt.startsWith(prefix)) ||
	url.startsWith("data:image/svg+xml");

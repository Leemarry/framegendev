import type { DocumentHistoryVersion } from "@/domains/workspace/api/workspace";
import {
	findMarkdownSectionEndLine,
	findMarkdownSectionHeadingLine,
	listDocumentSectionsFromContent,
	normalizeHeadingText,
} from "./sections";

export interface DocumentSectionVersion {
	content: string;
	createdAt: string;
	hash: string;
	summary: string;
}

const sectionIdentity = (markdown: string, documentId: string, blockId: string) => {
	const section = listDocumentSectionsFromContent(markdown, documentId).find(
		(item) => item.blockId === blockId,
	);
	if (!section) return null;
	return {
		blockId: section.blockId,
		headingLevel: section.level,
		headingOccurrence: section.headingOccurrence ?? 1,
		headingText: normalizeHeadingText(section.title),
	};
};

const sectionLineRange = (markdown: string, documentId: string, blockId: string) => {
	const identity = sectionIdentity(markdown, documentId, blockId);
	if (!identity) return null;
	const lines = markdown.split(/\r?\n/);
	const start = findMarkdownSectionHeadingLine(lines, identity);
	if (start < 0) return null;
	const end = findMarkdownSectionEndLine(lines, start, identity.headingLevel);
	return { end, lines, start };
};

/** 提取单个 H2 章节的 Markdown；找不到章节时返回 null，不伪造空内容。 */
export function extractDocumentSectionContent(
	markdown: string,
	documentId: string,
	blockId: string,
): string | null {
	const range = sectionLineRange(markdown, documentId, blockId);
	if (!range) return null;
	return range.lines.slice(range.start, range.end).join("\n").trim();
}

/** 只替换目标章节，其他章节原文保持不变。 */
export function replaceDocumentSectionContent(
	markdown: string,
	documentId: string,
	blockId: string,
	replacement: string,
): string | null {
	const range = sectionLineRange(markdown, documentId, blockId);
	if (!range) return null;
	const replacementLines = replacement.replace(/\r\n/g, "\n").split("\n");
	return [
		...range.lines.slice(0, range.start),
		...replacementLines,
		...range.lines.slice(range.end),
	].join("\n");
}

/** 只保留该章节内容确实发生过变化的版本，按历史顺序输出。 */
export function documentSectionVersions(
	versions: DocumentHistoryVersion[],
	documentId: string,
	blockId: string,
	currentContent: string,
): DocumentSectionVersion[] {
	return versions.flatMap((version) => {
		const content = extractDocumentSectionContent(version.content, documentId, blockId);
		if (content === null || content === currentContent.trim()) return [];
		return [
			{
				content,
				createdAt: version.createdAt,
				hash: version.hash,
				summary: version.title,
			},
		];
	});
}

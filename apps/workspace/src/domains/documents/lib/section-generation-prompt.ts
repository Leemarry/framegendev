import { stripMarkdownImageSyntax } from "@/domains/documents/lib/markdown-image-references";
import { stripSectionIdCommentLines } from "@/domains/documents/lib/sections";

const markdownHeadingLinePattern = /^#{1,6}\s+/u;

// 提示词只承载 section 正文：标题由弹窗标题和左侧资源栏单独展示，重复预填成 `## 标题`
// 会让输入框看起来带着一段用户没写的默认内容。
export const createSectionGenerationPrompt = (markdown: string) =>
	stripSectionGenerationPromptNoise(markdown).trim();

export const stripSectionGenerationPromptNoise = (markdown: string) =>
	stripMarkdownImageSyntax(
		stripLeadingSectionHeadingLine(stripSectionIdCommentLines(markdown)),
	).replace(/\n{3,}/g, "\n\n");

export const stripLeadingSectionHeadingLine = (markdown: string) => {
	const lines = markdown.split("\n");
	const firstContentIndex = lines.findIndex((line) => line.trim());
	if (firstContentIndex < 0) return "";
	if (!markdownHeadingLinePattern.test(lines[firstContentIndex]?.trim() ?? "")) return markdown;

	return [...lines.slice(0, firstContentIndex), ...lines.slice(firstContentIndex + 1)].join("\n");
};

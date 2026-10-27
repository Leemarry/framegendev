import { markdownSectionContextFromDocument } from "./markdown-section-context";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import { markdownImageFingerprint } from "./markdown-image-references";
import { createSectionGenerationPrompt } from "./section-generation-prompt";
import { documentSectionHeadingText, sectionIdBeforeHeadingLine } from "./sections";

export const documentGenerationPreflight = (
	document: MarkdownDocument,
	resources: WorkspaceDocumentResource[],
): Map<string, string> => {
	const lines = document.content.split(/\r?\n/);
	const identities = lines.flatMap((line, index) =>
		documentSectionHeadingText(line) ? [sectionIdBeforeHeadingLine(lines, index)] : [],
	);
	return new Map(
		resources.map((resource) => {
			const local = markdownSectionContextFromDocument(document, {
				blockId: resource.blockId,
				documentId: resource.documentId,
				headingLevel: resource.headingLevel,
				headingOccurrence: resource.headingOccurrence,
				headingText: resource.title,
				markdown: resource.markdown,
				plainText: resource.plainText ?? "",
				prompt: resource.prompt ?? "",
			});
			let error = "";
			if (document.isDirty || document.saveConflict) error = "请先保存正文并处理保存冲突";
			else if (identities.length > 50) error = "一册最多 50 个实体，请按集、幕或章整理";
			else if (
				resource.documentId !== document.id ||
				identities.filter((id) => id === resource.blockId).length !== 1
			)
				error = "章节缺少唯一的稳定标识，请先处理章节身份";
			else if (
				!local ||
				local.headingText !== resource.title ||
				markdownImageFingerprint(local.markdown) !== markdownImageFingerprint(resource.markdown) ||
				createSectionGenerationPrompt(local.markdown).replace(/\r/g, "") !==
					createSectionGenerationPrompt(resource.markdown).replace(/\r/g, "")
			)
				error = "资源与当前正文不一致，请刷新文档后重试";
			else if (
				!createSectionGenerationPrompt(resource.markdown)
					.replace(/<!--[^]*?-->/g, "")
					.replace(/(?:&nbsp;|&#160;|&#x0*a0;)/gi, " ")
					.replace(/<[^>]*>/g, "")
					.replace(/^[\s*_~`#>|-]+$/gm, "")
					.trim()
			)
				error = "请补充外观、材质、环境或构图描述";
			return [resource.blockId, error];
		}),
	);
};

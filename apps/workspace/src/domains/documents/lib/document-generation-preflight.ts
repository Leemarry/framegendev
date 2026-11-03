import { markdownSectionContextFromDocument } from "./markdown-section-context";
import type { MarkdownDocument } from "@/domains/documents/stores";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import { markdownImageFingerprint } from "./markdown-image-references";
import { createSectionGenerationPrompt } from "./section-generation-prompt";
import { documentSectionHeadingText, sectionIdBeforeHeadingLine } from "./sections";

const maxEntitiesPerBook = 50;

/**
 * 资源本身不被允许生成的结构性原因，只由「文档的骨架」和「资源自己的快照」决定。
 *
 * 这些原因只有改标题时才变，不会在打字过程中变，所以资源卡可以放心渲染它们：
 * 卡片不会在一个段落中间冒出一行再收回去。
 *
 * 正文漂移**不在**这里——见 `documentResourceDrift`。
 */
export const documentGenerationPreflight = (
	document: MarkdownDocument,
	resources: WorkspaceDocumentResource[],
): Map<string, string> => {
	const identities = sectionIdentities(document.content);

	return new Map(
		resources.map((resource) => [
			resource.blockId,
			structuralReason(document, resource, identities),
		]),
	);
};

/**
 * 活正文与「服务器资源快照」已经对不上的段落。
 *
 * 这个结论只在**提交那一刻**可信。资源列表是一个投影，保存落盘之后才异步刷新，
 * 所以「正文已保存」到「投影已刷新」之间存在一个窗口：那期间每一段刚改过的内容
 * 看起来都漂移了。把它渲染成卡片上的黄字，就是每敲一个字右侧跳一行警告再收回的
 * 原因——这属于用户按下按钮时才需要判定的事，不该挂在每次渲染上。
 */
export const documentResourceDrift = (
	document: MarkdownDocument,
	resources: WorkspaceDocumentResource[],
): Map<string, string> =>
	new Map(
		resources.flatMap((resource) =>
			sectionDriftedFromResource(document, resource)
				? [[resource.blockId, "资源与当前正文不一致，请刷新文档后重试"] as const]
				: [],
		),
	);

const structuralReason = (
	document: MarkdownDocument,
	resource: WorkspaceDocumentResource,
	identities: ReadonlyArray<string | null>,
): string => {
	if (document.saveConflict) return "文档存在保存冲突，请先处理冲突";
	if (identities.length > maxEntitiesPerBook) return "一册最多 50 个实体，请按集、幕或章整理";
	if (
		resource.documentId !== document.id ||
		identities.filter((id) => id === resource.blockId).length !== 1
	)
		return "章节缺少唯一的稳定标识，请先处理章节身份";
	if (!promptBodyText(resource.markdown)) return "请补充外观、材质、环境或构图描述";
	return "";
};

const sectionIdentities = (content: string) => {
	const lines = content.split(/\r?\n/);
	return lines.flatMap((line, index) =>
		documentSectionHeadingText(line) ? [sectionIdBeforeHeadingLine(lines, index)] : [],
	);
};

/** True when the live section no longer matches the snapshot the resource was built from. */
const sectionDriftedFromResource = (
	document: MarkdownDocument,
	resource: WorkspaceDocumentResource,
): boolean => {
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
	if (!local || local.headingText !== resource.title) return true;
	if (markdownImageFingerprint(local.markdown) !== markdownImageFingerprint(resource.markdown)) {
		return true;
	}
	return (
		createSectionGenerationPrompt(local.markdown).replace(/\r/g, "") !==
		createSectionGenerationPrompt(resource.markdown).replace(/\r/g, "")
	);
};

/** Prompt text with comments, markup and decoration-only lines stripped. */
const promptBodyText = (markdown: string) =>
	createSectionGenerationPrompt(markdown)
		.replace(/<!--[^]*?-->/g, "")
		.replace(/(?:&nbsp;|&#160;|&#x0*a0;)/gi, " ")
		.replace(/<[^>]*>/g, "")
		.replace(/^[\s*_~`#>|-]+$/gm, "")
		.trim();

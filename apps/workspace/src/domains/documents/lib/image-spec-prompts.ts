import type { DocumentCategory } from "@/domains/documents/stores";

// 内置「出图规范」提示词条目：正文在提示词库
// （packages/instructions/pkg/pack/builtin/assets/prompts/*.md），用户可在设置里覆盖。
// 这里只维护「文档类别 → 默认规范条目」的映射，避免把规范正文复制进代码。
const imageSpecPromptIdByCategory: Partial<Record<DocumentCategory, string>> = {
	character: "character-multi-view",
	prop: "prop-multi-angle",
	scene: "scene-four-view",
};

/** imageSpecPromptIdForCategory 返回该文档类别默认勾选的出图规范提示词条目 id。 */
export const imageSpecPromptIdForCategory = (
	category: string | null | undefined,
): string | undefined => {
	if (!category) return undefined;
	return imageSpecPromptIdByCategory[category as DocumentCategory];
};

/** imageSpecPromptIdForResources 取一组资源共同的文档类别，返回对应的出图规范条目 id。 */
export const imageSpecPromptIdForResources = (
	resources: readonly { sourceCategory?: string | null }[],
): string | undefined => {
	if (resources.length === 0) return undefined;
	if (resources.some((item) => !item.sourceCategory)) return undefined;
	const categories = new Set(resources.map((item) => item.sourceCategory));
	if (categories.size !== 1) return undefined;
	return imageSpecPromptIdForCategory([...categories][0]);
};

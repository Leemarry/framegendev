import useSWR from "swr";
import {
	type PromptTemplate,
	type PromptTemplateCategory,
	listPromptTemplates,
	promptTemplatesKey,
} from "@/domains/settings/api/prompt-templates";

/**
 * 系统助手提示词模板 ID。与 packages/instructions 中的 slug 一一对应，
 * 是前端与后端之间唯一的约定；新增一处可编辑提示词时先在这里登记。
 */
export const promptOptimizeTemplateId = "PROMPT_OPTIMIZE";
/** 视频生成专用的优化提示词；出图仍走 `promptOptimizeTemplateId`。 */
export const videoPromptOptimizeTemplateId = "VIDEO_PROMPT_OPTIMIZE";
export const textRewriteTemplateId = "TEXT_REWRITE";
export const captionTranslationTemplateId = "CAPTION_TRANSLATION";
export const nleEditAssistantTemplateId = "NLE_EDIT_ASSISTANT";
/** 独立的「风格反推」功能使用：看图判断画风，输出固定 schema。 */
export const styleReverseTemplateId = "STYLE_REVERSE";

export const systemAssistantPromptServiceOptions = {
	revalidateOnFocus: false,
	shouldRetryOnError: false,
} as const;

/** 按分类筛选可编辑提示词；缺省分类的模板按智能体指令处理。 */
export const filterPromptTemplatesByCategory = (
	templates: PromptTemplate[] | undefined,
	category: PromptTemplateCategory,
): PromptTemplate[] =>
	(templates ?? []).filter(
		(template) => (template.category ?? "agent") === category && template.editable !== false,
	);

/**
 * 在服务端保存的模板内容里取一条可用的提示词正文。
 * 未加载、未覆盖或内容为空时回落到内置默认文本，保证渲染行为与内置一致。
 */
export const resolveSystemPromptText = (
	templates: PromptTemplate[] | undefined,
	id: string,
	fallback: string,
): string => {
	const content = templates?.find((template) => template.id === id)?.content?.trim();
	return content ? content : fallback;
};

/** 读取一条系统助手提示词，未加载时返回内置默认文本。 */
export const useSystemPromptText = (id: string, fallback: string): string => {
	const { data } = useSWR(
		promptTemplatesKey,
		listPromptTemplates,
		systemAssistantPromptServiceOptions,
	);
	return resolveSystemPromptText(data?.templates, id, fallback);
};

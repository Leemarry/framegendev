import { useMemo } from "react";
import type { GenerationModelsResponse } from "@/domains/generation/api/generation";
import { projectGenerationConversation } from "@/domains/generation/api/generation";
import { useCodexTextAvailability } from "@/domains/generation/hooks/useCodexTextAvailability";
import { useLocalTextAgents } from "@/domains/generation/hooks/useLocalTextAgents";
import {
	defaultPromptOptimizeModelOption,
	promptOptimizeModelOptions,
	promptOptimizeSystemInstruction,
} from "@/domains/generation/lib/prompt-optimize-runner";
import {
	promptOptimizeTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";

const promptOptimizeConversationKindLabel = "提示词生成";

export interface UsePromptOptimizeSetupOptions {
	catalog?: GenerationModelsResponse;
	/** 面板已有的文本会话：没有项目级会话时作为回退。 */
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
	/** 视频优化提示词由后端唯一持有，客户端不再把一份正文发过去竞争。 */
	kind: "audio" | "image" | "text" | "video";
	projectId?: string | null;
	projectName?: string;
}

/**
 * 提示词优化的公共准备：可选模型、默认模型、项目会话、系统提示词。
 *
 * 单角色面板、弹窗层委托、批量生成都要这几样，过去各算一遍，
 * 结果就是「换了个入口，可选模型和会话却不一样」。统一在这里算一次。
 */
export const usePromptOptimizeSetup = ({
	catalog,
	conversationId,
	conversationScopeId,
	conversationTitle,
	kind,
	projectId,
	projectName,
}: UsePromptOptimizeSetupOptions) => {
	const codexAvailable = useCodexTextAvailability();
	const { agents: localAgents, isLoading: localAgentsLoading } = useLocalTextAgents();
	const modelOptions = useMemo(
		() => promptOptimizeModelOptions(catalog, localAgents),
		[catalog, localAgents],
	);
	const preferredModel = useMemo(
		() => defaultPromptOptimizeModelOption(modelOptions, codexAvailable),
		[codexAvailable, modelOptions],
	);
	const projectConversation = useMemo(
		() =>
			projectGenerationConversation(projectId, "text", projectName, {
				kindLabel: promptOptimizeConversationKindLabel,
			}),
		[projectId, projectName],
	);
	const systemInstruction = useSystemPromptText(
		promptOptimizeTemplateId,
		promptOptimizeSystemInstruction,
	);

	return {
		codexAvailable,
		/** 会话三段：项目级优先，没有就回退到面板传进来的会话。 */
		conversationId: projectConversation?.conversationId ?? conversationId,
		conversationScopeId: projectConversation?.conversationScopeId ?? conversationScopeId,
		conversationTitle: projectConversation?.conversationTitle ?? conversationTitle,
		localAgents,
		localAgentsLoading,
		modelOptions,
		preferredModel,
		systemInstruction: kind === "video" ? undefined : systemInstruction,
	};
};

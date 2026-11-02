import { useCallback, useEffect, useRef, useState } from "react";
import {
	type PromptOptimizeModelOption,
	promptOptimizeSystemInstruction as defaultPromptOptimizeSystemInstruction,
	resolveTextRoute,
	runPromptOptimize,
} from "@/domains/generation/lib/prompt-optimize-runner";
import {
	promptOptimizeTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";
import type {
	GenerationContentSourceRef,
	GenerationModelsResponse,
	GenerationRoute,
} from "@/domains/generation/api/generation";
import { useLocalTextAgents } from "./useLocalTextAgents";
import { useCodexTextAvailability } from "./useCodexTextAvailability";

export type { PromptOptimizeModelOption };
export {
	cleanPromptOptimizeOutput,
	defaultPromptOptimizeModelOption,
	promptOptimizeModelOptions,
	promptOptimizeSystemInstruction,
} from "@/domains/generation/lib/prompt-optimize-runner";

export interface PromptOptimizeInput {
	currentPrompt: string;
	/** 本次优化的额外要求；选了技能包时作为补充，不选时由调用方转成自定义参考。 */
	instructions?: string;
	referenceId?: string;
	referencePrompt: string;
	referenceName: string;
	/** 视频分镜优化时是否读取上一镜；缺省开启，服务端按“衔接”字段判定是否生效。 */
	referencePreviousShot?: boolean;
	sourceRefs?: GenerationContentSourceRef[];
}

export interface UsePromptOptimizeOptions {
	buildUserPrompt?: (input: PromptOptimizeInput) => string;
	catalog?: GenerationModelsResponse;
	capabilityId?: string;
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
	documentContext?: Parameters<typeof runPromptOptimize>[0]["documentContext"];
	historySessionId?: string | null;
	onOptimized: (prompt: string) => void;
	onSuccess?: () => void;
	/** 服务端回填后与当前提示词完全一致时调用，用于提示“没有变化”。 */
	onUnchanged?: () => void;
	/** 生成类型决定服务端选哪条优化提示词：视频走视频模板，其余走通用模板。 */
	promptKind?: "audio" | "image" | "text" | "video";
	projectId?: string | null;
	preferCodex?: boolean;
	referencePreviousShot?: boolean;
	route?: GenerationRoute | null;
	systemInstruction?: string;
}

/**
 * 单个面板内的提示词优化。
 *
 * 只负责「就地改当前提示词」这一种用法；一旦面板切走就会 abort。
 * 需要跨角色存活（批量或切换不中断）时走 {@link usePromptOptimizeTasks}。
 */
export const usePromptOptimize = ({
	buildUserPrompt,
	capabilityId,
	catalog,
	conversationId,
	conversationScopeId,
	conversationTitle,
	documentContext,
	historySessionId,
	onSuccess,
	onUnchanged,
	preferCodex = false,
	promptKind = "image",
	projectId,
	referencePreviousShot = true,
	route,
	systemInstruction,
	onOptimized,
}: UsePromptOptimizeOptions) => {
	const [isOptimizing, setIsOptimizing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const abortRef = useRef<AbortController | null>(null);
	useEffect(
		() => () => {
			abortRef.current?.abort();
			abortRef.current = null;
		},
		[documentContext?.documentId, documentContext?.sectionId, historySessionId],
	);
	const codexAvailable = useCodexTextAvailability();
	const { agents: localAgents } = useLocalTextAgents();
	const assistantSystemInstruction = useSystemPromptText(
		promptOptimizeTemplateId,
		defaultPromptOptimizeSystemInstruction,
	);
	// 视频优化提示词由后端唯一持有，客户端不再把一份正文发给服务端竞争。
	const activeSystemInstruction =
		systemInstruction ?? (promptKind === "video" ? undefined : assistantSystemInstruction);
	const textRoute = preferCodex ? null : (route ?? resolveTextRoute(catalog, localAgents));
	const canOptimize = Boolean(textRoute) || codexAvailable;

	const optimize = useCallback(
		async (input: PromptOptimizeInput) => {
			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;

			setIsOptimizing(true);
			setError(null);

			const result = await runPromptOptimize(
				{
					buildUserPrompt,
					capabilityId,
					catalog,
					codexAvailable,
					conversationId,
					conversationScopeId,
					conversationTitle,
					documentContext,
					historySessionId,
					localAgents,
					preferCodex,
					projectId,
					promptKind,
					referencePreviousShot,
					route,
					systemInstruction: activeSystemInstruction,
				},
				input,
				{
					signal: controller.signal,
					onDelta: onOptimized,
					onOptimized,
				},
			);

			if (abortRef.current === controller) {
				abortRef.current = null;
				setIsOptimizing(false);
			}
			if (result.error) {
				setError(result.error);
				return null;
			}
			if (result.cancelled || !result.prompt) return null;
			if (result.unchanged) onUnchanged?.();
			onSuccess?.();
			return result.prompt;
		},
		[
			activeSystemInstruction,
			buildUserPrompt,
			capabilityId,
			catalog,
			codexAvailable,
			conversationId,
			conversationScopeId,
			conversationTitle,
			documentContext,
			historySessionId,
			localAgents,
			onOptimized,
			onSuccess,
			onUnchanged,
			preferCodex,
			projectId,
			promptKind,
			referencePreviousShot,
			route,
		],
	);

	const cancel = useCallback(() => {
		abortRef.current?.abort();
		abortRef.current = null;
		setIsOptimizing(false);
	}, []);

	return {
		canOptimize,
		codexAvailable,
		error,
		isOptimizing,
		optimize,
		cancel,
	};
};

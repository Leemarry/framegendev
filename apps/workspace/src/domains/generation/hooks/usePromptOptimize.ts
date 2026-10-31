import { useCallback, useEffect, useRef, useState } from "react";
import {
	createGenerationConversation,
	type GenerationFamily,
	type GenerationContentSourceRef,
	type GenerationMessageRequest,
	type GenerationModelsResponse,
	type GenerationProviderInfo,
	type GenerationProviderType,
	type GenerationRoute,
	type GenerationVersion,
	streamGenerationText,
} from "@/domains/generation/api/generation";
import {
	catalogOrFallback,
	isConfiguredRoute,
	preferredRoute,
	providerTypeOf,
} from "@/domains/generation/hooks/generationCatalog";
import { providerLabel } from "@/domains/generation/hooks/generationFormatters";
import {
	lastUsedCodexModelId,
	readLastUsedModelRouteId,
} from "@/domains/generation/lib/last-used-model";
import {
	promptOptimizeTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";
import { useCodexTextAvailability } from "./useCodexTextAvailability";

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

export interface PromptOptimizeModelOption {
	family: GenerationFamily;
	id: string;
	label: string;
	/** 可读的供应商名，取自 catalog.providers；自定义供应商是它自己的名字。 */
	providerName: string;
	/** official / aggregator / local，用来在同一个模型由多家提供时区分来源。 */
	providerType?: GenerationProviderType;
	route: GenerationRoute;
	version: GenerationVersion;
}

export interface UsePromptOptimizeOptions {
	buildUserPrompt?: (input: PromptOptimizeInput) => string;
	catalog?: GenerationModelsResponse;
	capabilityId?: string;
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
	documentContext?: GenerationMessageRequest["documentContext"];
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

const promptOptimizeSystemInstruction = [
	"你是提示词优化助手，负责把“用户的输入”改写成一条可直接用于生成的高质量提示词。",
	"以“优化 prompt”为风格基准，把其中的媒介、画风和质量要求融入改写结果。",
	"保留“用户的输入”中的主体、动作、场景等核心内容，不要引入无关的新主体。",
	"严格保持原有媒介与画风（如 2D 动漫、插画、写实摄影等），不得改成另一种风格方向。",
	"只输出优化后的提示词正文，不要任何解释、标题、寒暄、标签、Markdown、代码块、JSON、思考过程或额外信息。",
].join("\n");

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
	const assistantSystemInstruction = useSystemPromptText(
		promptOptimizeTemplateId,
		promptOptimizeSystemInstruction,
	);
	// 视频优化提示词由后端唯一持有，客户端不再把一份正文发给服务端竞争。
	const activeSystemInstruction =
		systemInstruction ?? (promptKind === "video" ? undefined : assistantSystemInstruction);
	const serverComposed = !buildUserPrompt;

	const textRoute = preferCodex ? null : (route ?? resolveTextRoute(catalog));
	const textExecutor = textRoute ? "route" : codexAvailable ? "codex" : null;
	const optimize = useCallback(
		async (input: PromptOptimizeInput) => {
			if (!textExecutor) {
				setError("没有可用的文本生成模型，请配置文本模型或登录 Codex。");
				return null;
			}

			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;

			setIsOptimizing(true);
			setError(null);

			let accumulated = "";
			let finalOptimizedPrompt = "";
			let failedMessage = "";
			const normalizedProjectId = projectId?.trim() || undefined;

			try {
				await ensurePromptOptimizeConversation({
					conversationId,
					conversationScopeId,
					conversationTitle,
				});
				const promptOptimization = serverComposed
					? {
							model: textRoute?.model ?? "",
							// 有内联正文时不再按 ID 去提示词库取；本地默认包没有服务端条目，
							// 传了 ID 反而会让服务端解析失败。只有受保护条目才用 ID。
							referenceId: input.referencePrompt.trim()
								? undefined
								: input.referenceId?.trim() || undefined,
							referenceName: input.referenceName,
							referencePrompt: input.referencePrompt,
							instructions: input.instructions?.trim() || undefined,
							routeId: textRoute?.id,
							targetKind: promptKind,
							historySessionId: historySessionId?.trim() || undefined,
							referencePreviousShot:
								promptKind === "video"
									? (input.referencePreviousShot ?? referencePreviousShot)
									: undefined,
						}
					: undefined;
				await streamGenerationText(
					{
						kind: "text",
						textExecutor,
						conversationId: conversationId?.trim() || undefined,
						scopeId: conversationScopeId?.trim() || undefined,
						projectId: normalizedProjectId,
						documentContext: documentContext ?? undefined,
						capabilityId,
						familyId: textRoute?.familyId,
						versionId: textRoute?.versionId,
						routeId: textRoute?.id ?? "",
						provider: textRoute?.provider,
						modelId: textRoute?.legacyModelId ?? "",
						model: textRoute?.model ?? "",
						prompt: buildUserPrompt ? buildUserPrompt(input) : input.currentPrompt,
						promptOptimization,
						sourceRefs: input.sourceRefs,
						params: activeSystemInstruction ? { system_instruction: activeSystemInstruction } : {},
						referenceUrls: [],
						referenceAssetIds: [],
					},
					{
						signal: controller.signal,
						onDelta: (delta) => {
							if (controller.signal.aborted) return;
							accumulated += delta;
							// 视频整段结果只以最终消息为准，流式片段不是最终段落，
							// 不能拿半截内容覆盖用户当前提示词。
							if (promptKind === "video" || documentContext?.sectionId || historySessionId) return;
							const cleanedPrompt = cleanPromptOptimizeOutput(accumulated);
							if (cleanedPrompt) onOptimized(cleanedPrompt);
						},
						onDone: (message) => {
							if (controller.signal.aborted) return;
							const finalPrompt = cleanPromptOptimizeOutput(
								message.text?.trim() || message.message?.trim() || "",
							);
							if (finalPrompt) {
								finalOptimizedPrompt = finalPrompt;
								onOptimized(finalPrompt);
							}
						},
						onError: (message) => {
							if (controller.signal.aborted) return;
							failedMessage = message || "提示词优化失败。";
							setError(failedMessage);
						},
					},
				);
				if (failedMessage) return null;
				const optimizedPrompt =
					finalOptimizedPrompt || cleanPromptOptimizeOutput(accumulated.trim());
				if (!optimizedPrompt) return null;
				if (optimizedPrompt.trim() === input.currentPrompt.trim()) {
					onUnchanged?.();
				}
				onSuccess?.();
				return optimizedPrompt;
			} catch (caught) {
				if (controller.signal.aborted) return null;
				setError(caught instanceof Error ? caught.message : "提示词优化失败，请稍后重试。");
				return null;
			} finally {
				if (abortRef.current === controller) {
					abortRef.current = null;
					setIsOptimizing(false);
				} else if (!abortRef.current) {
					setIsOptimizing(false);
				}
			}
		},
		[
			activeSystemInstruction,
			buildUserPrompt,
			capabilityId,
			conversationId,
			conversationScopeId,
			conversationTitle,
			documentContext,
			historySessionId,
			onOptimized,
			onSuccess,
			onUnchanged,
			projectId,
			preferCodex,
			promptKind,
			referencePreviousShot,
			serverComposed,
			textExecutor,
			textRoute,
		],
	);

	const cancel = useCallback(() => {
		abortRef.current?.abort();
		abortRef.current = null;
		setIsOptimizing(false);
	}, []);

	return {
		canOptimize: Boolean(textExecutor),
		codexAvailable,
		error,
		isOptimizing,
		optimize,
		cancel,
	};
};

const resolveTextRoute = (catalog?: GenerationModelsResponse): GenerationRoute | null => {
	const remembered = readLastUsedModelRouteId("prompt-optimize");
	// 上次显式选了「当前 Agent」，就继续走 Codex，不要偷偷换回某个文本模型。
	if (remembered === lastUsedCodexModelId) return null;

	const textRoutes = promptOptimizeModelOptions(catalog).map((option) => option.route);
	if (textRoutes.length > 0) {
		return preferredRoute(textRoutes, "prompt-optimize") ?? textRoutes[0] ?? null;
	}
	return null;
};

/**
 * 优化模型选择器的默认项：上一次真正用过的那个优先，没记过再按老规则
 * （Codex 可用时默认 Codex，否则用目录里的推荐文本模型）。
 */
export const defaultPromptOptimizeModelOption = (
	options: readonly PromptOptimizeModelOption[],
	codexAvailable: boolean,
): PromptOptimizeModelOption | null => {
	const remembered = readLastUsedModelRouteId("prompt-optimize");
	if (remembered === lastUsedCodexModelId) return codexAvailable ? null : firstOption(options);

	const rememberedOption = options.find((option) => option.id === remembered);
	if (rememberedOption) return rememberedOption;

	if (!remembered && codexAvailable) return null;

	const route = preferredRoute(
		options.map((option) => option.route),
		"prompt-optimize",
	);
	return options.find((option) => option.route.id === route?.id) ?? firstOption(options);
};

const firstOption = (options: readonly PromptOptimizeModelOption[]) => options[0] ?? null;

const cleanPromptOptimizeOutput = (value: string) => {
	let text = stripThinkTags(value).trim();
	text = stripWrappingCodeFence(text);
	text = stripPromptOptimizeLabel(text);
	text = stripWrappingCodeFence(text);
	return text.trim();
};

const stripThinkTags = (value: string) =>
	value.replace(/<think>[\s\S]*?<\/think>/giu, "").replace(/<think>[\s\S]*$/iu, "");

// Also strips an unterminated opening fence so streamed partial output stays clean.
const stripWrappingCodeFence = (value: string) => {
	const trimmed = value.trim();
	if (!trimmed.startsWith("```")) return trimmed;
	if (!trimmed.includes("\n")) return "";
	return trimmed
		.replace(/^```[^\n]*\n/u, "")
		.replace(/\n```$/u, "")
		.trim();
};

const stripPromptOptimizeLabel = (value: string) => {
	let text = value.trim();
	const labelPattern =
		/^(?:[#*\s>_-]*(?:优化后的?提示词|优化后 prompt|optimized prompt|优化 prompt|提示词|prompt)\s*[:：]\s*[*\s]*)/iu;
	while (labelPattern.test(text)) {
		text = text.replace(labelPattern, "").trim();
	}
	return text;
};

export const promptOptimizeModelOptions = (
	catalog?: GenerationModelsResponse,
): PromptOptimizeModelOption[] => {
	const resolved = catalogOrFallback(catalog);
	return resolved.routes
		.filter((route) => route.kind === "text" && isConfiguredRoute(route))
		.map((route) => {
			const family =
				resolved.families.find((item) => item.id === route.familyId) ??
				fallbackFamilyForRoute(route);
			const version =
				resolved.versions.find((item) => item.id === route.versionId) ??
				fallbackVersionForRoute(route);
			const providerName = promptOptimizeProviderName(route, resolved.providers);
			const modelLabel = version?.label?.trim() || route.model;
			return {
				family,
				id: route.id,
				label: `${modelLabel} · ${providerName}`,
				providerName,
				providerType: providerTypeOf(route.provider, resolved.providers),
				route,
				version,
			};
		});
};

// 供应商名的唯一事实源是 catalog.providers：官方供应商给中文名（DeepSeek、MiniMax 国内…），
// 自定义供应商给用户自己填的名字（kittyapi、yf.token6688.com…）。
//
// 不能用 route.label 当供应商名：官方路由的 label 恰好是「DeepSeek official」这类带供应商
// 字样的串，但自定义供应商的 route.label 是模型名（custom.Definition.Route 里 Label: m.Name），
// 直接拿来当供应商名会出现「deepseek-v4.1-flash · deepseek-v4.1-flash」这种同名两栏，
// 用户分不清哪家是中转、哪家是官方。
const promptOptimizeProviderName = (
	route: GenerationRoute,
	providers?: GenerationProviderInfo[],
) => {
	const registered = providers?.find((item) => item.id === route.provider)?.label?.trim();
	if (registered) return compactProviderName(registered);
	const builtin = providerLabel(route.provider)?.trim();
	if (builtin && builtin !== route.provider) return builtin;
	// 自定义供应商的 route.label 是模型名，绝不能拿来当供应商名；退到 id 本身。
	if (route.provider.startsWith("custom-")) return route.provider.slice("custom-".length);
	return compactProviderName(route.label?.trim() || route.provider);
};

// 自定义供应商的名字常常是用户填的中转地址，整串 URL 塞进左栏会挤掉模型列，
// 只留主机名（cdn.kittyapi.xyz）既够识别又不占宽。
const compactProviderName = (name: string) => {
	const host = /^https?:\/\/([^/?#]+)/i.exec(name)?.[1];
	return host ? host.replace(/^www\./i, "") : name;
};

const fallbackFamilyForRoute = (route: GenerationRoute): GenerationFamily => ({
	id: route.familyId,
	label: route.familyId || "Text",
	kind: route.kind,
});

const fallbackVersionForRoute = (route: GenerationRoute): GenerationVersion => ({
	id: route.versionId,
	familyId: route.familyId,
	label: route.model || route.versionId,
	kind: route.kind,
	canonicalModel: route.model,
	capabilities: {
		async: route.async,
		supportsReferenceUrls: route.supportsReferenceUrls,
	},
});

const ensurePromptOptimizeConversation = async ({
	conversationId,
	conversationScopeId,
	conversationTitle,
}: {
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
}) => {
	const id = conversationId?.trim();
	const scopeId = conversationScopeId?.trim();
	const title = conversationTitle?.trim();
	if (!id || !scopeId || !title) return;

	await createGenerationConversation({
		id,
		kind: "text",
		scopeId,
		title,
	});
};

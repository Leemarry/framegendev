import {
	createGenerationConversation,
	type GenerationContentSourceRef,
	type GenerationFamily,
	type GenerationMessageRequest,
	type GenerationModelsResponse,
	type GenerationProviderInfo,
	type GenerationProviderType,
	type GenerationRoute,
	type GenerationVersion,
	type LocalTextAgent,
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

/**
 * 优化提示词的执行体。
 *
 * 抽成纯函数是为了让「优化」不再绑在某个面板的生命周期上：
 * 用户切到下一个角色时，原面板会卸载，hook 里的 AbortController 会连带掐掉请求。
 * 全局中心（{@link startPromptOptimize}）拿这个函数跑任务，切角色只是换视图，任务照旧。
 */
/** 默认的系统提示词；用户可在设置里覆盖（见 useSystemPromptText）。 */
export const promptOptimizeSystemInstruction = [
	"你是提示词优化助手，负责把“用户的输入”改写成一条可直接用于生成的高质量提示词。",
	"以“优化 prompt”为风格基准，把其中的媒介、画风和质量要求融入改写结果。",
	"保留“用户的输入”中的主体、动作、场景等核心内容，不要引入无关的新主体。",
	"严格保持原有媒介与画风（如 2D 动漫、插画、写实摄影等），不得改成另一种风格方向。",
	"只输出优化后的提示词正文，不要任何解释、标题、寒暄、标签、Markdown、代码块、JSON、思考过程或额外信息。",
].join("\n");

export interface PromptOptimizeRunInput {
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

export interface PromptOptimizeRunContext {
	buildUserPrompt?: (input: PromptOptimizeRunInput) => string;
	capabilityId?: string;
	catalog?: GenerationModelsResponse;
	codexAvailable?: boolean;
	conversationId?: string | null;
	conversationScopeId?: string | null;
	conversationTitle?: string | null;
	documentContext?: GenerationMessageRequest["documentContext"];
	historySessionId?: string | null;
	localAgents?: readonly LocalTextAgent[];
	preferCodex?: boolean;
	projectId?: string | null;
	/** 生成类型决定服务端选哪条优化提示词：视频走视频模板，其余走通用模板。 */
	promptKind?: "audio" | "image" | "text" | "video";
	referencePreviousShot?: boolean;
	route?: GenerationRoute | null;
	systemInstruction?: string;
}

export interface PromptOptimizeRunHandlers {
	/** 只要上游有内容回来就回调一次，用来把「还活着」和「没动静」区分开。 */
	onActivity?: () => void;
	/** 流式增量，只在正文可以边出边写时回调（视频/分段场景不回调）。 */
	onDelta?: (prompt: string) => void;
	onOptimized?: (prompt: string) => void;
	signal?: AbortSignal;
}

export interface PromptOptimizeRunResult {
	cancelled: boolean;
	/** 与 currentPrompt 完全一致时为 true，用于提示“没有变化”。 */
	unchanged: boolean;
	error?: string;
	prompt: string | null;
}

export const runPromptOptimize = async (
	context: PromptOptimizeRunContext,
	input: PromptOptimizeRunInput,
	handlers: PromptOptimizeRunHandlers = {},
): Promise<PromptOptimizeRunResult> => {
	const { signal } = handlers;
	const promptKind = context.promptKind ?? "image";
	const serverComposed = !context.buildUserPrompt;
	const textRoute = context.preferCodex
		? null
		: (context.route ?? resolveTextRoute(context.catalog, context.localAgents ?? []));
	const textExecutor = textRoute ? "route" : context.codexAvailable ? "codex" : null;
	const activeSystemInstruction = context.systemInstruction;

	if (!textExecutor) {
		return {
			cancelled: false,
			error: "没有可用的文本生成模型，请配置文本模型或安装并登录本地 Agent。",
			prompt: null,
			unchanged: false,
		};
	}

	let accumulated = "";
	let finalOptimizedPrompt = "";
	let failedMessage = "";
	const normalizedProjectId = context.projectId?.trim() || undefined;

	try {
		await ensurePromptOptimizeConversation({
			conversationId: context.conversationId,
			conversationScopeId: context.conversationScopeId,
			conversationTitle: context.conversationTitle,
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
					historySessionId: context.historySessionId?.trim() || undefined,
					referencePreviousShot:
						promptKind === "video"
							? (input.referencePreviousShot ?? context.referencePreviousShot)
							: undefined,
				}
			: undefined;

		await streamGenerationText(
			{
				kind: "text",
				textExecutor,
				conversationId: context.conversationId?.trim() || undefined,
				scopeId: context.conversationScopeId?.trim() || undefined,
				projectId: normalizedProjectId,
				documentContext: context.documentContext ?? undefined,
				capabilityId: context.capabilityId,
				familyId: textRoute?.familyId,
				versionId: textRoute?.versionId,
				routeId: textRoute?.id ?? "",
				provider: textRoute?.provider,
				modelId: textRoute?.legacyModelId ?? "",
				model: textRoute?.model ?? "",
				prompt: context.buildUserPrompt ? context.buildUserPrompt(input) : input.currentPrompt,
				promptOptimization,
				sourceRefs: input.sourceRefs,
				params: activeSystemInstruction ? { system_instruction: activeSystemInstruction } : {},
				referenceUrls: [],
				referenceAssetIds: [],
			},
			{
				signal,
				onDelta: (delta) => {
					if (signal?.aborted) return;
					handlers.onActivity?.();
					accumulated += delta;
					// 视频整段结果只以最终消息为准，流式片段不是最终段落，
					// 不能拿半截内容覆盖用户当前提示词。
					if (promptKind === "video" || context.documentContext?.sectionId) return;
					if (context.historySessionId) return;
					const cleanedPrompt = cleanPromptOptimizeOutput(accumulated);
					if (cleanedPrompt) handlers.onDelta?.(cleanedPrompt);
				},
				onDone: (message) => {
					if (signal?.aborted) return;
					const finalPrompt = cleanPromptOptimizeOutput(
						message.text?.trim() || message.message?.trim() || "",
					);
					if (finalPrompt) finalOptimizedPrompt = finalPrompt;
				},
				onError: (message) => {
					if (signal?.aborted) return;
					failedMessage = message || "提示词优化失败。";
				},
			},
		);
		if (signal?.aborted) return { cancelled: true, prompt: null, unchanged: false };
		if (failedMessage) {
			return { cancelled: false, error: failedMessage, prompt: null, unchanged: false };
		}
		const optimizedPrompt = finalOptimizedPrompt || cleanPromptOptimizeOutput(accumulated.trim());
		if (!optimizedPrompt) return { cancelled: false, prompt: null, unchanged: false };
		handlers.onOptimized?.(optimizedPrompt);
		return {
			cancelled: false,
			prompt: optimizedPrompt,
			unchanged: optimizedPrompt.trim() === input.currentPrompt.trim(),
		};
	} catch (caught) {
		if (signal?.aborted) return { cancelled: true, prompt: null, unchanged: false };
		return {
			cancelled: false,
			error: caught instanceof Error ? caught.message : "提示词优化失败，请稍后重试。",
			prompt: null,
			unchanged: false,
		};
	}
};

export const resolveTextRoute = (
	catalog?: GenerationModelsResponse,
	localAgents: readonly LocalTextAgent[] = [],
): GenerationRoute | null => {
	const remembered = readLastUsedModelRouteId("prompt-optimize");
	// 上次显式选了「当前 Agent」，就继续走 Codex，不要偷偷换回某个文本模型。
	if (remembered === lastUsedCodexModelId) return null;

	const textRoutes = promptOptimizeModelOptions(catalog, localAgents).map((option) => option.route);
	if (textRoutes.length > 0) {
		return preferredRoute(textRoutes, "prompt-optimize") ?? textRoutes[0] ?? null;
	}
	return null;
};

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

export const promptOptimizeModelOptions = (
	catalog?: GenerationModelsResponse,
	localAgents: readonly LocalTextAgent[] = [],
	includeCodexModels = false,
): PromptOptimizeModelOption[] => {
	const resolved = catalogOrFallback(catalog);
	const routes = resolved.routes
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
	const localOptions: PromptOptimizeModelOption[] = localAgents
		.filter((agent) => includeCodexModels || agent.id !== "codex")
		.flatMap((agent) =>
			agent.models.map((model) => {
				const id = `local-agent/${agent.id}/${model.id}`;
				const family: GenerationFamily = { id: agent.id, label: agent.name, kind: "text" };
				const version: GenerationVersion = {
					id,
					familyId: agent.id,
					label: model.name,
					kind: "text",
					canonicalModel: model.id,
					capabilities: { async: false, supportsReferenceUrls: false },
				};
				const route: GenerationRoute = {
					id,
					familyId: agent.id,
					versionId: id,
					label: agent.name,
					kind: "text",
					provider: `local-agent/${agent.id}`,
					model: model.id,
					adapter: "acp",
					docUrl: "",
					async: false,
					supportsReferenceUrls: false,
					status: "available",
					configured: true,
					params: [],
				};
				return {
					id,
					family,
					version,
					route,
					label: `${model.name} · ${agent.name}`,
					providerName: agent.name,
					providerType: "local",
				};
			}),
		);
	return [...localOptions, ...routes];
};

export const cleanPromptOptimizeOutput = (value: string) => {
	let text = stripThinkTags(value).trim();
	text = stripWrappingCodeFence(text);
	text = stripPromptOptimizeLabel(text);
	text = stripWrappingCodeFence(text);
	return text.trim();
};

const firstOption = (options: readonly PromptOptimizeModelOption[]) => options[0] ?? null;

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

/**
 * 追加提示词只做原样拼接：优化完成后接在结果后面，不进改写。
 * 与服务端 ApplyGenerationPromptSupplements 的拼接规则保持一致。
 */
export const appendPromptOptimizeText = (appendPrompt: string, basePrompt: string) => {
	const base = basePrompt.trim();
	const append = appendPrompt.trim();
	if (!append) return base;
	if (!base) return append;
	if (base.includes(append)) return base;
	return `${base}\n\n${append}`;
};

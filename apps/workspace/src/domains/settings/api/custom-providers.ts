import http from "@/shared/lib/http";
import type { ParamCombo } from "@/api/types/generation";

export type CustomProtocol =
	| "openai-completions"
	| "openai-responses"
	| "anthropic-messages"
	| "openai-images"
	| "openai-video"
	| "openai-audio"
	| "comfyui";

/**
 * 供应商的接入方式。
 *
 * - `aggregate`：只填 Base URL 和 Key，模型清单来自对方的 `/models`，能力按模型名推断。
 * - `custom`：逐个模型手写卡片，自己声明协议与能力。
 *
 * 老数据没有这个字段，一律按 `custom` 解读，见 `customProviderModeOf`。
 */
export type CustomProviderMode = "aggregate" | "custom";
export interface CustomModel {
	id: string;
	name: string;
	kind: "text" | "image" | "video" | "audio";
	protocol: CustomProtocol;
	streaming: boolean;
	tools: boolean;
	vision: boolean;
	contextWindow?: number;
	maxOutputTokens?: number;
	generation: boolean;
	editing: boolean;
	maxReferenceImages?: number;
	sizes?: string[];
	qualities?: string[];
	outputFormats?: string[];
	/** 异步媒体协议：时长、比例、分辨率会变成生成面板的下拉选项。 */
	durations?: string[];
	ratios?: string[];
	resolutions?: string[];
	/** 模式和联动约束由模型定义；没有声明就不推断首尾帧能力。 */
	videoModes?: string[];
	paramCombos?: ParamCombo[];
	/**
	 * 异步媒体协议：三个接口路径覆盖。
	 * 视频留空时用 `/videos`、`/videos/{id}`、`/videos/{id}/content`；
	 * 音频没有统一布局，提交与查询路径必须自己填。
	 */
	submitPath?: string;
	pollPath?: string;
	contentPath?: string;
	/**
	 * 异步媒体协议：这条模型的「方言表」。
	 *
	 * 各家中转骨架相同（POST 建任务 → GET 查状态 → 取 URL），但字段名不同：
	 * 参考图有 `image_urls` / `images` / `image`，比例有 `aspect_ratio` / `ratio`。
	 * 留空即用协议默认值，所以老数据完全不受影响；新增一家中转只填这里，不改代码。
	 */
	wire?: CustomModelWire;
	/**
	 * ComfyUI 协议：用「保存（API 格式）」导出的工作流 JSON。
	 * 提交时替换 {{prompt}} / {{negative_prompt}} / {{seed}} / {{width}} /
	 * {{height}} / {{length}} / {{image}} / {{image_N}} 这些占位符。
	 */
	workflow?: string;
	/**
	 * ComfyUI 协议：把「4 秒」换算成工作流帧数的网格，
	 * frames = ceil((秒 × fps − offset) / step) × step + offset。
	 */
	frameGrid?: CustomFrameGrid;
	/**
	 * ComfyUI 协议：分辨率 × 比例 → 实际像素。`{"0.2MP":{"16:9":[608,352]}}`。
	 * 预设名（0.2MP、768p）不是可推导的数字，所以必须声明。
	 */
	pixels?: Record<string, Record<string, [number, number]>>;
}
/** ComfyUI 工作流的帧数网格声明。 */
export interface CustomFrameGrid {
	fps: number;
	step: number;
	offset: number;
}

/**
 * 一条模型的「方言表」：只描述字段名，不含任何厂商分支。
 *
 * 实测三家中转的写法差异：
 *
 *	KOKO      POST /videos              ratio         images        mode
 *	lingdong  POST /video/generations   ratio         images        —
 *	token6688 POST /videos/generations  aspect_ratio  images        mode
 *
 * 留空一律走协议默认值（image_urls / aspect_ratio / quality / 不发 mode），
 * 因此老数据零影响。
 */
export interface CustomModelWire {
	referenceField?: string;
	ratioField?: string;
	qualityField?: string;
	modeField?: string;
}
export interface CustomProviderDefinition {
	schemaVersion: 1;
	id: string;
	name: string;
	baseURL: string;
	enabled: boolean;
	/** 缺省视为 `custom`，兼容本字段出现之前保存的定义。 */
	mode?: CustomProviderMode;
	models: CustomModel[];
}

/** 取接入方式，老定义一律按 `custom` 解读。 */
export const customProviderModeOf = (
	definition: Pick<CustomProviderDefinition, "mode"> & Partial<CustomProviderDefinition>,
): CustomProviderMode => (definition.mode === "aggregate" ? "aggregate" : "custom");
export interface CustomTestResult {
	modelId: string;
	protocol: CustomProtocol;
	operation: string;
	passed: boolean;
	message: string;
	testedAt: string;
}
export interface CustomProvider {
	definition: CustomProviderDefinition;
	revision: string;
	configured: boolean;
	masked?: string;
	tests: CustomTestResult[];
}
export interface CustomMutation {
	definition: CustomProviderDefinition;
	revision?: string;
	apiKey?: string;
}
export const customProvidersKey = "/settings/custom-providers";
export const getCustomProviders = async () =>
	(await http.get<{ providers: CustomProvider[] }>(customProvidersKey)).data;
export const saveCustomProvider = async (input: CustomMutation, id?: string) =>
	(id
		? await http.put<CustomProvider>(`${customProvidersKey}/${encodeURIComponent(id)}`, input)
		: await http.post<CustomProvider>(customProvidersKey, input)
	).data;
export const deleteCustomProvider = async (provider: CustomProvider) =>
	http.delete(`${customProvidersKey}/${encodeURIComponent(provider.definition.id)}`, {
		params: { revision: provider.revision },
	});
export const clearCustomProviderKey = async (provider: CustomProvider) =>
	http.delete(`${customProvidersKey}/${encodeURIComponent(provider.definition.id)}/api-key`, {
		params: { revision: provider.revision },
	});
export const validateCustomProvider = async (value: unknown) =>
	(await http.post<CustomProviderDefinition>(`${customProvidersKey}/validate`, value)).data;
export const discoverCustomModels = async (
	input: {
		baseURL: string;
		protocol: CustomProtocol;
		apiKey?: string;
		providerId?: string;
		revision?: string;
	},
	signal?: AbortSignal,
) =>
	// kind 是服务端从上游 category / capabilities / supported_endpoint_types
	// 推断出来的提示值，仅供候选列表预选与标注，不代表能力已验证。
	(
		await http.post<{ models: { id: string; name: string; kind?: CustomModel["kind"] }[] }>(
			`${customProvidersKey}/discover-models`,
			input,
			{ timeout: 35000, signal },
		)
	).data;
export const testCustomProvider = async (
	provider: CustomProvider,
	input: {
		modelId: string;
		protocol: CustomProtocol;
		operation: string;
		prompt: string;
		referenceURLs?: string[];
	},
	signal?: AbortSignal,
) =>
	(
		await http.post<CustomTestResult>(
			`${customProvidersKey}/${encodeURIComponent(provider.definition.id)}/test`,
			{ ...input, revision: provider.revision },
			{ timeout: 190000, signal },
		)
	).data;

export const customProviderError = (error: unknown) =>
	error && typeof error === "object" && "message" in error
		? String(error.message)
		: "操作失败，请重试";

/**
 * 协议决定产物类型，新增协议只改这一处。
 * 与后端 `custom.ProtocolValues` 保持一致。
 */
export const protocolKinds: Record<CustomProtocol, CustomModel["kind"]> = {
	"openai-completions": "text",
	"openai-responses": "text",
	"anthropic-messages": "text",
	"openai-images": "image",
	"openai-video": "video",
	"openai-audio": "audio",
	comfyui: "video",
};

/** 模型卡片与种类标签的文案来源，新增 kind 只改这一处。 */
export const customModelKindLabels: Record<CustomModel["kind"], string> = {
	text: "文本",
	image: "图片",
	video: "视频",
	audio: "音频",
};

export const emptyCustomModel = (protocol: CustomProtocol = "openai-completions"): CustomModel => ({
	id: "",
	name: "",
	kind: protocolKinds[protocol],
	protocol,
	streaming: false,
	tools: false,
	vision: false,
	// 只有文本以外的协议需要声明生成能力。
	generation: protocolKinds[protocol] !== "text",
	editing: false,
});

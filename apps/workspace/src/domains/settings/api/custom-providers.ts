import http from "@/shared/lib/http";
import type { ParamCombo } from "@/api/types/generation";

export type CustomProtocol =
	| "openai-chat"
	| "async-media"
	| "openai-completions"
	| "openai-responses"
	| "anthropic-messages"
	| "openai-images"
	| "openai-video"
	| "openai-videos"
	| "scripted-http-v1"
	| "openai-audio"
	| "comfyui";

/**
 * 供应商的接入方式。
 *
 * - `aggregate`：从上游自动发现，服务端归一化能力。
 * - `custom`：从配置文件导入。此字段仅用于兼容旧定义的来源标记。
 *
 * 老数据没有这个字段，一律按 `custom` 解读，见 `customProviderModeOf`。
 */
export type CustomProviderMode = "aggregate" | "custom";
export interface CustomModel {
	[key: string]: unknown;
	id: string;
	/** 多输出模型的路由 id；单输出模型留空。 */
	routeId?: string;
	name: string;
	kind: "text" | "image" | "video" | "audio" | "unknown";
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
	capabilities?: CustomModelCapabilities;
	protocolGroup?: string;
	/** 协议名称字符串，例如 `openai-video`；后端字段是 string，不是对象。 */
	protocolOverride?: string;
	script?: { version: 1; source: string };
	requestOverride?: CustomModelWire;
	resultOverride?: CustomModelWire;
	metadata?: Record<string, unknown>;
}
export interface CustomModelCapabilities {
	input?: string[];
	output?: string[];
	operations?: string[];
	params?: {
		durations?: string[];
		ratios?: string[];
		resolutions?: string[];
		qualities?: string[];
		sizes?: string[];
		maxReferenceImages?: number;
		[key: string]: unknown;
	};
	unknown?: boolean;
	[key: string]: unknown;
}
export interface CustomProtocolGroup {
	adapter: string;
	script?: { version: 1; source: string };
	[key: string]: unknown;
}
/** ComfyUI 工作流的帧数网格声明。 */
export interface CustomFrameGrid {
	fps: number;
	step: number;
	offset: number;
}

/**
 * 一条模型的「接线表」：只描述字段名与取值映射，不含任何厂商分支。
 *
 * 参考图字段可能是 `image_urls` 或 `images`，比例字段可能是 `aspect_ratio`
 * 或 `ratio`；这些差异都填在这里。留空一律走协议默认值，因此老数据零影响。
 *
 * 与后端 `custom.Wire` 保持一致；保留索引签名是为了导入/导出时不丢未知扩展字段。
 */
export interface CustomModelWire {
	submitPath?: string;
	pollPath?: string;
	contentPath?: string;
	taskIDPaths?: string[];
	modelField?: string;
	promptField?: string;
	durationField?: string;
	durationAsString?: boolean;
	sizeField?: string;
	referenceShape?: string;
	ratioField?: string;
	resolutionField?: string;
	qualityField?: string;
	referenceField?: string;
	imagesField?: string;
	videosField?: string;
	audiosField?: string;
	firstFrameField?: string;
	lastFrameField?: string;
	promptReferenceTemplate?: Record<string, string>;
	modeField?: string;
	modeValues?: Record<string, string>;
	extra?: Record<string, unknown>;
	statusKeys?: string[];
	statusValues?: Record<string, string>;
	resultPaths?: string[];
	base64Paths?: string[];
	mimePaths?: string[];
	[key: string]: unknown;
}
export interface CustomProviderDefinition {
	[key: string]: unknown;
	schemaVersion: 1 | 2;
	/** 服务端迁移过的旧定义会保留这个标记；用于刷新时替换迁移生成的默认能力。 */
	legacySchemaVersion?: number;
	id: string;
	name: string;
	baseURL: string;
	enabled: boolean;
	/** 缺省视为 `custom`，兼容本字段出现之前保存的定义。 */
	mode?: CustomProviderMode;
	models: CustomModel[];
	protocolGroups?: Record<string, CustomProtocolGroup>;
	metadata?: Record<string, unknown>;
	auth?: { type: string; [key: string]: unknown };
}

/** 取接入方式，老定义一律按 `custom` 解读。 */
export const customProviderModeOf = (
	definition: Pick<CustomProviderDefinition, "mode"> & Partial<CustomProviderDefinition>,
): CustomProviderMode => (definition.mode === "aggregate" ? "aggregate" : "custom");

/**
 * 下载用的配置模板由后端生成，前端只负责保存文件。
 *
 * 模板必须能通过 `custom.Definition.Validate`，字段也会随协议演进；放在后端
 * 只有一份事实源，避免前端手写的模板与校验规则漂移。
 */
export const getCustomProviderTemplate = async () =>
	(await http.get<CustomProviderDefinition>(`${customProvidersKey}/template`)).data;
export const exportCustomProvider = async (id: string) =>
	(
		await http.get<CustomProviderDefinition>(
			`${customProvidersKey}/${encodeURIComponent(id)}/export`,
		)
	).data;
export interface CustomTestResult {
	revision?: string;
	taskId?: string;
	pending?: boolean;
	modelId: string;
	protocol: CustomProtocol;
	operation: string;
	passed: boolean;
	message: string;
	testedAt: string;
	status?: string;
	text?: string;
	artifacts?: { kind: string; mimeType: string; bytes: number }[];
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

/**
 * 把 DSH 应用「Models」页配置的中转同步成本地供应商。
 *
 * 只增删改 `source=dsh` 的托管行；用户自己建的其他供应商不受影响，
 * 所以这个接口可以放心在打开页面时自动调用。同一条中转已经有一份手工建的
 * （baseURL 相同）时会被「认领」，不会再多出一条重复行。
 */
export interface DSHProviderSyncResult {
	/** 本机没有 DSH 配置时为 false，界面保持静默。 */
	available: boolean;
	added: string[];
	/** 之前手工建过、这次被 DSH 接管的供应商 ID。 */
	adopted: string[];
	updated: string[];
	removed: string[];
	skipped: string[];
}
export const syncDSHProviders = async () =>
	(await http.post<DSHProviderSyncResult>(`${customProvidersKey}/dsh-sync`)).data;
/** Discovery is normalized by the server; the UI must retain its complete declaration. */
export type DiscoveredCustomModel = CustomModel;
export const discoverCustomModels = async (
	input: {
		baseURL: string;
		protocol?: CustomProtocol;
		apiKey?: string;
		providerId?: string;
		revision?: string;
	},
	signal?: AbortSignal,
) =>
	// Discovery does not perform paid model invocations.
	(
		await http.post<{
			models: DiscoveredCustomModel[];
			baseURL: string;
			protocolGroups?: Record<string, CustomProtocolGroup>;
			metadata?: Record<string, unknown>;
		}>(`${customProvidersKey}/discover-models`, input, { timeout: 35000, signal })
	).data;
export const testCustomProvider = async (
	provider: CustomProvider,
	input: {
		modelId: string;
		taskId?: string;
		protocol: CustomProtocol;
		operation: string;
		prompt: string;
		referenceURLs?: string[];
		referenceMedia?: {
			kind: "image" | "video" | "audio";
			role: "reference" | "firstFrame" | "lastFrame";
			url: string;
			base64?: string;
			mimeType?: string;
		}[];
		params?: {
			duration?: string;
			aspectRatio?: string;
			resolution?: string;
			quality?: string;
			size?: string;
		};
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
	"openai-chat": "text",
	"async-media": "video",
	"openai-completions": "text",
	"openai-responses": "text",
	"anthropic-messages": "text",
	"openai-images": "image",
	"openai-video": "video",
	"openai-videos": "video",
	"openai-audio": "audio",
	"scripted-http-v1": "unknown",
	comfyui: "video",
};

/** 模型卡片与种类标签的文案来源，新增 kind 只改这一处。 */
export const customModelKindLabels: Record<CustomModel["kind"], string> = {
	unknown: "未确认",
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

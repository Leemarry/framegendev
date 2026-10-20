import {
	customModelKindLabels,
	type CustomModel,
	type CustomProtocol,
} from "../api/custom-providers";

/**
 * 聚合供应商的模型能力推断。
 *
 * 聚合站（one-api / new-api / OpenRouter 一类）的 `/models` 只给出模型 id 和显示名，
 * 后端 `DiscoverCustomModels` **有意不返回能力声明**（见 `custom_provider_operations.go`
 * 的注释「deliberately excludes unverified capability claims」），所以能力只能按模型名推断。
 *
 * 推断结果必须满足后端 `custom.Definition.Validate` 的约束，否则保存会被拒绝：
 * - 文本协议：`kind` 必须是 text，且 `generation` / `editing` 必须为 false
 * - 图片协议：`kind` 必须是 image，`generation || editing` 为真，且
 *   `streaming` / `tools` / `vision` 必须为 false，`editing` 时参考图数量在 1–16
 *
 * 尺寸、质量、输出格式**一律留空**：聚合站到底支持哪些尺寸无从推断，留空时后端
 * `Definition.Route` 不会生成对应参数，比猜一个错的好。
 */

/** 这些模型不是生成模型，拿到了也调不通，直接过滤掉。 */
const unsupportedTokens = new Set([
	"embedding",
	"embeddings",
	"embed",
	"tts",
	"whisper",
	"transcribe",
	"transcription",
	"moderation",
	"rerank",
	"reranker",
	"clip",
	"bge",
	"m3e",
	"davinci",
	"babbage",
	"guarding",
]);

/** 命中任一 token 即视为图片生成模型。 */
const imageTokens = new Set([
	"image",
	"images",
	"dall",
	"dalle",
	"flux",
	"sdxl",
	"seedream",
	"imagen",
	"midjourney",
	"diffusion",
	"kontext",
	"banana",
]);

/** 命中任一 token 即视为支持参考图改图。 */
const editingTokens = new Set(["edit", "edits", "kontext", "seedream", "remix", "inpaint"]);

/** 命中任一 token 即视为可读图，用于文本模型的多模态标记。 */
const visionTokens = new Set(["vision", "vl", "omni", "gemini", "4o", "multimodal"]);

/** 把模型 id 切成小写 token，`gpt-image-1` → `["gpt", "image", "1"]`。 */
export const modelIdTokens = (id: string): string[] =>
	id
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);

/** 参数生成、转录、向量之类的模型在聚合站上很常见，但我们的链路用不了它们。 */
export const isUnsupportedAggregateModel = (id: string): boolean =>
	modelIdTokens(id).some((token) => unsupportedTokens.has(token));

/**
 * 推断单个模型的能力。
 *
 * `baseProtocol` 是用户在「获取模型列表」时选择的协议。图片协议下所有模型都当图片；
 * 其余协议下再按模型名区分「其实是图片模型」的那些。
 */
export const inferCustomModel = (
	id: string,
	name: string,
	baseProtocol: CustomProtocol,
): CustomModel => {
	const tokens = modelIdTokens(id);
	// 后端要求模型名称非空，这里统一兜底，保证产出的定义一定合法。
	const label = name.trim() || id;
	const looksImage =
		baseProtocol === "openai-images" ||
		tokens.some((token) => imageTokens.has(token)) ||
		modelIdTokens(label).some((token) => imageTokens.has(token));

	if (looksImage) {
		// `editing` 决定是否允许带参考图改图；无法确认时保守设为不允许。
		const editing = tokens.some((token) => editingTokens.has(token));
		return {
			id,
			name: label,
			kind: "image",
			protocol: "openai-images",
			streaming: false,
			tools: false,
			vision: false,
			generation: true,
			editing,
			...(editing ? { maxReferenceImages: 1 } : {}),
		};
	}

	return {
		id,
		name: label,
		kind: "text",
		// 走到这里说明 baseProtocol 不是 openai-images（否则上面已判为图片模型）。
		protocol: baseProtocol,
		streaming: true,
		tools: true,
		vision: tokens.some((token) => visionTokens.has(token)),
		generation: false,
		editing: false,
	};
};

export interface DiscoveredModelLike {
	id: string;
	name: string;
}

export interface AggregateInferenceResult {
	models: CustomModel[];
	/** 被过滤掉的模型 id，用于在界面上如实说明「为什么少了几个」。 */
	skipped: string[];
}

/** 把 `/models` 的返回推断成可直接保存的模型定义。 */
export const inferAggregateModels = (
	discovered: DiscoveredModelLike[],
	baseProtocol: CustomProtocol,
): AggregateInferenceResult => {
	const models: CustomModel[] = [];
	const skipped: string[] = [];
	const seen = new Set<string>();
	for (const item of discovered) {
		const id = item.id.trim();
		if (!id) continue;
		if (isUnsupportedAggregateModel(id)) {
			skipped.push(id);
			continue;
		}
		const model = inferCustomModel(id, item.name, baseProtocol);
		// 后端按「协议 + 模型 id」查重，这里提前去重，避免点保存才报错。
		const key = `${model.protocol}:${model.id}`;
		if (seen.has(key)) continue;
		seen.add(key);
		models.push(model);
	}
	return { models, skipped };
};

/** 模型卡片上的种类标签，聚合模式下用来让用户看清推断了什么。 */
export const aggregateModelKindLabel = (model: CustomModel): string => {
	const label = customModelKindLabels[model.kind];
	return model.kind === "image" && model.editing ? `${label} · 可改图` : label;
};

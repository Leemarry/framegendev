import {
	customModelKindLabels,
	protocolKinds,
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

/** 命中任一 token 即视为视频生成模型（仅在上游未给 kind 时兜底）。 */
const videoTokens = new Set([
	"video",
	"kling",
	"veo",
	"sora",
	"seedance",
	"wan",
	"pixverse",
	"hailuo",
	"vidu",
	"cvk",
]);

/** 命中任一 token 即视为支持参考图改图。 */
const editingTokens = new Set(["edit", "edits", "kontext", "seedream", "remix", "inpaint"]);

/**
 * 关键词命中用**子串**而不是分词结果。
 *
 * 与后端 `classifyDiscoveredKind`（`strings.Contains(lowerID, hint)`）保持一致：
 * 像 `viduq3`、`seedance2` 这类把关键词嵌在词中间的 id，分词后是一个整体词，
 * 只按 token 比对会漏掉，而这正是用户实际遇到的「seedance 显示成图片」的场景。
 */
const matchesAnyKeyword = (value: string, keywords: Set<string>) => {
	const lower = value.toLowerCase();
	for (const keyword of keywords) {
		if (lower.includes(keyword)) return true;
	}
	return false;
};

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
 * `kindHint` 是服务端 `/discover-models` 返回的 `kind`（来自上游的 category /
 * capabilities / supported_endpoint_types，含名字兜底，见 docs/dev/custom-provider-video-import.md）。
 * **有服务端结论时一律以它为准**，下面的按名字推断只在旧服务端（不返回 kind）时兜底，
 * 避免同一套判定在前后端各写一遍却漂移。
 *
 * `baseProtocol` 是用户在「获取模型列表」时选择的协议，只决定文本模型走哪个协议；
 * 图片/视频模型各自固定到能产出对应素材的协议，否则保存时会被
 * `custom.Definition.Validate` 以「协议与模型能力不匹配」拒绝。
 */
export const inferCustomModel = (
	id: string,
	name: string,
	baseProtocol: CustomProtocol,
	kindHint?: CustomModel["kind"],
): CustomModel => {
	const tokens = modelIdTokens(id);
	// 后端要求模型名称非空，这里统一兜底，保证产出的定义一定合法。
	const label = name.trim() || id;
	const nameTokens = modelIdTokens(label);
	const looksVideo = matchesAnyKeyword(id, videoTokens) || matchesAnyKeyword(label, videoTokens);
	const looksImage =
		baseProtocol === "openai-images" ||
		tokens.some((token) => imageTokens.has(token)) ||
		nameTokens.some((token) => imageTokens.has(token));

	// 服务端明确给出 video 时，即使协议下拉选的是图片也不能改判成图片：
	// seedance / kling 这类模型在聚合站里就是视频，判成图片会出现在图片模型下拉里。
	const kind = kindHint === "video" || (!kindHint && looksVideo) ? "video" : undefined;

	if (kind === "video") {
		// 视频协议要求 generation 为真、streaming/tools/vision/editing 全为假。
		//
		// maxReferenceImages 必须 > 0：这个字段是参考图链路的开关，为 0 时
		// 界面直接显示「当前供应商不使用参考媒体」，请求里也不会带图片，
		// 于是人物一致性彻底失效（实测 seedance 出片和参考人物完全不像）。
		// 1 是保底值——只开一张参考图的入口；首尾帧仍然受 comfyui 协议限制，
		// 这里给的是图生视频的单图参考能力。
		return {
			id,
			name: label,
			kind: "video",
			protocol: "openai-video",
			streaming: false,
			tools: false,
			vision: false,
			generation: true,
			editing: false,
			maxReferenceImages: 1,
		};
	}

	const imageKind = kindHint === "image" || (!kindHint && looksImage);
	if (imageKind) {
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
		// 走到这里说明该模型按文本处理；若用户选的协议产出别的素材（图片/视频），
		// 文本模型必须回落到文本协议，否则后端会因为协议与能力不匹配拒绝保存。
		protocol: protocolKinds[baseProtocol] === "text" ? baseProtocol : "openai-completions",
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
	/** 服务端推断的类别，优先于按名字推断，见 `inferCustomModel`。 */
	kind?: CustomModel["kind"];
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
		const model = inferCustomModel(id, item.name, baseProtocol, item.kind);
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

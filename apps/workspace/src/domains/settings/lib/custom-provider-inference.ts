import type { CustomModel } from "../api/custom-providers";

/** UI projection only: the backend owns capability discovery and protocol inference. */
export const modelParameterOptions = (model: CustomModel) => {
	const params = model.capabilities?.params;
	const declarations = [
		{ key: "duration", label: "时长（秒）", values: params?.durations ?? model.durations },
		{ key: "aspectRatio", label: "画面比例", values: params?.ratios ?? model.ratios },
		{ key: "resolution", label: "分辨率", values: params?.resolutions ?? model.resolutions },
		{ key: "quality", label: "画质", values: params?.qualities ?? model.qualities },
		{ key: "size", label: "尺寸", values: params?.sizes ?? model.sizes },
	] as const;
	return declarations.flatMap((item) =>
		item.values?.length ? [{ ...item, values: item.values }] : [],
	);
};

export const customModelKey = (model: CustomModel) =>
	`${model.protocolGroup ?? model.protocol}:${model.id}`;

/** 模型能力筛选项：除「全部」外，输入或输出任一方向命中即可。 */
export type ModelModalityFilter = "all" | "text" | "image" | "video" | "other";

export const modelModalityFilters: ReadonlyArray<{
	value: ModelModalityFilter;
	label: string;
}> = [
	{ value: "all", label: "全部" },
	{ value: "image", label: "图片" },
	{ value: "text", label: "文本" },
	{ value: "video", label: "视频" },
	{ value: "other", label: "其他" },
];

const primaryModalities = new Set(["text", "image", "video"]);

const modalityAliases: Record<string, string> = {
	text: "text",
	chat: "text",
	llm: "text",
	completion: "text",
	completions: "text",
	image: "image",
	images: "image",
	vision: "image",
	video: "video",
	videos: "video",
	audio: "audio",
	audios: "audio",
	speech: "audio",
	tts: "audio",
};

const normalizeModality = (value: string) => {
	const normalized = value.trim().toLowerCase();
	return modalityAliases[normalized] ?? normalized;
};

/** 汇总模型主类型与声明的输入/输出模态；未声明时退回主类型，兼容旧数据。 */
const modelModalities = (model: CustomModel): ReadonlySet<string> => {
	const kind = normalizeModality(model.kind);
	const declared = [...(model.capabilities?.input ?? []), ...(model.capabilities?.output ?? [])]
		.map(normalizeModality)
		.filter(Boolean);
	// 旧版文本模型没有 capabilities，只靠 vision 标记图片输入能力。
	if (model.vision) declared.push("image");
	if (!declared.length) return new Set([kind]);
	const modalities = new Set(declared);
	if (kind !== "unknown") modalities.add(kind);
	return modalities;
};

export const matchesModelModalityFilter = (
	model: CustomModel,
	filter: ModelModalityFilter,
): boolean => {
	if (filter === "all") return true;
	const modalities = modelModalities(model);
	if (filter === "other") {
		return [...modalities].some((value) => !primaryModalities.has(value));
	}
	return modalities.has(filter);
};

export interface MergeDiscoveredModelsOptions {
	/**
	 * 旧版定义迁移时会把未声明的输入写成 text、参考图上限写成 0。
	 * 这类默认值不是用户配置，刷新时应让服务端新发现的能力覆盖它。
	 */
	legacyCapabilities?: boolean;
}

/** Refreshing a catalogue must never erase saved private fields or unavailable models. */
export const mergeDiscoveredModels = (
	existing: readonly CustomModel[],
	discovered: readonly CustomModel[],
	options: MergeDiscoveredModelsOptions = {},
): CustomModel[] => {
	const models = [...existing];
	const known = new Map(models.map((model, index) => [customModelKey(model), index]));
	const legacy = new Map(
		models
			.map((model, index) => [model, index] as const)
			.filter(([model]) => !model.protocolGroup)
			.map(([model, index]) => [model.protocol + ":" + model.id, index] as const),
	);
	for (const model of discovered) {
		const key = customModelKey(model);
		const index = known.get(key) ?? legacy.get(model.protocol + ":" + model.id);
		if (index !== undefined) {
			const saved = models[index]!;
			if (saved.kind === model.kind) {
				const oldCaps = saved.capabilities;
				const freshCaps = model.capabilities;
				const fillInputs = options.legacyCapabilities === true || !oldCaps?.input?.length;
				models[index] = {
					...saved,
					capabilities:
						options.legacyCapabilities === true
							? (freshCaps ?? oldCaps)
							: {
									...freshCaps,
									...oldCaps,
									input: fillInputs ? freshCaps?.input : oldCaps?.input,
									operations: fillInputs ? freshCaps?.operations : oldCaps?.operations,
									params: { ...freshCaps?.params, ...oldCaps?.params },
								},
					metadata: { ...saved.metadata, ...model.metadata },
					editing: options.legacyCapabilities === true ? model.editing : saved.editing,
					maxReferenceImages:
						options.legacyCapabilities === true
							? (model.maxReferenceImages ?? saved.maxReferenceImages)
							: (saved.maxReferenceImages ?? model.maxReferenceImages),
					durations: saved.durations?.length ? saved.durations : model.durations,
					ratios: saved.ratios?.length ? saved.ratios : model.ratios,
					resolutions: saved.resolutions?.length ? saved.resolutions : model.resolutions,
					qualities: saved.qualities?.length ? saved.qualities : model.qualities,
					videoModes: saved.videoModes?.length ? saved.videoModes : model.videoModes,
					requestOverride: model.requestOverride
						? { ...model.requestOverride, ...saved.wire, ...saved.requestOverride }
						: saved.requestOverride,
					resultOverride: model.resultOverride
						? { ...model.resultOverride, ...saved.wire, ...saved.resultOverride }
						: saved.resultOverride,
				};
			}
		} else {
			known.set(key, models.length);
			models.push(model);
		}
	}
	return models;
};

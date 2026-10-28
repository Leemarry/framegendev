import type { GenerationParam, GenerationRoute } from "../api/generation";
import { resolveWorkflowModelParams } from "./workflow-model-params";

/** 官方 `imageGenerationNode` 的画幅缺省值：`model.imageSizes?.length ? … : ["2K"]`。 */
export const defaultImageSizes = ["2K"];

export type GenerationOptionFieldID = "duration" | "resolution" | "ratio";

/**
 * 这四项（外加视频模式与音频开关）由节点底部设置行接管，
 * 「参数」下拉里不再重复渲染同一批参数。
 */
export const generationOptionParamNames = [
	"aspectRatio",
	"ratio",
	"resolution",
	"resolutionType",
	"imageSize",
	"duration",
	"generateAudio",
	"videoMode",
];

export interface GenerationOptionField {
	id: GenerationOptionFieldID;
	label: string;
	paramName: string;
	value: string;
	options: Array<{ label: string; value: string }>;
	allowCustom?: boolean;
	/** 置灰原因；模型没声明或还没选模型时给出，不编造可选值。 */
	hint?: string;
	disabled: boolean;
}

const ratioParamNames = ["aspectRatio", "ratio"];
const resolutionParamNames: Record<"image" | "video", string[]> = {
	image: ["resolution", "resolutionType", "imageSize"],
	video: ["resolution"],
};

const optionList = (param: GenerationParam | undefined) =>
	(param?.options ?? []).map((option) => ({
		label: option.label || option.value,
		value: option.value,
	}));

const findParam = (params: GenerationParam[], names: string[]) => {
	for (const name of names) {
		const param = params.find((item) => item.name === name);
		if (param) return param;
	}
	return undefined;
};

const pickValue = (
	param: GenerationParam | undefined,
	values: Record<string, unknown>,
	options: Array<{ value: string }>,
) => {
	const configured = param ? values[param.name] : undefined;
	const fallback = param?.default ?? options[0]?.value ?? "";
	return String(configured ?? fallback);
};

/**
 * 生成节点底部的「时长 / 分辨率 / 画幅 / 比例」，对应官方
 * `videoGenerationNode` 与 `imageGenerationNode` 的 `generationSettings.vue`。
 *
 * 选项全部来自模型声明；没有声明则置灰，不提供无法执行的通用候选。
 */
export const resolveGenerationOptionFields = ({
	kind,
	route,
	values,
}: {
	kind: "image" | "video";
	route?: Pick<GenerationRoute, "params" | "paramCombos">;
	values: Record<string, unknown>;
}): GenerationOptionField[] => {
	const params = route?.params ?? [];
	const resolved = resolveWorkflowModelParams(route, values);
	values = resolved.params;
	const choices = (param: GenerationParam | undefined) =>
		param ? (resolved.options[param.name] ?? optionList(param)) : [];
	const fields: GenerationOptionField[] = [];

	if (kind === "video") {
		const durationParam = findParam(params, ["duration"]);
		const durations = choices(durationParam);
		fields.push({
			id: "duration",
			label: "时长",
			paramName: durationParam?.name ?? "duration",
			value: pickValue(durationParam, values, durations),
			options: durations,
			allowCustom: durationParam?.allowCustom,
			disabled: !route || (!durationParam?.allowCustom && durations.length === 0),
			hint: !route
				? "选择模型后可设置"
				: !durationParam?.allowCustom && durations.length === 0
					? "该模型未声明时长"
					: undefined,
		});
	}

	const resolutionParam = findParam(params, resolutionParamNames[kind]);
	const declaredResolutions = choices(resolutionParam);
	const resolutions = declaredResolutions.length
		? declaredResolutions
		: kind === "image"
			? defaultImageSizes.map((value) => ({ label: value, value }))
			: [];
	fields.push({
		id: "resolution",
		label: kind === "image" ? "画幅" : "分辨率",
		paramName: resolutionParam?.name ?? "resolution",
		value: pickValue(resolutionParam, values, resolutions),
		options: resolutions,
		allowCustom: resolutionParam?.allowCustom,
		disabled: !route || (!resolutionParam?.allowCustom && !declaredResolutions.length),
		hint: !route
			? "选择模型后可设置"
			: !resolutionParam?.allowCustom && declaredResolutions.length === 0
				? "该模型未声明分辨率"
				: undefined,
	});

	const ratioParam = findParam(params, ratioParamNames);
	const ratios = choices(ratioParam);
	fields.push({
		id: "ratio",
		label: "比例",
		paramName: ratioParam?.name ?? "aspectRatio",
		value: pickValue(ratioParam, values, ratios),
		options: ratios,
		allowCustom: ratioParam?.allowCustom,
		disabled: !route || (!ratioParam?.allowCustom && !ratios.length),
		hint: !route
			? "选择模型后可设置"
			: !ratioParam?.allowCustom && !ratios.length
				? "该模型未声明比例"
				: undefined,
	});

	return fields;
};

import type { GenerationParam } from "../../api/generation";
import { platformSwitchParamNames } from "../../hooks/generationCatalog";

/**
 * 视频生成设置里由「开关 + 值」共同表达的可选参数。
 *
 * 开关本身不是上游字段：关闭时整条参数不发送，和「发一个 false」是两件
 * 不同的事（例如不传音频参数 ≠ 静音）。因此开关只存在于平台侧，提交前由
 * Core 的 `prepareModelRequest` 剥掉。
 */
export const durationSwitchParam = platformSwitchParamNames[0];
export const audioSwitchParam = platformSwitchParamNames[1];

/** 由底部设置行接管的参数名，其它参数面板不再重复渲染。 */
export const videoSettingParamNames = [
	"duration",
	"aspectRatio",
	"ratio",
	"resolution",
	"size",
	"videoMode",
	durationSwitchParam,
	audioSwitchParam,
	"generateAudio",
] as const;

const videoSettingParamNameSet = new Set<string>(videoSettingParamNames);

/** 判断一个路由参数是否由视频设置行渲染。 */
export const isVideoSettingParam = (name: string) => videoSettingParamNameSet.has(name);

export const findParam = (
	params: readonly GenerationParam[],
	names: readonly string[],
): GenerationParam | undefined => {
	for (const name of names) {
		const param = params.find((item) => item.name === name);
		if (param) return param;
	}
	return undefined;
};

/** 比例参数在不同中转里叫 aspectRatio 或 ratio。 */
export const findRatioParam = (params: readonly GenerationParam[]) =>
	findParam(params, ["aspectRatio", "ratio"]);

/** 时长开关默认关闭：只有用户显式打开过才算启用，未表态就走上游默认。 */
export const isDurationEnabled = (values: Record<string, unknown>) =>
	values[durationSwitchParam] === true;

/**
 * 音频默认不带：只有用户动过开关（或旧数据里已经带了 generateAudio）才算启用。
 * 这样「没设置」不会被误当成「静音」。
 */
export const isAudioEnabled = (values: Record<string, unknown>) =>
	values[audioSwitchParam] === true ||
	(values[audioSwitchParam] === undefined && values.generateAudio !== undefined);

/** 取值：优先用户配置，其次参数默认值，最后第一个可选项。 */
export const paramValue = (param: GenerationParam | undefined, values: Record<string, unknown>) => {
	if (!param) return "";
	const configured = values[param.name];
	if (configured !== undefined && configured !== null && configured !== "") return configured;
	if (param.default !== undefined && param.default !== null) return param.default;
	return param.options?.[0]?.value ?? "";
};

export interface VideoSummaryToken {
	id: "ratio" | "resolution" | "duration" | "audio";
	text: string;
	/** 置灰项表示「该参数当前不发送」，不是错误。 */
	muted?: boolean;
}

/**
 * 底部摘要条文案：`16:9 · 1080p · 5秒 · 有声`。
 * 关闭的参数显示为置灰状态，让用户知道它确实不会发出去。
 */
export const resolveVideoSummary = (
	params: readonly GenerationParam[],
	values: Record<string, unknown>,
): VideoSummaryToken[] => {
	const tokens: VideoSummaryToken[] = [];
	const ratio = findRatioParam(params);
	const ratioValue = paramValue(ratio, values);
	if (ratioValue) tokens.push({ id: "ratio", text: String(ratioValue) });

	const resolution = params.find((param) => param.name === "resolution");
	const resolutionValue = paramValue(resolution, values);
	if (resolutionValue)
		tokens.push({ id: "resolution", text: String(resolutionValue).toUpperCase() });

	const duration = params.find((param) => param.name === "duration");
	if (duration) {
		const value = paramValue(duration, values);
		if (!isDurationEnabled(values)) {
			tokens.push({ id: "duration", text: "时长关", muted: true });
		} else if (value !== "" && value !== undefined) {
			tokens.push({ id: "duration", text: formatDuration(value) });
		}
	}

	if (params.some((param) => param.name === "generateAudio")) {
		if (!isAudioEnabled(values)) {
			tokens.push({ id: "audio", text: "音频默认", muted: true });
		} else {
			tokens.push({ id: "audio", text: values.generateAudio === false ? "静音" : "有声" });
		}
	}
	return tokens;
};

const formatDuration = (value: unknown) =>
	/^\d+(\.\d+)?$/.test(String(value)) ? `${String(value)}s` : String(value);

/** 这组参数里是否有共享视频字段真正要渲染的内容。 */
export const hasVideoSettingContent = (params: readonly GenerationParam[]) =>
	Boolean(
		findRatioParam(params) ||
		findParam(params, ["resolution"]) ||
		findParam(params, ["duration"]) ||
		findParam(params, ["generateAudio"]),
	);

/** 只有官方给出可靠区间（number + min/max）时才用滑块，避免瞎猜范围。 */
export const usesDurationSlider = (param: GenerationParam | undefined) =>
	Boolean(
		param &&
		param.type === "number" &&
		typeof param.min === "number" &&
		typeof param.max === "number" &&
		param.max > param.min,
	);

/** 关闭开关时保留原值（灰显），但不再发送。 */
export const toggleDuration = (values: Record<string, unknown>, enabled: boolean) => ({
	...values,
	[durationSwitchParam]: enabled,
});

export const toggleAudio = (values: Record<string, unknown>, enabled: boolean) => ({
	...values,
	[audioSwitchParam]: enabled,
	// 打开时补一个当前值，避免开关打开却是 undefined 的半状态。
	generateAudio: enabled ? (values.generateAudio ?? true) : values.generateAudio,
});

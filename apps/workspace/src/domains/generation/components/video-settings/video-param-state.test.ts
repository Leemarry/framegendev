import { describe, expect, it } from "vitest";
import type { GenerationParam } from "../../api/generation";
import {
	isAudioEnabled,
	isDurationEnabled,
	isVideoSettingParam,
	resolveVideoSummary,
	toggleAudio,
	toggleDuration,
	usesDurationSlider,
} from "./video-param-state";

const params: GenerationParam[] = [
	{
		name: "aspectRatio",
		label: "比例",
		type: "select",
		options: [{ label: "16:9", value: "16:9" }],
	},
	{
		name: "resolution",
		label: "分辨率",
		type: "select",
		options: [{ label: "1080p", value: "1080p" }],
	},
	{
		name: "duration",
		label: "时长",
		type: "select",
		options: [
			{ label: "5秒", value: "5" },
			{ label: "10秒", value: "10" },
		],
	},
	{ name: "generateAudio", label: "音频", type: "boolean", default: true },
];

const sliderParams: GenerationParam[] = [
	{ name: "duration", label: "时长", type: "number", min: 3, max: 15, step: 1 },
];

const textOf = (tokens: ReturnType<typeof resolveVideoSummary>) => tokens.map((t) => t.text);

describe("video param switches", () => {
	it("treats duration as off until the switch is turned on", () => {
		expect(isDurationEnabled({})).toBe(false);
		expect(isDurationEnabled({ duration: "10" })).toBe(false);
		expect(isDurationEnabled({ duration: "10", durationEnabled: false })).toBe(false);
		expect(isDurationEnabled({ duration: "10", durationEnabled: true })).toBe(true);
	});

	it("never treats an untouched audio parameter as enabled", () => {
		expect(isAudioEnabled({})).toBe(false);
		expect(isAudioEnabled({ audioEnabled: true })).toBe(true);
		// 旧数据里已经写了 generateAudio 的，仍然算用户已经表过态。
		expect(isAudioEnabled({ generateAudio: false })).toBe(true);
	});

	it("keeps the value when a switch is turned off", () => {
		const off = toggleDuration({ duration: "10" }, false);
		expect(off).toEqual({ duration: "10", durationEnabled: false });
		expect(toggleAudio(off, false).generateAudio).toBeUndefined();
	});

	it("fills an explicit value when audio is switched on", () => {
		expect(toggleAudio({}, true)).toEqual({ audioEnabled: true, generateAudio: true });
		expect(toggleAudio({ generateAudio: false }, true)).toEqual({
			audioEnabled: true,
			generateAudio: false,
		});
	});

	it("recognises the parameters the shared settings row owns", () => {
		expect(isVideoSettingParam("duration")).toBe(true);
		expect(isVideoSettingParam("generateAudio")).toBe(true);
		expect(isVideoSettingParam("durationEnabled")).toBe(true);
		expect(isVideoSettingParam("seed")).toBe(false);
	});
});

describe("resolveVideoSummary", () => {
	it("renders ratio, resolution and duration in order", () => {
		const tokens = resolveVideoSummary(params, {
			aspectRatio: "16:9",
			resolution: "1080p",
			duration: "10",
			durationEnabled: true,
		});
		// 音频没动过，仍会出现一个置灰的「音频默认」，告诉用户这一项不发送。
		expect(textOf(tokens)).toEqual(["16:9", "1080P", "10s", "音频默认"]);
		expect(tokens.filter((token) => !token.muted).map((token) => token.id)).toEqual([
			"ratio",
			"resolution",
			"duration",
		]);
	});

	it("marks an untouched duration as muted instead of hiding the fact", () => {
		const tokens = resolveVideoSummary(params, { duration: "10" });
		const duration = tokens.find((token) => token.id === "duration");
		expect(duration).toEqual({ id: "duration", text: "时长关", muted: true });
	});

	it("shows that audio is left to the upstream default when untouched", () => {
		const tokens = resolveVideoSummary(params, {});
		const audio = tokens.find((token) => token.id === "audio");
		expect(audio).toEqual({ id: "audio", text: "音频默认", muted: true });
	});

	it("distinguishes explicit silent from untouched", () => {
		const silent = resolveVideoSummary(params, { audioEnabled: true, generateAudio: false });
		expect(silent.find((token) => token.id === "audio")?.text).toBe("静音");
		const spoken = resolveVideoSummary(params, { audioEnabled: true, generateAudio: true });
		expect(spoken.find((token) => token.id === "audio")?.text).toBe("有声");
	});

	it("omits audio entirely for a model without an audio switch", () => {
		const tokens = resolveVideoSummary(
			params.filter((param) => param.name !== "generateAudio"),
			{},
		);
		expect(tokens.some((token) => token.id === "audio")).toBe(false);
	});
});

describe("usesDurationSlider", () => {
	it("only offers a slider when the upstream declares a reliable range", () => {
		expect(usesDurationSlider(sliderParams[0])).toBe(true);
		expect(usesDurationSlider(params[2])).toBe(false);
		expect(usesDurationSlider(undefined)).toBe(false);
	});
});

import { describe, expect, it } from "vitest";
import { resolveWorkflowModelParams, type WorkflowParamRoute } from "./workflow-model-params";
import { resolveGenerationOptionFields } from "./workflow-generation-options";
import { resolveWorkflowVideoMode } from "./workflow-video-frames";

const route: WorkflowParamRoute = {
	params: [
		{
			name: "resolution",
			label: "分辨率",
			type: "select",
			default: "1080p",
			options: ["720p", "1080p"].map((value) => ({ value, label: value })),
		},
		{
			name: "duration",
			label: "时长",
			type: "select",
			default: "5",
			options: ["5", "10"].map((value) => ({ value, label: value })),
		},
		{
			name: "aspectRatio",
			label: "比例",
			type: "select",
			default: "16:9",
			options: ["16:9", "9:16"].map((value) => ({ value, label: value })),
		},
	],
	paramCombos: [
		{
			params: ["duration", "resolution"],
			allowed: [
				["5", "720p"],
				["5", "1080p"],
				["10", "720p"],
			],
		},
	],
};

describe("declared workflow parameters", () => {
	it("changes resolution with duration and uses identical values for controls and requests", () => {
		const values = { duration: "10", resolution: "1080p", aspectRatio: "9:16" };
		const resolved = resolveWorkflowModelParams(route, values);
		expect(resolved.params).toEqual({ duration: "10", resolution: "720p", aspectRatio: "9:16" });
		const fields = resolveGenerationOptionFields({ kind: "video", route, values });
		const resolution = fields.find((field) => field.id === "resolution")!;
		expect(resolution.value).toBe(resolved.params.resolution);
		expect(resolution.options.map((option) => option.value)).toEqual(["720p"]);
	});
	it("drops parameters from the previous model and repairs obsolete selections", () => {
		const result = resolveWorkflowModelParams(route, {
			duration: "30",
			resolution: "4K",
			width: 999,
			videoMode: "mixed",
		});
		expect(result.params).toEqual({ duration: "5", resolution: "1080p", aspectRatio: "16:9" });
		expect(resolveWorkflowModelParams({ params: [] }, result.params).params).toEqual({});
	});
	it("preserves a single tail frame and never offers undeclared frame modes", () => {
		const params = [
			{
				name: "videoMode",
				label: "模式",
				type: "select",
				options: ["text", "endFrameOptional", "startFrameOptional", "startEndRequired"].map(
					(value) => ({ value, label: value }),
				),
			},
		];
		expect(resolveWorkflowVideoMode(params, "text", 1)).toBe("endFrameOptional");
		expect(resolveWorkflowVideoMode(params, "startFrameOptional", 1)).toBe("startFrameOptional");
		expect(resolveWorkflowVideoMode(params, "singleImage", 2)).toBe("startEndRequired");
		expect(resolveWorkflowVideoMode([], "startEndRequired", 2)).toBeUndefined();
	});
});

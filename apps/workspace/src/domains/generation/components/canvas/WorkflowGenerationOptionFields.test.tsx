import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowGenerationOptionFields } from "./WorkflowGenerationOptionFields";
import { resolveGenerationOptionFields } from "../../lib/workflow-generation-options";

afterEach(cleanup);

const route = {
	params: [
		{
			name: "aspectRatio",
			label: "比例",
			type: "select",
			options: [
				{ label: "16:9", value: "16:9" },
				{ label: "9:16", value: "9:16" },
			],
		},
		{
			name: "resolution",
			label: "分辨率",
			type: "select",
			options: [
				{ label: "720p", value: "720p" },
				{ label: "1080p", value: "1080p" },
			],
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
	],
};

describe("resolveGenerationOptionFields", () => {
	it("reads duration, resolution and ratio from the selected model", () => {
		const fields = resolveGenerationOptionFields({
			kind: "video",
			route,
			values: { duration: "10", resolution: "1080p", aspectRatio: "9:16" },
		});

		expect(fields.map((field) => field.id)).toEqual(["duration", "resolution", "ratio"]);
		expect(fields.every((field) => !field.disabled)).toBe(true);
		expect(fields.find((field) => field.id === "duration")?.value).toBe("10");
		expect(fields.find((field) => field.id === "resolution")?.value).toBe("1080p");
		expect(fields.find((field) => field.id === "ratio")?.value).toBe("9:16");
	});

	it("labels the image resolution field as 画幅 with the official 2K default", () => {
		const fields = resolveGenerationOptionFields({
			kind: "image",
			route: { params: [] },
			values: {},
		});
		const resolution = fields.find((field) => field.id === "resolution");

		expect(resolution?.label).toBe("画幅");
		expect(resolution?.options.map((option) => option.value)).toEqual(["2K"]);
		expect(resolution?.disabled).toBe(true);
		expect(resolution?.hint).toBe("该模型未声明分辨率");
	});

	it("disables ratios when the model declares none", () => {
		const fields = resolveGenerationOptionFields({
			kind: "video",
			route: { params: [] },
			values: {},
		});
		const ratio = fields.find((field) => field.id === "ratio");

		expect(ratio?.disabled).toBe(true);
		expect(ratio?.options).toEqual([]);
		expect(ratio?.hint).toBe("该模型未声明比例");
	});

	it("disables every model-level field before a model is picked", () => {
		const fields = resolveGenerationOptionFields({ kind: "video", values: {} });

		expect(fields.find((field) => field.id === "duration")?.hint).toBe("选择模型后可设置");
		expect(fields.find((field) => field.id === "resolution")?.hint).toBe("选择模型后可设置");
		expect(fields.find((field) => field.id === "ratio")?.disabled).toBe(true);
	});

	it("falls back to the route default when nothing is configured yet", () => {
		const fields = resolveGenerationOptionFields({
			kind: "video",
			route: {
				params: [
					{
						name: "aspectRatio",
						label: "比例",
						type: "select",
						default: "9:16",
						options: [
							{ label: "16:9", value: "16:9" },
							{ label: "9:16", value: "9:16" },
						],
					},
				],
			},
			values: {},
		});

		expect(fields.find((field) => field.id === "ratio")?.value).toBe("9:16");
	});
});

describe("WorkflowGenerationOptionFields", () => {
	it("renders the video fields with the model's own options", () => {
		render(
			<WorkflowGenerationOptionFields
				kind="video"
				config={{ params: { duration: "5", resolution: "720p", aspectRatio: "16:9" } }}
				route={route}
				onChange={vi.fn()}
			/>,
		);

		expect(screen.getByLabelText("视频时长")).toBeTruthy();
		expect(screen.getByLabelText("视频分辨率")).toBeTruthy();
		expect(screen.getByRole("button", { name: "比例 16:9" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
	});

	it("writes the picked duration, resolution and ratio back to params", () => {
		const onChange = vi.fn();
		render(
			<WorkflowGenerationOptionFields
				kind="video"
				config={{ params: {} }}
				route={route}
				onChange={onChange}
			/>,
		);

		fireEvent.change(screen.getByLabelText("视频时长"), { target: { value: "10" } });
		expect(onChange).toHaveBeenCalledWith({ params: expect.objectContaining({ duration: "10" }) });

		fireEvent.change(screen.getByLabelText("视频分辨率"), { target: { value: "1080p" } });
		expect(onChange).toHaveBeenCalledWith({
			params: expect.objectContaining({ resolution: "1080p" }),
		});

		fireEvent.click(screen.getByRole("button", { name: "比例 9:16" }));
		expect(onChange).toHaveBeenCalledWith({
			params: expect.objectContaining({ aspectRatio: "9:16" }),
		});
	});

	it("shows 画幅 and 比例 for image generation, without a duration field", () => {
		render(
			<WorkflowGenerationOptionFields
				kind="image"
				config={{ params: {} }}
				route={{ params: [] }}
				onChange={vi.fn()}
			/>,
		);

		expect(screen.getByLabelText("图片画幅")).toBeTruthy();
		expect(screen.queryByLabelText("视频时长")).toBeNull();
		expect(screen.getByLabelText("图片比例")).toBeDisabled();
	});
});

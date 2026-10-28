import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GenerationParam } from "../../api/generation";
import { VideoGenerationFields } from "./VideoGenerationFields";

afterEach(cleanup);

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
		options: [{ label: "720p", value: "720p" }],
	},
	{
		name: "duration",
		label: "时长",
		type: "select",
		options: [
			{ label: "5", value: "5" },
			{ label: "10", value: "10" },
		],
	},
	{ name: "generateAudio", label: "生成音频", type: "boolean", default: true },
];

const renderFields = (
	values: Record<string, unknown>,
	overrides: GenerationParam[] = params,
	disabled = false,
) => {
	const onChange = vi.fn();
	render(
		<VideoGenerationFields
			params={overrides}
			values={values}
			onChange={onChange}
			disabled={disabled}
		/>,
	);
	return { onChange };
};

describe("VideoGenerationFields", () => {
	it("renders one control per declared capability", () => {
		renderFields({});

		expect(screen.getByRole("group", { name: "比例" })).toBeInTheDocument();
		expect(screen.getByRole("group", { name: "清晰度" })).toBeInTheDocument();
		expect(screen.getByLabelText("视频时长")).toBeInTheDocument();
		expect(screen.getByLabelText("生成音频 开启")).toBeInTheDocument();
	});

	it("shows resolution the way the reference UI does", () => {
		renderFields({});

		expect(screen.getByRole("button", { name: "清晰度 720p" })).toHaveTextContent("720P");
	});

	it("renders nothing when the model declares no video capability", () => {
		const { container } = render(
			<VideoGenerationFields params={[]} values={{}} onChange={vi.fn()} />,
		);
		expect(container).toBeEmptyDOMElement();
	});

	it("keeps other declared params visible without inventing controls", () => {
		renderFields({}, [
			{
				name: "aspectRatio",
				label: "比例",
				type: "select",
				options: [{ label: "1:1", value: "1:1" }],
			},
		]);

		expect(screen.queryByRole("group", { name: "清晰度" })).toBeNull();
		expect(screen.queryByLabelText("视频时长")).toBeNull();
		expect(screen.queryByLabelText("生成音频 开启")).toBeNull();
	});

	it("keeps the duration value while the switch turns it on", () => {
		const { onChange } = renderFields({ duration: "10" });

		fireEvent.click(screen.getByLabelText("开启视频时长"));
		expect(onChange).toHaveBeenCalledWith({ duration: "10", durationEnabled: true });
	});

	it("greys the duration control out until the switch is on", () => {
		renderFields({ duration: "10" });

		expect(screen.getByLabelText("视频时长")).toBeDisabled();
		expect(screen.getByLabelText("开启视频时长")).toBeInTheDocument();
	});

	it("lets the duration be adjusted once the switch is on", () => {
		renderFields({ duration: "10", durationEnabled: true });

		expect(screen.getByLabelText("视频时长")).not.toBeDisabled();
		expect(screen.getByLabelText("关闭视频时长")).toBeInTheDocument();
	});

	it("switches audio on with an explicit value", () => {
		const { onChange } = renderFields({});

		fireEvent.click(screen.getByLabelText("开启生成音频"));
		expect(onChange).toHaveBeenCalledWith({ audioEnabled: true, generateAudio: true });
	});

	it("keeps an untouched audio parameter unsent and says so", () => {
		renderFields({});

		expect(screen.getByText(/不传音频参数/)).toBeInTheDocument();
		expect(screen.getByLabelText("生成音频 开启")).toBeDisabled();
		expect(screen.getByLabelText("生成音频 关闭")).toBeDisabled();
	});

	it("sends an explicit silent choice when audio is on", () => {
		const { onChange } = renderFields({ audioEnabled: true, generateAudio: true });

		fireEvent.click(screen.getByLabelText("生成音频 关闭"));
		expect(onChange).toHaveBeenCalledWith({ generateAudio: false });
	});

	it("uses the declared values as slider steps", () => {
		renderFields({ duration: "10" });

		const slider = screen.getByLabelText("视频时长");
		expect(slider).toHaveAttribute("type", "range");
		expect(slider).toHaveAttribute("min", "5");
		expect(slider).toHaveAttribute("max", "10");
		expect(slider).toHaveAttribute("step", "5");
		expect(screen.getByText("10")).toBeInTheDocument();
		expect(screen.getByText("s")).toBeInTheDocument();
	});

	it("keeps the slider inside a declared range", () => {
		renderFields({ duration: 6 }, [
			{ name: "duration", label: "时长", type: "number", min: 3, max: 15, step: 1 },
		]);

		const slider = screen.getByLabelText("视频时长");
		expect(slider).toHaveAttribute("min", "3");
		expect(slider).toHaveAttribute("max", "15");
		expect(screen.getByText("6")).toBeInTheDocument();
	});

	it("falls back to option buttons when the declared values are not numbers", () => {
		renderFields({ duration: "short" }, [
			{
				name: "duration",
				label: "时长",
				type: "select",
				options: [
					{ label: "短", value: "short" },
					{ label: "长", value: "long" },
				],
			},
		]);

		expect(screen.queryByRole("slider")).toBeNull();
		expect(screen.getByRole("group", { name: "视频时长" })).toBeInTheDocument();
	});
});

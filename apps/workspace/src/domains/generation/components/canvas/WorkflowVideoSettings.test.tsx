import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowVideoSettings } from "./WorkflowVideoSettings";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

afterEach(cleanup);

const route = {
	params: [
		{
			name: "videoMode",
			label: "生成模式",
			type: "select",
			options: [
				{ value: "text", label: "文生视频" },
				{ value: "endFrameOptional", label: "尾帧可选" },
				{ value: "startFrameOptional", label: "首帧可选" },
				{ value: "startEndRequired", label: "首尾帧必填" },
			],
		},
		{ name: "generateAudio", label: "生成音频", type: "boolean", group: "other", default: false },
	],
};

const renderSettings = (
	config: Config,
	{ imageCount = 0, withRoute = true }: { imageCount?: number; withRoute?: boolean } = {},
) => {
	const onChange = vi.fn();
	render(
		<WorkflowVideoSettings
			config={config}
			route={withRoute ? route : undefined}
			imageCount={imageCount}
			onChange={onChange}
		/>,
	);
	return { onChange };
};

describe("WorkflowVideoSettings", () => {
	it("offers only the declared modes and omits general reference modes", () => {
		renderSettings({});

		expect(screen.getByLabelText("视频生成模式")).toBeInTheDocument();
		expect(screen.queryByRole("option", { name: "单图参考" })).toBeNull();
		expect(screen.getByRole("option", { name: "首尾帧必填" })).toBeInTheDocument();
		expect(screen.getByRole("option", { name: "尾帧可选" })).toBeInTheDocument();
		expect(screen.getByRole("option", { name: "首帧可选" })).toBeInTheDocument();
	});

	it("hides the mode selector until a route is selected", () => {
		renderSettings({}, { withRoute: false });

		expect(screen.queryByLabelText("视频生成模式")).toBeNull();
	});

	it("writes the selected mode back to config", () => {
		const { onChange } = renderSettings({});

		fireEvent.change(screen.getByLabelText("视频生成模式"), {
			target: { value: "startEndRequired" },
		});
		expect(onChange).toHaveBeenCalledWith({
			params: expect.objectContaining({ videoMode: "startEndRequired" }),
		});
	});

	it("toggles audio generation when the model declares it", () => {
		const { onChange } = renderSettings({});

		fireEvent.click(screen.getByLabelText("生成音频"));
		expect(onChange).toHaveBeenCalledWith({ params: { generateAudio: true } });
	});

	it("omits the audio toggle when the model does not declare it", () => {
		render(
			<WorkflowVideoSettings
				config={{}}
				route={{ params: [] }}
				imageCount={0}
				onChange={vi.fn()}
			/>,
		);

		expect(screen.queryByLabelText("生成音频")).toBeNull();
		expect(screen.queryByLabelText("视频生成模式")).toBeNull();
	});

	it("uses the first-frame mode when one image is connected", () => {
		const { onChange } = renderSettings({ params: { videoMode: "text" } }, { imageCount: 1 });
		expect(onChange).toHaveBeenCalledWith({ params: { videoMode: "endFrameOptional" } });
	});

	it("switches to first/last frame mode once two images are connected", () => {
		const { onChange } = renderSettings(
			{ params: { videoMode: "singleImage" } },
			{ imageCount: 2 },
		);
		expect(onChange).toHaveBeenCalledWith({ params: { videoMode: "startEndRequired" } });
	});

	it("explains how images map to frames", () => {
		renderSettings({ params: { videoMode: "startEndRequired" } }, { imageCount: 2 });
		expect(screen.getByText("图片引用按顺序作为首帧、尾帧")).toBeInTheDocument();
	});

	it("warns when a frame mode lacks images", () => {
		render(
			<WorkflowVideoSettings
				config={{ params: { videoMode: "startEndRequired" } }}
				route={{
					params: [
						{ ...route.params[0], options: [{ value: "startEndRequired", label: "首尾帧必填" }] },
					],
				}}
				imageCount={1}
				onChange={vi.fn()}
			/>,
		);
		expect(screen.getByText(/该模式需要至少 2 张图片/)).toBeInTheDocument();
	});

	it("explains the lone-image case for the start-frame-optional mode", () => {
		renderSettings({ params: { videoMode: "startFrameOptional" } }, { imageCount: 1 });
		expect(
			screen.getByText("仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧"),
		).toBeInTheDocument();
	});
});

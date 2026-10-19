import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowVideoSettings } from "./WorkflowVideoSettings";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

afterEach(cleanup);

const route = {
	params: [
		{
			name: "aspectRatio",
			label: "比例",
			type: "select",
			group: "size",
			default: "16:9",
			options: [
				{ label: "16:9", value: "16:9" },
				{ label: "9:16", value: "9:16" },
				{ label: "1:1", value: "1:1" },
			],
		},
		{
			name: "resolution",
			label: "分辨率",
			type: "select",
			group: "size",
			default: "480p",
			options: [
				{ label: "480p", value: "480p" },
				{ label: "720p", value: "720p" },
			],
		},
		{
			name: "duration",
			label: "时长",
			type: "select",
			group: "duration",
			default: "4",
			options: [
				{ label: "4", value: "4" },
				{ label: "8", value: "8" },
			],
		},
		{ name: "generateAudio", label: "生成音频", type: "boolean", group: "other", default: false },
	],
};

const renderPanel = (config: Config, imageCount = 0) => {
	const onChange = vi.fn();
	render(
		<WorkflowVideoSettings
			config={config}
			route={route}
			imageCount={imageCount}
			onChange={onChange}
		/>,
	);
	return { onChange };
};

const openPopover = () => fireEvent.click(screen.getByLabelText("视频生成设置"));

describe("WorkflowVideoSettings", () => {
	it("summarises ratio, resolution and duration on the trigger", () => {
		renderPanel({ params: { aspectRatio: "9:16", resolution: "720p", duration: "8" } });
		expect(screen.getByLabelText("视频生成设置")).toHaveTextContent("9:16 · 720p · 8秒");
	});

	it("falls back to route defaults for the summary", () => {
		renderPanel({});
		expect(screen.getByLabelText("视频生成设置")).toHaveTextContent("16:9 · 480p · 4秒");
	});

	it("offers every generation mode in the settings popover", () => {
		renderPanel({});
		openPopover();
		expect(screen.getByLabelText("视频生成模式")).toBeInTheDocument();
		expect(screen.getByRole("option", { name: "首尾帧必填" })).toBeInTheDocument();
		expect(screen.getByRole("option", { name: "尾帧可选" })).toBeInTheDocument();
		expect(screen.getByRole("option", { name: "首帧可选" })).toBeInTheDocument();
	});

	it("writes the selected mode back to config", () => {
		const { onChange } = renderPanel({});
		openPopover();
		fireEvent.change(screen.getByLabelText("视频生成模式"), {
			target: { value: "startEndRequired" },
		});
		expect(onChange).toHaveBeenCalledWith({
			params: expect.objectContaining({ videoMode: "startEndRequired" }),
		});
	});

	it("writes duration and resolution through params", () => {
		const { onChange } = renderPanel({});
		openPopover();
		fireEvent.change(screen.getByLabelText("视频时长"), { target: { value: "8" } });
		expect(onChange).toHaveBeenCalledWith({ params: { duration: "8" } });
		fireEvent.change(screen.getByLabelText("视频分辨率"), { target: { value: "720p" } });
		expect(onChange).toHaveBeenCalledWith({ params: { resolution: "720p" } });
	});

	it("writes the chosen aspect ratio", () => {
		const { onChange } = renderPanel({});
		openPopover();
		fireEvent.click(screen.getByLabelText("比例 9:16"));
		expect(onChange).toHaveBeenCalledWith({ params: { aspectRatio: "9:16" } });
	});

	it("toggles audio generation", () => {
		const { onChange } = renderPanel({});
		openPopover();
		fireEvent.click(screen.getByLabelText("生成音频"));
		expect(onChange).toHaveBeenCalledWith({ params: { generateAudio: true } });
	});

	it("switches to single-image mode once one image is connected", () => {
		const { onChange } = renderPanel({ params: { videoMode: "text" } }, 1);
		expect(onChange).toHaveBeenCalledWith({ params: { videoMode: "singleImage" } });
	});

	it("switches to first/last frame mode once two images are connected", () => {
		const { onChange } = renderPanel({ params: { videoMode: "singleImage" } }, 2);
		expect(onChange).toHaveBeenCalledWith({ params: { videoMode: "startEndRequired" } });
	});

	it("explains how images map to frames", () => {
		renderPanel({ params: { videoMode: "startEndRequired" } }, 2);
		expect(screen.getByText("图片引用按顺序作为首帧、尾帧")).toBeInTheDocument();
	});

	it("warns when a frame mode lacks images", () => {
		renderPanel({ params: { videoMode: "startEndRequired" } }, 0);
		expect(screen.getByText(/该模式需要至少 1 张图片/)).toBeInTheDocument();
	});

	it("explains the lone-image case for the start-frame-optional mode", () => {
		renderPanel({ params: { videoMode: "startFrameOptional" } }, 1);
		expect(
			screen.getByText("仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧"),
		).toBeInTheDocument();
	});
});

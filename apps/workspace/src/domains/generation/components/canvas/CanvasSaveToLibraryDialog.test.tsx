import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { CanvasSaveToLibraryDialog } from "./CanvasSaveToLibraryDialog";

const media = vi.hoisted(() => ({
	uploadMediaAsset: vi.fn(
		async (_file: File, _projectId?: string | null) =>
			({ id: "asset-9", filename: "节点.pdf" }) as MediaAsset,
	),
}));

vi.mock("@/domains/workspace/api/media", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/workspace/api/media")>()),
	...media,
}));

const options = {
	defaultName: "图片生成",
	outputs: [
		{
			id: "output",
			label: "图片",
			value: "/api/v1/media-assets/a/file",
			dataType: "IMAGE",
			nodeLabel: "图片生成",
		},
		{
			id: "mask",
			label: "蒙版",
			value: "/api/v1/media-assets/b/file",
			dataType: "IMAGE",
			nodeLabel: "图片生成",
		},
	],
	projectId: "project-1",
};

describe("canvas save-to-library dialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(new Blob(["bytes"], { type: "image/png" }))),
		);
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("uploads the selected output under the typed name", async () => {
		const onSaved = vi.fn();
		const onOpenChange = vi.fn();
		render(
			<CanvasSaveToLibraryDialog options={options} onOpenChange={onOpenChange} onSaved={onSaved} />,
		);
		expect(screen.getByLabelText("素材名称")).toHaveProperty("value", "图片生成");
		expect(screen.getByLabelText("节点输出")).toBeDefined();
		fireEvent.change(screen.getByLabelText("素材名称"), { target: { value: "首帧" } });
		fireEvent.change(screen.getByLabelText("节点输出"), { target: { value: "1" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(media.uploadMediaAsset).toHaveBeenCalled());
		const [file, projectId] = media.uploadMediaAsset.mock.calls[0];
		expect(file.name).toBe("首帧.png");
		expect(projectId).toBe("project-1");
		expect(onSaved).toHaveBeenCalled();
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("rejects names containing a slash", () => {
		render(<CanvasSaveToLibraryDialog options={options} onOpenChange={vi.fn()} />);
		fireEvent.change(screen.getByLabelText("素材名称"), { target: { value: "a/b" } });
		expect(screen.getByRole("alert")).toHaveTextContent("文件名不能包含斜杠");
		expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
	});
});

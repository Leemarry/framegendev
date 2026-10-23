import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FrameCaptureDialog } from "./FrameCaptureDialog";

vi.mock("@/domains/workspace/api/media", () => ({
	uploadMediaAsset: vi.fn(),
}));
vi.mock("@/shared/lib/video-frame", () => ({
	captureVideoFrame: vi.fn(),
}));

import { uploadMediaAsset } from "@/domains/workspace/api/media";
import { captureVideoFrame } from "@/shared/lib/video-frame";

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("FrameCaptureDialog", () => {
	it("captures the selected frame and saves it as a project asset", async () => {
		vi.mocked(captureVideoFrame).mockResolvedValue(new Blob(["png"], { type: "image/png" }));
		vi.mocked(uploadMediaAsset).mockResolvedValue({
			id: "asset-1",
			kind: "image",
			filename: "测试 · 第0.50秒.png",
			mimeType: "image/png",
			sizeBytes: 3,
			url: "/asset-1.png",
			createdAt: "",
			updatedAt: "",
		});
		const onCaptured = vi.fn();
		const onClose = vi.fn();
		render(
			<FrameCaptureDialog
				open
				src="/video.mp4"
				title="测试"
				projectId="project-1"
				initialTime={0.5}
				onCaptured={onCaptured}
				onClose={onClose}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "保存当前帧到素材库" }));
		await waitFor(() => expect(uploadMediaAsset).toHaveBeenCalledOnce());
		const [file, projectId] = vi.mocked(uploadMediaAsset).mock.calls[0];
		expect(file.name).toBe("测试 · 第0.50秒.png");
		expect(projectId).toBe("project-1");
		expect(onCaptured).toHaveBeenCalledWith(
			expect.objectContaining({ id: "asset-1", kind: "image" }),
		);
		expect(onClose).toHaveBeenCalledOnce();
	});
});

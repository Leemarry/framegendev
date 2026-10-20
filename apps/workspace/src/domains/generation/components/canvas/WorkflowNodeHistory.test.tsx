import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowNodeHistory } from "./WorkflowNodeHistory";
import type { WorkflowCandidate } from "../../lib/workflow-schema-v4";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const candidates: WorkflowCandidate[] = [
	{ url: "/a.mp4", dataType: "VIDEO", runId: "run-1", attempt: 1 },
	{ url: "/b.mp4", dataType: "VIDEO", runId: "run-2", attempt: 2 },
];
const runs = [
	{
		id: "run-2",
		prompt: "缓慢推进，保持人物一致",
		modelId: "test-model",
		createdAt: "2026-10-21T00:00:00Z",
		references: [{ url: "/ref.mp4", dataType: "VIDEO" as const, label: "视频参考" }],
	},
];

describe("WorkflowNodeHistory", () => {
	it("browses without applying, blocks broken/unready previews and confirms only a decoded choice", async () => {
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		const onSelect = vi.fn();
		const onClose = vi.fn();
		render(
			<WorkflowNodeHistory
				label="视频生成"
				kind="video"
				candidates={candidates}
				runs={runs}
				currentIndex={0}
				onSelect={onSelect}
				onClose={onClose}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "预览候选 2" }));
		expect(onSelect).not.toHaveBeenCalled();
		const confirm = screen.getByRole("button", { name: "设为最终结果" });
		expect(confirm).toBeDisabled();
		const video = screen.getByLabelText("历史视频预览");
		fireEvent.error(video);
		expect(confirm).toBeDisabled();
		expect(screen.getByRole("alert")).toHaveTextContent("视频加载失败");
		Object.defineProperties(video, {
			readyState: { value: 2 },
			videoWidth: { value: 1280 },
			videoHeight: { value: 720 },
			duration: { value: 4 },
		});
		fireEvent.loadedData(video);
		await waitFor(() => expect(confirm).toBeEnabled());
		expect(document.querySelector('img[src="/ref.mp4"]')).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "预览候选 2" }));
		expect(confirm).toBeEnabled();
		fireEvent.click(confirm);
		expect(onSelect).toHaveBeenCalledExactlyOnceWith(1);
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("keeps image readiness when clicking the already previewed row again", () => {
		render(
			<WorkflowNodeHistory
				label="图片生成"
				kind="image"
				candidates={candidates.map((item) => ({ ...item, dataType: "IMAGE" }))}
				runs={runs}
				currentIndex={0}
				onSelect={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "预览候选 2" }));
		fireEvent.load(screen.getByAltText("历史图片预览"));
		fireEvent.click(screen.getByRole("button", { name: "预览候选 2" }));
		expect(screen.getByRole("button", { name: "设为最终结果" })).toBeEnabled();
	});

	it("closes without committing a browsed selection", () => {
		const onSelect = vi.fn();
		const onClose = vi.fn();
		render(
			<WorkflowNodeHistory
				label="视频生成"
				kind="video"
				candidates={[]}
				runs={[]}
				currentIndex={0}
				onSelect={onSelect}
				onClose={onClose}
			/>,
		);
		expect(screen.getByText("暂无历史记录")).toBeTruthy();
		expect(screen.getByRole("button", { name: "设为最终结果" })).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "关闭" }));
		expect(onClose).toHaveBeenCalledOnce();
		expect(onSelect).not.toHaveBeenCalled();
	});
});

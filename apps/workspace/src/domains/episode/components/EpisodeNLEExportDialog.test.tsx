import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EpisodeNLEExportDialog } from "./EpisodeNLEExportDialog";

afterEach(cleanup);

const readyPreflight = { clipCount: 2, readyCount: 2, unsupportedCount: 0 };

describe("EpisodeNLEExportDialog", () => {
	it("blocks export when the draft folder is missing", () => {
		render(
			<EpisodeNLEExportDialog
				initialRoot=""
				title="测试剧集"
				preflight={readyPreflight}
				onExport={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect(screen.getByRole("alert").textContent).toContain("剪映草稿文件夹");
		expect((screen.getByRole("button", { name: "导出" }) as HTMLButtonElement).disabled).toBe(true);
	});
	it("blocks export when timeline clips are incomplete or unsupported", () => {
		const { unmount } = render(
			<EpisodeNLEExportDialog
				initialRoot="D:/drafts"
				title="测试剧集"
				preflight={{ clipCount: 3, readyCount: 1, unsupportedCount: 0 }}
				onExport={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect(screen.getByRole("alert").textContent).toContain("还有 2 个分镜未生成");
		unmount();
		render(
			<EpisodeNLEExportDialog
				initialRoot="D:/drafts"
				title="测试剧集"
				preflight={{ clipCount: 1, readyCount: 1, unsupportedCount: 1 }}
				onExport={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect(screen.getByRole("alert").textContent).toContain("不是本地素材");
	});
	it("allows skipped clips for legacy timelines", () => {
		render(
			<EpisodeNLEExportDialog
				initialRoot="D:/drafts"
				title="测试剧集"
				preflight={{ clipCount: 3, readyCount: 1, unsupportedCount: 0, requireAllClips: false }}
				onExport={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect(screen.queryByText(/还有 2 个分镜未生成/)).toBeNull();
		expect((screen.getByRole("button", { name: "导出" }) as HTMLButtonElement).disabled).toBe(
			false,
		);
	});
	it("submits replaceExisting and renders the exported path", async () => {
		const onExport = vi.fn().mockResolvedValue({
			draftName: "测试剧集",
			draftPath: "D:\\drafts\\测试剧集",
			durationMicros: 2_500_000,
			shotCount: 2,
			skippedCount: 0,
		});
		render(
			<EpisodeNLEExportDialog
				initialRoot="D:/drafts"
				title="测试剧集"
				preflight={readyPreflight}
				onExport={onExport}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByLabelText("覆盖同名草稿"));
		fireEvent.click(screen.getByRole("button", { name: "导出" }));
		await waitFor(() => expect(onExport).toHaveBeenCalled());
		expect(onExport).toHaveBeenCalledWith(
			expect.objectContaining({
				draftsRoot: "D:/drafts",
				copyMedia: true,
				replaceExisting: true,
			}),
		);
		expect((await screen.findByRole("status")).textContent).toContain("已导出 2 个分镜");
	});
	it("maps a duplicate draft error to an actionable message", async () => {
		render(
			<EpisodeNLEExportDialog
				initialRoot="D:/drafts"
				title="测试剧集"
				preflight={readyPreflight}
				onExport={vi.fn().mockRejectedValue(new Error("draft already exists"))}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "导出" }));
		await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("同名草稿已存在"));
	});
});

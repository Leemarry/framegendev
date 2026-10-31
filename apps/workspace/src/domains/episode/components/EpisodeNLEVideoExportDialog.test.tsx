import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EpisodeNLEVideoExportDialog } from "./EpisodeNLEVideoExportDialog";

const createObjectURL = vi.fn(() => "blob:episode");
const revokeObjectURL = vi.fn();
const anchorClick = vi.fn();

beforeEach(() => {
	createObjectURL.mockClear();
	revokeObjectURL.mockClear();
	anchorClick.mockClear();
	Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
	Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
	vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(anchorClick);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("EpisodeNLEVideoExportDialog", () => {
	it("renders the current timeline at the chosen resolution and downloads the MP4", async () => {
		const onExport = vi.fn().mockResolvedValue({
			blob: new Blob(["mp4"], { type: "video/mp4" }),
			filename: "第一集-成片.mp4",
			durationSeconds: 21.184,
			skippedClips: 1,
			clipCount: 2,
		});
		render(<EpisodeNLEVideoExportDialog title="第一集" onExport={onExport} onClose={vi.fn()} />);

		fireEvent.change(screen.getByLabelText("导出清晰度"), { target: { value: "720p" } });
		fireEvent.click(screen.getByRole("button", { name: "导出成片" }));

		await waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
		expect(onExport.mock.calls[0][0]).toBe("720p");
		expect(onExport.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
		await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(1));
		expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toContain("第一集-成片.mp4"),
		);
		expect(screen.getByText(/末尾有 1 个片段尚未生成/)).toBeTruthy();
	});

	it("aborts an in-flight render when the user cancels", async () => {
		let signal: AbortSignal | undefined;
		const onExport = vi.fn((_resolution, nextSignal: AbortSignal) => {
			signal = nextSignal;
			return new Promise<never>((_, reject) => {
				nextSignal.addEventListener("abort", () => reject(new Error("aborted")));
			});
		});
		render(<EpisodeNLEVideoExportDialog title="第一集" onExport={onExport} onClose={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "导出成片" }));
		await waitFor(() => expect(signal).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "取消导出" }));
		expect(signal?.aborted).toBe(true);
		await waitFor(() =>
			expect(screen.getByRole("button", { name: "导出成片" })).not.toBeDisabled(),
		);
	});

	it("shows the server error without pretending the export succeeded", async () => {
		const onExport = vi.fn().mockRejectedValue({ message: "视频轨第 2 段未生成" });
		render(<EpisodeNLEVideoExportDialog title="第一集" onExport={onExport} onClose={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "导出成片" }));
		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain("视频轨第 2 段未生成"),
		);
		expect(anchorClick).not.toHaveBeenCalled();
	});
});

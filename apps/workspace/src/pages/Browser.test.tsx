import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserWorkspace } from "./Browser";

const browserAPI = vi.hoisted(() => ({
	createBrowserBookmark: vi.fn(),
	deleteBrowserBookmark: vi.fn(),
	deleteBrowserDownload: vi.fn(),
	getBrowserBookmarks: vi.fn(),
	getBrowserDownloads: vi.fn(),
	importBrowserDownload: vi.fn(),
	reorderBrowserBookmarks: vi.fn(),
	updateBrowserBookmark: vi.fn(),
}));

vi.mock("@/domains/browser/api/browser", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/browser/api/browser")>();
	return { ...actual, ...browserAPI };
});

vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({
		error: vi.fn(),
		info: vi.fn(),
		success: vi.fn(),
		warning: vi.fn(),
	}),
}));

describe("BrowserWorkspace", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		browserAPI.getBrowserBookmarks.mockResolvedValue([
			{
				id: "bookmark-1",
				title: "Example",
				url: "https://example.com",
				createdAt: "",
				updatedAt: "",
			},
		]);
		browserAPI.getBrowserDownloads.mockResolvedValue([]);
		browserAPI.createBrowserBookmark.mockResolvedValue({});
		browserAPI.importBrowserDownload.mockResolvedValue({});
	});

	afterEach(() => {
		cleanup();
	});

	it("renders bookmarks and adds a new one", async () => {
		render(
			<MemoryRouter>
				<BrowserWorkspace />
			</MemoryRouter>,
		);

		expect(await screen.findByText("Example")).toBeInTheDocument();
		fireEvent.change(screen.getByLabelText("收藏网址"), {
			target: { value: "https://example.org" },
		});
		fireEvent.click(screen.getByRole("button", { name: "添加" }));

		await waitFor(() =>
			expect(browserAPI.createBrowserBookmark).toHaveBeenCalledWith({
				title: "",
				url: "https://example.org",
			}),
		);
	});

	it("imports a completed browser download", async () => {
		browserAPI.getBrowserDownloads.mockResolvedValue([
			{
				id: "download-1",
				fileName: "clip.mp4",
				status: "completed",
				sourcePath: "C:\\Downloads\\clip.mp4",
				sourceUrl: "https://example.com/clip.mp4",
				createdAt: "",
				updatedAt: "",
			},
		]);
		render(
			<MemoryRouter>
				<BrowserWorkspace />
			</MemoryRouter>,
		);

		fireEvent.click(screen.getByRole("button", { name: "下载" }));
		expect(await screen.findByText("clip.mp4")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "导入素材库" }));

		await waitFor(() =>
			expect(browserAPI.importBrowserDownload).toHaveBeenCalledWith("download-1"),
		);
	});
});

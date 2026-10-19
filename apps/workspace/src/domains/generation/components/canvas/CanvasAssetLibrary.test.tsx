import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { CanvasAssetLibrary } from "./CanvasAssetLibrary";

const media = vi.hoisted(() => ({
	deleteMediaAsset: vi.fn(async () => undefined),
	updateMediaAsset: vi.fn(async () => undefined),
	uploadMediaAsset: vi.fn(async () => ({}) as MediaAsset),
}));

vi.mock("@/domains/workspace/api/media", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/workspace/api/media")>()),
	...media,
}));

const asset = (overrides: Partial<MediaAsset>): MediaAsset =>
	({
		id: "asset-1",
		kind: "image",
		filename: "shot-01.png",
		mimeType: "image/png",
		sizeBytes: 2048,
		url: "/api/v1/media-assets/asset-1/file",
		createdAt: "2026-10-19T00:00:00Z",
		updatedAt: "2026-10-19T00:00:00Z",
		...overrides,
	}) as MediaAsset;

const renderLibrary = (assets: MediaAsset[], overrides: Record<string, unknown> = {}) => {
	const props = {
		assets,
		onClose: vi.fn(),
		onChanged: vi.fn(),
		onRefresh: vi.fn(),
		onUse: vi.fn(),
		projectId: "project-1",
		...overrides,
	};
	render(<CanvasAssetLibrary {...props} />);
	return props;
};

describe("canvas asset library", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
	});

	it("filters by name and puts the chosen asset on the canvas", () => {
		const props = renderLibrary([
			asset({}),
			asset({ id: "asset-2", filename: "voice.mp3", kind: "audio" }),
		]);
		expect(screen.getByText("shot-01.png")).toBeDefined();
		fireEvent.change(screen.getByLabelText("搜索素材"), { target: { value: "voice" } });
		expect(screen.queryByText("shot-01.png")).toBeNull();
		fireEvent.doubleClick(screen.getByText("voice.mp3"));
		expect(props.onUse).toHaveBeenCalledWith(expect.objectContaining({ id: "asset-2" }));
	});

	it("renames and deletes assets through the row menu", async () => {
		const props = renderLibrary([asset({})]);
		fireEvent.click(screen.getByLabelText("更多 shot-01.png"));
		fireEvent.click(screen.getByRole("button", { name: "重命名" }));
		const input = screen.getByLabelText("素材名称");
		fireEvent.change(input, { target: { value: "hero.png" } });
		fireEvent.blur(input);
		await waitFor(() =>
			expect(media.updateMediaAsset).toHaveBeenCalledWith("asset-1", "hero.png", "project-1"),
		);
		expect(props.onChanged).toHaveBeenCalled();

		fireEvent.click(screen.getByLabelText("更多 shot-01.png"));
		fireEvent.click(screen.getByRole("button", { name: "删除" }));
		await waitFor(() =>
			expect(media.deleteMediaAsset).toHaveBeenCalledWith("asset-1", "project-1"),
		);
	});

	it("reports load failures with a retry instead of showing an empty library", () => {
		const props = renderLibrary([], { error: new Error("boom") });
		expect(screen.getByRole("alert")).toHaveTextContent("素材加载失败");
		fireEvent.click(screen.getByRole("button", { name: "重试" }));
		expect(props.onRefresh).toHaveBeenCalled();
	});
});

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerationAsset } from "@/domains/generation/api/generation";
import type { GenerationEntry } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";

const downloadMocks = vi.hoisted(() => ({
	downloadLocalFileWithDirectoryPicker: vi.fn(),
	saveFileToBrowserDownload: vi.fn((file: File) => file.name),
}));

const toastMocks = vi.hoisted(() => ({
	error: vi.fn(),
	success: vi.fn(),
	warning: vi.fn(),
	copySuccess: vi.fn(),
}));

const runtimeMock = vi.hoisted(() => ({ current: "electron" as "electron" | "browser" }));

vi.mock("@/shared/desktop/runtime", () => ({
	desktopRuntime: () => runtimeMock.current,
	isDesktopRuntime: () => runtimeMock.current !== "browser",
	isElectronRuntime: () => runtimeMock.current === "electron",
}));

vi.mock("@/domains/workspace/lib/downloads", async () => {
	const actual = await vi.importActual<typeof import("@/domains/workspace/lib/downloads")>(
		"@/domains/workspace/lib/downloads",
	);
	return {
		...actual,
		downloadLocalFileWithDirectoryPicker: downloadMocks.downloadLocalFileWithDirectoryPicker,
		saveFileToBrowserDownload: downloadMocks.saveFileToBrowserDownload,
	};
});

vi.mock("@/hooks/useToast", () => ({
	useToast: () => toastMocks,
}));

import {
	downloadGeneratedAssetToDirectory,
	generatedAssetSaveKey,
	generationAssetFile,
	useGeneratedResultActions,
} from "./generatedResultActions";

beforeEach(() => {
	vi.clearAllMocks();
	runtimeMock.current = "electron";
});

describe("generationAssetFile", () => {
	it("creates a file from inline base64 generated assets", async () => {
		const file = await generationAssetFile(
			{
				kind: "image",
				base64: btoa("image-bytes"),
				mimeType: "image/png",
			},
			"",
			"scene",
		);

		expect(file.name).toBe("scene.png");
		expect(file.type).toBe("image/png");
		expect(await file.text()).toBe("image-bytes");
	});
});

describe("useGeneratedResultActions", () => {
	it("does not keep generated asset downloads in the saved state after completion", async () => {
		const asset = {
			downloadPath: "/tmp/source.png",
			kind: "image",
			mimeType: "image/png",
			title: "角色图",
			url: "/api/v1/media-assets/asset-1/content",
		} satisfies GenerationAsset;
		const entry = {
			assets: [asset],
			content: "",
			id: "entry-1",
			kind: "image",
			prompt: "角色图",
		} satisfies GenerationEntry;
		downloadMocks.downloadLocalFileWithDirectoryPicker.mockResolvedValue({
			filename: "角色图.png",
			path: "/tmp/export/角色图.png",
		});

		const { result } = renderHook(() => useGeneratedResultActions());

		await act(async () => {
			await result.current.saveAsset(entry, asset);
		});

		expect(result.current.savingKeys).not.toContain(generatedAssetSaveKey(entry, asset));
		expect(result.current.savedKeys).not.toContain(generatedAssetSaveKey(entry, asset));
		expect(toastMocks.success).toHaveBeenCalledWith("文件已保存", {
			description: "/tmp/export/角色图.png",
		});
	});

	it("uses the default download title instead of a generated asset placeholder title", async () => {
		const asset = {
			downloadPath: "/tmp/source.mp4",
			kind: "video",
			mimeType: "video/mp4",
			title: "a",
			url: "/api/v1/media-assets/video-a/content",
		} satisfies GenerationAsset;
		const entry = {
			assets: [asset],
			content: "",
			id: "entry-video",
			kind: "video",
			prompt: "生成视频",
		} satisfies GenerationEntry;
		downloadMocks.downloadLocalFileWithDirectoryPicker.mockResolvedValue({
			filename: "第 01 组 总时长：00 08.mp4",
			path: "/tmp/export/第 01 组 总时长：00 08.mp4",
		});

		const { result } = renderHook(() =>
			useGeneratedResultActions({ defaultDownloadTitle: "第 01 组 总时长：00:08" }),
		);

		await act(async () => {
			await result.current.saveAsset(entry, asset);
		});

		expect(downloadMocks.downloadLocalFileWithDirectoryPicker).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: "video",
				mimeType: "video/mp4",
				sourcePath: "/tmp/source.mp4",
				title: "第 01 组 总时长：00:08",
			}),
		);
	});
});

describe("downloadGeneratedAssetToDirectory", () => {
	const videoAsset = {
		downloadPath: "/tmp/source.mp4",
		kind: "video",
		mimeType: "video/mp4",
		title: "镜01",
		url: "/api/v1/media-assets/video-a/content",
	} satisfies GenerationAsset;

	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(new Blob(["bytes"], { type: "video/mp4" }))),
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("copies the local file into a picked directory on desktop", async () => {
		downloadMocks.downloadLocalFileWithDirectoryPicker.mockResolvedValue({
			filename: "镜01.mp4",
			path: "/tmp/export/镜01.mp4",
		});

		const saved = await downloadGeneratedAssetToDirectory(videoAsset, videoAsset.url!, "镜01");

		expect(saved).toBe("/tmp/export/镜01.mp4");
		expect(downloadMocks.saveFileToBrowserDownload).not.toHaveBeenCalled();
	});

	it("downloads through the browser when no desktop picker exists", async () => {
		runtimeMock.current = "browser";

		const saved = await downloadGeneratedAssetToDirectory(videoAsset, videoAsset.url!, "镜01");

		expect(downloadMocks.downloadLocalFileWithDirectoryPicker).not.toHaveBeenCalled();
		expect(downloadMocks.saveFileToBrowserDownload).toHaveBeenCalledTimes(1);
		expect(saved).toBe("镜01.mp4");
	});

	it("still downloads in the browser when the asset has no local path", async () => {
		runtimeMock.current = "browser";

		const saved = await downloadGeneratedAssetToDirectory(
			{ ...videoAsset, downloadPath: undefined },
			videoAsset.url!,
			"镜01",
		);

		expect(saved).toBe("镜01.mp4");
	});

	it("reports a missing download address instead of failing silently", async () => {
		runtimeMock.current = "browser";

		await expect(
			downloadGeneratedAssetToDirectory({ ...videoAsset, downloadPath: undefined }, "", "镜01"),
		).rejects.toThrow("没有可下载的文件地址");
	});
});

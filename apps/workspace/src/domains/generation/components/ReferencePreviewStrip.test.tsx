import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReferencePreviewStrip } from "@/domains/generation/components/ReferencePreviewStrip";
import type { MediaAsset } from "@/domains/workspace/api/media";

describe("ReferencePreviewStrip", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders selected audio references as audio tiles", () => {
		render(
			<ReferencePreviewStrip
				references={[
					mediaAsset({
						filename: "陈远音色",
						id: "voice-chenyuan",
						kind: "audio",
						mimeType: "audio/mpeg",
						url: "/api/v1/media-assets/voice-chenyuan/content",
					}),
				]}
				simple
			/>,
		);

		expect(screen.getByText("音频")).toBeTruthy();
		expect(document.querySelector("img")).toBeNull();
	});

	it("只给图片素材提供首帧衔接开关，并显示标记与选中态", () => {
		const onToggleFirstFrame = vi.fn();
		render(
			<ReferencePreviewStrip
				firstFrameAssetId="asset-end"
				references={[
					mediaAsset({ filename: "上一镜尾帧", id: "asset-end" }),
					mediaAsset({ filename: "参考视频", id: "asset-video", kind: "video" }),
				]}
				onToggleFirstFrame={onToggleFirstFrame}
				referenceBadges={{ "asset-end": "首帧 · 接上一镜尾帧" }}
			/>,
		);

		// 只有图片有开关，视频素材不会被误标为首帧。
		const toggles = screen.getAllByRole("button", { name: "取消首帧衔接" });
		expect(toggles).toHaveLength(1);
		expect(screen.getByText("首帧 · 接上一镜尾帧")).toBeTruthy();
		expect(document.querySelector("video")?.getAttribute("title")).toBe(
			"视频只作运动与风格参考，不能设为首帧",
		);

		fireEvent.click(toggles[0]);
		expect(onToggleFirstFrame).toHaveBeenCalledWith(expect.objectContaining({ id: "asset-end" }));
	});

	it("未被标记的图片只在悬停时露出旗子，避免看起来每张都标了首帧", () => {
		render(
			<ReferencePreviewStrip
				firstFrameAssetId="asset-end"
				references={[
					mediaAsset({ filename: "上一镜尾帧", id: "asset-end" }),
					mediaAsset({ filename: "角色参考", id: "asset-face" }),
				]}
				onToggleFirstFrame={vi.fn()}
			/>,
		);

		const marked = screen.getByRole("button", { name: "取消首帧衔接" });
		const unmarked = screen.getByRole("button", { name: "设为首帧（接上一镜尾帧）" });
		expect(marked.getAttribute("aria-pressed")).toBe("true");
		expect(unmarked.getAttribute("aria-pressed")).toBe("false");
		// 标记的一张常驻可见，未标记的收缩为 0 透明度、悬停/聚焦才出现。
		expect(marked.className).toContain("opacity-100");
		expect(unmarked.className).toContain("opacity-0");
		expect(unmarked.className).toContain("group-hover:opacity-100");
		expect(unmarked.className).toContain("focus-visible:opacity-100");
	});

	it("没有启用首帧开关时只显示参考徽标", () => {
		render(
			<ReferencePreviewStrip
				references={[mediaAsset({ filename: "上一镜尾帧", id: "asset-end" })]}
				referenceBadges={{ "asset-end": "首帧 · 接上一镜尾帧" }}
			/>,
		);

		expect(screen.queryByRole("button", { name: /首帧衔接/u })).toBeNull();
		expect(screen.getByText("首帧 · 接上一镜尾帧")).toBeTruthy();
	});
});

const mediaAsset = (overrides: Partial<MediaAsset> = {}): MediaAsset => ({
	createdAt: "2026-07-02T00:00:00.000Z",
	filename: "素材",
	id: "asset-a",
	kind: "image",
	mimeType: "image/png",
	sizeBytes: 0,
	updatedAt: "2026-07-02T00:00:00.000Z",
	url: "/api/v1/media-assets/asset-a/content",
	...overrides,
});

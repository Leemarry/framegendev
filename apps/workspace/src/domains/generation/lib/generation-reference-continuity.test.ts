import { describe, expect, it } from "vitest";
import {
	activeSoftFirstFrame,
	applySoftFirstFrame,
	sameReferenceSource,
	softFirstFramePromptBlock,
	supportsSoftFirstFrame,
	withSoftFirstFrameOptimization,
} from "./generation-reference-continuity";

const frameModeParams = [
	{
		name: "videoMode",
		label: "模式",
		type: "select",
		default: "endFrameOptional",
		options: [
			{ value: "endFrameOptional", label: "尾帧可选" },
			{ value: "startEndRequired", label: "首尾帧" },
		],
	},
];

const plainVideoRoute = {
	kind: "video" as const,
	params: [],
	supportsReferenceUrls: true,
};

describe("soft first frame", () => {
	it("只在没有声明首尾帧模式的视频路由上开放", () => {
		expect(supportsSoftFirstFrame(plainVideoRoute)).toBe(true);
		expect(supportsSoftFirstFrame({ ...plainVideoRoute, params: frameModeParams })).toBe(false);
		expect(supportsSoftFirstFrame({ ...plainVideoRoute, kind: "image" as const })).toBe(false);
		expect(supportsSoftFirstFrame({ ...plainVideoRoute, supportsReferenceUrls: false })).toBe(
			false,
		);
		expect(supportsSoftFirstFrame(undefined)).toBe(false);
	});

	it("素材被移出参考或换成首尾帧模型后标记自动失效", () => {
		const soft = { ref: "asset-end" };
		expect(activeSoftFirstFrame(soft, ["asset-end", "asset-face"], plainVideoRoute)).toEqual(soft);
		expect(activeSoftFirstFrame(soft, ["asset-face"], plainVideoRoute)).toBeNull();
		expect(
			activeSoftFirstFrame(soft, ["asset-end"], { ...plainVideoRoute, params: frameModeParams }),
		).toBeNull();
	});

	it("把标记的那张排到第一位，其余保持原顺序", () => {
		const result = applySoftFirstFrame({
			soft: { ref: "asset-end" },
			route: plainVideoRoute,
			referenceAssetIds: ["asset-face", "asset-place", "asset-end"],
			referenceUrls: ["/face.png", "/place.png"],
			referenceMedia: [
				{ kind: "image", url: "/face.png" },
				{ kind: "image", url: "/place.png" },
				{ kind: "image", url: "/end.png" },
			],
			assetUrl: (assetId) => (assetId === "asset-end" ? "/end.png" : undefined),
		});

		expect(result.applied).toBe(true);
		expect(result.referenceAssetIds).toEqual(["asset-end", "asset-face", "asset-place"]);
		expect(result.referenceMedia.map(({ url }) => url)).toEqual([
			"/end.png",
			"/face.png",
			"/place.png",
		]);
		// 软约束一个字段都不多传：角色始终是普通参考。
		expect(result.referenceMedia.every(({ role }) => role === undefined)).toBe(true);
		expect(result.promptBlock).toBe(softFirstFramePromptBlock());
	});

	it("标记的素材不在本次请求里时什么都不做", () => {
		const referenceMedia = [{ kind: "image" as const, url: "/face.png" }];
		const result = applySoftFirstFrame({
			soft: { ref: "asset-end" },
			route: plainVideoRoute,
			referenceAssetIds: ["asset-face"],
			referenceUrls: [],
			referenceMedia,
		});

		expect(result.applied).toBe(false);
		expect(result.promptBlock).toBe("");
		expect(result.referenceMedia).toEqual(referenceMedia);
	});

	it("参考条 id 与提交用 id 不同时，按存下的地址对上同一张图", () => {
		// 文档图片在参考条上是 document-image:…，提交时走的是直链。
		const result = applySoftFirstFrame({
			soft: { ref: "document-image:doc:1:/end.png", url: "/end.png" },
			route: plainVideoRoute,
			referenceAssetIds: ["asset-face"],
			referenceUrls: ["http://localhost/api/assets/face.png"],
			referenceMedia: [
				{ kind: "image", url: "http://localhost/api/assets/face.png" },
				{ kind: "image", url: "/end.png" },
			],
		});

		expect(result.applied).toBe(true);
		expect(result.referenceMedia.map(({ url }) => url)).toEqual([
			"/end.png",
			"http://localhost/api/assets/face.png",
		]);
	});

	it("点名上一镜时提示词里带上镜号", () => {
		expect(softFirstFramePromptBlock("镜01 4s | 檐雨·上弦")).toContain(
			"上一镜「镜01 4s | 檐雨·上弦」的最后一帧",
		);
		expect(softFirstFramePromptBlock()).toContain("上一镜视频的最后一帧");
		expect(softFirstFramePromptBlock()).toContain("第 1 张参考图");
	});

	it("素材库 id、相对地址和同源绝对地址算同一张图", () => {
		expect(
			sameReferenceSource(
				"http://localhost:5273/api/v1/media-assets/asset-2/content",
				"/api/v1/media-assets/asset-2/content",
			),
		).toBe(true);
		// 旧版路径与新版路径指向同一份内容。
		expect(
			sameReferenceSource(
				"/api/media/assets/asset-2/content",
				"http://127.0.0.1/api/v1/media-assets/asset-2/content",
			),
		).toBe(true);
		expect(
			sameReferenceSource("/api/v1/media-assets/a/content", "/api/v1/media-assets/b/content"),
		).toBe(false);
		expect(sameReferenceSource("/face.png", "/end.png")).toBe(false);
		expect(sameReferenceSource("asset-face", "asset-end")).toBe(false);
		expect(sameReferenceSource("asset-face", "")).toBe(false);
	});

	it("标记里存的是同源绝对地址、请求里是相对地址时也排到第一位", () => {
		// 参考条存地址时走 referenceUrlFromGenerationSource，请求里的素材地址仍是相对路径。
		const result = applySoftFirstFrame({
			soft: {
				ref: "asset-end",
				url: "http://localhost:5273/api/v1/media-assets/asset-end/content",
			},
			route: plainVideoRoute,
			referenceAssetIds: ["asset-face", "asset-end"],
			referenceUrls: [],
			referenceMedia: [
				{ kind: "image", url: "/api/v1/media-assets/asset-face/content" },
				{ kind: "image", url: "/api/v1/media-assets/asset-end/content" },
			],
			assetUrl: (assetId) =>
				assetId === "asset-end" ? "/api/v1/media-assets/asset-end/content" : undefined,
		});

		expect(result.applied).toBe(true);
		expect(result.referenceMedia.map(({ url }) => url)).toEqual([
			"/api/v1/media-assets/asset-end/content",
			"/api/v1/media-assets/asset-face/content",
		]);
		expect(result.referenceAssetIds).toEqual(["asset-end", "asset-face"]);
	});

	it("认不出被标记的那张时退回普通参考，不谎称第 1 张", () => {
		// 标记的素材不在 media 里（素材还没加载到），此时上游的第 1 张是别的图。
		const referenceMedia = [{ kind: "image" as const, url: "/face.png" }];
		const result = applySoftFirstFrame({
			soft: { ref: "asset-end", url: "/api/v1/media-assets/asset-end/content" },
			route: plainVideoRoute,
			referenceAssetIds: ["asset-face", "asset-end"],
			referenceUrls: [],
			referenceMedia,
		});

		expect(result.applied).toBe(false);
		expect(result.promptBlock).toBe("");
		expect(result.referenceMedia).toEqual(referenceMedia);
		expect(result.referenceAssetIds).toEqual(["asset-face", "asset-end"]);
	});

	it("走提示词优化时把这段说明作为额外要求一起交过去", () => {
		const block = softFirstFramePromptBlock("镜02");
		const optimization = {
			capabilityId: "studio",
			instructions: "保持 16:9",
			referencePrompt: "",
		};
		const merged = withSoftFirstFrameOptimization(optimization, block);

		expect(merged?.instructions).toContain("保持 16:9");
		expect(merged?.instructions).toContain(block);
		expect(merged?.capabilityId).toBe("studio");
		// 没有软首帧时原样返回，不给优化器塞多余要求。
		expect(withSoftFirstFrameOptimization(optimization, "")).toBe(optimization);
		expect(withSoftFirstFrameOptimization(undefined, block)).toBeUndefined();
	});
});

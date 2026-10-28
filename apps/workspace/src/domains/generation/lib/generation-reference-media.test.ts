import { describe, expect, it } from "vitest";
import { buildGenerationReferenceMedia } from "./generation-reference-media";

const frameParams = [
	{
		name: "videoMode",
		label: "模式",
		type: "select",
		default: "startFrameOptional",
		options: [
			{ value: "startFrameOptional", label: "首帧可选" },
			{ value: "startEndRequired", label: "首尾帧" },
		],
	},
];

describe("request reference media", () => {
	it("keeps character references out of automatic frame slots", () => {
		const result = buildGenerationReferenceMedia({
			kind: "video",
			params: frameParams,
			videoMode: "startEndRequired",
			referenceUrls: ["/face.png", "/costume.png", "/start.png", "/end.png"],
			referenceBindings: [
				{ documentId: "roles", blockId: "a", url: "/face.png", referenceName: "角色A" },
				{ documentId: "roles", blockId: "a", url: "/costume.png", referenceName: "角色A" },
			],
		});
		expect(result.map(({ role }) => role)).toEqual([
			"reference",
			"reference",
			"firstFrame",
			"lastFrame",
		]);
	});
	it("preserves an explicitly declared ordinary reference in a frame mode", () => {
		const result = buildGenerationReferenceMedia({
			kind: "video",
			params: frameParams,
			sources: [{ kind: "image", role: "reference", url: "/role.png" }],
		});
		expect(result[0]?.role).toBe("reference");
	});
	it("retains base64-only references without requiring a URL", () => {
		expect(
			buildGenerationReferenceMedia({
				sources: [{ kind: "audio", base64: "YQ==", mimeType: "audio/wav" }],
			}),
		).toEqual([{ kind: "audio", role: "reference", base64: "YQ==", mimeType: "audio/wav" }]);
	});
	it("preserves two explicit roles for the same image", () => {
		const sources = [
			{ kind: "image", role: "firstFrame" as const, url: "/still.png" },
			{ kind: "image", role: "lastFrame" as const, url: "/still.png" },
		];
		expect(buildGenerationReferenceMedia({ sources })).toEqual(sources);
	});
	it("uses declared default frame semantics and keeps mixed media types", () => {
		expect(
			buildGenerationReferenceMedia({
				kind: "video",
				params: frameParams,
				sources: [
					{ kind: "video", url: "/clip.mp4" },
					{ kind: "image", url: "/still.png" },
					{ kind: "audio", url: "/voice.wav" },
				],
			}),
		).toEqual([
			{ kind: "video", role: "reference", url: "/clip.mp4" },
			{ kind: "image", role: "lastFrame", url: "/still.png" },
			{ kind: "audio", role: "reference", url: "/voice.wav" },
		]);
	});
	it("resolves stored assets without duplicating an explicit frame reference", () => {
		expect(
			buildGenerationReferenceMedia({
				sources: [{ kind: "image", role: "lastFrame", url: "/still.png" }],
				referenceUrls: ["/still.png"],
				referenceAssetIds: ["still"],
				mediaAssets: [{ id: "still", url: "/still.png", kind: "image", mimeType: "image/png" }],
			}),
		).toEqual([{ kind: "image", role: "lastFrame", url: "/still.png" }]);
	});
	it("binds mention names to every matching selected image", () => {
		expect(
			buildGenerationReferenceMedia({
				referenceAssetIds: ["person-a", "person-b"],
				referenceBindings: [
					{ assetId: "person-a", referenceName: "吴桂兰" },
					{ assetId: "person-b", referenceName: "吴桂兰" },
				],
				mediaAssets: [
					{ id: "person-a", url: "/a.png", kind: "image", mimeType: "image/png" },
					{ id: "person-b", url: "/b.png", kind: "image", mimeType: "image/png" },
				],
			}),
		).toEqual([
			{
				kind: "image",
				role: "reference",
				referenceName: "吴桂兰",
				url: "/a.png",
				mimeType: "image/png",
			},
			{
				kind: "image",
				role: "reference",
				referenceName: "吴桂兰",
				url: "/b.png",
				mimeType: "image/png",
			},
		]);
	});
	it("keeps legacy URLs as image references when no asset metadata is available", () => {
		expect(
			buildGenerationReferenceMedia({ referenceUrls: ["https://assets.example/opaque"] }),
		).toEqual([{ kind: "image", role: "reference", url: "https://assets.example/opaque" }]);
	});
});

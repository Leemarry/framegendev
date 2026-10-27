import { describe, expect, it } from "vitest";
import { extractMarkdownBodyImages, extractMarkdownImages } from "./markdown-image-references";

describe("markdown image references", () => {
	it("extracts body images in document order and skips blockquotes and code", () => {
		const markdown = [
			"## 角色",
			"",
			"![正面](/api/v1/media-assets/front/content)",
			"",
			"> ![引用图](/api/v1/media-assets/quoted/content)",
			"",
			"```md",
			"![代码图](/api/v1/media-assets/code/content)",
			"```",
			"",
			"| 视图 | 图片 |",
			"| --- | --- |",
			"| 侧面 | ![侧面](/api/v1/media-assets/side/content) |",
			"",
			"- ![背面](/api/v1/media-assets/back/content)",
		].join("\n");
		const images = extractMarkdownImages(markdown);
		expect(images.map((image) => image.mediaAssetId)).toEqual(["front", "quoted", "side", "back"]);
		expect(images.find((image) => image.mediaAssetId === "quoted")?.inBlockquote).toBe(true);
		expect(extractMarkdownBodyImages(markdown).map((image) => image.mediaAssetId)).toEqual([
			"front",
			"side",
			"back",
		]);
	});

	it("extracts reference-style images", () => {
		const images = extractMarkdownBodyImages(
			["![角色正面][front]", "", "[front]: /api/v1/media-assets/reference-front/content"].join(
				"\n",
			),
		);
		expect(images.map((image) => image.mediaAssetId)).toEqual(["reference-front"]);
	});

	it("skips placeholders and deduplicates nothing implicitly", () => {
		const images = extractMarkdownImages(
			[
				"![mediago-drama-section-image-pending:x](data:image/svg+xml;base64,abc)",
				"![同一张](/api/v1/media-assets/same/content)",
				"![同一张](/api/v1/media-assets/same/content)",
			].join("\n"),
		);
		expect(images).toHaveLength(2);
		expect(images[0]?.mediaAssetId).toBe("same");
	});
});

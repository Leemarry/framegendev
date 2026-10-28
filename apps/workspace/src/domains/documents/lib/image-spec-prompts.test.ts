import { describe, expect, it } from "vitest";
import {
	imageSpecPromptIdForCategory,
	imageSpecPromptIdForResources,
} from "@/domains/documents/lib/image-spec-prompts";

describe("imageSpecPromptIdForCategory", () => {
	it("角色、场景、道具各自映射到内置出图规范条目", () => {
		expect(imageSpecPromptIdForCategory("character")).toBe("character-multi-view");
		expect(imageSpecPromptIdForCategory("prop")).toBe("prop-multi-angle");
		expect(imageSpecPromptIdForCategory("scene")).toBe("scene-four-view");
	});

	it("剧本、分镜、资料与空值不指定出图规范", () => {
		expect(imageSpecPromptIdForCategory("screenplay")).toBeUndefined();
		expect(imageSpecPromptIdForCategory("storyboard")).toBeUndefined();
		expect(imageSpecPromptIdForCategory("reference")).toBeUndefined();
		expect(imageSpecPromptIdForCategory(undefined)).toBeUndefined();
		expect(imageSpecPromptIdForCategory(null)).toBeUndefined();
	});
});

describe("imageSpecPromptIdForResources", () => {
	it("同一类别的多个章节返回该类别的规范条目", () => {
		expect(
			imageSpecPromptIdForResources([
				{ sourceCategory: "character" },
				{ sourceCategory: "character" },
			]),
		).toBe("character-multi-view");
	});

	it("混选多个类别或没有类别时不给默认规范", () => {
		expect(
			imageSpecPromptIdForResources([{ sourceCategory: "character" }, { sourceCategory: "prop" }]),
		).toBeUndefined();
		expect(imageSpecPromptIdForResources([{ sourceCategory: "character" }, {}])).toBeUndefined();
		expect(imageSpecPromptIdForResources([])).toBeUndefined();
	});
});

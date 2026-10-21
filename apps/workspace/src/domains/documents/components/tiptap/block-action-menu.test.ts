import { describe, expect, it } from "vitest";
import type { BlockRange } from "./types";
import { supportsBlockImageGeneration } from "./block-action-menu-visibility";

const blockRange = (nodeType: string, headingLevel?: number): BlockRange => ({
	from: 0,
	headingLevel,
	index: 0,
	nodeType,
	text: "测试块",
	to: 4,
});

describe("supportsBlockImageGeneration", () => {
	it("only enables section image generation for h2 blocks", () => {
		expect(supportsBlockImageGeneration(blockRange("heading", 2))).toBe(true);
		expect(supportsBlockImageGeneration(blockRange("heading", 1))).toBe(false);
		expect(supportsBlockImageGeneration(blockRange("heading", 3))).toBe(false);
		expect(supportsBlockImageGeneration(blockRange("paragraph"))).toBe(false);
	});
});

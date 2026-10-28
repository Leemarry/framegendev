import { describe, expect, it } from "vitest";
import { mapGenerationScrollTop } from "./generation-scroll-sync";

describe("mapGenerationScrollTop", () => {
	const anchors = [
		{ source: 100, target: 200 },
		{ source: 500, target: 700 },
	];

	it("returns the paired target at each anchor", () => {
		expect(mapGenerationScrollTop(100, anchors, 2000)).toBe(200);
		expect(mapGenerationScrollTop(500, anchors, 2000)).toBe(700);
	});

	it("moves proportionally between anchors", () => {
		expect(mapGenerationScrollTop(300, anchors, 2000)).toBe(450);
	});

	it("moves 1:1 before the first and after the last anchor", () => {
		expect(mapGenerationScrollTop(0, anchors, 2000)).toBe(100);
		expect(mapGenerationScrollTop(800, anchors, 2000)).toBe(1000);
	});

	it("clamps to the target scroll range", () => {
		expect(mapGenerationScrollTop(0, anchors, 50)).toBe(50);
		expect(mapGenerationScrollTop(800, anchors, 850)).toBe(850);
	});

	it("handles a single anchor", () => {
		expect(mapGenerationScrollTop(120, [{ source: 100, target: 300 }], 2000)).toBe(320);
	});

	it("returns null without anchors", () => {
		expect(mapGenerationScrollTop(0, [], 500)).toBeNull();
	});
});

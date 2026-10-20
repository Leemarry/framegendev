import { describe, expect, it } from "vitest";
import { workflowMediaLayout } from "./workflow-media-layout";

describe("workflowMediaLayout", () => {
	it.each([
		[1280, 720],
		[1792, 2390],
		[1080, 1920],
		[1024, 1024],
	])("preserves the %i × %i media ratio inside a bounded footprint", (width, height) => {
		const layout = workflowMediaLayout({ width, height })!;
		expect(layout.width / layout.height).toBeCloseTo(width / height);
		expect(layout.width).toBeLessThanOrEqual(420);
		expect(layout.height).toBeLessThanOrEqual(360);
	});
	it.each([
		[10000, 100],
		[100, 10000],
		[32, 32],
	])("keeps extreme and tiny media controls usable: %i × %i", (width, height) => {
		const layout = workflowMediaLayout({ width, height })!;
		expect(layout.width).toBeGreaterThanOrEqual(160);
		expect(layout.height).toBeGreaterThanOrEqual(80);
		expect(layout.width).toBeLessThanOrEqual(420);
		expect(layout.height).toBeLessThanOrEqual(360);
	});
	it.each([
		[0, 720],
		[1280, 0],
		[-1, 1],
		[NaN, 1],
		[1, Infinity],
	])("ignores invalid or not-yet-loaded dimensions: %s × %s", (width, height) =>
		expect(workflowMediaLayout({ width, height })).toBeUndefined(),
	);
});

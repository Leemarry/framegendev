import { describe, expect, it } from "vitest";
import { captionLaneMap } from "./caption-layout";

describe("caption lane layout", () => {
	it("reuses a lane after the previous caption ends", () => {
		const lanes = captionLaneMap([
			{ id: "a", start: 0, end: 5 },
			{ id: "b", start: 5, end: 9 },
		]);
		expect(lanes.get("a")).toBe(0);
		expect(lanes.get("b")).toBe(0);
	});
	it("stacks overlapping captions and reuses the first free lane", () => {
		const lanes = captionLaneMap([
			{ id: "a", start: 0, end: 5 },
			{ id: "b", start: 3, end: 7 },
			{ id: "c", start: 6, end: 8 },
		]);
		expect(lanes.get("a")).toBe(0);
		expect(lanes.get("b")).toBe(1);
		expect(lanes.get("c")).toBe(0);
	});
	it("keeps input order independent and preserves ids", () => {
		const lanes = captionLaneMap([
			{ id: "later", start: 10, end: 12 },
			{ id: "first", start: 0, end: 3 },
			{ id: "overlap", start: 1, end: 4 },
		]);
		expect([...lanes.keys()]).toEqual(["first", "overlap", "later"]);
		expect(lanes.size).toBe(3);
	});
});

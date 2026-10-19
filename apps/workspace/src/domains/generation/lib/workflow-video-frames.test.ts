import { describe, expect, it } from "vitest";
import {
	isWorkflowVideoFrameMode,
	orderWorkflowVideoReferences,
	preferredWorkflowVideoMode,
	resolveWorkflowVideoFrames,
	workflowVideoModeLabels,
	workflowVideoModeLimits,
} from "./workflow-video-frames";

const image = (value?: string) => ({ output: { value } });

describe("workflow video modes", () => {
	it("labels every mode", () => {
		expect(workflowVideoModeLabels.text).toBe("文生视频");
		expect(workflowVideoModeLabels.startEndRequired).toBe("首尾帧必填");
		expect(workflowVideoModeLabels.startFrameOptional).toBe("首帧可选");
	});

	it("knows which modes consume frames", () => {
		expect(isWorkflowVideoFrameMode("startEndRequired")).toBe(true);
		expect(isWorkflowVideoFrameMode("endFrameOptional")).toBe(true);
		expect(isWorkflowVideoFrameMode("startFrameOptional")).toBe(true);
		expect(isWorkflowVideoFrameMode("text")).toBe(false);
		expect(isWorkflowVideoFrameMode("singleImage")).toBe(false);
		expect(isWorkflowVideoFrameMode("mixed")).toBe(false);
	});

	it("prefers a mode matching the connected image count", () => {
		expect(preferredWorkflowVideoMode(0)).toBe("text");
		expect(preferredWorkflowVideoMode(1)).toBe("singleImage");
		expect(preferredWorkflowVideoMode(2)).toBe("startEndRequired");
		expect(preferredWorkflowVideoMode(3)).toBe("startEndRequired");
	});

	it("falls back when the preferred mode is unavailable", () => {
		expect(preferredWorkflowVideoMode(2, ["mixed", "singleImage"])).toBe("mixed");
		expect(preferredWorkflowVideoMode(1, ["startFrameOptional"])).toBe("startFrameOptional");
		expect(preferredWorkflowVideoMode(0, ["singleImage"])).toBe("singleImage");
	});

	it("declares how many images each mode needs", () => {
		expect(workflowVideoModeLimits.text).toEqual({ min: 0, max: 0 });
		expect(workflowVideoModeLimits.singleImage).toEqual({ min: 1, max: 1 });
		expect(workflowVideoModeLimits.startEndRequired).toEqual({ min: 1, max: 2 });
	});
});

describe("resolveWorkflowVideoFrames", () => {
	it("returns nothing outside frame modes", () => {
		expect(resolveWorkflowVideoFrames("text", [image("a"), image("b")])).toEqual({});
		expect(resolveWorkflowVideoFrames("singleImage", [image("a")])).toEqual({});
		expect(resolveWorkflowVideoFrames("mixed", [image("a"), image("b")])).toEqual({});
	});

	it("maps two images to first and last frame", () => {
		expect(
			resolveWorkflowVideoFrames("startEndRequired", [image("first.png"), image("last.png")]),
		).toEqual({ firstFrame: "first.png", lastFrame: "last.png" });
	});

	it("treats a lone image as the last frame for startFrameOptional", () => {
		expect(resolveWorkflowVideoFrames("startFrameOptional", [image("only.png")])).toEqual({
			firstFrame: undefined,
			lastFrame: "only.png",
		});
	});

	it("uses both images once two are connected for startFrameOptional", () => {
		expect(
			resolveWorkflowVideoFrames("startFrameOptional", [image("a.png"), image("b.png")]),
		).toEqual({ firstFrame: "a.png", lastFrame: "b.png" });
	});

	it("only fills the first frame for endFrameOptional with one image", () => {
		expect(resolveWorkflowVideoFrames("endFrameOptional", [image("a.png")])).toEqual({
			firstFrame: "a.png",
			lastFrame: undefined,
		});
	});

	it("ignores blank and missing values", () => {
		expect(resolveWorkflowVideoFrames("startEndRequired", [image("  "), image("b.png")])).toEqual({
			firstFrame: undefined,
			lastFrame: "b.png",
		});
		expect(resolveWorkflowVideoFrames("startEndRequired", [])).toEqual({
			firstFrame: undefined,
			lastFrame: undefined,
		});
	});
});

describe("orderWorkflowVideoReferences", () => {
	it("puts first frame before last frame before extra references", () => {
		expect(
			orderWorkflowVideoReferences(["last.png", "extra.png", "first.png"], {
				firstFrame: "first.png",
				lastFrame: "last.png",
			}),
		).toEqual(["first.png", "last.png", "extra.png"]);
	});

	it("keeps the original order when no frames are set", () => {
		expect(orderWorkflowVideoReferences(["a.png", "b.png"], {})).toEqual(["a.png", "b.png"]);
	});

	it("never duplicates a url", () => {
		expect(
			orderWorkflowVideoReferences(["a.png", "b.png"], { firstFrame: "a.png", lastFrame: "b.png" }),
		).toEqual(["a.png", "b.png"]);
	});
});

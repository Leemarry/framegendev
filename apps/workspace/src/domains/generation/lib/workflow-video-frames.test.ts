import { describe, expect, it } from "vitest";
import {
	isWorkflowVideoFrameMode,
	preferredWorkflowVideoMode,
	workflowVideoModeLabels,
	workflowVideoModeLimits,
} from "./workflow-video-frames";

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
		expect(preferredWorkflowVideoMode(3)).toBe("mixed");
	});

	it("falls back when the preferred mode is unavailable", () => {
		expect(preferredWorkflowVideoMode(2, ["mixed", "singleImage"])).toBe("mixed");
		expect(preferredWorkflowVideoMode(1, ["startFrameOptional"])).toBe("startFrameOptional");
		expect(preferredWorkflowVideoMode(0, ["singleImage"])).toBe("singleImage");
	});

	it("declares how many images each mode needs", () => {
		expect(workflowVideoModeLimits.text).toEqual({ min: 0, max: 0 });
		expect(workflowVideoModeLimits.singleImage).toEqual({ min: 1, max: 1 });
		expect(workflowVideoModeLimits.startEndRequired).toEqual({ min: 2, max: 2 });
	});
});

import { describe, expect, it } from "vitest";
import {
	dramiPoseDescriptions,
	dramiPoseLabels,
	dramiPoses,
	isTerminalDramiPose,
	nextDramiPose,
	resolveDramiPose,
	type DramiPose,
	type DramiPoseInput,
} from "./pose";

describe("drami pose", () => {
	it("covers all six poses with labels and descriptions", () => {
		expect(dramiPoses).toHaveLength(6);
		for (const pose of dramiPoses) {
			expect(dramiPoseLabels[pose]).toBeTruthy();
			expect(dramiPoseDescriptions[pose]).toBeTruthy();
		}
	});

	const cases: Array<{ input: DramiPoseInput; expected: DramiPose }> = [
		{ input: { running: false, awaitingPermission: false }, expected: "idle" },
		{ input: { running: true, awaitingPermission: false }, expected: "working" },
		{ input: { running: true, awaitingPermission: true }, expected: "waiting" },
		{ input: { running: false, awaitingPermission: true }, expected: "waiting" },
		{
			input: { running: false, awaitingPermission: false, lastRunStatus: "completed" },
			expected: "success",
		},
		{
			input: { running: false, awaitingPermission: false, lastRunStatus: "failed" },
			expected: "error",
		},
		{
			input: { running: false, awaitingPermission: false, lastRunStatus: "cancelled" },
			expected: "error",
		},
		{
			input: { running: false, awaitingPermission: false, lastRunStatus: "interrupted" },
			expected: "error",
		},
		{
			input: { running: false, awaitingPermission: false, lastRunStatus: "pending" },
			expected: "idle",
		},
		{
			input: { running: true, awaitingPermission: false, lastRunStatus: "completed" },
			expected: "working",
		},
	];

	it.each(cases)("maps $input to $expected", ({ input, expected }) => {
		expect(resolveDramiPose(input)).toBe(expected);
	});

	it("wraps the sequence in both directions", () => {
		expect(nextDramiPose("idle", 1)).toBe("thinking");
		expect(nextDramiPose("error", 1)).toBe("idle");
		expect(nextDramiPose("idle", -1)).toBe("error");
		expect(nextDramiPose("success", 2)).toBe("idle");
	});

	it("only treats 完成 and 异常 as terminal", () => {
		expect(isTerminalDramiPose("success")).toBe(true);
		expect(isTerminalDramiPose("error")).toBe(true);
		expect(isTerminalDramiPose("working")).toBe(false);
		expect(isTerminalDramiPose("idle")).toBe(false);
	});
});

import { describe, expect, it } from "vitest";
import {
	dramiPoseDescriptions,
	dramiPoseFallbacks,
	dramiPoseHasFallback,
	dramiPoseLabels,
	dramiPoses,
	fallbackDramiPose,
	isTerminalDramiPose,
	nextDramiPose,
	requiredDramiPoses,
	resolveDramiPose,
	type DramiPose,
	type DramiPoseInput,
} from "./pose";

describe("drami pose", () => {
	it("covers every pose with labels and descriptions", () => {
		expect(new Set(dramiPoses).size).toBe(dramiPoses.length);
		for (const pose of dramiPoses) {
			expect(dramiPoseLabels[pose]).toBeTruthy();
			expect(dramiPoseDescriptions[pose]).toBeTruthy();
		}
	});

	it("keeps 「通知」 as an optional pose that falls back to waiting", () => {
		expect(dramiPoseLabels.notify).toBe("通知");
		expect(dramiPoseHasFallback("notify")).toBe(true);
		expect(fallbackDramiPose("notify")).toBe("waiting");
		// 必需姿态与可选姿态互补，合起来正好是全部姿态。
		expect(requiredDramiPoses).not.toContain("notify");
		expect(requiredDramiPoses.length + Object.keys(dramiPoseFallbacks).length).toBe(
			dramiPoses.length,
		);
	});

	it("treats poses without a declared fallback as required", () => {
		for (const pose of ["idle", "thinking", "working", "waiting", "success", "error"] as const) {
			expect(dramiPoseHasFallback(pose)).toBe(false);
			expect(requiredDramiPoses).toContain(pose);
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
		{
			// 别处有待确认、当前会话空闲：切到「通知」。
			input: { running: false, awaitingPermission: false, hasAttention: true },
			expected: "notify",
		},
		{
			// 当前会话自己在跑时，本会话状态优先于跨项目通知。
			input: { running: true, awaitingPermission: false, hasAttention: true },
			expected: "working",
		},
		{
			input: { running: false, awaitingPermission: true, hasAttention: true },
			expected: "waiting",
		},
		{
			// 「通知」不是收尾姿态，收尾结果仍然压过它之后才显示为完成/异常。
			input: {
				running: false,
				awaitingPermission: false,
				hasAttention: true,
				lastRunStatus: "completed",
			},
			expected: "notify",
		},
	];

	it.each(cases)("maps $input to $expected", ({ input, expected }) => {
		expect(resolveDramiPose(input)).toBe(expected);
	});

	it("wraps the sequence in both directions", () => {
		expect(nextDramiPose("idle", 1)).toBe("thinking");
		expect(nextDramiPose("error", 1)).toBe("notify");
		expect(nextDramiPose("notify", 1)).toBe("idle");
		expect(nextDramiPose("idle", -1)).toBe("notify");
		expect(nextDramiPose("success", 2)).toBe("notify");
	});

	it("only treats 完成 and 异常 as terminal", () => {
		expect(isTerminalDramiPose("success")).toBe(true);
		expect(isTerminalDramiPose("error")).toBe(true);
		expect(isTerminalDramiPose("working")).toBe(false);
		expect(isTerminalDramiPose("idle")).toBe(false);
	});
});

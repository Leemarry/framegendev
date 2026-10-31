import { describe, expect, it } from "vitest";
import {
	generationPresetRestoreFromPayload,
	normalizeGenerationPresetName,
} from "./generation-presets";

describe("generation preset payload", () => {
	it("restores params, prompts and defaults missing fields", () => {
		const restore = generationPresetRestoreFromPayload({
			params: { ratio: "1:1" },
			promptOptimization: { enabled: true, itemId: "opt-1", routeId: "model-x" },
			promptSupplement: { enabled: true, itemIds: ["p1", "p2", ""] },
			routeId: "route-a",
		});
		expect(restore).toEqual({
			params: { ratio: "1:1" },
			promptOptimization: { enabled: true, itemId: "opt-1", routeId: "model-x" },
			promptSupplement: { enabled: true, itemIds: ["p1", "p2"] },
			routeId: "route-a",
		});
	});
	it("falls back to defaults for empty or future payloads", () => {
		expect(generationPresetRestoreFromPayload({})).toEqual({
			params: {},
			promptOptimization: { enabled: false, itemId: null, routeId: "" },
			promptSupplement: { enabled: false, itemIds: [] },
			routeId: "",
		});
		// 未来版本新增的字段不影响旧客户端读取。
		const future = generationPresetRestoreFromPayload({
			futureField: { anything: true },
			params: { steps: 12 },
		} as never);
		expect(future.params).toEqual({ steps: 12 });
	});
	it("validates preset names", () => {
		expect(normalizeGenerationPresetName("  快速草图 ")).toBe("快速草图");
		expect(() => normalizeGenerationPresetName("  ")).toThrow("预设名称不能为空");
		expect(() => normalizeGenerationPresetName("x".repeat(101))).toThrow("不能超过 100");
	});
});

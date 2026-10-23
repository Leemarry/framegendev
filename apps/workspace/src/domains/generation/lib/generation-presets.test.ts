import { beforeEach, describe, expect, it } from "vitest";
import {
	generationPresetRestoreFromPayload,
	normalizeGenerationPresetName,
	readLegacyGenerationPresets,
} from "./generation-presets";

beforeEach(() => window.localStorage.clear());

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

describe("legacy generation presets", () => {
	it("reads shared and per-category presets for the kind without duplicates", () => {
		const preset = {
			createdAt: "",
			id: "p1",
			name: "旧预设",
			params: { ratio: "1:1" },
			routeId: "r1",
		};
		window.localStorage.setItem(
			"mediago.generation-presets.v2",
			JSON.stringify({
				byCategory: { character: { image: [preset] } },
				shared: { image: [preset, { ...preset, id: "p2", name: "第二条" }] },
			}),
		);
		expect(readLegacyGenerationPresets("image").map((item) => item.id)).toEqual(["p1", "p2"]);
		expect(readLegacyGenerationPresets("video")).toEqual([]);
	});
	it("reads the first-generation localStorage keys and ignores corrupt data", () => {
		window.localStorage.setItem(
			"mediago.generation-presets.image",
			JSON.stringify([{ id: "old", name: "更早的预设", params: {}, routeId: "r2" }]),
		);
		expect(readLegacyGenerationPresets("image")[0]).toMatchObject({
			id: "old",
			name: "更早的预设",
		});
		window.localStorage.setItem("mediago.generation-presets.video", "{bad json");
		expect(readLegacyGenerationPresets("video")).toEqual([]);
	});
});

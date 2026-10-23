import { describe, expect, it, beforeEach } from "vitest";
import {
	deleteGenerationPreset,
	readGenerationPresets,
	saveGenerationPreset,
} from "./generation-presets";

beforeEach(() => window.localStorage.clear());

describe("generation presets", () => {
	it("saves, replaces same-name presets and deletes by id", () => {
		const first = saveGenerationPreset("image", "快速草图", "route-a", { ratio: "1:1" });
		expect(first).toHaveLength(1);
		expect(readGenerationPresets("image")[0]).toMatchObject({
			name: "快速草图",
			routeId: "route-a",
			params: { ratio: "1:1" },
		});
		const replaced = saveGenerationPreset("image", "快速草图", "route-b", { ratio: "16:9" });
		expect(replaced).toHaveLength(1);
		expect(replaced[0].routeId).toBe("route-b");
		const deleted = deleteGenerationPreset("image", replaced[0].id);
		expect(deleted).toHaveLength(0);
	});
	it("isolates presets by generation kind and ignores corrupt storage", () => {
		saveGenerationPreset("image", "图片预设", "route-a", {});
		expect(readGenerationPresets("video")).toHaveLength(0);
		window.localStorage.setItem("mediago.generation-presets.video", "{bad json");
		expect(readGenerationPresets("video")).toEqual([]);
	});
});

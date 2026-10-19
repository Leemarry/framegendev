import { describe, expect, it } from "vitest";
import {
	defaultImageToolSettings,
	imageToolPrompt,
	panoramaViews,
	readImageToolConfig,
} from "./workflow-image-tools";

describe("workflow image tools", () => {
	it("keeps the angle coordinate system and distinct panorama projections explicit", () => {
		const settings = { ...defaultImageToolSettings(), azimuth: 90, elevation: 0, distance: 5 };
		expect(imageToolPrompt("angle", settings)).toContain("位置(5.000,0.000,0.000)");
		expect(imageToolPrompt("angle", { ...settings, azimuth: -180 })).toContain("不让人物回头");
		expect(imageToolPrompt("panorama", settings)).toContain("2:1");
		expect(imageToolPrompt("panorama", { ...settings, panorama: "cylinder" })).toContain("4:1");
		expect(() => imageToolPrompt("lighting", { ...settings, elevation: NaN })).toThrow("参数无效");
	});
	it("samples sphere tiers and full cylinder turns without duplicate views", () => {
		const sphere = panoramaViews("sphere", 12, 350, 0);
		expect(new Set(sphere.map((p) => `${p.yaw},${p.pitch}`)).size).toBe(12);
		expect(sphere[1]).toEqual({ yaw: 80, pitch: 45 });
		expect(sphere[11]).toEqual({ yaw: 260, pitch: -45 });
		const cylinder = panoramaViews("cylinder", 12, -30, 80);
		expect(new Set(cylinder.map((p) => p.yaw)).size).toBe(12);
		expect(cylinder.every((p) => p.pitch === 0)).toBe(true);
		expect(panoramaViews("sphere", 1, -10, 90)).toEqual([{ yaw: 350, pitch: 85 }]);
	});
	it("rejects incomplete inpaint metadata", () => {
		expect(
			readImageToolConfig({
				mode: "inpaint",
				original: "/a",
				settings: defaultImageToolSettings(),
			}),
		).toBeUndefined();
	});
});

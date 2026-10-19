import { describe, expect, it } from "vitest";
import { processedAssetLabel } from "../components/canvas/WorkflowAVTools";

describe("processed media labels", () => {
	it("labels a keep-pitch speed result with two decimals like Toonflow", () => {
		expect(processedAssetLabel("speed", "旁白", 1.5, "audio")).toBe("旁白 · 1.50×");
		expect(processedAssetLabel("speed", "旁白", 0.1, "audio")).toBe("旁白 · 0.10×");
	});
	it("names each separated product after the stream it contains", () => {
		expect(processedAssetLabel("separate", "开场", 1, "audio")).toBe("开场 · 音轨");
		expect(processedAssetLabel("separate", "开场", 1, "video")).toBe("开场 · 静音视频");
		expect(processedAssetLabel("trim", "开场", 1, "video")).toBe("开场 · 截取片段");
		expect(processedAssetLabel("extractAudio", "开场", 1, "audio")).toBe("开场 · 音轨");
	});
});

import { describe, expect, it } from "vitest";
import { nextSegmentRange, processedAssetLabel } from "../components/canvas/WorkflowAVTools";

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
	it("names each trimmed segment by its own range so多段不会重名", () => {
		expect(processedAssetLabel("trim", "开场", 1, "video", { start: 0, end: 2.5 })).toBe(
			"开场 · 0.00–2.50 秒",
		);
		expect(processedAssetLabel("trim", "开场", 1, "video", { start: 12.345, end: 15 })).toBe(
			"开场 · 12.35–15.00 秒",
		);
		expect(
			new Set([
				processedAssetLabel("trim", "开场", 1, "video", { start: 0, end: 2.5 }),
				processedAssetLabel("trim", "开场", 1, "video", { start: 4, end: 6 }),
			]).size,
		).toBe(2);
	});
});

describe("nextSegmentRange", () => {
	it("第一段覆盖整片", () => {
		expect(nextSegmentRange([], 10)).toEqual({ start: 0, end: 10 });
	});

	it("新片段接在上一段后面，默认落到片尾", () => {
		expect(nextSegmentRange([{ start: 0, end: 3 }], 10)).toEqual({ start: 3.5, end: 10 });
	});

	it("按最靠后的片段接，不受中间顺序影响", () => {
		expect(
			nextSegmentRange(
				[
					{ start: 6, end: 8 },
					{ start: 0, end: 2 },
				],
				10,
			),
		).toEqual({ start: 8.5, end: 10 });
	});

	it("已经排到片尾时退到最后四分之一，用户再拖", () => {
		expect(nextSegmentRange([{ start: 0, end: 9.9 }], 10)).toEqual({ start: 7.5, end: 10 });
	});

	it("时长为 0 时给出空区间，调用方据此不放行", () => {
		expect(nextSegmentRange([], 0)).toEqual({ start: 0, end: 0 });
	});
});

import { describe, expect, it } from "vitest";

import { exportFrameCount, exportProgress, pickVideoMime, videoFileName } from "./video-export";

describe("编码串选择", () => {
	it("按优先级取第一个被支持的", () => {
		expect(pickVideoMime((mime) => mime === "video/mp4")).toBe("video/mp4");
		expect(pickVideoMime(() => true)).toBe("video/mp4;codecs=avc1.42E01E");
	});

	it("都不支持时返回 null，由调用方提示换浏览器", () => {
		expect(pickVideoMime(() => false)).toBeNull();
	});
});

describe("帧数与进度", () => {
	it("10 秒 30fps 是 300 帧", () => {
		expect(exportFrameCount(10)).toBe(300);
	});

	it("0 时长也至少 1 帧", () => {
		expect(exportFrameCount(0)).toBe(1);
	});

	it("进度到顶只给 99，收尾后才是 100", () => {
		expect(exportProgress(0, 10)).toBe(0);
		expect(exportProgress(5, 10)).toBe(49);
		expect(exportProgress(10, 10)).toBe(99);
	});

	it("时长非法时按 99 处理而不是除零", () => {
		expect(exportProgress(1, 0)).toBe(99);
		expect(Number.isFinite(exportProgress(1, 0))).toBe(true);
	});
});

describe("文件名", () => {
	it("默认用导演台，带名字用名字", () => {
		expect(videoFileName("")).toBe("导演台.mp4");
		expect(videoFileName("   ")).toBe("导演台.mp4");
		expect(videoFileName("片头")).toBe("片头.mp4");
	});
});

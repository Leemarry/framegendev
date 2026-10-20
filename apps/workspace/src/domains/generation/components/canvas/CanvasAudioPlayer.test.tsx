import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasAudioPlayer } from "./CanvasAudioPlayer";

/**
 * 波形峰值来自真实解码，jsdom 没有 `OfflineAudioContext`；这里只替换解码结果，
 * 组件其余逻辑（排版、裁切、状态文案）照真实路径执行。
 */
const decode = vi.hoisted(() => ({ peaks: [] as number[], failing: false }));

vi.mock("../../lib/workflow-audio-editing", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../lib/workflow-audio-editing")>()),
	decodeAudioPeaks: () =>
		decode.failing ? Promise.reject(new Error("无法解码")) : Promise.resolve(decode.peaks),
}));

afterEach(() => {
	decode.peaks = [];
	decode.failing = false;
	cleanup();
});

describe("canvas audio player", () => {
	it("照官方 audioPlayer.vue 画两层波形：底色一层、按播放进度裁切的已播放一层", async () => {
		// 220px 宽的节点用 64 根柱子，柱子落在 512 宽的 viewBox 里等分。
		decode.peaks = Array.from({ length: 64 }, (_, index) => (index % 2 ? 0.2 : 0.8));
		const { container } = render(<CanvasAudioPlayer src="blob:audio" />);
		await waitFor(() => expect(container.querySelectorAll("svg")).toHaveLength(2));
		const [rest, played] = [...container.querySelectorAll("svg")];
		expect(rest.getAttribute("viewBox")).toBe("0 0 512 100");
		expect(played.getAttribute("viewBox")).toBe("0 0 512 100");
		for (const layer of [rest, played]) expect(layer.querySelectorAll("rect")).toHaveLength(64);
		// 还没开始播放，已播放层整体裁掉。
		expect(played.style.clipPath).toBe("inset(0 100% 0 0)");
		// 柱子几何：步长 512 / 64 = 8、柱宽 4、首根居中于步长内（x = 2），高按 78 上限。
		const bar = rest.querySelector("rect")!;
		expect(Number(bar.getAttribute("x"))).toBe(2);
		expect(Number(bar.getAttribute("width"))).toBe(4);
		expect(Number(bar.getAttribute("height"))).toBeCloseTo(0.8 * 78);
	});

	it("解码失败时只提示波形不可用，播放与定位控件仍在", async () => {
		decode.failing = true;
		render(<CanvasAudioPlayer src="blob:broken" />);
		expect(await screen.findByText("当前音频无法显示波形")).toBeTruthy();
		expect(screen.getByLabelText("音频播放进度")).toBeTruthy();
		expect(screen.getByLabelText("静音音频")).toBeTruthy();
	});

	it("没有时长时播放键与进度条禁用，时间和音量照常显示", async () => {
		decode.peaks = [0.5];
		render(<CanvasAudioPlayer src="blob:audio" />);
		await waitFor(() => expect(screen.getByLabelText("播放音频")).toBeDisabled());
		expect(screen.getByLabelText("音频播放进度")).toBeDisabled();
		// 当前时间与总时长两个 0:00，说明时间读数按「当前 / 总长」两段排版。
		expect(screen.getAllByText("0:00")).toHaveLength(2);
		expect(screen.getByLabelText("音频音量")).toBeTruthy();
	});
});

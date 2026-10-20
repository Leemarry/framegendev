import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStableImageURL } from "./useStableImageURL";

/** 假的 Image：把加载中的实例攒起来，由用例决定什么时候「解码完成」。 */
class FakeImage {
	static loading: FakeImage[] = [];
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	src = "";
	constructor() {
		FakeImage.loading.push(this);
	}
	static finish() {
		const image = FakeImage.loading.at(-1);
		if (!image) throw new Error("没有正在加载的图片");
		image.onload?.();
	}
}

const latest = () => FakeImage.loading.at(-1);

beforeEach(() => {
	FakeImage.loading = [];
	vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

// 已解码地址是模块级缓存（等价于浏览器缓存），用例各用各的地址，互不干扰。
describe("useStableImageURL", () => {
	it("shows the first image right away, without waiting for a swap", () => {
		const { result } = renderHook(() => useStableImageURL("/first.png"));
		expect(result.current).toBe("/first.png");
		expect(FakeImage.loading).toHaveLength(0);
	});

	it("keeps the old image until the next one is decoded, so switching never blanks", () => {
		const { result, rerender } = renderHook(({ url }) => useStableImageURL(url), {
			initialProps: { url: "/keep-old-a.png" },
		});
		rerender({ url: "/keep-old-b.png" });
		// 新图还没解码完：画面仍然是上一张，不会出现空白帧。
		expect(result.current).toBe("/keep-old-a.png");
		expect(latest()?.src).toBe("/keep-old-b.png");
		act(() => FakeImage.finish());
		expect(result.current).toBe("/keep-old-b.png");
	});

	it("swaps instantly back to an image that is already decoded", () => {
		const { result, rerender } = renderHook(({ url }) => useStableImageURL(url), {
			initialProps: { url: "/instant-a.png" },
		});
		rerender({ url: "/instant-b.png" });
		act(() => FakeImage.finish());
		rerender({ url: "/instant-c.png" });
		act(() => FakeImage.finish());
		expect(result.current).toBe("/instant-c.png");
		const loads = FakeImage.loading.length;
		rerender({ url: "/instant-b.png" });
		// /instant-b.png 解码过：直接换过去，不再走一次加载。
		expect(result.current).toBe("/instant-b.png");
		expect(FakeImage.loading).toHaveLength(loads);
	});

	it("clears immediately when the node loses its output", () => {
		const { result, rerender } = renderHook(({ url }) => useStableImageURL(url), {
			initialProps: { url: "/clear-a.png" as string | undefined },
		});
		rerender({ url: undefined });
		expect(result.current).toBeUndefined();
	});
});

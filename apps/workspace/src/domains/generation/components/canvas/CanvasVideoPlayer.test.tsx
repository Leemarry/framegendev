import { StrictMode, createRef } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasVideoPlayer } from "./CanvasVideoPlayer";

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
	vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
		window.setTimeout(() => callback(0), 16),
	);
	vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
const videoAt = (container: HTMLElement, src: string) =>
	container.querySelector<HTMLVideoElement>(`video[src="${src}"]`)!;
function decode(element: HTMLVideoElement, width = 1280, height = 720) {
	Object.defineProperties(element, {
		readyState: { value: 2, configurable: true },
		videoWidth: { value: width },
		videoHeight: { value: height },
		duration: { value: 4 },
	});
	fireEvent.loadedData(element);
}
const paint = () => act(() => vi.advanceTimersByTime(16));

describe("CanvasVideoPlayer frame handoff", () => {
	it("keeps the original decoded element and time until the replacement is ready and faded in", () => {
		const videoRef = createRef<HTMLVideoElement>();
		const onMediaSize = vi.fn();
		const { container, rerender } = render(
			<StrictMode>
				<CanvasVideoPlayer src="/a.mp4" videoRef={videoRef} onMediaSize={onMediaSize} />
			</StrictMode>,
		);
		const first = videoAt(container, "/a.mp4");
		decode(first);
		paint();
		first.currentTime = 2.5;
		rerender(
			<StrictMode>
				<CanvasVideoPlayer src="/b.mp4" videoRef={videoRef} onMediaSize={onMediaSize} />
			</StrictMode>,
		);
		expect(videoAt(container, "/a.mp4")).toBe(first);
		expect(first.currentTime).toBe(2.5);
		expect(first.className).toContain("opacity-100");
		expect(videoRef.current).toBeNull();
		expect(onMediaSize).toHaveBeenCalledTimes(1);
		const second = videoAt(container, "/b.mp4");
		fireEvent.loadedMetadata(second);
		expect(second.className).toContain("opacity-0");
		decode(second, 720, 1280);
		paint();
		expect(videoRef.current).toBe(second);
		expect(first.isConnected).toBe(true);
		expect(onMediaSize).toHaveBeenLastCalledWith({ width: 720, height: 1280 });
		act(() => vi.advanceTimersByTime(240));
		expect(first.isConnected).toBe(false);
		expect(container.querySelectorAll("video")).toHaveLength(1);
	});

	it("ignores an obsolete decoded candidate when the user picks another before paint", () => {
		const videoRef = createRef<HTMLVideoElement>();
		const { container, rerender } = render(<CanvasVideoPlayer src="/a.mp4" videoRef={videoRef} />);
		const first = videoAt(container, "/a.mp4");
		decode(first);
		paint();
		rerender(<CanvasVideoPlayer src="/b.mp4" videoRef={videoRef} />);
		decode(videoAt(container, "/b.mp4"));
		rerender(<CanvasVideoPlayer src="/c.mp4" videoRef={videoRef} />);
		paint();
		expect(first.className).toContain("opacity-100");
		expect(videoRef.current).toBeNull();
		const last = videoAt(container, "/c.mp4");
		decode(last);
		paint();
		expect(videoRef.current).toBe(last);
		expect(videoAt(container, "/b.mp4")).toBeNull();
	});

	it("can return to the retained frame during a fade without waiting for another load event", () => {
		const videoRef = createRef<HTMLVideoElement>();
		const { container, rerender } = render(<CanvasVideoPlayer src="/a.mp4" videoRef={videoRef} />);
		const first = videoAt(container, "/a.mp4");
		decode(first);
		paint();
		rerender(<CanvasVideoPlayer src="/b.mp4" videoRef={videoRef} />);
		decode(videoAt(container, "/b.mp4"));
		paint();
		rerender(<CanvasVideoPlayer src="/a.mp4" videoRef={videoRef} />);
		paint();
		expect(videoRef.current).toBe(first);
		expect(screen.getByRole("button", { name: "播放视频" })).toBeEnabled();
	});

	it("retains the old frame on failure, disables playback and retries the requested source", () => {
		const videoRef = createRef<HTMLVideoElement>();
		const { container, rerender } = render(<CanvasVideoPlayer src="/a.mp4" videoRef={videoRef} />);
		const first = videoAt(container, "/a.mp4");
		decode(first);
		paint();
		rerender(<CanvasVideoPlayer src="/broken.mp4" videoRef={videoRef} />);
		const pending = videoAt(container, "/broken.mp4");
		fireEvent.error(pending);
		expect(screen.getByRole("alert").textContent).toContain("视频加载失败");
		expect(videoRef.current).toBeNull();
		expect(first.className).toContain("opacity-100");
		fireEvent.click(screen.getByRole("button", { name: "重新加载视频" }));
		expect(pending.load).toHaveBeenCalledOnce();
		decode(pending);
		paint();
		expect(videoRef.current).toBe(pending);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

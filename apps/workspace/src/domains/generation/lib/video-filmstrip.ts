/**
 * 从视频里按区间均匀抽帧，供时间轴和「每个片段行右侧的小胶片」共用。
 *
 * 之前这套逻辑焊在 `WorkflowVideoTrack` 里，只有一个使用方；现在每个片段行
 * 也要一条自己那一段的胶片，抽出来一份实现，避免复制第二份 seek 循环。
 */

/** 区间内均匀取样的时间点；区间非法或数量为 0 时返回空数组。 */
export function filmstripTimes(start: number, end: number, count: number): number[] {
	const from = Number.isFinite(start) ? Math.max(0, start) : 0;
	const to = Number.isFinite(end) ? Math.max(from, end) : from;
	const span = to - from;
	if (!(span > 0) || count <= 0) return [];
	const step = span / count;
	return Array.from({ length: count }, (_, index) =>
		Math.min(from + step * (index + 0.5), Math.max(from, to - 0.001)),
	);
}

export interface FilmstripOptions {
	/** 抽多少帧，默认 10。 */
	count?: number;
	/** 区间起点（秒）。 */
	start?: number;
	/** 区间终点（秒）；不传就退化为从 start 起的整段。 */
	end?: number;
	width?: number;
	height?: number;
	quality?: number;
	timeoutMs?: number;
}

/**
 * 开始抽帧，返回取消函数。每抽到一帧回调一次，便于边抽边显示。
 *
 * 用独立的离屏 `<video>` 解码，不碰可见的预览播放器（否则会打断用户播放）。
 */
export function captureFilmstrip(
	src: string,
	{
		count = 10,
		start = 0,
		end = 0,
		width = 160,
		height = 90,
		quality = 0.65,
		timeoutMs = 20_000,
	}: FilmstripOptions,
	onFrame: (dataUrl: string, index: number) => void,
	onError?: () => void,
): () => void {
	const times = filmstripTimes(start, end, count);
	if (!times.length) return () => undefined;
	const video = document.createElement("video");
	video.crossOrigin = "anonymous";
	video.muted = true;
	video.preload = "auto";
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	let disposed = false;
	let index = 0;
	const fail = () => {
		if (!disposed) onError?.();
		window.clearTimeout(timer);
	};
	const timer = window.setTimeout(fail, timeoutMs);
	const seekTo = (position: number) => {
		video.currentTime = Math.min(position, Math.max(0, times[times.length - 1]));
	};
	video.onerror = fail;
	video.onloadeddata = () => seekTo(times[0]);
	video.onseeked = () => {
		if (disposed) return;
		try {
			canvas.getContext("2d")!.drawImage(video, 0, 0, width, height);
			onFrame(canvas.toDataURL("image/jpeg", quality), index);
			index += 1;
			if (index < times.length) seekTo(times[index]);
			else window.clearTimeout(timer);
		} catch {
			fail();
		}
	};
	video.src = src;
	return () => {
		disposed = true;
		window.clearTimeout(timer);
		video.onloadeddata = video.onseeked = video.onerror = null;
		video.pause();
		video.removeAttribute("src");
		video.load();
	};
}

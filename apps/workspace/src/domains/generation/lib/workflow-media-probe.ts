/**
 * 读一段媒体文件的时长（秒）。
 *
 * 只用 `<video>` 的元数据，不下载全片也不解码；拿不到就返回 0，调用方据此跳过预估。
 */
export function probeMediaDuration(src: string, timeoutMs = 4000): Promise<number> {
	return new Promise((resolve) => {
		if (!src) {
			resolve(0);
			return;
		}
		const video = document.createElement("video");
		video.preload = "metadata";
		video.muted = true;
		let settled = false;
		const finish = (seconds: number) => {
			if (settled) return;
			settled = true;
			video.removeAttribute("src");
			video.load();
			resolve(seconds);
		};
		const timer = window.setTimeout(() => finish(0), timeoutMs);
		video.addEventListener("loadedmetadata", () => {
			window.clearTimeout(timer);
			finish(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);
		});
		video.addEventListener("error", () => {
			window.clearTimeout(timer);
			finish(0);
		});
		video.src = src;
	});
}

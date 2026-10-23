/** 把视频 seek 到指定秒数；尾帧停在 duration 前 1ms，避免落到空帧。 */
async function seekVideo(video: HTMLVideoElement, src: string, seconds: number) {
	video.muted = true;
	video.preload = "auto";
	video.crossOrigin = "anonymous";
	video.src = src;
	await new Promise<void>((resolve, reject) => {
		const cleanup = () => {
			video.removeEventListener("loadedmetadata", onMetadata);
			video.removeEventListener("error", onError);
		};
		const onError = () => {
			cleanup();
			reject(new Error("视频加载失败"));
		};
		const onMetadata = () => {
			cleanup();
			const duration = Number.isFinite(video.duration) ? video.duration : 0;
			const target = Math.min(Math.max(0, seconds), Math.max(0, duration - 0.001));
			if (Math.abs(video.currentTime - target) < 0.001) {
				resolve();
				return;
			}
			video.addEventListener("seeked", () => resolve(), { once: true });
			video.currentTime = target;
		};
		video.addEventListener("loadedmetadata", onMetadata, { once: true });
		video.addEventListener("error", onError, { once: true });
		video.load();
	});
}

function canvasToBlob(video: HTMLVideoElement) {
	if (!video.videoWidth || !video.videoHeight) throw new Error("视频帧尚未就绪");
	const canvas = document.createElement("canvas");
	canvas.width = video.videoWidth;
	canvas.height = video.videoHeight;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("无法创建画布");
	context.drawImage(video, 0, 0);
	return new Promise<Blob>((resolve, reject) =>
		canvas.toBlob(
			(result) => (result ? resolve(result) : reject(new Error("截帧失败"))),
			"image/png",
		),
	);
}

/** 从指定视频 URL 的指定秒数截取一张 PNG。 */
export async function captureVideoFrame(src: string, seconds: number) {
	const video = document.createElement("video");
	try {
		await seekVideo(video, src, seconds);
		return await canvasToBlob(video);
	} finally {
		video.removeAttribute("src");
		video.load();
	}
}

/** 从已经在播放/暂停的视频元素截取当前帧。 */
export function captureFrameFromVideo(video: HTMLVideoElement) {
	return canvasToBlob(video);
}

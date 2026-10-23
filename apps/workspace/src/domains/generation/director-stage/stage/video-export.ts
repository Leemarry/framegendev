/**
 * 视频导出 —— 把时间轴上的一段动画录成 MP4。
 *
 * 走的是画布侧既有的 MediaRecorder 链路（见 `lib/workflow-director-render.ts`）：
 * 浏览器原生 H.264 编码 + 6 Mbps 码率，1280×720@30。
 * 自己拼 MP4 封装需要额外依赖，本仓当前装不了新包，且原生链路已被画布侧验证过。
 *
 * 纯逻辑（码率/帧数/进度/文件名）单独抽出来，便于在没有 MediaRecorder 的环境里测。
 */

import { directorVideoExport } from "../spec/scene";

/** 挑一个当前浏览器支持的 MP4 编码串；都不支持返回 `null`。 */
export const pickVideoMime = (isSupported: (mime: string) => boolean): string | null =>
	directorVideoExport.mimeTypes.find((mime) => isSupported(mime)) ?? null;

/** 时长对应的总帧数（至少 1 帧，避免 0 时长导出空文件）。 */
export const exportFrameCount = (durationSeconds: number): number =>
	Math.max(1, Math.round(durationSeconds * directorVideoExport.fps));

/** 进度百分比：留 1% 给收尾封装，到 100 会让用户以为已经能下载了。 */
export const exportProgress = (elapsedSeconds: number, durationSeconds: number): number => {
	if (durationSeconds <= 0) return 99;
	const ratio = elapsedSeconds / durationSeconds;
	return Math.min(99, Math.max(0, Math.floor(ratio * 99)));
};

/** 导出文件名。 */
export const videoFileName = (baseName: string): string =>
	`${baseName.trim() === "" ? "导演台" : baseName.trim()}.mp4`;

/** 录制上限：超过就停，避免把浏览器内存吃穿。 */
export const maxVideoBytes = 100 * 1024 * 1024;

export interface RecordStageVideoOptions {
	/** 被录制的画布（必须是导演台渲染器的画布）。 */
	canvas: HTMLCanvasElement;
	/** 采样到某一时刻并渲染一帧 —— 由视口实现，包含同步与动画覆盖。 */
	sample: (timeSeconds: number) => void;
	durationSeconds: number;
	signal: AbortSignal;
	onProgress?: (percent: number) => void;
}

/**
 * 录制视频。
 *
 * MediaRecorder 走的是真实时间：录多久就得等多久，不能快进。
 * 因此不加倍速、不做离屏加速，只保证每帧都 `requestFrame` 一次，产出与预览一致。
 */
export const recordStageVideo = async (options: RecordStageVideoOptions): Promise<Blob> => {
	const { canvas, sample, durationSeconds, signal, onProgress } = options;
	if (typeof MediaRecorder === "undefined") {
		throw new Error("当前浏览器不支持视频录制，请使用新版 Chrome 或 Edge");
	}
	const mime = pickVideoMime((candidate) => MediaRecorder.isTypeSupported(candidate));
	if (!mime) throw new Error("当前浏览器不支持 MP4 录制，请使用新版 Chrome 或 Edge");
	if (globalThis.document.hidden) throw new Error("请保持导演台窗口可见再导出");

	const stream = canvas.captureStream(0);
	const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
	if (!track) throw new Error("无法从画布取流，导出失败");

	const recorder = new MediaRecorder(stream, {
		mimeType: mime,
		videoBitsPerSecond: directorVideoExport.videoBitsPerSecond,
	});
	const chunks: Blob[] = [];
	let timer = 0;
	const detach = () => {
		window.clearTimeout(timer);
		signal.removeEventListener("abort", abort);
		globalThis.document.removeEventListener("visibilitychange", onHidden);
		stream.getTracks().forEach((item) => item.stop());
	};
	const abort = () => {
		detach();
		if (recorder.state !== "inactive") recorder.stop();
	};
	const onHidden = () => {
		if (globalThis.document.hidden) abort();
	};

	try {
		await new Promise<void>((resolve, reject) => {
			let failure: unknown;
			let bytes = 0;
			const stop = (error?: unknown) => {
				failure ??= error;
				window.clearTimeout(timer);
				if (recorder.state !== "inactive") recorder.stop();
				else if (error) reject(error);
			};
			signal.addEventListener("abort", () => stop(signal.reason ?? new Error("已取消导出")), {
				once: true,
			});
			globalThis.document.addEventListener("visibilitychange", onHidden);
			recorder.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
				bytes += event.data.size;
				if (bytes > maxVideoBytes) stop(new Error("视频超过 100 MB，请缩短时长"));
			};
			recorder.onerror = () => stop(new Error("视频编码失败"));
			recorder.onstop = () => {
				if (failure) reject(failure instanceof Error ? failure : new Error("导出失败"));
				else resolve();
			};
			recorder.start(250);
			const startedAt = performance.now();
			const tick = () => {
				try {
					signal.throwIfAborted();
					const time = Math.min(durationSeconds, (performance.now() - startedAt) / 1000);
					sample(time);
					track.requestFrame();
					onProgress?.(exportProgress(time, durationSeconds));
					if (time >= durationSeconds)
						timer = window.setTimeout(() => stop(), 1000 / directorVideoExport.fps);
					else timer = window.setTimeout(tick, 1000 / directorVideoExport.fps);
				} catch (error) {
					stop(error);
				}
			};
			tick();
		});
	} finally {
		detach();
	}

	onProgress?.(100);
	return new Blob(chunks, { type: mime });
};

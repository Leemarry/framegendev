import {
	cancelUpscale,
	getUpscaleJob,
	startUpscale,
	type StartUpscaleRequest,
	type UpscaleJob,
	type UpscaleVideoMode,
} from "@/domains/generation/api/upscale";

/** 轮询间隔；超分是分钟级任务，2 秒足够细且不会把服务打满。 */
export const upscalePollInterval = 2000;

export interface RunUpscaleOptions {
	/** 每次拿到新状态都回调一次，供调用方更新节点进度。 */
	onProgress?: (job: UpscaleJob) => void;
	/** 轮询间隔，单测里调小。 */
	intervalMs?: number;
	/** 取消信号：外部置为 true 时停止轮询并取消服务端任务。 */
	shouldCancel?: () => boolean;
}

/**
 * 提交一次超分并等它结束。
 *
 * 画布派生节点重跑、素材节点工具栏都走这一份：提交、轮询、取消三条路径只写一次，
 * 否则失败/取消的处理迟早会在两个调用点走岔。
 *
 * 不抛异常：失败、取消、请求出错都以 `UpscaleJob` 返回，调用方只看 `status`。
 */
export async function runUpscaleJob(
	projectId: string,
	assetId: string,
	params: StartUpscaleRequest,
	options: RunUpscaleOptions = {},
): Promise<UpscaleJob> {
	let created: UpscaleJob;
	try {
		created = await startUpscale(projectId, assetId, params);
	} catch (cause) {
		return failedJob(cause);
	}
	onProgressOf(options, created);
	if (isSettled(created)) return created;
	return pollUpscaleJob(projectId, created.id, options);
}

/**
 * 只轮询一个已知任务。
 *
 * 页面刷新后画布上仍挂着「生成中」的节点靠它接着等——任务本来还在服务端跑，
 * 不该因为刷新就变成永远转圈，也不该伪造一个结果。
 */
export async function pollUpscaleJob(
	projectId: string,
	jobId: string,
	options: RunUpscaleOptions = {},
): Promise<UpscaleJob> {
	const { intervalMs = upscalePollInterval, shouldCancel } = options;
	for (;;) {
		await delay(intervalMs);
		if (shouldCancel?.()) {
			try {
				await cancelUpscale(projectId, jobId);
			} catch {
				// 取消失败不影响结果：服务端任务最多自己跑完，节点已经不在等它。
			}
			return { id: jobId, status: "canceled", progress: 0 };
		}
		let current: UpscaleJob;
		try {
			current = await getUpscaleJob(projectId, jobId);
		} catch (cause) {
			return failedJob(cause, jobId);
		}
		onProgressOf(options, current);
		if (isSettled(current)) return current;
	}
}

const onProgressOf = (options: RunUpscaleOptions, job: UpscaleJob) => options.onProgress?.(job);

/** 任务是否已经有终态；调用方据此决定要不要继续等。 */
export function isSettled(job: UpscaleJob): boolean {
	return job.status === "succeeded" || job.status === "failed" || job.status === "canceled";
}

/**
 * 8G 显卡上的实测单帧成本（秒），按档位分开。
 *
 * quality（FlashVSR）：真实 720P 素材 97 帧 3377 秒 ≈ 34.8 秒/帧（§11.1）；
 *   2026-10-26 复测 8 帧 720P→1440P 单块不搬权重 44.7 秒/帧，取后者更保守。
 * fast（逐帧 Real-ESRGAN）：端到端实测 2× 1.8 秒/帧（原生 2× 权重）、4× 8.7 秒/帧。
 *   「2× 和 4× 一样贵」的旧结论只成立于「4× 出图再缩小」那条路，换原生权重后不再成立。
 */
const secondsPerFrame: Record<UpscaleVideoMode, { 2: number; 4: number }> = {
	fast: { 2: 1.8, 4: 8.7 },
	quality: { 2: 44.7, 4: 107 },
};

/** 项目里的分镜基本都是 24fps；拿不到真实帧率时用它换算，并在文案里标「约」。 */
const assumedFps = 24;

export interface UpscaleEstimate {
	/** 估算帧数。 */
	frames: number;
	/** 估算耗时（分钟）。 */
	minutes: number;
}

/** 按时长估一次超分的规模；拿不到时长返回 undefined，调用方就不要弹预估。 */
export function estimateUpscale(
	durationSeconds: number,
	scale: 2 | 4,
	mode: UpscaleVideoMode = "quality",
): UpscaleEstimate | undefined {
	if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return undefined;
	const frames = Math.max(1, Math.round(durationSeconds * assumedFps));
	const perFrame = secondsPerFrame[mode]?.[scale] ?? secondsPerFrame.quality[scale];
	return { frames, minutes: Math.round((frames * perFrame) / 60) };
}

/** 把预估说成人话；超过一小时给小时数，避免「112 分钟」这种不好读的数字。 */
export function formatUpscaleEstimate(estimate: UpscaleEstimate): string {
	if (estimate.minutes < 60) return `约 ${estimate.minutes} 分钟`;
	const hours = Math.round((estimate.minutes / 60) * 10) / 10;
	return `约 ${hours} 小时`;
}

/**
 * 已经跑了多久。
 *
 * 微服务的进度在等 ComfyUI 时封顶 85%，长视频会一直停在同一个百分比；
 * 到顶之后改报时长，用户才知道它确实在动。
 */
export function elapsedLabel(startedAt: number, now = Date.now()): string {
	const seconds = Math.max(0, Math.round((now - startedAt) / 1000));
	if (seconds < 60) return `${seconds} 秒`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes} 分钟`;
	const hours = Math.round((minutes / 60) * 10) / 10;
	return `${hours} 小时`;
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function failedJob(cause: unknown, id = ""): UpscaleJob {
	return {
		id,
		status: "failed",
		progress: 0,
		error: cause instanceof Error ? cause.message : String(cause),
	};
}

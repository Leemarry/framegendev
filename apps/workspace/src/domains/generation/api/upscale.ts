import http from "@/shared/lib/http";
import type { MediaAsset } from "@/domains/workspace/api/media";

/**
 * 超分微服务的可用性快照。
 *
 * `enabled` 来自服务端配置，`reachable` 才是这次探测的真实结果；两者分开，
 * 画布才能区分「没配」和「配了但没启动」。
 */
export interface UpscaleHealth {
	enabled: boolean;
	reachable: boolean;
	provider: string;
	model: string;
	dtype: string;
	device?: string;
	vramTotalMb?: number;
	queueDepth?: number;
	version?: string;
	message?: string;
}

/** 超分任务状态，与后端 domain.UpscaleJobStatus 对齐。 */
export type UpscaleJobStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";

/** 一次超分任务的前端视图；成功时带上已入库的结果素材。 */
export interface UpscaleJob {
	id: string;
	status: UpscaleJobStatus;
	progress: number;
	assetId?: string;
	asset?: MediaAsset;
	error?: string;
}

/** 视频超分档位：fast 逐帧放大（快一个数量级），quality 走 FlashVSR 时序模型。 */
export type UpscaleVideoMode = "fast" | "quality";

/** 发起超分时可调的参数；地址与模型由服务端配置决定。 */
export interface StartUpscaleRequest {
	scale: 2 | 4;
	dtype?: "fp8" | "bf16";
	/** 只有视频用得上：不给就按服务端默认（快速）。 */
	mode?: UpscaleVideoMode;
}

const projectPath = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

/** 探测超分服务；不阻塞界面，失败时由弹窗展示具体原因。 */
export async function getUpscaleHealth(signal?: AbortSignal): Promise<UpscaleHealth> {
	const response = await http.get<UpscaleHealth>("/upscale/health", { signal });
	return response.data;
}

/** 提交一次超分任务。 */
export async function startUpscale(
	projectId: string,
	assetId: string,
	request: StartUpscaleRequest,
): Promise<UpscaleJob> {
	const response = await http.post<UpscaleJob>(
		`${projectPath(projectId)}/media-assets/${encodeURIComponent(assetId)}/upscale`,
		request,
	);
	return response.data;
}

/** 轮询任务；成功时后端已经完成结果入库。 */
export async function getUpscaleJob(
	projectId: string,
	jobId: string,
	signal?: AbortSignal,
): Promise<UpscaleJob> {
	const response = await http.get<UpscaleJob>(
		`${projectPath(projectId)}/upscale-jobs/${encodeURIComponent(jobId)}`,
		{ signal },
	);
	return response.data;
}

/** 取消任务；已结束的任务会原样返回。 */
export async function cancelUpscale(projectId: string, jobId: string): Promise<UpscaleJob> {
	const response = await http.delete<UpscaleJob>(
		`${projectPath(projectId)}/upscale-jobs/${encodeURIComponent(jobId)}`,
	);
	return response.data;
}

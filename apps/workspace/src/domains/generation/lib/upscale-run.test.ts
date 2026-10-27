import { afterEach, describe, expect, it, vi } from "vitest";
import {
	elapsedLabel,
	estimateUpscale,
	formatUpscaleEstimate,
	isSettled,
	runUpscaleJob,
} from "./upscale-run";

vi.mock("@/domains/generation/api/upscale", () => ({
	startUpscale: vi.fn(),
	getUpscaleJob: vi.fn(),
	cancelUpscale: vi.fn(),
}));

const api = await import("@/domains/generation/api/upscale");

const job = (overrides: Partial<Awaited<ReturnType<typeof api.getUpscaleJob>>> = {}) => ({
	id: "job-1",
	status: "running" as const,
	progress: 10,
	...overrides,
});

afterEach(() => {
	vi.mocked(api.startUpscale).mockReset();
	vi.mocked(api.getUpscaleJob).mockReset();
	vi.mocked(api.cancelUpscale).mockReset();
});

describe("runUpscaleJob", () => {
	it("提交后轮询到终态并返回成功结果", async () => {
		vi.mocked(api.startUpscale).mockResolvedValue(job());
		vi.mocked(api.getUpscaleJob)
			.mockResolvedValueOnce(job({ progress: 60 }))
			.mockResolvedValueOnce(
				job({
					status: "succeeded",
					progress: 100,
					asset: { id: "asset-1", url: "/a.png", filename: "a.png" } as never,
				}),
			);

		const progress: number[] = [];
		const result = await runUpscaleJob(
			"p1",
			"asset-0",
			{ scale: 2 },
			{
				intervalMs: 1,
				onProgress: (current) => progress.push(current.progress ?? 0),
			},
		);

		expect(result.status).toBe("succeeded");
		// 首次提交、两次轮询各回调一次：节点进度条靠它推进。
		expect(progress).toEqual([10, 60, 100]);
		expect(api.startUpscale).toHaveBeenCalledWith("p1", "asset-0", { scale: 2 });
	});

	it("提交失败以 failed 结果返回，不抛异常", async () => {
		vi.mocked(api.startUpscale).mockRejectedValue(new Error("超分服务未启动"));

		const result = await runUpscaleJob("p1", "asset-0", { scale: 2 }, { intervalMs: 1 });

		expect(result.status).toBe("failed");
		expect(result.error).toBe("超分服务未启动");
	});

	it("轮询出错也返回 failed，并带上任务 id 便于排查", async () => {
		vi.mocked(api.startUpscale).mockResolvedValue(job());
		vi.mocked(api.getUpscaleJob).mockRejectedValue(new Error("任务不存在"));

		const result = await runUpscaleJob("p1", "asset-0", { scale: 2 }, { intervalMs: 1 });

		expect(result).toEqual({ id: "job-1", status: "failed", progress: 0, error: "任务不存在" });
	});

	it("外部要求取消时取消服务端任务并返回 canceled", async () => {
		vi.mocked(api.startUpscale).mockResolvedValue(job());
		vi.mocked(api.cancelUpscale).mockResolvedValue(undefined as never);

		const result = await runUpscaleJob(
			"p1",
			"asset-0",
			{ scale: 2 },
			{
				intervalMs: 1,
				shouldCancel: () => true,
			},
		);

		expect(result.status).toBe("canceled");
		expect(api.cancelUpscale).toHaveBeenCalledWith("p1", "job-1");
	});

	it("提交即成功时不再轮询", async () => {
		vi.mocked(api.startUpscale).mockResolvedValue(job({ status: "succeeded", progress: 100 }));

		const result = await runUpscaleJob("p1", "asset-0", { scale: 4 }, { intervalMs: 1 });

		expect(result.status).toBe("succeeded");
		expect(api.getUpscaleJob).not.toHaveBeenCalled();
	});
});

describe("isSettled", () => {
	it("只有三种终态算结束", () => {
		expect(isSettled(job({ status: "queued" }))).toBe(false);
		expect(isSettled(job({ status: "running" }))).toBe(false);
		expect(isSettled(job({ status: "succeeded" }))).toBe(true);
		expect(isSettled(job({ status: "failed" }))).toBe(true);
		expect(isSettled(job({ status: "canceled" }))).toBe(true);
	});
});

describe("estimateUpscale", () => {
	it("按 24fps 与实测单帧成本估算", () => {
		// 4.05 秒 × 24 ≈ 97 帧，正是我们实测过的那条片段。
		// 默认档按高质量（FlashVSR 44.7 秒/帧）算：97 × 44.7 / 60 ≈ 72 分钟。
		expect(estimateUpscale(4.05, 2)).toEqual({ frames: 97, minutes: 72 });
		// 快速档换成原生 2× 权重后 1.8 秒/帧：97 × 1.8 / 60 ≈ 3 分钟，差 24 倍。
		expect(estimateUpscale(4.05, 2, "fast")).toEqual({ frames: 97, minutes: 3 });
	});

	it("4× 比 2× 更贵，不会给出乐观估计", () => {
		const twice = estimateUpscale(4.05, 2)!;
		const fourTimes = estimateUpscale(4.05, 4)!;
		expect(fourTimes.minutes).toBeGreaterThan(twice.minutes * 2);
	});

	it("拿不到时长时不给预估", () => {
		expect(estimateUpscale(0, 2)).toBeUndefined();
		expect(estimateUpscale(Number.NaN, 2)).toBeUndefined();
	});

	// 实测 720P→1440P：逐帧 1.8 秒/帧，FlashVSR 44.7 秒/帧，差约 25 倍。
	it("快速档的预估必须显著低于高质量档", () => {
		const fast = estimateUpscale(4, 2, "fast")!;
		const quality = estimateUpscale(4, 2, "quality")!;
		expect(fast.frames).toBe(quality.frames);
		expect(fast.minutes * 4).toBeLessThan(quality.minutes);
	});

	it("超过一小时按小时表达", () => {
		expect(formatUpscaleEstimate({ frames: 97, minutes: 57 })).toBe("约 57 分钟");
		expect(formatUpscaleEstimate({ frames: 600, minutes: 120 })).toBe("约 2 小时");
	});
});

describe("elapsedLabel", () => {
	// 微服务的进度在等 ComfyUI 时封顶 85%，长视频只报百分比会显得卡死，
	// 到顶后改报已用时长；这里固定做时间，避免用例随运行时长漂移。
	it("按秒、分、小时三档表达已用时长", () => {
		const start = 1_000_000;
		expect(elapsedLabel(start, start + 12_000)).toBe("12 秒");
		expect(elapsedLabel(start, start + 11 * 60_000)).toBe("11 分钟");
		expect(elapsedLabel(start, start + 150 * 60_000)).toBe("2.5 小时");
	});

	it("开始时间在未来也不显示负数", () => {
		const start = 1_000_000;
		expect(elapsedLabel(start, start - 5_000)).toBe("0 秒");
	});
});

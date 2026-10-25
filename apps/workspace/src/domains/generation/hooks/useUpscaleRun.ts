import { useCallback, useEffect, useRef, useState } from "react";
import {
	cancelUpscale,
	getUpscaleJob,
	startUpscale,
	type UpscaleJob,
} from "@/domains/generation/api/upscale";
import { errorMessage } from "@/shared/lib/error-message";

/** 轮询间隔；超分是分钟级任务，2 秒足够细且不会把服务打满。 */
const pollInterval = 2000;

/**
 * 一次超分任务的提交 + 轮询 + 取消。
 *
 * 弹窗手动触发和「生成后自动超分」共用这一份逻辑，避免两处各写一遍轮询，
 * 否则取消、失败、成功三条路径迟早会走岔。
 */
export function useUpscaleRun(projectId: string) {
	const [job, setJob] = useState<UpscaleJob | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const timer = useRef<number | null>(null);
	const jobId = useRef<string | null>(null);
	const settled = useRef<((result: UpscaleJob) => void) | null>(null);

	const clearTimer = () => {
		if (timer.current !== null) {
			window.clearTimeout(timer.current);
			timer.current = null;
		}
	};

	useEffect(() => clearTimer, []);

	const poll = useCallback(
		(id: string) => {
			getUpscaleJob(projectId, id)
				.then((result) => {
					const done =
						result.status === "succeeded" ||
						result.status === "failed" ||
						result.status === "canceled";
					setJob(result);
					if (!done) {
						timer.current = window.setTimeout(() => poll(id), pollInterval);
						return;
					}
					setBusy(false);
					if (result.status !== "succeeded") {
						setError(result.error || statusText(result.status));
					}
					settled.current?.(result);
				})
				.catch((cause) => {
					setBusy(false);
					setError(errorMessage(cause));
				});
		},
		[projectId],
	);

	const start = useCallback(
		async (
			assetId: string,
			params: { scale: 2 | 4; dtype?: "fp8" | "bf16" },
			onSettled?: (result: UpscaleJob) => void,
		) => {
			setBusy(true);
			setError("");
			settled.current = onSettled ?? null;
			try {
				const created = await startUpscale(projectId, assetId, params);
				jobId.current = created.id;
				setJob(created);
				timer.current = window.setTimeout(() => poll(created.id), pollInterval);
				return created;
			} catch (cause) {
				setBusy(false);
				setError(errorMessage(cause));
				return null;
			}
		},
		[projectId, poll],
	);

	const cancel = useCallback(() => {
		clearTimer();
		if (jobId.current) {
			void cancelUpscale(projectId, jobId.current).catch(() => undefined);
		}
		setBusy(false);
	}, [projectId]);

	return { job, busy, error, setError, start, cancel };
}

function statusText(status: UpscaleJob["status"]) {
	switch (status) {
		case "failed":
			return "超分失败";
		case "canceled":
			return "已取消";
		default:
			return "";
	}
}

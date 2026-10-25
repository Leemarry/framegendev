import * as Dialog from "@radix-ui/react-dialog";
import { LoaderCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import {
	getUpscaleHealth,
	type UpscaleHealth,
	type UpscaleJob,
} from "@/domains/generation/api/upscale";
import type { WorkflowUpscaleConfig } from "@/domains/generation/lib/workflow-schema-v4";
import { useUpscaleRun } from "@/domains/generation/hooks/useUpscaleRun";
import { Button } from "@/shared/components/ui/button";
import { DialogClose } from "@/shared/components/ui/dialog-dismiss";
import { dialogOverlayMotion } from "@/shared/components/ui/dialog-motion";
import { errorMessage } from "@/shared/lib/error-message";
import { cn } from "@/shared/lib/utils";

const statusLabels: Record<UpscaleJob["status"], string> = {
	queued: "排队中",
	running: "超分中",
	succeeded: "已完成",
	failed: "失败",
	canceled: "已取消",
};

/**
 * 超分弹窗：参数只影响这一次请求，勾了「记住」才写回节点。
 *
 * 结果由父组件按普通素材节点插入画布，源节点与候选保持不动——
 * 超分是后置增强，不是替换。
 */
export function WorkflowUpscaleDialog({
	projectId,
	assetId,
	src,
	label,
	kind,
	defaults,
	onAssets,
	onRemember,
	onAutoChange,
	onClose,
}: {
	projectId: string;
	/** 已有素材直接超分；只有 URL 的新结果先入库再提交。 */
	assetId?: string;
	src: string;
	label: string;
	kind: "image" | "video";
	/** 节点里记住的默认参数；没有就用 2× / FP8。 */
	defaults?: WorkflowUpscaleConfig;
	onAssets: (assets: MediaAsset[]) => void;
	/** 勾了「记住」时把本次参数写回节点；不勾不写。 */
	onRemember?: (config: WorkflowUpscaleConfig) => void;
	/** 切换该节点「生成后自动超分」。 */
	onAutoChange?: (auto: boolean) => void;
	onClose: () => void;
}) {
	const [scale, setScale] = useState<2 | 4>(defaults?.scale === 4 ? 4 : 2);
	const [dtype, setDtype] = useState<"fp8" | "bf16">(defaults?.dtype === "bf16" ? "bf16" : "fp8");
	const [remember, setRemember] = useState(false);
	const [health, setHealth] = useState<UpscaleHealth | null>(null);
	const [status, setStatus] = useState("");
	const { job, busy, error, setError, start: runUpscale, cancel } = useUpscaleRun(projectId);

	useEffect(() => {
		const controller = new AbortController();
		getUpscaleHealth(controller.signal)
			.then(setHealth)
			.catch((cause) => setError(errorMessage(cause)));
		return () => controller.abort();
	}, [setError]);

	const start = async () => {
		setStatus("");
		setError("");
		try {
			let id = assetId;
			if (!id) {
				setStatus("正在把源素材加入项目素材库…");
				const response = await fetch(src);
				if (!response.ok) throw new Error("源素材无法读取");
				const blob = await response.blob();
				const extension = kind === "video" ? "mp4" : "png";
				const type = blob.type || (kind === "video" ? "video/mp4" : "image/png");
				const source = await uploadMediaAsset(
					new File([blob], `${label}.${extension}`, { type }),
					projectId,
				);
				id = source.id;
			}
			setStatus("正在提交超分任务…");
			if (remember) {
				onRemember?.(kind === "video" ? { scale, dtype } : { scale });
			}
			await runUpscale(id, { scale, dtype: kind === "video" ? dtype : undefined }, (result) => {
				if (result.status === "succeeded" && result.asset) {
					onAssets([result.asset]);
					onClose();
				}
			});
			setStatus("");
		} catch (cause) {
			setStatus("");
			setError(errorMessage(cause));
		}
	};

	const stop = () => {
		cancel();
		onClose();
	};

	const unavailable = health ? !health.enabled || !health.reachable : false;

	return (
		<Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
			<Dialog.Portal>
				<Dialog.Overlay
					className={cn("fixed inset-0 z-40 bg-foreground/30", dialogOverlayMotion)}
				/>
				<Dialog.Content
					aria-describedby="workflow-upscale-hint"
					className="nodrag nopan nowheel fixed left-1/2 top-[15vh] z-50 flex w-[calc(100vw-24px)] max-w-[520px] -translate-x-1/2 flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-xl outline-none"
					onPointerDown={(event) => event.stopPropagation()}
					onMouseDown={(event) => event.stopPropagation()}
					onDoubleClick={(event) => event.stopPropagation()}
					onKeyDown={(event) => event.stopPropagation()}
				>
					<div className="flex items-start justify-between gap-2">
						<div>
							<Dialog.Title className="text-sm font-semibold">超分</Dialog.Title>
							<Dialog.Description
								id="workflow-upscale-hint"
								className="mt-1 text-xs text-muted-foreground"
							>
								{kind === "video"
									? "时序模型逐帧对齐放大，避免五官漂移和闪烁；原视频保留。"
									: "单帧模型放大立绘与分镜，原图保留。"}
							</Dialog.Description>
						</div>
						<DialogClose asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								disabled={busy}
								aria-label="关闭超分"
							>
								<X className="size-4" />
							</Button>
						</DialogClose>
					</div>

					<div className="grid grid-cols-2 gap-3 text-xs">
						<label className="flex flex-col gap-1">
							<span className="text-muted-foreground">放大倍数</span>
							<select
								className="h-8 rounded-md border border-input bg-background px-2"
								value={scale}
								disabled={busy}
								onChange={(event) => setScale(Number(event.target.value) === 4 ? 4 : 2)}
							>
								<option value={2}>2×（720P → 1080P）</option>
								<option value={4}>4×（精品，耗时更长）</option>
							</select>
						</label>
						{kind === "video" && (
							<label className="flex flex-col gap-1">
								<span className="text-muted-foreground">精度</span>
								<select
									className="h-8 rounded-md border border-input bg-background px-2"
									value={dtype}
									disabled={busy}
									onChange={(event) => setDtype(event.target.value === "bf16" ? "bf16" : "fp8")}
								>
									<option value="fp8">FP8（8G 显存推荐）</option>
									<option value="bf16">BF16（更精细，显存紧张）</option>
								</select>
							</label>
						)}
					</div>

					{health && (
						<p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
							{health.reachable
								? `服务就绪 · ${health.model} · ${health.dtype}${health.device ? ` · ${health.device}` : ""}`
								: health.message || "超分服务不可达"}
						</p>
					)}
					{onRemember && (
						<label className="flex items-center gap-2 text-xs text-muted-foreground">
							<input
								type="checkbox"
								checked={remember}
								disabled={busy}
								onChange={(event) => setRemember(event.target.checked)}
							/>
							记住这组参数，下次这个节点默认用它
						</label>
					)}
					{onAutoChange && (
						<label className="flex items-center gap-2 text-xs text-muted-foreground">
							<input
								type="checkbox"
								checked={defaults?.auto === true}
								disabled={busy}
								onChange={(event) => onAutoChange(event.target.checked)}
							/>
							该节点生成成功后自动超分（每生成一次跑一次，8G 显存约 20 分钟/秒级分镜）
						</label>
					)}
					{(status || job) && (
						<div className="flex items-center gap-2 text-xs text-muted-foreground">
							<LoaderCircle className="size-3.5 animate-spin" />
							{status || statusLabels[job!.status]}
							{job && job.progress > 0 ? ` · ${Math.round(job.progress * 100)}%` : ""}
						</div>
					)}
					{error && <p className="text-xs text-destructive">{error}</p>}

					<div className="flex justify-end gap-2">
						<Button type="button" variant="ghost" onClick={stop} disabled={!busy}>
							取消
						</Button>
						<Button type="button" onClick={start} disabled={busy || unavailable}>
							{busy ? "处理中…" : "开始超分"}
						</Button>
					</div>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

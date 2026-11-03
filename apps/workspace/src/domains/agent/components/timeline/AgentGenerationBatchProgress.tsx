import { CheckCircle2, Images, Loader2, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { useDocumentsStore } from "@/domains/documents/stores";
import {
	cancelGenerationBatch,
	type GenerationBatchTasksResponse,
	generationBatchTasksKey,
	getGenerationBatchTasks,
	resumeGenerationBatch,
} from "@/domains/generation/api/generation";
import { useToast } from "@/hooks/useToast";
import { cn } from "@/shared/lib/utils";
import type { AgentMessage } from "@/domains/agent/stores";

// Agent 批量生成会同时落在多个文档里，右侧资源栏只显示当前文档，
// 所以在聊天里补一张跨文档的总进度卡：逐项状态 + 全部完成汇总。
export const AgentGenerationBatchProgress = ({
	batchId,
	className,
}: {
	batchId: string;
	className?: string;
}) => {
	const toast = useToast();
	const documents = useDocumentsStore((state) => state.documents);
	const [canceling, setCanceling] = useState(false);
	const { data, mutate } = useSWR(
		generationBatchTasksKey(batchId),
		() => getGenerationBatchTasks(batchId),
		{ refreshInterval: (latest) => (isRunningGenerationBatch(latest?.status) ? 3000 : 0) },
	);
	const previousStatus = useRef<string | null>(null);

	useEffect(() => {
		if (!data) return;
		if (previousStatus.current === "running" && !isRunningGenerationBatch(data.status)) {
			if (data.failed > 0) {
				toast.warning(`批量生成结束：${data.completed}/${data.total} 成功，${data.failed} 项失败`);
			} else {
				toast.success(`批量生成完成：${data.completed}/${data.total} 张全部完成`);
			}
		}
		previousStatus.current = data.status;
	}, [data, toast]);

	if (!data) return null;

	const active = isRunningGenerationBatch(data.status);
	const paused = data.status === "paused";
	const tasksById = new Map(data.tasks.map((task) => [task.id, task]));
	return (
		<section
			aria-label="批量生成进度"
			className={cn("space-y-2 border-t border-border px-3 py-2 text-caption", className)}
			data-generation-batch-progress={data.id}
		>
			<header className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<Images className="size-3.5 text-muted-foreground" aria-hidden="true" />
				<span className="font-medium text-foreground">批量生成 · {data.total} 项</span>
				<span
					className={cn(
						"rounded-sm border px-1.5 py-0.5 text-2xs",
						active
							? "border-warning-border bg-warning-surface text-warning-foreground"
							: data.failed > 0
								? "border-error-border bg-error-surface text-error-foreground"
								: "border-success-border bg-success-surface text-success-foreground",
					)}
				>
					{paused ? "等待继续" : active ? "生成中" : data.failed > 0 ? "部分失败" : "已完成"}
				</span>
				<span className="text-muted-foreground">
					{paused
						? `未提交 ${data.queued} 项，已提交的任务继续等待结果。`
						: active
							? generationBatchActiveSummary(data)
							: `${data.completed} 项完成${data.failed > 0 ? `，${data.failed} 项失败` : ""}。`}
				</span>
			</header>
			{active || paused ? (
				<p className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
					{paused ? (
						<button
							type="button"
							disabled={canceling}
							className="rounded-sm border border-border px-1.5 py-0.5 text-foreground hover:bg-muted disabled:opacity-50"
							onClick={() => {
								setCanceling(true);
								void resumeGenerationBatch(data.id)
									.then((next) => mutate(next, { revalidate: false }))
									.catch((error: unknown) => {
										toast.error("继续失败", {
											description: error instanceof Error ? error.message : "请稍后重试。",
										});
									})
									.finally(() => setCanceling(false));
							}}
						>
							继续生成
						</button>
					) : (
						<span>后台继续生成，你可以继续安排其它任务；全部完成后会再汇总一次。</span>
					)}
					<button
						type="button"
						className="rounded-sm border border-border px-1.5 py-0.5 text-2xs text-foreground hover:bg-muted disabled:opacity-50"
						disabled={canceling}
						onClick={() => {
							setCanceling(true);
							void cancelGenerationBatch(data.id)
								.then((next) => {
									toast.info("已取消剩余未提交的项", {
										description: "已提交的任务继续按各自流程生成。",
									});
									return mutate(next, { revalidate: false });
								})
								.catch((error: unknown) => {
									toast.error("取消失败", {
										description: error instanceof Error ? error.message : "请稍后重试。",
									});
								})
								.finally(() => setCanceling(false));
						}}
					>
						{canceling ? "取消中…" : "取消剩余"}
					</button>
				</p>
			) : null}
			<ul className="space-y-1">
				{data.items.map((item) => {
					const task = item.taskId ? tasksById.get(item.taskId) : undefined;
					const status = generationBatchTaskStatus(item.status);
					const documentTitle =
						documents.find((document) => document.id === task?.documentId)?.title?.trim() ||
						task?.documentId?.trim() ||
						"当前文档";
					return (
						<li
							key={item.id}
							className="flex items-center gap-2 rounded-sm bg-ide-toolbar/50 px-2 py-1"
						>
							{status === "completed" ? (
								<CheckCircle2 className="size-3.5 shrink-0 text-success-foreground" />
							) : status === "failed" ? (
								<XCircle className="size-3.5 shrink-0 text-error-foreground" />
							) : (
								<Loader2 className="size-3.5 shrink-0 animate-spin text-warning-foreground" />
							)}
							<span className="min-w-0 flex-1 truncate text-foreground">
								{task?.assetTitle?.trim() || `第 ${(item.index ?? 0) + 1} 项`}
							</span>
							<span className="shrink-0 truncate text-2xs text-muted-foreground">
								{documentTitle}
							</span>
							<span className="shrink-0 border-l border-border pl-2 text-2xs text-muted-foreground">
								{paused && item.status === "queued"
									? "等待继续"
									: generationBatchItemStatusLabel(item.status)}
							</span>
						</li>
					);
				})}
			</ul>
		</section>
	);
};

// 受理之后、提交之前也要能说明「卡在哪一步」，否则用户只看到一张空白进度卡。
const generationBatchActiveSummary = (data: GenerationBatchTasksResponse) => {
	const parts: string[] = [];
	if (data.queued > 0) parts.push(`排队 ${data.queued} 项`);
	if (data.optimizing > 0) parts.push(`优化/提交 ${data.optimizing} 项`);
	if (data.active > 0) parts.push(`${data.active} 项生成中`);
	return `${parts.join("，") || "已接单"}，完成一张通知一张。`;
};

const isRunningGenerationBatch = (status?: string) => {
	const normalized = status?.trim().toLowerCase() ?? "";
	return normalized === "running" || normalized === "queued" || normalized === "paused";
};

// 阶段文案与状态枚举一一对应，避免各处自己拼一套。
const generationBatchItemStatusLabel = (status: string) => {
	switch (status.trim().toLowerCase()) {
		case "queued":
			return "排队中";
		case "optimizing":
			return "优化中";
		case "submitting":
			return "提交中";
		case "submitted":
			return "生成中";
		case "completed":
			return "已完成";
		case "failed":
			return "失败";
		case "canceled":
			return "已取消";
		case "uncertain":
			return "结果未知";
		default:
			return "生成中";
	}
};

const generationBatchTaskStatus = (status: string): "active" | "completed" | "failed" => {
	const normalized = status.trim().toLowerCase();
	if (normalized === "completed") return "completed";
	if (
		normalized === "failed" ||
		normalized === "error" ||
		normalized === "cancelled" ||
		normalized === "canceled"
	) {
		return "failed";
	}
	return "active";
};

// generate_media_batch 的结果里带 generation-batch-* id；从工具消息里取出来，
// 让 ToolCallCard 在聊天里直接渲染进度卡，而不是让用户去翻原始 JSON。
export const generationBatchIdFromToolMessage = (message: AgentMessage): string | null => {
	const toolName = String(message.metadata?.toolName ?? message.title ?? "");
	if (!toolName.includes("generate_media_batch")) return null;
	const haystack = JSON.stringify([
		message.metadata?.outputJson,
		message.metadata?.outputResult,
		message.metadata?.outputBlocks,
		message.content,
	]);
	const match = haystack.match(/generation-batch-[A-Za-z0-9]+/);
	return match?.[0] ?? null;
};

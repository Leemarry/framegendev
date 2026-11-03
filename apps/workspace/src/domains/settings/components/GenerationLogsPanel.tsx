import {
	AlertCircle,
	ChevronRight,
	Copy,
	FileText,
	Image as ImageIcon,
	Loader2,
	Music,
	RefreshCw,
	ScrollText,
	Search,
	Video,
	X,
} from "lucide-react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import type { GenerationAsset, GenerationTask } from "@/domains/generation/api/generation";
import { generationLogsQueryKey, getGenerationLogs } from "@/domains/generation/api/generation";
import { getProjects, projectsKey } from "@/domains/projects/api/projects";
import { useToast } from "@/hooks/useToast";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/shared/components/ui/sheet";
import { cn, formatDate } from "@/shared/lib/utils";
import { apiResourceURL } from "@/shared/lib/api-base";
import { SettingsPanelLayout } from "./SettingsPanelLayout";

const GENERATION_LOG_LIMIT = 200;

const kindLabels: Record<string, string> = {
	image: "图片",
	video: "视频",
	text: "文本",
	audio: "音频",
};

const statusLabels: Record<string, string> = {
	canceled: "已取消",
	cancelled: "已取消",
	completed: "成功",
	failed: "失败",
	pending: "等待中",
	processing: "生成中",
	queued: "排队中",
	running: "生成中",
	submitted: "已提交",
	submitting: "提交中",
	succeeded: "成功",
	uncertain: "结果未知",
};

type LogStatusTone = "failed" | "neutral" | "running" | "success";

const failedStatuses = new Set(["canceled", "cancelled", "error", "failed"]);
const runningStatuses = new Set([
	"pending",
	"processing",
	"queued",
	"running",
	"submitted",
	"submitting",
]);

const statusTone = (status: string): LogStatusTone => {
	const normalized = status.trim().toLowerCase();
	if (failedStatuses.has(normalized)) return "failed";
	if (runningStatuses.has(normalized)) return "running";
	if (normalized === "completed" || normalized === "succeeded") return "success";
	return "neutral";
};

const statusLabel = (status: string) => {
	const normalized = status.trim().toLowerCase();
	return statusLabels[normalized] ?? (normalized || "未知");
};

const statusBadgeClassName = (tone: LogStatusTone) => {
	switch (tone) {
		case "success":
			return "border-success-border bg-success-surface text-success-foreground";
		case "failed":
			return "border-destructive/40 bg-destructive/10 text-destructive";
		case "running":
			return "border-warning-border bg-warning-surface text-warning-foreground";
		default:
			return "text-muted-foreground";
	}
};

const kindIcon = (kind: string, className = "size-4") => {
	switch (kind) {
		case "image":
			return <ImageIcon className={className} />;
		case "video":
			return <Video className={className} />;
		case "audio":
			return <Music className={className} />;
		case "text":
			return <FileText className={className} />;
		default:
			return <ScrollText className={className} />;
	}
};

const formatDuration = (durationMs: number) => {
	if (durationMs <= 0) return "";
	if (durationMs < 1000) return `${durationMs} ms`;
	return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 1 : 0)} s`;
};

const taskDurationMs = (task: GenerationTask) => {
	if (task.durationMs && task.durationMs > 0) return task.durationMs;
	const created = new Date(task.createdAt).getTime();
	const updated = new Date(task.updatedAt).getTime();
	if (Number.isNaN(created) || Number.isNaN(updated) || updated < created) return 0;
	return updated - created;
};

const sanitizeAsset = (asset: GenerationAsset) => {
	const { base64, ...rest } = asset;
	if (!base64) return rest;
	return { ...rest, base64Length: base64.length };
};

const requestPayload = (task: GenerationTask) => ({
	taskId: task.id,
	projectId: task.projectId ?? "",
	sessionId: task.sessionId ?? task.conversationId ?? "",
	kind: task.kind,
	provider: task.provider,
	modelId: task.modelId,
	model: task.model,
	routeId: task.routeId,
	prompt: task.prompt,
	params: task.params,
	referenceUrls: task.referenceUrls,
	referenceMedia: task.referenceMedia ?? [],
	sourceRefs: task.sourceRefs ?? [],
});

const responsePayload = (task: GenerationTask) => ({
	status: task.status,
	message: task.message,
	text: task.text ?? "",
	error: task.error ?? "",
	errorCode: task.errorCode ?? "",
	errorType: task.errorType ?? "",
	usage: task.usage,
	assets: (task.assets ?? []).map(sanitizeAsset),
});

const formatJson = (value: unknown) => JSON.stringify(value, null, 2) ?? "";

const LogStatusBadge = ({ status }: { status: string }) => (
	<Badge
		variant="outline"
		className={cn("shrink-0 whitespace-nowrap", statusBadgeClassName(statusTone(status)))}
	>
		{statusLabel(status)}
	</Badge>
);

const JsonSection = ({
	title,
	value,
	onCopy,
}: {
	onCopy: () => void;
	title: string;
	value: string;
}) => (
	<section className="space-y-2">
		<div className="flex items-center justify-between gap-2">
			<h3 className="text-xs font-semibold text-foreground">{title}</h3>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="h-7 gap-1 px-2 text-xs"
				onClick={onCopy}
			>
				<Copy className="size-3" />
				复制
			</Button>
		</div>
		<pre className="max-h-64 overflow-auto rounded-md border border-border bg-ide-editor p-3 font-mono text-[11px] leading-5 text-ide-editor-foreground">
			{value}
		</pre>
	</section>
);

const EmptyState = ({ filtered, onClear }: { filtered: boolean; onClear: () => void }) => (
	<div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
		<ScrollText className="size-8 text-muted-foreground" />
		<p className="text-sm font-medium text-foreground">
			{filtered ? "没有匹配的生成日志" : "还没有生成日志"}
		</p>
		<p className="max-w-md text-xs leading-5 text-muted-foreground">
			{filtered
				? "换一个关键词或筛选条件再试试。"
				: "在项目里生成图片、视频、文本或音频后，这里会记录提示词、参数、模型和返回结果。"}
		</p>
		{filtered ? (
			<Button type="button" variant="outline" size="sm" onClick={onClear}>
				清除筛选
			</Button>
		) : null}
	</div>
);

const GenerationLogDetail = ({
	task,
	projectName,
	onClose,
	onCopy,
}: {
	onClose: () => void;
	onCopy: (label: string, value: string) => void;
	projectName: string;
	task: GenerationTask;
}) => {
	const assets = task.assets ?? [];
	const duration = formatDuration(taskDurationMs(task));

	return (
		<SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
			<SheetHeader className="shrink-0 border-b border-border px-4 py-3">
				<div className="flex items-start justify-between gap-3">
					<div className="min-w-0">
						<SheetTitle className="flex items-center gap-2">
							{kindIcon(task.kind, "size-4 text-muted-foreground")}
							<span className="truncate">生成日志详情</span>
						</SheetTitle>
						<SheetDescription className="mt-1 truncate">
							{task.prompt.trim() || "（无提示词）"}
						</SheetDescription>
					</div>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="size-7 shrink-0 p-0"
						onClick={onClose}
						aria-label="关闭日志详情"
					>
						<X className="size-4" />
					</Button>
				</div>
			</SheetHeader>

			<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
				<dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">状态</dt>
						<dd className="mt-1">
							<LogStatusBadge status={task.status} />
						</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">类型</dt>
						<dd className="mt-1 text-xs text-foreground">{kindLabels[task.kind] ?? task.kind}</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">项目</dt>
						<dd className="mt-1 truncate text-xs text-foreground">
							{projectName || task.projectId || "—"}
						</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">厂商 / 模型</dt>
						<dd className="mt-1 truncate text-xs text-foreground">
							{[task.provider, task.model || task.modelId].filter(Boolean).join(" / ") || "—"}
						</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">路由</dt>
						<dd className="mt-1 break-all font-mono text-[11px] text-foreground">
							{task.routeId || "—"}
						</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">任务 ID</dt>
						<dd className="mt-1 break-all font-mono text-[11px] text-foreground">{task.id}</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">创建时间</dt>
						<dd className="mt-1 text-xs text-foreground">{formatDate(task.createdAt)}</dd>
					</div>
					<div className="min-w-0">
						<dt className="text-[11px] text-muted-foreground">更新时间</dt>
						<dd className="mt-1 text-xs text-foreground">{formatDate(task.updatedAt)}</dd>
					</div>
					{duration ? (
						<div className="min-w-0">
							<dt className="text-[11px] text-muted-foreground">耗时</dt>
							<dd className="mt-1 text-xs text-foreground">{duration}</dd>
						</div>
					) : null}
				</dl>

				<section className="space-y-2">
					<div className="flex items-center justify-between gap-2">
						<h3 className="text-xs font-semibold text-foreground">提示词</h3>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 gap-1 px-2 text-xs"
							onClick={() => onCopy("提示词", task.prompt)}
							disabled={!task.prompt}
						>
							<Copy className="size-3" />
							复制
						</Button>
					</div>
					<p className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-ide-editor p-3 text-sm leading-6 text-ide-editor-foreground">
						{task.prompt.trim() || "—"}
					</p>
				</section>

				<section className="space-y-2">
					<h3 className="text-xs font-semibold text-foreground">返回结果</h3>
					{assets.length ? (
						<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
							{assets.map((asset, index) => {
								const assetUrl = asset.url ? apiResourceURL(asset.url) : "";
								const preview =
									asset.kind === "image"
										? assetUrl
										: asset.posterUrl
											? apiResourceURL(asset.posterUrl)
											: "";
								return (
									<a
										key={`${asset.assetId ?? asset.url ?? index}`}
										href={assetUrl || undefined}
										target="_blank"
										rel="noreferrer"
										className={cn(
											"flex min-w-0 items-center gap-2 rounded-md border border-border bg-background p-2 transition-colors hover:bg-ide-list-hover",
											!assetUrl && "pointer-events-none",
										)}
									>
										{preview ? (
											<img
												src={preview}
												alt=""
												className="size-9 shrink-0 rounded object-cover"
												loading="lazy"
											/>
										) : (
											<span className="flex size-9 shrink-0 items-center justify-center rounded bg-ide-toolbar text-muted-foreground">
												{kindIcon(asset.kind)}
											</span>
										)}
										<span className="min-w-0 flex-1 truncate text-xs text-foreground">
											{asset.title || `${kindLabels[asset.kind] ?? asset.kind} ${index + 1}`}
										</span>
									</a>
								);
							})}
						</div>
					) : (
						<p className="text-xs text-muted-foreground">暂无返回素材。</p>
					)}
					{task.text?.trim() ? (
						<pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-ide-editor p-3 font-mono text-[11px] leading-5 text-ide-editor-foreground">
							{task.text}
						</pre>
					) : null}
					{task.error?.trim() ? (
						<p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs leading-5 text-destructive">
							{task.error}
						</p>
					) : null}
				</section>

				<JsonSection
					title="请求 JSON"
					value={formatJson(requestPayload(task))}
					onCopy={() => onCopy("请求 JSON", formatJson(requestPayload(task)))}
				/>
				<JsonSection
					title="响应 JSON"
					value={formatJson(responsePayload(task))}
					onCopy={() => onCopy("响应 JSON", formatJson(responsePayload(task)))}
				/>

				{task.attempts?.length ? (
					<section className="space-y-2">
						<h3 className="text-xs font-semibold text-foreground">执行记录</h3>
						<div className="space-y-1">
							{task.attempts.map((attempt) => (
								<div
									key={attempt.id}
									className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-border px-2 py-1.5 text-[11px]"
								>
									<span className="font-mono text-muted-foreground">{attempt.action}</span>
									<span className="text-foreground">{statusLabel(attempt.status)}</span>
									<span className="text-muted-foreground">{formatDate(attempt.createdAt)}</span>
									{attempt.error ? (
										<span className="text-destructive">{attempt.error}</span>
									) : attempt.message ? (
										<span className="text-muted-foreground">{attempt.message}</span>
									) : null}
								</div>
							))}
						</div>
					</section>
				) : null}
			</div>
		</SheetContent>
	);
};

export const GenerationLogsPanel = () => {
	const toast = useToast();
	const [search, setSearch] = useState("");
	const [kindFilter, setKindFilter] = useState("all");
	const [statusFilter, setStatusFilter] = useState("all");
	const [projectFilter, setProjectFilter] = useState("all");
	const [selectedTask, setSelectedTask] = useState<GenerationTask | null>(null);

	const { data, error, isLoading, isValidating, mutate } = useSWR(
		generationLogsQueryKey,
		() => getGenerationLogs(GENERATION_LOG_LIMIT),
		{
			refreshInterval: 30000,
			revalidateOnFocus: false,
			shouldRetryOnError: false,
		},
	);
	const { data: projectsData } = useSWR(projectsKey, getProjects, {
		revalidateOnFocus: false,
	});

	const logs = useMemo(() => data?.tasks ?? [], [data]);
	const projectNames = useMemo(
		() => new Map((projectsData?.projects ?? []).map((project) => [project.id, project.name])),
		[projectsData],
	);

	const filteredLogs = useMemo(() => {
		const query = search.trim().toLowerCase();
		return logs.filter((log) => {
			if (kindFilter !== "all" && log.kind !== kindFilter) return false;
			if (statusFilter !== "all") {
				const tone = statusTone(log.status);
				if (statusFilter === "success" && tone !== "success") return false;
				if (statusFilter === "failed" && tone !== "failed") return false;
				if (statusFilter === "running" && tone !== "running") return false;
			}
			if (projectFilter !== "all" && (log.projectId ?? "") !== projectFilter) return false;
			if (!query) return true;
			return [
				log.prompt,
				log.provider,
				log.model,
				log.modelId,
				log.id,
				JSON.stringify(log.params ?? {}),
			]
				.join(" ")
				.toLowerCase()
				.includes(query);
		});
	}, [kindFilter, logs, projectFilter, search, statusFilter]);

	const hasFilters =
		search.trim() !== "" ||
		kindFilter !== "all" ||
		statusFilter !== "all" ||
		projectFilter !== "all";
	const clearFilters = () => {
		setSearch("");
		setKindFilter("all");
		setStatusFilter("all");
		setProjectFilter("all");
	};

	const copy = async (label: string, value: string) => {
		try {
			await navigator.clipboard.writeText(value);
			toast.success(`${label}已复制`);
		} catch {
			toast.error("复制失败", { description: "当前环境不允许访问剪贴板。" });
		}
	};

	const selectedProjectName = selectedTask
		? (projectNames.get(selectedTask.projectId ?? "") ?? "")
		: "";

	return (
		<SettingsPanelLayout
			title="生成日志"
			description="记录每次生成的提示词、请求参数、模型与返回结果，数据只保存在本机。"
			icon={<ScrollText className="size-4" />}
			actions={
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => void mutate()}
					disabled={isValidating}
				>
					<RefreshCw className={cn("size-4", isValidating && "animate-spin")} />
					<span>刷新</span>
				</Button>
			}
			contentClassName="overflow-hidden p-0"
		>
			<div className="flex h-full min-h-0 flex-col">
				<div className="shrink-0 border-b border-border px-5 py-3">
					<div className="flex flex-wrap items-center gap-2">
						<div className="relative min-w-48 flex-1 sm:max-w-64">
							<Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={search}
								onChange={(event) => setSearch(event.target.value)}
								placeholder="搜索提示词、模型或任务 ID"
								className="h-8 pl-7 text-xs"
								aria-label="搜索生成日志"
							/>
						</div>
						<Select value={kindFilter} onValueChange={setKindFilter}>
							<SelectTrigger className="w-28" aria-label="按类型筛选">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">全部类型</SelectItem>
								<SelectItem value="image">图片</SelectItem>
								<SelectItem value="video">视频</SelectItem>
								<SelectItem value="text">文本</SelectItem>
								<SelectItem value="audio">音频</SelectItem>
							</SelectContent>
						</Select>
						<Select value={statusFilter} onValueChange={setStatusFilter}>
							<SelectTrigger className="w-28" aria-label="按状态筛选">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">全部状态</SelectItem>
								<SelectItem value="success">成功</SelectItem>
								<SelectItem value="running">进行中</SelectItem>
								<SelectItem value="failed">失败</SelectItem>
							</SelectContent>
						</Select>
						<Select value={projectFilter} onValueChange={setProjectFilter}>
							<SelectTrigger className="w-36" aria-label="按项目筛选">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">全部项目</SelectItem>
								{(projectsData?.projects ?? []).map((project) => (
									<SelectItem key={project.id} value={project.id}>
										{project.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">
							{hasFilters ? `${filteredLogs.length} / ${logs.length} 条` : `${logs.length} 条`}
							{logs.length >= GENERATION_LOG_LIMIT ? "（最近 200 条）" : ""}
						</span>
					</div>
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto">
					{isLoading && !data ? (
						<div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
							<Loader2 className="size-4 animate-spin" />
							<span>加载生成日志…</span>
						</div>
					) : error ? (
						<div className="m-5 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
							<AlertCircle className="mt-0.5 size-4 shrink-0" />
							<div className="min-w-0">
								<p className="font-medium">生成日志加载失败</p>
								<p className="mt-1 text-xs">
									{error instanceof Error ? error.message : "请稍后重试。"}
								</p>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="mt-2"
									onClick={() => void mutate()}
								>
									重试
								</Button>
							</div>
						</div>
					) : filteredLogs.length ? (
						<div className="divide-y divide-border">
							{filteredLogs.map((log) => {
								const projectName = projectNames.get(log.projectId ?? "") ?? "";
								const failed = statusTone(log.status) === "failed";
								const assetCount = log.assets?.length ?? 0;
								return (
									<button
										key={log.id}
										type="button"
										data-generation-log-id={log.id}
										onClick={() => setSelectedTask(log)}
										className="group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-ide-list-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
									>
										<span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-ide-toolbar text-muted-foreground">
											{kindIcon(log.kind)}
										</span>
										<div className="min-w-0 flex-1">
											<div className="flex min-w-0 items-center gap-2">
												<span className="truncate text-sm text-foreground">
													{log.prompt.trim() || "（无提示词）"}
												</span>
												<LogStatusBadge status={log.status} />
											</div>
											<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
												<span className="whitespace-nowrap">{formatDate(log.createdAt)}</span>
												<span>{kindLabels[log.kind] ?? log.kind}</span>
												{projectName ? (
													<span className="max-w-40 truncate">{projectName}</span>
												) : null}
												<span className="max-w-64 truncate">
													{log.provider} / {log.model || log.modelId}
												</span>
												<span className="whitespace-nowrap">{assetCount} 个结果</span>
											</div>
											{failed && log.error?.trim() ? (
												<p className="mt-1 truncate text-[11px] text-destructive">{log.error}</p>
											) : null}
										</div>
										<ChevronRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
									</button>
								);
							})}
						</div>
					) : (
						<EmptyState filtered={hasFilters} onClear={clearFilters} />
					)}
				</div>
			</div>

			<Sheet
				open={Boolean(selectedTask)}
				onOpenChange={(open) => {
					if (!open) setSelectedTask(null);
				}}
			>
				{selectedTask ? (
					<GenerationLogDetail
						task={selectedTask}
						projectName={selectedProjectName}
						onClose={() => setSelectedTask(null)}
						onCopy={(label, value) => void copy(label, value)}
					/>
				) : null}
			</Sheet>
		</SettingsPanelLayout>
	);
};

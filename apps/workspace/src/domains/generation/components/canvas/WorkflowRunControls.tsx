import { useCallback, useEffect, useRef, useState } from "react";
import { Play, RefreshCw, Square, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
	cancelWorkflowRun,
	confirmWorkflowStage,
	reportWorkflowStage,
	rerollWorkflowStage,
	startWorkflowRun,
	useWorkflowRun,
	useWorkflowRuns,
	type WorkflowRun,
	type WorkflowStageRunStatus,
} from "../../api/workflow-runs";
import { workflowRunPlan } from "../../lib/workflow-run-plan";
import type { WorkflowGraph, WorkflowNode } from "../../lib/workflow-schema-v4";
import { WorkflowRunStepConfig } from "./WorkflowRunStepConfig";

const terminalStatuses: WorkflowRun["status"][] = ["completed", "failed", "cancelled"];

const stageStatusText: Record<WorkflowStageRunStatus, string> = {
	queued: "等待生成",
	running: "生成中…",
	awaiting: "等待选择结果",
	completed: "已确认",
	failed: "运行失败",
	cancelled: "已取消",
	skipped: "已跳过",
};

const isTerminal = (run: WorkflowRun | undefined) => !!run && terminalStatuses.includes(run.status);

/**
 * Runs the canvas as a durable server run. The server owns the step order, the
 * per-step status, and the accepted candidate; this panel submits the provider
 * request for the stage the server marks running and reports the real outcome
 * back. It never fakes a successful step.
 */
export function WorkflowRunControls({
	workflowId,
	documentId,
	graph,
	generate,
	focus,
	onActiveChange,
	onNodeConfigChange,
	onSelectCandidate,
	projectId,
	refreshInterval,
}: {
	workflowId: string;
	documentId?: string;
	graph: WorkflowGraph;
	generate: (id: string) => Promise<unknown>;
	focus: (id: string) => void;
	onActiveChange: (active: boolean) => void;
	projectId?: string;
	/** Writes a step's model/params back to the canvas node before the run starts. */
	onNodeConfigChange?: (
		nodeId: string,
		config: NonNullable<WorkflowNode["data"]["config"]>,
	) => void;
	/** Applies the server-accepted candidate to the node so the canvas matches the run. */
	onSelectCandidate?: (
		nodeId: string,
		slot: number,
		outputs: NonNullable<WorkflowGraph["nodes"][number]["data"]["outputs"]>,
	) => void;
	refreshInterval?: number;
}) {
	const [runId, setRunId] = useState<string | null>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [configOpen, setConfigOpen] = useState(false);
	const mounted = useRef(true);
	const submitting = useRef<string | null>(null);
	const callbacks = useRef({ generate, focus });
	callbacks.current = { generate, focus };
	const graphRef = useRef(graph);
	graphRef.current = graph;

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const { data: run, mutate } = useWorkflowRun(runId, refreshInterval);
	const { data: runHistory, mutate: mutateHistory } = useWorkflowRuns(workflowId);
	const active = !!run && !isTerminal(run);
	useEffect(() => {
		onActiveChange(active);
	}, [active, onActiveChange]);

	const stages = run?.stages ?? [];
	const current = stages.find((stage) => stage.status === "running");
	const awaiting = stages.find((stage) => stage.status === "awaiting");
	const fail = useCallback((failure: unknown) => {
		if (!mounted.current) return;
		setError(
			typeof failure === "object" && failure && "message" in failure
				? String((failure as { message: unknown }).message)
				: String(failure),
		);
	}, []);

	// Submit the provider request for the stage the server marked running.
	const runningNodeId = current?.nodeId;
	const runningStageId = current?.id;
	useEffect(() => {
		if (!run || !runningNodeId || !runningStageId) return;
		if (submitting.current === runningStageId) return;
		submitting.current = runningStageId;
		callbacks.current.focus(runningNodeId);
		void callbacks.current
			.generate(runningNodeId)
			// generate() resolves right after it schedules the canvas update, so wait
			// one macrotask before reading the node, otherwise the run is reported
			// as having no candidate while the result is still being rendered.
			.then(() => new Promise((resolve) => setTimeout(resolve, 0)))
			.then(async () => {
				if (!mounted.current) return;
				const node = graphRef.current.nodes.find((item) => item.id === runningNodeId);
				const candidates = node?.data.candidates?.length ?? 0;
				await reportWorkflowStage(
					run.id,
					runningStageId,
					candidates
						? { status: "awaiting", candidateCount: candidates }
						: {
								status: "failed",
								candidateCount: 0,
								error: node?.data.error || "节点没有可用输出",
							},
				);
				await mutate();
			})
			.catch(fail)
			.finally(() => {
				submitting.current = null;
			});
	}, [run, runningNodeId, runningStageId, mutate, fail]);

	// Mirror the server-accepted candidate into the canvas selection.
	const acceptedSignature = stages
		.map((stage) => `${stage.id}:${stage.acceptedSlot ?? "-"}`)
		.join("|");
	useEffect(() => {
		if (!onSelectCandidate) return;
		for (const stage of run?.stages ?? []) {
			if (stage.acceptedSlot === undefined) continue;
			const node = graphRef.current.nodes.find((item) => item.id === stage.nodeId);
			const candidate = node?.data.candidates?.[stage.acceptedSlot];
			if (!node || !candidate) continue;
			if ((node.data.selectedCandidate ?? 0) === stage.acceptedSlot) continue;
			const handle = node.data.handles.find((item) => item.type === "source");
			onSelectCandidate(stage.nodeId, stage.acceptedSlot, {
				...node.data.outputs,
				[handle?.id ?? "output"]: { dataType: candidate.dataType, value: candidate.url },
			});
		}
	}, [acceptedSignature, onSelectCandidate, run]);

	const start = async () => {
		try {
			setError("");
			workflowRunPlan(graph);
			setBusy(true);
			const created = await startWorkflowRun({ workflowId, documentId });
			await mutate(created, { revalidate: false });
			await mutateHistory();
			setRunId(created.id);
		} catch (failure) {
			fail(failure);
		} finally {
			if (mounted.current) setBusy(false);
		}
	};

	const act = async (action: () => Promise<unknown>) => {
		try {
			setError("");
			setBusy(true);
			await action();
			await mutate();
			await mutateHistory();
		} catch (failure) {
			fail(failure);
		} finally {
			if (mounted.current) setBusy(false);
		}
	};

	const confirm = () => {
		if (!run || !awaiting) return;
		const node = graphRef.current.nodes.find((item) => item.id === awaiting.nodeId);
		return act(() => confirmWorkflowStage(run.id, awaiting.id, node?.data.selectedCandidate ?? 0));
	};

	const reroll = () => {
		if (!run || !awaiting) return;
		return act(() => rerollWorkflowStage(run.id, awaiting.id));
	};

	const cancel = () => {
		if (!run) return;
		return act(() => cancelWorkflowRun(run.id));
	};

	const stale =
		!!run &&
		!isTerminal(run) &&
		run.stages.some((stage) => !graph.nodes.some((node) => node.id === stage.nodeId));

	return (
		<div className="absolute left-4 top-4 z-20 w-80 max-w-[calc(100%-2rem)] rounded-lg border border-border bg-card/95 p-3 shadow-sm">
			<div className="flex flex-wrap items-center gap-1">
				<strong className="mr-auto text-sm">工作流执行</strong>
				{onNodeConfigChange && !active ? (
					<Button
						size="sm"
						variant="ghost"
						aria-expanded={configOpen}
						onClick={() => setConfigOpen((value) => !value)}
					>
						配置步骤
					</Button>
				) : null}
				<Button
					size="sm"
					variant="ghost"
					aria-expanded={historyOpen}
					onClick={() => setHistoryOpen((value) => !value)}
				>
					运行记录
				</Button>
				{!active && (
					<Button size="sm" variant="outline" disabled={busy} onClick={start}>
						<Play className="size-3" />
						{run ? "从头开始" : "逐步运行"}
					</Button>
				)}
				{active && (
					<Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>
						<Square className="size-3" />
						停止后续步骤
					</Button>
				)}
			</div>
			{configOpen && onNodeConfigChange ? (
				<WorkflowRunStepConfig
					graph={graph}
					onConfigChange={onNodeConfigChange}
					onFocus={(id) => callbacks.current.focus(id)}
					projectId={projectId}
				/>
			) : null}
			{historyOpen && (
				<div className="mt-2 max-h-40 space-y-1 overflow-auto rounded border border-border p-2 text-xs">
					{runHistory?.runs.length ? (
						runHistory.runs.map((item) => (
							<button
								key={item.id}
								type="button"
								className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-muted"
								onClick={() => setRunId(item.id)}
							>
								<span className="truncate">{new Date(item.createdAt).toLocaleString()}</span>
								<span className="shrink-0 text-muted-foreground">
									{item.status === "completed"
										? "已完成"
										: item.status === "failed"
											? "失败"
											: item.status === "cancelled"
												? "已取消"
												: "进行中"}
								</span>
							</button>
						))
					) : (
						<p className="text-muted-foreground">暂无运行记录</p>
					)}
				</div>
			)}
			{run && (
				<div className="mt-2 space-y-2 text-xs">
					<p role="status">
						{run.status === "completed"
							? "所有步骤已确认完成"
							: run.status === "cancelled"
								? "已停止后续步骤，已提交的任务继续运行"
								: run.status === "failed"
									? "运行失败"
									: run.status === "awaiting"
										? `第 ${(awaiting?.index ?? 0) + 1} / ${stages.length} 步 · ${awaiting?.label ?? "节点已删除"} · 等待选择结果`
										: `第 ${(current?.index ?? 0) + 1} / ${stages.length} 步 · ${current?.label ?? "节点已删除"} · 生成中…`}
					</p>
					<ol className="max-h-32 space-y-1 overflow-auto">
						{stages.map((stage) => (
							<li key={stage.id}>
								<button
									onClick={() => callbacks.current.focus(stage.nodeId)}
									className="text-left hover:text-primary"
								>
									{stage.status === "completed" ? "✓" : `${stage.index + 1}.`} {stage.label}
									{stage.attempt > 1 ? ` · 第 ${stage.attempt} 次` : ""}
									{stage.status === "queued" ? "" : ` · ${stageStatusText[stage.status]}`}
								</button>
							</li>
						))}
					</ol>
					{run.error && (
						<p role="alert" className="text-error-foreground">
							{run.error}
						</p>
					)}
					{stale && (
						<p role="alert" className="text-error-foreground">
							节点或连线已改变，请从头开始运行
						</p>
					)}
					{awaiting && (
						<>
							<p>在节点中选择候选结果，再继续下一步。</p>
							<div className="flex gap-2">
								<Button size="sm" disabled={busy} onClick={confirm}>
									使用所选并{awaiting.index + 1 === stages.length ? "完成" : "继续"}
								</Button>
								<Button size="sm" variant="outline" disabled={busy} onClick={reroll}>
									<RefreshCw className="size-3" />
									重新生成
								</Button>
							</div>
						</>
					)}
					{active && (
						<p className="text-muted-foreground">关闭画布会停止后续步骤，已提交任务仍会保留。</p>
					)}
					{!active && (
						<Button
							size="sm"
							variant="ghost"
							onClick={() => {
								setRunId(null);
								setError("");
							}}
						>
							<X className="size-3" />
							收起
						</Button>
					)}
				</div>
			)}
			{error && (
				<p role="alert" className="mt-2 text-xs text-error-foreground">
					{error}
					<button aria-label="关闭运行提示" onClick={() => setError("")} className="ml-2">
						×
					</button>
				</p>
			)}
		</div>
	);
}

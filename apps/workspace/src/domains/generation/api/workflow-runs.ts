import useSWR from "swr";
import http from "@/shared/lib/http";

/** Status literals of a durable workflow run and of each stage. */
export type WorkflowRunStatus =
	| "queued"
	| "running"
	| "awaiting"
	| "completed"
	| "failed"
	| "cancelled";

export type WorkflowStageRunStatus = WorkflowRunStatus | "skipped";

/** One step of a persisted run. The server owns order and the accepted slot. */
export interface WorkflowStageRun {
	id: string;
	nodeId: string;
	label: string;
	index: number;
	status: WorkflowStageRunStatus;
	attempt: number;
	acceptedSlot?: number;
	candidateCount: number;
	error?: string;
	startedAt?: string;
	finishedAt?: string;
}

/** One persisted workflow run returned by /flow-runs. */
export interface WorkflowRun {
	id: string;
	workflowId: string;
	projectId: string;
	documentId: string;
	sectionId: string;
	status: WorkflowRunStatus;
	triggerMode: string;
	graphHash: string;
	error?: string;
	startedAt?: string;
	finishedAt?: string;
	createdAt: string;
	updatedAt: string;
	stages: WorkflowStageRun[];
}

export interface CreateWorkflowRunRequest {
	workflowId: string;
	documentId?: string;
	sectionId?: string;
}

export interface WorkflowRunResponse {
	run: WorkflowRun;
}

export interface ListWorkflowRunsResponse {
	runs: WorkflowRun[];
}

export interface ReportWorkflowStageRequest {
	status: "awaiting" | "failed";
	candidateCount: number;
	error?: string;
}

export const workflowRunKeys = {
	list: (workflowId: string) => ["/flow-runs", workflowId] as const,
	detail: (runId: string) => `/flow-runs/${runId}`,
};

/** Start a durable run; the server builds the plan from the saved canvas. */
export async function startWorkflowRun(req: CreateWorkflowRunRequest): Promise<WorkflowRun> {
	const res = await http.post<WorkflowRunResponse>("/flow-runs", req);
	return res.data.run;
}

/** Poll one run. Terminal runs stop polling instead of pretending progress. */
export function useWorkflowRun(runId: string | null, refreshInterval = 1500) {
	return useSWR<WorkflowRun>(
		runId ? workflowRunKeys.detail(runId) : null,
		async (url: string) => {
			const res = await http.get<WorkflowRunResponse>(url);
			return res.data.run;
		},
		{
			refreshInterval: (latest) =>
				!latest || ["completed", "failed", "cancelled"].includes(latest.status)
					? 0
					: refreshInterval,
			revalidateOnFocus: true,
		},
	);
}

/** List the newest runs of one workflow. */
export function useWorkflowRuns(workflowId: string | null) {
	return useSWR<ListWorkflowRunsResponse>(
		workflowId ? workflowRunKeys.list(workflowId) : null,
		async ([, id]: readonly [string, string]) => {
			const res = await http.get<ListWorkflowRunsResponse>("/flow-runs", {
				params: { workflowId: id },
			});
			return res.data;
		},
	);
}

/** Report the real provider outcome of the running stage. */
export async function reportWorkflowStage(
	runId: string,
	stageId: string,
	req: ReportWorkflowStageRequest,
): Promise<WorkflowRun> {
	const res = await http.post<WorkflowRunResponse>(
		`/flow-runs/${runId}/stages/${stageId}/report`,
		req,
	);
	return res.data.run;
}

/** Accept the chosen candidate and release the next stage. */
export async function confirmWorkflowStage(
	runId: string,
	stageId: string,
	slotIndex: number,
): Promise<WorkflowRun> {
	const res = await http.post<WorkflowRunResponse>(
		`/flow-runs/${runId}/stages/${stageId}/confirm`,
		{ slotIndex },
	);
	return res.data.run;
}

/** Discard the current candidates and re-arm the same stage. */
export async function rerollWorkflowStage(runId: string, stageId: string): Promise<WorkflowRun> {
	const res = await http.post<WorkflowRunResponse>(
		`/flow-runs/${runId}/stages/${stageId}/reroll`,
		{},
	);
	return res.data.run;
}

/** Stop the remaining stages; already submitted provider tasks keep running. */
export async function cancelWorkflowRun(runId: string): Promise<WorkflowRun> {
	const res = await http.post<WorkflowRunResponse>(`/flow-runs/${runId}/cancel`, {});
	return res.data.run;
}

import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowRunControls } from "./WorkflowRunControls";
import {
	emptyWorkflowGraphV4,
	getDefaultHandles,
	type WorkflowGraph,
} from "../../lib/workflow-schema-v4";
import type { WorkflowRun, WorkflowStageRun } from "../../api/workflow-runs";

const api = vi.hoisted(() => ({
	startWorkflowRun: vi.fn(),
	reportWorkflowStage: vi.fn(),
	confirmWorkflowStage: vi.fn(),
	rerollWorkflowStage: vi.fn(),
	cancelWorkflowRun: vi.fn(),
	useWorkflowRun: vi.fn(),
	useWorkflowRuns: vi.fn(() => ({ data: { runs: [] as WorkflowRun[] }, mutate: vi.fn() })),
}));

vi.mock("../../api/workflow-runs", () => api);

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

const initial: WorkflowGraph = {
	...emptyWorkflowGraphV4(),
	nodes: ["first", "second"].map((id) => ({
		id,
		type: "imageGeneration",
		position: { x: 0, y: 0 },
		data: {
			label: id,
			handles: getDefaultHandles("imageGeneration"),
			config: { modelId: "configured", prompt: "test" },
		},
	})),
	edges: [
		{
			id: "link",
			source: "first",
			sourceHandle: "image",
			target: "second",
			targetHandle: "in",
			dataType: "IMAGE",
		},
	],
};

const stage = (overrides: Partial<WorkflowStageRun>): WorkflowStageRun => ({
	id: "stage-first",
	nodeId: "first",
	label: "first",
	index: 0,
	status: "running",
	attempt: 1,
	candidateCount: 0,
	...overrides,
});

const run = (overrides: Partial<WorkflowRun>): WorkflowRun => ({
	id: "run-1",
	workflowId: "wf-1",
	projectId: "p",
	documentId: "d",
	sectionId: "",
	status: "running",
	triggerMode: "manual",
	graphHash: "hash",
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
	stages: [stage({})],
	...overrides,
});

it("submits the running stage once and waits for confirmation before the next one", async () => {
	const generated: string[] = [];
	const created = run({
		stages: [
			stage({}),
			stage({ id: "stage-second", nodeId: "second", label: "second", index: 1, status: "queued" }),
		],
	});
	api.startWorkflowRun.mockResolvedValue(created);
	let current: WorkflowRun | undefined;
	const mutate = vi.fn(async (next?: WorkflowRun) => {
		if (next) current = next;
	});
	api.useWorkflowRun.mockImplementation(() => ({ data: current, mutate }));
	api.reportWorkflowStage.mockImplementation(async () => {
		current = {
			...created,
			status: "awaiting",
			stages: [stage({ status: "awaiting", candidateCount: 2 }), created.stages[1]],
		};
		return current;
	});

	function Harness() {
		const [graph, setGraph] = useState(initial);
		return (
			<WorkflowRunControls
				workflowId="wf-1"
				documentId="d"
				graph={graph}
				focus={() => undefined}
				onActiveChange={() => undefined}
				generate={async (id) => {
					generated.push(id);
					setGraph((value) => ({
						...value,
						nodes: value.nodes.map((node) =>
							node.id === id
								? {
										...node,
										data: {
											...node.data,
											status: "succeeded",
											candidates: [
												{ url: `/${id}-a.png`, dataType: "IMAGE", assetId: "a" },
												{ url: `/${id}-b.png`, dataType: "IMAGE", assetId: "b" },
											],
											selectedCandidate: 0,
											outputs: { image: { dataType: "IMAGE", value: `/${id}-a.png` } },
										},
									}
								: node,
						),
					}));
				}}
			/>
		);
	}

	render(<Harness />);
	fireEvent.click(screen.getByRole("button", { name: /逐步运行/ }));

	// The mock exposes the created run during the start mutation, like the SWR
	// cache handoff; the poller (mocked here) then reports the same stage.
	await waitFor(() => expect(api.startWorkflowRun).toHaveBeenCalled());
	await waitFor(() => expect(generated).toEqual(["first"]));

	await waitFor(() =>
		expect(api.reportWorkflowStage).toHaveBeenCalledWith("run-1", "stage-first", {
			status: "awaiting",
			candidateCount: 2,
		}),
	);
	expect(api.startWorkflowRun).toHaveBeenCalledWith({ workflowId: "wf-1", documentId: "d" });
	expect(generated).toEqual(["first"]);
});

it("reports a failed stage when the node produced no candidate", async () => {
	const created = run({});
	api.startWorkflowRun.mockResolvedValue(created);
	let current: WorkflowRun | undefined;
	const mutate = vi.fn(async (next?: WorkflowRun) => {
		if (next) current = next;
	});
	api.useWorkflowRun.mockImplementation(() => ({ data: current, mutate }));
	api.reportWorkflowStage.mockImplementation(async () => {
		current = { ...created, status: "failed" };
		return current;
	});

	render(
		<WorkflowRunControls
			workflowId="wf-1"
			graph={initial}
			focus={() => undefined}
			onActiveChange={() => undefined}
			generate={async () => undefined}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: /逐步运行/ }));
	await waitFor(() => expect(api.reportWorkflowStage).toHaveBeenCalled());
	expect(api.reportWorkflowStage).toHaveBeenCalledWith(
		"run-1",
		"stage-first",
		expect.objectContaining({ status: "failed", candidateCount: 0 }),
	);
});

it("confirms the selected candidate and cancels the remaining stages", async () => {
	const awaitingRun = run({
		status: "awaiting",
		stages: [stage({ status: "awaiting", candidateCount: 2 })],
	});
	api.useWorkflowRun.mockImplementation(() => ({ data: awaitingRun, mutate: vi.fn() }));
	api.confirmWorkflowStage.mockResolvedValue({ ...awaitingRun, status: "completed" });

	const graph: WorkflowGraph = {
		...initial,
		nodes: initial.nodes.map((node) =>
			node.id === "first" ? { ...node, data: { ...node.data, selectedCandidate: 1 } } : node,
		),
	};

	render(
		<WorkflowRunControls
			workflowId="wf-1"
			graph={graph}
			focus={() => undefined}
			onActiveChange={() => undefined}
			generate={async () => undefined}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "使用所选并完成" }));
	await waitFor(() =>
		expect(api.confirmWorkflowStage).toHaveBeenCalledWith("run-1", "stage-first", 1),
	);
	cleanup();

	api.useWorkflowRun.mockImplementation(() => ({
		data: run({ status: "running", stages: [stage({})] }),
		mutate: vi.fn(),
	}));
	api.cancelWorkflowRun.mockResolvedValue({ ...run({}), status: "cancelled" });
	render(
		<WorkflowRunControls
			workflowId="wf-1"
			graph={initial}
			focus={() => undefined}
			onActiveChange={() => undefined}
			generate={async () => undefined}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: /停止后续步骤/ }));
	await waitFor(() => expect(api.cancelWorkflowRun).toHaveBeenCalledWith("run-1"));
});

it("shows persisted run history and can reopen a previous run", async () => {
	const previous = run({ id: "run-previous", status: "completed" });
	api.useWorkflowRuns.mockReturnValue({ data: { runs: [previous] }, mutate: vi.fn() });
	api.useWorkflowRun.mockImplementation((id: string | null) => ({
		data: id === previous.id ? previous : undefined,
		mutate: vi.fn(),
	}));
	render(
		<WorkflowRunControls
			workflowId="wf-1"
			graph={initial}
			focus={() => undefined}
			onActiveChange={() => undefined}
			generate={async () => undefined}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
	expect(screen.getByText("已完成")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: /2026/ }));
	await waitFor(() => expect(screen.getByText("所有步骤已确认完成")).toBeInTheDocument());
});

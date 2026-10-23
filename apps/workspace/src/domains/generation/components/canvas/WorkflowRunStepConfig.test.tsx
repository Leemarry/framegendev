import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkflowGraph } from "../../lib/workflow-schema-v4";
import { WorkflowRunStepConfig } from "./WorkflowRunStepConfig";

vi.mock("../GenerationModelSelect", () => ({
	GenerationModelSelect: ({
		kind,
		onChange,
	}: {
		kind: string;
		onChange: (option: {
			id: string;
			label: string;
			params: unknown[];
			provider: string;
			supportsReferenceUrls: boolean;
		}) => void;
	}) => (
		<button
			type="button"
			onClick={() =>
				onChange({
					id: "model-x",
					label: "模型 X",
					params: [],
					provider: "测试",
					supportsReferenceUrls: false,
				})
			}
		>
			选择模型 {kind}
		</button>
	),
}));

vi.mock("./WorkflowNodeSettings", () => ({
	configWithModel: (config: Record<string, unknown>, option: { id: string }) => ({
		...config,
		modelId: option.id,
	}),
	WorkflowNodeParamFields: () => null,
}));

afterEach(cleanup);

const graph = (nodes: WorkflowGraph["nodes"]): WorkflowGraph =>
	({
		edges: [],
		nodes,
		schemaVersion: 4,
		viewport: { x: 0, y: 0, zoom: 1 },
	}) as WorkflowGraph;

const textNode = (config?: Record<string, unknown>) =>
	({
		id: "text-1",
		type: "textNode",
		position: { x: 0, y: 0 },
		data: { label: "写台词", config },
	}) as WorkflowGraph["nodes"][number];

describe("WorkflowRunStepConfig", () => {
	it("lists generation steps and writes the selected model back to the node", () => {
		const onConfigChange = vi.fn();
		const onFocus = vi.fn();
		render(
			<WorkflowRunStepConfig
				graph={graph([textNode({ params: {} })])}
				onConfigChange={onConfigChange}
				onFocus={onFocus}
			/>,
		);

		expect(screen.getByText("1. 写台词")).toBeInTheDocument();
		expect(screen.getByText("未选模型")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "选择模型 text" }));
		expect(onConfigChange).toHaveBeenCalledWith("text-1", { modelId: "model-x", params: {} });

		fireEvent.click(screen.getByRole("button", { name: "定位节点" }));
		expect(onFocus).toHaveBeenCalledWith("text-1");
	});

	it("shows an empty hint when the canvas has no generation step", () => {
		render(<WorkflowRunStepConfig graph={graph([])} onConfigChange={vi.fn()} onFocus={vi.fn()} />);

		expect(screen.getByText("画布还没有可配置的生成步骤。")).toBeInTheDocument();
	});
});

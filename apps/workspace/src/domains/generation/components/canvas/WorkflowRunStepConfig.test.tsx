import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowGraph } from "../../lib/workflow-schema-v4";
import { WorkflowRunStepConfig } from "./WorkflowRunStepConfig";

const mocks = vi.hoisted(() => ({
	deleteGenerationPresetRequest: vi.fn(),
	getGenerationModels: vi.fn(),
	listGenerationPresets: vi.fn(),
	putGenerationPreset: vi.fn(),
}));

vi.mock("../../api/generation-presets", () => ({
	deleteGenerationPresetRequest: mocks.deleteGenerationPresetRequest,
	generationPresetListKey: (projectId: string, kind: string) => [
		"generation-presets",
		projectId,
		kind,
	],
	listGenerationPresets: mocks.listGenerationPresets,
	putGenerationPreset: mocks.putGenerationPreset,
}));

vi.mock("@/domains/generation/api/generation", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/generation/api/generation")>()),
	getGenerationModels: mocks.getGenerationModels,
}));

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

afterEach(() => {
	cleanup();
	localStorage.clear();
});

beforeEach(() => {
	mocks.deleteGenerationPresetRequest.mockReset();
	mocks.getGenerationModels.mockReset();
	mocks.listGenerationPresets.mockReset();
	mocks.putGenerationPreset.mockReset();
	mocks.getGenerationModels.mockResolvedValue({
		families: [],
		models: [],
		providers: [],
		routes: [
			{
				adapter: "test.image",
				async: false,
				configured: true,
				docUrl: "",
				familyId: "custom-token6688image",
				id: "custom-token6688image-7c87ffa995a0b924b397b0fc",
				kind: "image",
				label: "测试图片模型",
				model: "gpt-image-2.5-flare",
				params: [],
				provider: "custom-token6688image",
				status: "available",
				supportsReferenceUrls: false,
				versionId: "custom-token6688image",
			},
		],
		versions: [],
	});
	mocks.listGenerationPresets.mockResolvedValue([
		{
			id: "preset-1",
			kind: "image",
			name: "旧预设",
			payload: {
				params: { style: "noir" },
				routeId: "custom-gy-7c87ffa995a0b924b397b0fc",
				version: 1,
			},
			projectId: "project-a",
		},
	]);
	mocks.putGenerationPreset.mockResolvedValue({});
});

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

const imageGenerationNode = (config?: Record<string, unknown>) =>
	({
		id: "image-1",
		type: "imageGeneration",
		position: { x: 0, y: 0 },
		data: { label: "生成图片", config },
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

	it("applies and saves generation presets for a run step", async () => {
		const onConfigChange = vi.fn();
		render(
			<WorkflowRunStepConfig
				graph={graph([
					imageGenerationNode({
						modelId: "custom-token6688image-7c87ffa995a0b924b397b0fc",
						params: { duration: 5 },
					}),
				])}
				onConfigChange={onConfigChange}
				onFocus={vi.fn()}
				projectId="project-a"
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		expect(await screen.findByText("旧预设")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "应用预设 旧预设" }));
		expect(onConfigChange).toHaveBeenCalledWith("image-1", {
			modelId: "custom-token6688image-7c87ffa995a0b924b397b0fc",
			params: { duration: 5, style: "noir" },
		});

		fireEvent.click(screen.getByRole("button", { name: "生成预设" }));
		fireEvent.change(screen.getByLabelText("预设名称"), { target: { value: "新预设" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));

		await waitFor(() =>
			expect(mocks.putGenerationPreset).toHaveBeenCalledWith(
				"project-a",
				expect.objectContaining({
					kind: "image",
					name: "新预设",
					payload: expect.objectContaining({
						params: { duration: 5 },
						routeId: "custom-token6688image-7c87ffa995a0b924b397b0fc",
					}),
				}),
			),
		);
	});

	it("shows an empty hint when the canvas has no generation step", () => {
		render(<WorkflowRunStepConfig graph={graph([])} onConfigChange={vi.fn()} onFocus={vi.fn()} />);

		expect(screen.getByText("画布还没有可配置的生成步骤。")).toBeInTheDocument();
	});
});

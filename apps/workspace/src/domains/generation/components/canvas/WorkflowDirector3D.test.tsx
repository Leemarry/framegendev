import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowDirector3D } from "./WorkflowDirector3D";
import {
	createDirectorDocument,
	createDirectorObject,
	recordDirectorFrame,
} from "../../lib/workflow-director";
import {
	emptyWorkflowGraphV4,
	getDefaultHandles,
	type WorkflowNode,
} from "../../lib/workflow-schema-v4";

vi.mock("./WorkflowNodeSettings", () => ({ WorkflowNodeSettings: () => null }));
vi.mock("@/domains/documents/components/GenerationModalShell", () => ({
	GenerationModalShell: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../../lib/workflow-director-render", () => ({
	createDirectorStage: (_canvas: unknown, document: ReturnType<typeof createDirectorDocument>) => {
		let camera = document.camera;
		let objects = document.objects;
		return {
			controls: { addEventListener: vi.fn() },
			resize: vi.fn(),
			dispose: vi.fn(),
			draw: vi.fn(),
			sample: (time: number, planId = document.selectedPlanId) => {
				const frame = document.plans
					.find((p) => p.id === planId)
					?.frames.find((f) => f.time === time);
				camera = frame?.camera ?? document.camera;
				objects = document.objects.map((o) => ({ ...o, ...frame?.objects[o.id] }));
			},
			setCamera: vi.fn(),
			view: () => camera,
			snapshot: () => objects,
			capture: async () => new Blob(["png"], { type: "image/png" }),
		};
	},
	renderDirectorVideo: vi.fn(),
}));
const node: WorkflowNode = {
	id: "director",
	type: "director3D",
	position: { x: 0, y: 0 },
	data: { label: "导演台", handles: getDefaultHandles("director3D") },
};
afterEach(cleanup);
const props = {
	node,
	graph: emptyWorkflowGraphV4(),
	projectId: "project",
	documentId: "doc",
	workflowId: "workflow",
	onChange: vi.fn(),
	onAssets: vi.fn(),
	onClose: vi.fn(),
};

describe("director editor", () => {
	it("edits the selected later frame without resetting its time or changing the first pose", () => {
		let document = createDirectorDocument();
		document.objects.push(createDirectorObject("mannequin"));
		document = recordDirectorFrame(document, 0);
		document.objects[0].pose.rightElbow = [-1, 0, 0];
		document = recordDirectorFrame(document, 2);
		document.plans[0].frames[1].easing = "linear";
		const frameId = document.plans[0].frames[1].id;
		const onChange = vi.fn();
		render(
			<WorkflowDirector3D
				{...props}
				onChange={onChange}
				node={{ ...node, data: { ...node.data, config: { params: { director: document } } } }}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "镜头 2 · 2.00s" }));
		expect(screen.getByLabelText("关节旋转（弧度） X")).toHaveValue(-1);
		fireEvent.change(screen.getByLabelText("关节旋转（弧度） X"), { target: { value: "-1.5" } });
		fireEvent.change(screen.getByLabelText("视角 FOV"), { target: { value: "65" } });
		const saved = onChange.mock.lastCall?.[0].params.director;
		expect(saved.plans[0].frames).toHaveLength(2);
		expect(saved.plans[0].frames[1]).toMatchObject({
			id: frameId,
			time: 2,
			easing: "linear",
			camera: { fov: 65 },
		});
		expect(saved.plans[0].frames[1].objects[document.objects[0].id].pose.rightElbow).toEqual([
			-1.5, 0, 0,
		]);
		expect(
			saved.plans[0].frames[0].objects[document.objects[0].id].pose.rightElbow,
		).toBeUndefined();
		expect(screen.getByLabelText("导演台时间轴")).toHaveValue("2");
		fireEvent.click(screen.getByRole("button", { name: "镜头 1 · 0.00s" }));
		expect(screen.getByLabelText("关节旋转（弧度） X")).toHaveValue(0);
	});
	it("preserves a saved scene on open and persists a negative joint pose with its frame", async () => {
		const document = createDirectorDocument();
		document.objects.push(createDirectorObject("mannequin"));
		const onChange = vi.fn();
		const config = { modelId: "keep-model", params: { director: document, temperature: 0.5 } };
		render(
			<WorkflowDirector3D
				{...props}
				onChange={onChange}
				node={{ ...node, data: { ...node.data, config } }}
			/>,
		);
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.change(screen.getByLabelText("关节旋转（弧度） X"), { target: { value: "-1.2" } });
		await waitFor(() => expect(onChange).toHaveBeenCalled());
		expect(onChange.mock.lastCall?.[0].params.director.objects[0].pose.rightElbow).toEqual([
			-1.2, 0, 0,
		]);
		fireEvent.click(screen.getByRole("button", { name: "添加关键帧" }));
		const saved = onChange.mock.lastCall?.[0];
		expect(saved.modelId).toBe("keep-model");
		expect(saved.params.temperature).toBe(0.5);
		expect(
			saved.params.director.plans[0].frames[0].objects[document.objects[0].id].pose.rightElbow,
		).toEqual([-1.2, 0, 0]);
	});
	it("rejects malformed imported JSON and retains the original document", () => {
		const onChange = vi.fn();
		render(<WorkflowDirector3D {...props} onChange={onChange} />);
		fireEvent.click(screen.getByRole("button", { name: "场景 JSON 导入 / 导出" }));
		fireEvent.change(screen.getByLabelText("导演台场景 JSON"), {
			target: { value: '{"version":900}' },
		});
		fireEvent.click(screen.getByRole("button", { name: "校验并应用" }));
		expect(screen.getByRole("alert")).toHaveTextContent("不支持的导演台版本");
		expect(onChange).not.toHaveBeenCalled();
	});
});

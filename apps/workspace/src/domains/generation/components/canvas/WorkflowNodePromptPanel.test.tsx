import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowNodePromptPanel } from "./WorkflowNodePromptPanel";
import type { WorkflowEdge, WorkflowNode } from "../../lib/workflow-schema-v4";

/**
 * 模型目录固定成两份：图片一个有比例/分辨率参数，视频一个带秒数参数。
 * 面板只从目录里取 `kind` 对应的选项，因此这里同时覆盖「有专属控件」和「没有」两种。
 */
const { catalog } = vi.hoisted(() => ({
	catalog: {
		families: [{ id: "fam-image", label: "Seedream", kind: "image" }],
		versions: [],
		providers: [],
		models: [],
		routes: [
			{
				id: "route-image",
				familyId: "fam-image",
				versionId: "ver-image",
				label: "Seedream 4.0",
				kind: "image",
				provider: "volcengine",
				model: "seedream-4",
				adapter: "volcengine",
				docUrl: "",
				async: false,
				supportsReferenceUrls: true,
				status: "available",
				params: [
					{
						name: "aspectRatio",
						label: "比例",
						type: "select",
						options: [
							{ label: "1:1", value: "1:1" },
							{ label: "16:9", value: "16:9" },
						],
					},
					{
						name: "resolution",
						label: "分辨率",
						type: "select",
						options: [
							{ label: "2K", value: "2K" },
							{ label: "4K", value: "4K" },
						],
					},
				],
			},
			{
				id: "route-video",
				familyId: "fam-video",
				versionId: "ver-video",
				label: "Seedance",
				kind: "video",
				provider: "volcengine",
				model: "seedance",
				adapter: "volcengine",
				docUrl: "",
				async: true,
				supportsReferenceUrls: true,
				status: "available",
				params: [
					{
						name: "aspectRatio",
						label: "比例",
						type: "select",
						options: [{ label: "16:9", value: "16:9" }],
					},
					{
						name: "duration",
						label: "秒数",
						type: "select",
						options: [{ label: "5秒", value: "5s" }],
					},
				],
			},
		],
	},
}));

vi.mock("@/domains/generation/hooks/useLocalTextAgents", () => ({
	useLocalTextAgents: () => ({ agents: [], isLoading: false, error: undefined, refresh: vi.fn() }),
}));

vi.mock("swr", () => ({
	default: () => ({
		data: catalog,
		error: undefined,
		isLoading: false,
		mutate: vi.fn(),
	}),
}));

afterEach(cleanup);

const makeNode = (type: string, data: Partial<WorkflowNode["data"]> = {}): WorkflowNode => ({
	id: `${type}-1`,
	type,
	position: { x: 0, y: 0 },
	data: { label: "测试节点", handles: [], config: {}, ...data },
});

const makeEdge = (id: string, source: string): WorkflowEdge => ({
	id,
	source,
	sourceHandle: "output",
	target: "node-1",
	targetHandle: "in",
});

type PanelProps = React.ComponentProps<typeof WorkflowNodePromptPanel>;

function renderPanel({
	node,
	kind,
	prompt = "",
	references = [],
	config = {},
	onConfigChange = vi.fn(),
	onPromptChange = vi.fn(),
	onDisconnect = vi.fn(),
	onGenerate = vi.fn(),
}: {
	node?: WorkflowNode;
	kind: PanelProps["kind"];
	prompt?: string;
	references?: PanelProps["references"];
	config?: PanelProps["config"];
	onConfigChange?: PanelProps["onConfigChange"];
	onPromptChange?: (value: string) => void;
	onDisconnect?: (edgeId: string) => void;
	onGenerate?: () => void;
}) {
	return render(
		<WorkflowNodePromptPanel
			node={node ?? makeNode(kind)}
			kind={kind}
			config={config}
			prompt={prompt}
			references={references}
			generationLocked={false}
			imageCount={0}
			onConfigChange={onConfigChange}
			onPromptChange={onPromptChange}
			onDisconnect={onDisconnect}
			onGenerate={onGenerate}
			onExpandPrompt={vi.fn()}
		/>,
	);
}

describe("WorkflowNodePromptPanel", () => {
	it("shows the model picker and the kind's submit copy", () => {
		renderPanel({ kind: "image", config: { modelId: "route-image" } });

		expect(screen.getByRole("button", { name: "生成模型" })).toBeTruthy();
		expect(screen.getByText("生成图片")).toBeTruthy();
	});

	it("summarises ratio and 画幅 on the generation settings trigger for image", () => {
		renderPanel({ kind: "image", config: { modelId: "route-image" } });

		// 路由没声明默认值时取第一个候选（1:1），画幅取官方的 2K 缺省。
		expect(screen.getByRole("button", { name: "生成设置" })).toHaveTextContent("1:1 · 2K");
	});

	it("opens the dropdown with 画幅 and 比例 for image generation", () => {
		renderPanel({ kind: "image", config: { modelId: "route-image" } });
		fireEvent.click(screen.getByRole("button", { name: "生成设置" }));

		expect(screen.getByLabelText("图片画幅")).toBeTruthy();
		expect(screen.getByRole("button", { name: "比例 16:9" })).toBeTruthy();
	});

	it("opens the dropdown with 时长 and 比例 for video generation", () => {
		renderPanel({ kind: "video", config: { modelId: "route-video" } });
		fireEvent.click(screen.getByRole("button", { name: "生成设置" }));

		expect(screen.getByLabelText("视频时长")).toBeTruthy();
		expect(screen.getByRole("button", { name: "比例 16:9" })).toBeTruthy();
		// 该模型没有声明分辨率，就不能凭空给一个空下拉。
		expect(screen.queryByRole("group", { name: "清晰度" })).toBeNull();
		expect(screen.queryByLabelText("视频生成模式")).toBeNull();
	});

	it("keeps the generation settings dropdown before a model is configured", () => {
		renderPanel({ kind: "video" });

		expect(screen.getByRole("button", { name: "生成设置" })).toHaveTextContent("生成设置");
	});

	it("keeps submit disabled until both a prompt and a model are present", () => {
		const { unmount } = renderPanel({ kind: "image", prompt: "一只猫" });
		expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(
			true,
		);
		unmount();

		renderPanel({ kind: "image", prompt: "一只猫", config: { modelId: "route-image" } });
		expect((screen.getByRole("button", { name: "生成图片" }) as HTMLButtonElement).disabled).toBe(
			false,
		);
	});

	// 文本节点的输入框是「对 AI 说的话」，节点里是「AI 写好的正文」，两者不能是同一个值。
	it("文本节点的输入框不镜像节点正文，空草稿不能提交", () => {
		const onGenerate = vi.fn();
		renderPanel({
			kind: "text",
			prompt: "这是上一轮已经生成好的正文",
			config: { modelId: "route-image" },
			onGenerate,
		});

		const composer = screen.getByLabelText(
			"写下你想讲的故事、场景或角色设定。例如：一个来自未来的机器人，在城市屋顶看星星。",
		);
		expect(composer.textContent ?? "").toBe("");

		const submit = screen.getByRole("button", { name: "生成文本" });
		expect(submit).toHaveProperty("disabled", true);
		fireEvent.click(submit);
		expect(onGenerate).not.toHaveBeenCalled();
	});

	it("runs the generation callback from the submit button", () => {
		const onGenerate = vi.fn();
		renderPanel({
			kind: "image",
			prompt: "一张海报",
			config: { modelId: "route-image" },
			onGenerate,
		});

		fireEvent.click(screen.getByRole("button", { name: "生成图片" }));
		expect(onGenerate).toHaveBeenCalledTimes(1);
	});

	it("lists connected references with their order and removes them by edge id", () => {
		const onDisconnect = vi.fn();
		renderPanel({
			kind: "image",
			config: { modelId: "route-image" },
			references: [
				{
					edge: makeEdge("edge-a", "image-1"),
					label: "图片节点",
					output: { dataType: "IMAGE", value: "/media/a.png" },
				},
				{ edge: makeEdge("edge-b", "text-1"), label: "文本节点" },
			],
			onDisconnect,
		});

		expect(screen.getByLabelText("引用素材")).toBeTruthy();
		expect(screen.getByText("文本节点")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "删除引用 2" }));
		expect(onDisconnect).toHaveBeenCalledWith("edge-b");
	});

	it("reports the previous failure without faking a result", () => {
		renderPanel({
			kind: "image",
			config: { modelId: "route-image" },
			node: makeNode("imageGeneration", {
				status: "failed",
				error: "额度不足",
				config: { modelId: "route-image" },
			}),
		});

		expect(screen.getByText("额度不足")).toBeTruthy();
	});
});

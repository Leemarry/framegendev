import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerationTask } from "@/domains/generation/api/generation";
import { getGenerationLogs } from "@/domains/generation/api/generation";
import { getProjects } from "@/domains/projects/api/projects";
import { GenerationLogsPanel } from "./GenerationLogsPanel";

vi.mock("@/domains/generation/api/generation", () => ({
	generationLogsQueryKey: ["/generation/tasks", "logs"],
	getGenerationLogs: vi.fn(),
}));

vi.mock("@/domains/projects/api/projects", () => ({
	projectsKey: "projects",
	getProjects: vi.fn(),
}));

const makeTask = (overrides: Partial<GenerationTask> = {}): GenerationTask => ({
	id: "generation-1",
	kind: "image",
	routeId: "route-image",
	familyId: "family",
	versionId: "version",
	provider: "custom-provider",
	modelId: "model-id",
	model: "model-name",
	prompt: "测试提示词",
	projectId: "project-1",
	referenceUrls: [],
	referenceAssetIds: [],
	params: { aspectRatio: "16:9", quality: "high" },
	status: "completed",
	message: "生成成功",
	assets: [{ kind: "image", url: "https://example.com/result.png", title: "结果图" }],
	usage: {
		inputTokens: 0,
		outputTokens: 0,
		totalTokens: 0,
		reasoningTokens: 0,
		cachedTokens: 0,
	},
	createdAt: "2026-10-27T08:00:00Z",
	updatedAt: "2026-10-27T08:00:05Z",
	retryCount: 0,
	...overrides,
});

const renderPanel = () =>
	render(
		<SWRConfig
			value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}
		>
			<GenerationLogsPanel />
		</SWRConfig>,
	);

describe("GenerationLogsPanel", () => {
	afterEach(cleanup);

	beforeEach(() => {
		vi.mocked(getGenerationLogs).mockResolvedValue({ tasks: [makeTask()] });
		vi.mocked(getProjects).mockResolvedValue({
			projects: [{ id: "project-1", name: "测试项目" }],
		} as never);
	});

	it("lists generation requests with prompt, project, model and result count", async () => {
		renderPanel();

		expect(await screen.findByText("测试提示词")).toBeTruthy();
		expect(await screen.findByText("测试项目")).toBeTruthy();
		expect(screen.getByText(/custom-provider \/ model-name/)).toBeTruthy();
		expect(screen.getByText("成功")).toBeTruthy();
		expect(screen.getByText("1 个结果")).toBeTruthy();
	});

	it("filters logs by prompt or model", async () => {
		renderPanel();
		await screen.findByText("测试提示词");

		fireEvent.change(screen.getByRole("textbox", { name: "搜索生成日志" }), {
			target: { value: "不存在的提示词" },
		});

		expect(screen.queryByText("测试提示词")).toBeNull();
		expect(screen.getByText("没有匹配的生成日志")).toBeTruthy();
	});

	it("opens the request and response JSON for one log", async () => {
		renderPanel();
		fireEvent.click(await screen.findByRole("button", { name: /测试提示词/ }));

		expect(await screen.findByText("生成日志详情")).toBeTruthy();
		expect(screen.getByText("请求 JSON")).toBeTruthy();
		expect(screen.getByText(/"aspectRatio": "16:9"/)).toBeTruthy();
		expect(screen.getByText("响应 JSON")).toBeTruthy();
		expect(screen.getByText(/"url": "https:\/\/example.com\/result.png"/)).toBeTruthy();
	});
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import type { AgentBackendsPayload } from "@/api/types/agent";

const backendsPayload: AgentBackendsPayload = {
	backends: [
		{
			id: "codex",
			name: "Codex",
			command: "codex-acp",
			description: "默认后端。",
			isBuiltin: true,
		},
		{
			id: "dsh",
			name: "DeepSeek Harness",
			command: "dsh-acp",
			description: "本地 DeepSeek 后端。",
			isBuiltin: true,
		},
	],
	activeId: "codex",
};

const getAgentBackends = vi.fn();
const setActiveAgentBackend = vi.fn();
const getAgentBackendHealth = vi.fn();
const mutateGlobal = vi.hoisted(() => vi.fn());

vi.mock("swr", async (importOriginal) => {
	const actual = await importOriginal<typeof import("swr")>();
	// 只替换全局 mutate：组件仍要用真实的 useSWR/SWRConfig。
	return { ...actual, useSWRConfig: () => ({ mutate: mutateGlobal }) };
});

vi.mock("@/domains/agent/api/agent", () => ({
	agentBackendsKey: "/agent/backends",
	agentBackendHealthKey: (id: string) => `/agent/backends/${id}/health`,
	getAgentBackends: () => getAgentBackends(),
	getAgentBackendHealth: (id: string) => getAgentBackendHealth(id),
	setActiveAgentBackend: (id: string) => setActiveAgentBackend(id),
	isAgentRuntimeConfigKey: (key: unknown) =>
		typeof key === "string" && key.endsWith("/agent/runtime-config"),
}));

const success = vi.fn();
const error = vi.fn();

vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({ success, error }),
}));

/** 每个用例独立 SWR 缓存，避免切换结果串到下一个用例。 */
const renderSection = async () => {
	const { AgentBackendSection } = await import("./AgentBackendSection");
	return render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<AgentBackendSection />
		</SWRConfig>,
	);
};

describe("AgentBackendSection", () => {
	beforeEach(() => {
		getAgentBackends.mockResolvedValue(backendsPayload);
		setActiveAgentBackend.mockResolvedValue({ ...backendsPayload, activeId: "dsh" });
		getAgentBackendHealth.mockResolvedValue({
			id: "codex",
			state: "ok",
			summary: "可用",
			checks: [{ name: "模型", status: "ok", detail: "当前 deepseek-v4.1-flash，共 3 个可选" }],
		});
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("marks the active backend and lists every configured backend", async () => {
		await renderSection();

		expect(await screen.findByText("DeepSeek Harness")).toBeTruthy();
		expect(screen.getByTestId("agent-backend-option-codex").getAttribute("aria-pressed")).toBe(
			"true",
		);
		expect(screen.getByTestId("agent-backend-option-dsh").getAttribute("aria-pressed")).toBe(
			"false",
		);
		expect(screen.getByText("已选择")).toBeTruthy();
	});

	it("switches backend on click and reports success", async () => {
		await renderSection();

		fireEvent.click(await screen.findByTestId("agent-backend-option-dsh"));

		await waitFor(() => expect(setActiveAgentBackend).toHaveBeenCalledWith("dsh"));
		await waitFor(() => expect(success).toHaveBeenCalled());
		expect(error).not.toHaveBeenCalled();
	});

	it("shows and selects the CodeBuddy CLI backend returned by the server", async () => {
		const payload: AgentBackendsPayload = {
			...backendsPayload,
			backends: [
				...backendsPayload.backends,
				{
					id: "codebuddy",
					name: "CodeBuddy CLI",
					command: "codebuddy --acp",
					description: "腾讯 CodeBuddy CLI Agent（需单独登录，可使用相同账号）。",
					isBuiltin: true,
				},
			],
		};
		getAgentBackends.mockResolvedValue(payload);
		setActiveAgentBackend.mockResolvedValue({ ...payload, activeId: "codebuddy" });
		await renderSection();

		const option = await screen.findByTestId("agent-backend-option-codebuddy");
		expect(option.textContent).toContain("CodeBuddy CLI");
		fireEvent.click(option);
		await waitFor(() => expect(setActiveAgentBackend).toHaveBeenCalledWith("codebuddy"));
		await waitFor(() => expect(option.getAttribute("aria-pressed")).toBe("true"));
	});

	it("does not call the API when clicking the already active backend", async () => {
		await renderSection();

		fireEvent.click(await screen.findByTestId("agent-backend-option-codex"));

		expect(setActiveAgentBackend).not.toHaveBeenCalled();
	});

	it("surfaces a switch failure instead of silently ignoring it", async () => {
		setActiveAgentBackend.mockRejectedValue(new Error("unknown agent backend"));
		await renderSection();

		fireEvent.click(await screen.findByTestId("agent-backend-option-dsh"));

		await waitFor(() => expect(error).toHaveBeenCalled());
		expect(success).not.toHaveBeenCalled();
	});

	it("shows the self-check result for the active backend", async () => {
		await renderSection();

		await waitFor(() => expect(getAgentBackendHealth).toHaveBeenCalledWith("codex"));
		expect(await screen.findByTestId("agent-backend-health")).toBeTruthy();
		expect(screen.getByText(/自检：可用/)).toBeTruthy();
	});

	it("explains why the self-check failed and how to fix it", async () => {
		getAgentBackendHealth.mockResolvedValue({
			id: "codex",
			state: "error",
			summary: "不可用：凭据 未通过",
			checks: [
				{ name: "启动器", status: "ok", detail: "C:\\dsh.cmd" },
				{
					name: "凭据",
					status: "error",
					detail: "SUB2API_API_KEY：缺失",
					hint: "在 DSH 应用的 Models 页面保存 SUB2API_API_KEY，或设置同名环境变量后重启后端。",
				},
			],
		});
		await renderSection();

		expect(await screen.findByText(/自检：不可用/)).toBeTruthy();
		expect(screen.getByText(/SUB2API_API_KEY：缺失/)).toBeTruthy();
		expect(screen.getByText(/→ 在 DSH 应用的 Models 页面保存/)).toBeTruthy();
	});

	it("re-checks the backend and refreshes the chat model list together", async () => {
		await renderSection();

		await screen.findByTestId("agent-backend-health");
		fireEvent.click(screen.getAllByText("重新检测")[0]);

		await waitFor(() => expect(mutateGlobal).toHaveBeenCalled());
		const [filter, , options] = mutateGlobal.mock.calls.find(([key]) => typeof key === "function")!;
		expect(mutateGlobal).toHaveBeenCalledWith("/generation/text-agents");
		expect(typeof filter).toBe("function");
		expect((filter as (key: unknown) => boolean)("/projects/p1/agent/runtime-config")).toBe(true);
		expect(options).toEqual({ revalidate: true });
	});

	it("refreshes the chat model list after switching backend", async () => {
		await renderSection();

		fireEvent.click(await screen.findByTestId("agent-backend-option-dsh"));

		await waitFor(() => expect(setActiveAgentBackend).toHaveBeenCalledWith("dsh"));
		await waitFor(() => expect(mutateGlobal).toHaveBeenCalled());
	});
});

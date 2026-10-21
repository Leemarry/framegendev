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

vi.mock("@/domains/agent/api/agent", () => ({
	agentBackendsKey: "/agent/backends",
	getAgentBackends: () => getAgentBackends(),
	setActiveAgentBackend: (id: string) => setActiveAgentBackend(id),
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
		expect(screen.getByText("使用中")).toBeTruthy();
	});

	it("switches backend on click and reports success", async () => {
		await renderSection();

		fireEvent.click(await screen.findByTestId("agent-backend-option-dsh"));

		await waitFor(() => expect(setActiveAgentBackend).toHaveBeenCalledWith("dsh"));
		await waitFor(() => expect(success).toHaveBeenCalled());
		expect(error).not.toHaveBeenCalled();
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
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentRuntimeConfigPayload } from "@/domains/agent/api/agent";

const testState = vi.hoisted(() => ({
	activeBackendId: "codex",
	runAgentPrompt: vi.fn(),
	runtimeConfig: {
		model: {
			configId: "model",
			currentValue: "volc/glm-5.2",
			options: [
				{ name: "OpenCode Zen/Big Pickle", value: "opencode/big-pickle" },
				{ name: "Volcano Engine (Agent Plan)/glm-5.2", value: "volc/glm-5.2" },
			],
		},
		permission: {
			configId: "permission",
			currentValue: "build",
			options: [{ name: "build", value: "build" }],
		},
		speed: {
			configId: "service_tier",
			currentValue: "fast",
			options: [
				{ name: "Standard", value: "standard" },
				{ name: "Fast", value: "fast" },
			],
			source: "configOption",
		},
	} as AgentRuntimeConfigPayload | undefined,
	runtimeConfigError: null as unknown,
	runtimeIsValidating: false,
	runtimeMutate: vi.fn(),
	runtimeSWRKey: undefined as unknown,
	runtimeSWRConfig: undefined as { shouldRetryOnError?: boolean } | undefined,
	setSettingsTab: vi.fn(),
	livePlanProps: undefined as { isRunning: boolean; messages: Array<{ id: string }> } | undefined,
	skillItems: [] as Array<{ name: string; title: string; description: string }>,
}));

const attachmentMock = vi.hoisted(() => ({ readAgentAttachment: vi.fn() }));

vi.mock("@/domains/agent/components/chat/AgentAttachments", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("@/domains/agent/components/chat/AgentAttachments")>();
	return { ...actual, readAgentAttachment: attachmentMock.readAgentAttachment };
});

vi.mock("swr", () => ({
	default: (
		key: string | readonly string[] | null,
		_fetcher?: unknown,
		config?: { shouldRetryOnError?: boolean },
	) => {
		if ((Array.isArray(key) ? key[0] : key)?.endsWith("/runtime-config")) {
			testState.runtimeSWRConfig = config;
			testState.runtimeSWRKey = key;
			return {
				data: testState.runtimeConfig,
				error: testState.runtimeConfigError,
				isLoading: false,
				isValidating: testState.runtimeIsValidating,
				mutate: testState.runtimeMutate,
			};
		}
		if (key === "/agent/backends") {
			return {
				data: {
					activeId: testState.activeBackendId,
					backends: [],
				},
				error: null,
				isLoading: false,
			};
		}
		if (key === "/skills") {
			return { data: testState.skillItems, error: null, isLoading: false };
		}
		return { data: undefined, error: null, isLoading: false };
	},
	mutate: vi.fn(),
}));

vi.mock("@/lib/stores/settings", () => ({
	useSettingsNavigationStore: (selector: (state: unknown) => unknown) =>
		selector({ activeTab: "appearance", setActiveTab: testState.setSettingsTab }),
}));

vi.mock("@/domains/agent/components/chat/AgentChatComposerForm", () => ({
	AgentChatComposerForm: ({
		composerRef,
		isRuntimeConfigLoading,
		onModelChange,
		onOpenRuntimeSettings,
		onRetryRuntimeConfig,
		onRunPrompt,
		onSopModeChange,
		reasoningValue,
		runtimeConfig,
		runtimeConfigErrorMessage,
		selectedModel,
		speedValue,
		sopMode,
		sopAvailable,
	}: {
		composerRef: { current: unknown };
		isRuntimeConfigLoading: boolean;
		onModelChange: (value: string) => void;
		onOpenRuntimeSettings: () => void;
		onRetryRuntimeConfig: () => void;
		onRunPrompt: () => void;
		onSopModeChange: (enabled: boolean) => void;
		reasoningValue: string;
		runtimeConfig?: { reasoning?: unknown };
		runtimeConfigErrorMessage: string;
		selectedModel: string;
		speedValue: string;
		sopMode: boolean;
		sopAvailable: boolean;
	}) => {
		composerRef.current = {
			clear: vi.fn(),
			focus: vi.fn(),
			getValue: () => ({
				displaySegments: [{ type: "text", text: "hello" }],
				displayText: "hello",
				references: [],
				text: "hello",
			}),
			seed: vi.fn(),
		};
		return (
			<div
				data-testid="composer-form"
				data-has-reasoning={runtimeConfig?.reasoning ? "true" : "false"}
				data-reasoning-value={reasoningValue}
				data-runtime-config-loading={isRuntimeConfigLoading ? "true" : "false"}
				data-runtime-error={runtimeConfigErrorMessage}
				data-selected-model={selectedModel}
				data-speed-value={speedValue}
				data-sop-mode={String(sopMode)}
				data-sop-available={String(sopAvailable)}
			>
				<button type="button" onClick={() => onModelChange("opencode/big-pickle")}>
					Select Big Pickle
				</button>
				<button type="button" onClick={onRunPrompt}>
					Run Prompt
				</button>
				<button type="button" onClick={() => onSopModeChange(!sopMode)}>
					Toggle SOP
				</button>
				{runtimeConfigErrorMessage ? (
					<>
						<button type="button" onClick={onRetryRuntimeConfig}>
							Retry runtime config
						</button>
						<button type="button" onClick={onOpenRuntimeSettings}>
							Open runtime settings
						</button>
					</>
				) : null}
			</div>
		);
	},
}));

vi.mock("@/domains/agent/components/AgentTimeline", () => ({
	AgentTimeline: () => <div data-testid="agent-timeline" />,
}));

vi.mock("@/domains/agent/components/chat/AgentLivePlan", () => ({
	AgentLivePlan: (props: { isRunning: boolean; messages: Array<{ id: string }> }) => {
		testState.livePlanProps = props;
		return <div data-testid="agent-live-plan" />;
	},
}));

vi.mock("@/domains/agent/components/PendingPermissionRequests", () => ({
	PendingPermissionRequests: () => null,
}));

vi.mock("@/domains/agent/lib/controller", () => ({
	runAgentPrompt: testState.runAgentPrompt,
	stopAgentRun: vi.fn(),
}));

const defaultRuntimeConfig = () => ({
	model: {
		configId: "model",
		currentValue: "volc/glm-5.2",
		options: [
			{ name: "OpenCode Zen/Big Pickle", value: "opencode/big-pickle" },
			{ name: "Volcano Engine (Agent Plan)/glm-5.2", value: "volc/glm-5.2" },
		],
	},
	permission: {
		configId: "permission",
		currentValue: "build",
		options: [{ name: "build", value: "build" }],
	},
	speed: {
		configId: "service_tier",
		currentValue: "fast",
		options: [
			{ name: "Standard", value: "standard" },
			{ name: "Fast", value: "fast" },
		],
		source: "configOption",
	},
});

const runtimeConfigWithOpenCodeThinkingFallback = (currentValue: string) => ({
	model: {
		configId: "model",
		currentValue,
		options: [
			{ name: "MediaGo/MiniMax M3", value: "mediago/MiniMax-M3" },
			{ name: "MediaGo/Qwen3.5 27B", value: "mediago/qwen3.5-27b" },
		],
	},
	permission: {
		configId: "permission",
		currentValue: "build",
		options: [{ name: "build", value: "build" }],
	},
	reasoning: {
		configId: "effort",
		currentValue: "thinking",
		options: [
			{ name: "None", value: "none" },
			{ name: "Thinking", value: "thinking" },
		],
		source: "opencodeThinkingFallback",
	},
});

const persistAgentState = (state: Record<string, unknown>) => {
	localStorage.setItem("agent-persistence.v1", JSON.stringify({ state, version: 1 }));
};

const persistedAgentState = () =>
	JSON.parse(localStorage.getItem("agent-persistence.v1") ?? "{}") as {
		state?: {
			runtimeConfigDefaults?: Record<string, string>;
			runtimeConfigByProject?: Record<string, Record<string, string>>;
		};
	};

const LocationProbe = () => {
	const location = useLocation();
	return <output data-testid="location-probe">{location.pathname}</output>;
};

const renderAgentChat = (AgentChat: (typeof import("./AgentChat"))["AgentChat"]) =>
	render(
		<MemoryRouter initialEntries={["/agent"]}>
			<AgentChat projectId="project-1" />
			<LocationProbe />
		</MemoryRouter>,
	);

describe("AgentChat runtime config persistence", () => {
	afterEach(() => {
		cleanup();
		localStorage.clear();
		testState.runAgentPrompt.mockReset();
		testState.runAgentPrompt.mockResolvedValue(undefined);
		testState.activeBackendId = "codex";
		testState.runtimeConfig = defaultRuntimeConfig();
		testState.runtimeConfigError = null;
		testState.runtimeIsValidating = false;
		testState.runtimeMutate.mockReset();
		testState.runtimeSWRConfig = undefined;
		testState.setSettingsTab.mockReset();
		testState.livePlanProps = undefined;
		testState.skillItems = [];
		attachmentMock.readAgentAttachment.mockReset();
		vi.resetModules();
	});

	it("keeps SOP mode scoped to the current session and sends the mode", async () => {
		testState.skillItems = [{ name: "sop", title: "任务计划与验收", description: "SOP" }];
		testState.runAgentPrompt.mockResolvedValue(undefined);
		const { AgentChat } = await import("./AgentChat");
		const { useAgentStore } = await import("@/domains/agent/stores");
		useAgentStore.setState({ sessionId: "sop-session", runtimeMode: "remote" });
		renderAgentChat(AgentChat);
		expect(screen.getByTestId("composer-form").dataset.sopAvailable).toBe("true");
		fireEvent.click(screen.getByText("Toggle SOP"));
		expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("true");
		fireEvent.click(screen.getByText("Run Prompt"));
		await waitFor(() =>
			expect(testState.runAgentPrompt).toHaveBeenCalledWith(
				"hello",
				expect.objectContaining({ sopMode: true }),
			),
		);
		useAgentStore.setState({ sessionId: "other-session" });
		await waitFor(() => expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("false"));
		useAgentStore.setState({ sessionId: "sop-session" });
		await waitFor(() => expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("true"));
		fireEvent.click(screen.getByText("Toggle SOP"));
		expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("false");
	});

	it("shows SOP after a successful automatic load and respects a later explicit disable", async () => {
		testState.skillItems = [{ name: "sop", title: "任务计划与验收", description: "SOP" }];
		const { AgentChat } = await import("./AgentChat");
		const { useAgentStore } = await import("@/domains/agent/stores");
		useAgentStore.getState().hydrateAgentChatState(
			[
				{
					id: "tool-sop",
					role: "assistant",
					kind: "tool",
					content: "",
					status: "complete",
					metadata: {
						toolName: "mcp__drama__load_skill",
						status: "completed",
						outputJson: { name: "sop", content: "SOP rules" },
					},
				},
			],
			[],
			{ sessionId: "auto-sop-session", running: false },
		);
		renderAgentChat(AgentChat);
		await waitFor(() => expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("true"));
		fireEvent.click(screen.getByText("Toggle SOP"));
		expect(screen.getByTestId("composer-form").dataset.sopMode).toBe("false");
	});

	it("blocks sending in SOP mode when the skill is unavailable and allows disabling it", async () => {
		testState.runAgentPrompt.mockResolvedValue(undefined);
		const { AgentChat } = await import("./AgentChat");
		const { useAgentStore } = await import("@/domains/agent/stores");
		const { useSopModeStore } = await import("@/domains/agent/lib/sop-mode");
		useAgentStore.setState({ sessionId: "missing-sop", runtimeMode: "remote" });
		useSopModeStore.getState().setMode("project-1:missing-sop", true);
		renderAgentChat(AgentChat);
		expect(screen.getByTestId("composer-form").dataset.sopAvailable).toBe("false");
		fireEvent.click(screen.getByText("Run Prompt"));
		expect(testState.runAgentPrompt).not.toHaveBeenCalled();
		fireEvent.click(screen.getByText("Toggle SOP"));
		fireEvent.click(screen.getByText("Run Prompt"));
		await waitFor(() =>
			expect(testState.runAgentPrompt).toHaveBeenCalledWith(
				"hello",
				expect.objectContaining({ sopMode: false }),
			),
		);
	});

	it("uses a separate runtime cache after switching Agent and hides mismatched models", async () => {
		testState.activeBackendId = "codebuddy";
		testState.runtimeConfig = { ...defaultRuntimeConfig(), backendId: "dsh" };
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);
		await waitFor(() =>
			expect(testState.runtimeSWRKey).toEqual([
				"/projects/project-1/agent/runtime-config",
				"codebuddy",
			]),
		);
		expect(screen.getByTestId("composer-form").dataset.hasReasoning).toBe("false");
		expect(screen.getByTestId("composer-form").dataset.selectedModel).toBe("");
	});

	it("places the live plan between the empty state and composer", async () => {
		vi.resetModules();
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		const timeline = screen.getByRole("region", { name: "Drami 起点" });
		const livePlan = screen.getByTestId("agent-live-plan");
		const composer = screen.getByTestId("composer-form");
		expect(
			timeline.compareDocumentPosition(livePlan) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			livePlan.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(testState.livePlanProps).toMatchObject({ isRunning: false, messages: [] });
	});

	it("uses the last saved model instead of the backend current value after reload", async () => {
		vi.resetModules();
		persistAgentState({
			runtimeConfigDefaults: { model: "opencode/big-pickle" },
			runtimeConfigByProject: {},
		});

		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		await waitFor(() => {
			expect(screen.getByTestId("composer-form").dataset.selectedModel).toBe("opencode/big-pickle");
		});
	});

	it("writes model changes to both global defaults and project overrides", async () => {
		vi.resetModules();
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		fireEvent.click(screen.getByRole("button", { name: "Select Big Pickle" }));

		expect(persistedAgentState().state).toMatchObject({
			runtimeConfigDefaults: { model: "opencode/big-pickle" },
			runtimeConfigByProject: {
				"project-1": { model: "opencode/big-pickle" },
			},
		});
	});

	it("passes the selected service speed to the prompt", async () => {
		vi.resetModules();
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		await waitFor(() => {
			expect(screen.getByTestId("composer-form").dataset.speedValue).toBe("fast");
		});
		fireEvent.click(screen.getByRole("button", { name: "Run Prompt" }));

		await waitFor(() => {
			expect(testState.runAgentPrompt).toHaveBeenCalledWith(
				"hello",
				expect.objectContaining({
					speed: {
						configId: "service_tier",
						source: "configOption",
						value: "fast",
					},
				}),
			);
		});
	});

	it("sends fallback thinking only for supported MediaGo MiniMax M3 models", async () => {
		vi.resetModules();
		testState.runtimeConfig = runtimeConfigWithOpenCodeThinkingFallback("mediago/MiniMax-M3");
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		await waitFor(() => {
			expect(screen.getByTestId("composer-form").dataset.hasReasoning).toBe("true");
		});
		fireEvent.click(screen.getByRole("button", { name: "Run Prompt" }));

		await waitFor(() => {
			expect(testState.runAgentPrompt).toHaveBeenCalledWith(
				"hello",
				expect.objectContaining({
					reasoning: {
						configId: "effort",
						source: "opencodeThinkingFallback",
						value: "thinking",
					},
				}),
			);
		});
	});

	it("does not send fallback thinking for unsupported MediaGo models", async () => {
		vi.resetModules();
		testState.runtimeConfig = runtimeConfigWithOpenCodeThinkingFallback("mediago/qwen3.5-27b");
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		await waitFor(() => {
			expect(screen.getByTestId("composer-form").dataset.hasReasoning).toBe("false");
		});
		fireEvent.click(screen.getByRole("button", { name: "Run Prompt" }));

		await waitFor(() => {
			expect(testState.runAgentPrompt).toHaveBeenCalledWith(
				"hello",
				expect.objectContaining({
					reasoning: undefined,
				}),
			);
		});
	});

	it("disables automatic retries and retries the runtime probe explicitly", async () => {
		vi.resetModules();
		testState.runtimeConfig = undefined;
		testState.runtimeConfigError = {
			code: 503,
			message: "Agent 尚未认证，请先配置凭据",
		};
		testState.runtimeIsValidating = true;
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		expect(testState.runtimeSWRConfig).toMatchObject({ shouldRetryOnError: false });
		expect(screen.getByTestId("composer-form").dataset.runtimeConfigLoading).toBe("true");
		expect(screen.getByTestId("composer-form").dataset.runtimeError).toBe(
			"Agent 尚未认证，请先配置凭据",
		);

		fireEvent.click(screen.getByRole("button", { name: "Retry runtime config" }));
		expect(testState.runtimeMutate).toHaveBeenCalledTimes(1);
	});

	it("opens Codex Relay settings from a Codex runtime error", async () => {
		vi.resetModules();
		testState.activeBackendId = "codex";
		testState.runtimeConfig = undefined;
		testState.runtimeConfigError = {
			code: 503,
			message: "Agent 尚未认证，请先配置凭据",
		};
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		fireEvent.click(screen.getByRole("button", { name: "Open runtime settings" }));

		expect(testState.setSettingsTab).toHaveBeenCalledWith("codex-access");
		expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings");
	});

	it("opens API key settings for a non-Codex runtime error", async () => {
		vi.resetModules();
		testState.activeBackendId = "opencode";
		testState.runtimeConfig = undefined;
		testState.runtimeConfigError = {
			code: 503,
			message: "Agent 运行时暂不可用",
		};
		const { AgentChat } = await import("./AgentChat");
		renderAgentChat(AgentChat);

		fireEvent.click(screen.getByRole("button", { name: "Open runtime settings" }));

		expect(testState.setSettingsTab).toHaveBeenCalledWith("api-keys");
		expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings");
	});

	it("uploads files dropped onto the chat shell", async () => {
		const file = new File(["x"], "drama.bin", { type: "application/octet-stream" });
		attachmentMock.readAgentAttachment.mockResolvedValue({
			id: "attachment-1",
			file,
			kind: "file",
			mimeType: file.type,
			name: file.name,
			size: file.size,
			status: "ready",
		});
		vi.resetModules();
		const { AgentChat } = await import("./AgentChat");
		const view = renderAgentChat(AgentChat);
		const shell = view.container.querySelector(".agent-chat-shell");
		expect(shell).not.toBeNull();

		fireEvent.dragEnter(shell!, { dataTransfer: { types: ["Files"], files: [file] } });
		expect(screen.getByTestId("agent-file-drop-overlay")).toBeInTheDocument();

		fireEvent.drop(shell!, { dataTransfer: { types: ["Files"], files: [file] } });
		await waitFor(() =>
			expect(attachmentMock.readAgentAttachment).toHaveBeenCalledWith(
				file,
				expect.any(String),
				"project-1",
			),
		);
		expect(screen.queryByTestId("agent-file-drop-overlay")).not.toBeInTheDocument();
	});
});

it("seeds the project starter without sending and hides starters for an existing chat", async () => {
	const { AgentChat } = await import("./AgentChat");
	const { useAgentStore } = await import("@/domains/agent/stores");
	useAgentStore.getState().resetSession();
	const view = renderAgentChat(AgentChat);
	fireEvent.click(screen.getByRole("button", { name: /从灵感开始写剧本/ }));
	expect(useAgentStore.getState().composerSeed?.text).toContain("完整要求");
	expect(useAgentStore.getState().composerSeed?.text).toContain("当前启用的技能包");
	expect(useAgentStore.getState().composerSeed?.text).not.toContain("screenplay-writer");
	expect(testState.runAgentPrompt).not.toHaveBeenCalled();
	view.unmount();
	useAgentStore
		.getState()
		.hydrateAgentChatState(
			[{ id: "m1", role: "user", content: "hello", kind: "message", status: "complete" }],
			[],
			{ sessionId: "s1", running: false },
		);
	renderAgentChat(AgentChat);
	expect(screen.queryByRole("region", { name: "Drami 起点" })).toBeNull();
	expect(screen.getByTestId("agent-timeline")).toBeTruthy();
	cleanup();
	useAgentStore.getState().resetSession();
});

it("renders archived conversations without composer, permissions, or starter actions", async () => {
	const { AgentChat } = await import("./AgentChat");
	render(
		<MemoryRouter>
			<AgentChat globalScope readOnly />
		</MemoryRouter>,
	);
	expect(screen.getByText("已归档会话 · 只读")).toBeTruthy();
	expect(screen.queryByTestId("composer-form")).toBeNull();
	expect(screen.queryByRole("region", { name: "Drami 起点" })).toBeNull();
	expect(screen.queryByTestId("agent-live-plan")).toBeNull();
	cleanup();
});

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectStore } from "@/domains/projects/stores";
import { selectAgentMessages, useAgentStore } from "@/domains/agent/stores";
import type { AgentSessionSummary } from "@/domains/agent/api/agent";
import { AgentPanel } from "./AgentPanel";
import { ProjectAgentDock } from "./ProjectAgentDock";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";

const swrMocks = vi.hoisted(() => ({
	mutate: vi.fn(),
	sessions: [] as AgentSessionSummary[],
	configs: [] as unknown[],
}));

const agentApiMocks = vi.hoisted(() => ({
	createAgentSession: vi.fn(),
	getAgentChatState: vi.fn(),
	listAgentAttention: vi.fn(async () => []),
	listAgentSessions: vi.fn(),
}));

vi.mock("swr", () => ({
	default: (key: unknown, _fetcher: unknown, config?: unknown) => {
		swrMocks.configs.push(config);
		// 待确认汇总单独返回空，避免与会话列表的桩数据混在一起。
		if (key === "/agent/attention") return { data: [], error: null, isLoading: false };
		return {
			data: swrMocks.sessions,
			error: null,
			isLoading: false,
		};
	},
	useSWRConfig: () => ({ mutate: swrMocks.mutate }),
}));

vi.mock("@/domains/agent/api/agent", () => ({
	agentAttentionKey: "/agent/attention",
	agentChatKey: (projectId?: string | null, sessionId?: string | null) =>
		`chat:${projectId ?? ""}:${sessionId ?? ""}`,
	agentSessionsKey: (projectId?: string | null) => `sessions:${projectId ?? ""}`,
	createAgentSession: agentApiMocks.createAgentSession,
	getAgentChatState: agentApiMocks.getAgentChatState,
	listAgentAttention: agentApiMocks.listAgentAttention,
	listAgentSessions: agentApiMocks.listAgentSessions,
}));

vi.mock("@/domains/agent/components/AgentChat", () => ({
	AgentChat: ({ projectId }: { projectId?: string | null }) => (
		<div data-project-id={projectId ?? ""}>当前聊天内容</div>
	),
}));

const LocationProbe = () => {
	const location = useLocation();
	return <div data-testid="location" data-path={`${location.pathname}${location.search}`} />;
};

const ProjectSwitchProbe = () => {
	const navigate = useNavigate();
	return (
		<button type="button" onClick={() => navigate("/projects?projectId=project-2")}>
			切换项目
		</button>
	);
};

const renderAgentPanel = (initialEntry = "/projects?projectId=project-1") =>
	render(
		<MemoryRouter initialEntries={[initialEntry]}>
			<Routes>
				<Route
					path="/projects"
					element={
						<>
							<AgentPanel />
							<LocationProbe />
							<ProjectSwitchProbe />
						</>
					}
				/>
			</Routes>
		</MemoryRouter>,
	);

beforeEach(() => {
	swrMocks.sessions = [
		{
			sessionId: "session-history-1",
			title: "整理素材清单",
			lastStatus: "completed",
			lastMessage: "整理素材",
			updatedAt: "2026-06-08T08:00:00.000Z",
			running: false,
		},
	];
});

// Reads the refresh interval the panel handed to SWR on its latest render, so the
// polling gate is asserted directly instead of with fake timers.
const sessionsRefreshInterval = (sessions: AgentSessionSummary[]) => {
	const config = swrMocks.configs.at(-1) as
		| { refreshInterval?: number | ((latest?: AgentSessionSummary[]) => number) }
		| undefined;
	const interval = config?.refreshInterval;
	return typeof interval === "function" ? interval(sessions) : interval;
};

describe("AgentPanel", () => {
	afterEach(() => {
		cleanup();
		agentApiMocks.createAgentSession.mockReset();
		agentApiMocks.getAgentChatState.mockReset();
		agentApiMocks.listAgentSessions.mockReset();
		swrMocks.mutate.mockReset();
		swrMocks.configs.length = 0;
		useAgentStore.getState().resetSession();
		useProjectStore.setState({ activeProjectId: null });
	});

	it("polls the session list only while a run is in flight", () => {
		useProjectStore.setState({ activeProjectId: "project-1" });

		const idle = renderAgentPanel();
		expect(sessionsRefreshInterval(swrMocks.sessions)).toBe(0);
		idle.unmount();

		useAgentStore.getState().hydrateAgentChatState([], [], { running: true });
		renderAgentPanel();
		expect(sessionsRefreshInterval(swrMocks.sessions)).toBe(3000);
		cleanup();

		// A run started elsewhere still has to be noticed, so a running session in
		// the last snapshot keeps the poll alive until it reports finished.
		useAgentStore.getState().resetSession();
		swrMocks.sessions = [{ sessionId: "session-1", running: true }];
		renderAgentPanel();
		expect(sessionsRefreshInterval(swrMocks.sessions)).toBe(3000);
	});

	it("opens session history as a dropdown without replacing chat", () => {
		useProjectStore.setState({ activeProjectId: "project-1" });

		renderAgentPanel();

		expect(screen.getByText("当前聊天内容")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /历史会话/ }));

		expect(screen.getByRole("menu")).toBeTruthy();
		expect(screen.getByRole("menu")).toHaveAttribute("data-agent-surface-layer", "");
		expect(screen.getByText("整理素材清单")).toBeTruthy();
		expect(screen.getByText("整理素材")).toBeTruthy();
		expect(screen.getByText("当前聊天内容")).toBeTruthy();
	});

	it.each([1, 2])("shows %i running sessions and their titles above the dock", async (count) => {
		swrMocks.sessions = [
			{ sessionId: "session-1", title: "牛魔王角色设定", running: true },
			{ sessionId: "session-2", title: "分镜脚本", running: true },
		].slice(0, count);
		// The live session is also returned by the API: count it only once.
		useAgentStore.getState().hydrateAgentChatState([], [], {
			sessionId: "session-1",
			running: true,
		});
		renderAgentPanel();
		expect(screen.getByRole("status")).toHaveTextContent(`${count} 个执行中`);
		fireEvent.focus(screen.getByRole("button", { name: "历史会话" }));
		const tooltip = await screen.findByRole("tooltip");
		expect(tooltip).toHaveTextContent("牛魔王角色设定");
		expect(tooltip).toHaveTextContent("运行中");
		if (count === 2) expect(tooltip).toHaveTextContent("分镜脚本");
		expect(tooltip.closest('[data-side="top"]')).toBeTruthy();
	});

	it("opens the running sessions popover from the header count", () => {
		swrMocks.sessions = [{ sessionId: "session-1", title: "牛魔王角色设定", running: true }];
		renderAgentPanel();

		fireEvent.click(screen.getByRole("button", { name: "查看 1 个执行中的会话" }));

		const popover = document.getElementById("agent-running-sessions");
		expect(popover).toBeTruthy();
		expect(popover).toHaveTextContent("运行中的会话");
		expect(popover).toHaveTextContent("牛魔王角色设定");
		expect(popover).toHaveTextContent("运行中");
	});

	it.each([
		["session-1", "牛魔王角色设定"],
		["session-2", "分镜脚本"],
	])("enters the %s session when its running row is clicked", (sessionId, title) => {
		swrMocks.sessions = [
			{ sessionId: "session-1", title: "牛魔王角色设定", running: true },
			{ sessionId: "session-2", title: "分镜脚本", running: true },
		];
		renderAgentPanel();

		fireEvent.click(screen.getByRole("button", { name: "查看 2 个执行中的会话" }));
		fireEvent.click(screen.getByRole("button", { name: `进入会话：${title}` }));

		expect(screen.getByTestId("location").getAttribute("data-path")).toContain(
			`agentSessionId=${sessionId}`,
		);
		// 点完就收起来，别让浮层盖住刚切过去的会话。
		expect(document.getElementById("agent-running-sessions")).toBeNull();
	});

	it("hides the task count when all sessions have finished", () => {
		renderAgentPanel();
		expect(screen.queryByRole("status")).toBeNull();
		expect(screen.queryByRole("tooltip")).toBeNull();
	});

	it("does not show live tasks in the read-only archive", () => {
		swrMocks.sessions = [{ sessionId: "session-1", running: true }];
		useAgentStore.getState().hydrateAgentChatState([], [], { running: true });
		render(
			<MemoryRouter>
				<AgentPanel globalScope readOnly />
			</MemoryRouter>,
		);
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("writes the selected history session id into the URL", async () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		agentApiMocks.getAgentChatState.mockResolvedValue({
			projectId: "project-1",
			sessionId: "session-history-1",
			messages: [
				{
					id: "assistant-history",
					role: "assistant",
					content: "历史会话内容",
					kind: "message",
					status: "complete",
				},
			],
			activity: [],
			running: false,
			lastEventId: "8",
		});

		renderAgentPanel("/projects?projectId=project-1&documentId=doc-1");
		fireEvent.click(screen.getByRole("button", { name: /历史会话/ }));
		fireEvent.click(screen.getByRole("menuitem", { name: /整理素材清单/ }));

		await waitFor(() =>
			expect(screen.getByTestId("location").dataset.path).toBe(
				"/projects?projectId=project-1&agentSessionId=session-history-1",
			),
		);
		expect(useAgentStore.getState().sessionId).toBe("session-history-1");
	});

	it("uses the route project id when the persisted project store is stale", async () => {
		useProjectStore.setState({ activeProjectId: "project-2" });
		agentApiMocks.getAgentChatState.mockResolvedValue({
			projectId: "project-1",
			sessionId: "session-history-1",
			messages: [
				{
					id: "assistant-history",
					role: "assistant",
					content: "URL 项目的历史会话",
					kind: "message",
					status: "complete",
				},
			],
			activity: [],
			running: false,
			lastEventId: "8",
		});

		renderAgentPanel("/projects?projectId=project-1");
		expect(screen.getByText("当前聊天内容").dataset.projectId).toBe("project-1");
		fireEvent.click(screen.getByRole("button", { name: /历史会话/ }));
		fireEvent.click(screen.getByRole("menuitem", { name: /整理素材清单/ }));

		await waitFor(() => {
			expect(agentApiMocks.getAgentChatState).toHaveBeenCalledWith(
				"project-1",
				"session-history-1",
			);
		});
		await waitFor(() =>
			expect(screen.getByTestId("location").dataset.path).toBe(
				"/projects?projectId=project-1&agentSessionId=session-history-1",
			),
		);
		expect(useAgentStore.getState().sessionId).toBe("session-history-1");
		expect(selectAgentMessages(useAgentStore.getState())).toEqual([
			expect.objectContaining({ id: "assistant-history", content: "URL 项目的历史会话" }),
		]);
	});

	it("ignores a stale history session response after switching projects", async () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().hydrateAgentChatState(
			[
				{
					id: "current",
					role: "assistant",
					content: "当前项目会话",
					kind: "message",
					status: "complete",
				},
			],
			[],
			{ sessionId: "session-current", running: false },
		);
		const chatState = createDeferred<{
			projectId: string;
			sessionId: string;
			messages: Array<{
				id: string;
				role: "assistant";
				content: string;
				kind: "message";
				status: "complete";
			}>;
			activity: [];
			running: false;
			lastEventId: string;
		}>();
		agentApiMocks.getAgentChatState.mockReturnValueOnce(chatState.promise);

		renderAgentPanel();
		fireEvent.click(screen.getByRole("button", { name: /历史会话/ }));
		fireEvent.click(screen.getByRole("menuitem", { name: /整理素材清单/ }));

		await waitFor(() => {
			expect(agentApiMocks.getAgentChatState).toHaveBeenCalledWith(
				"project-1",
				"session-history-1",
			);
		});

		act(() => {
			useProjectStore.setState({ activeProjectId: "project-2" });
		});
		fireEvent.click(screen.getByRole("button", { name: "切换项目" }));
		await act(async () => {
			chatState.resolve({
				projectId: "project-1",
				sessionId: "session-history-1",
				messages: [
					{
						id: "stale",
						role: "assistant",
						content: "迟到的旧项目会话",
						kind: "message",
						status: "complete",
					},
				],
				activity: [],
				running: false,
				lastEventId: "7",
			});
			await chatState.promise;
		});

		expect(selectAgentMessages(useAgentStore.getState())).toEqual([
			expect.objectContaining({ id: "current", content: "当前项目会话" }),
		]);
		expect(swrMocks.mutate).not.toHaveBeenCalledWith(
			"chat:project-1:session-history-1",
			expect.anything(),
			expect.anything(),
		);
	});
});

const createDeferred = <T,>() => {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((promiseResolve, promiseReject) => {
		resolve = promiseResolve;
		reject = promiseReject;
	});
	return { promise, resolve, reject };
};

describe("project Drami dock", () => {
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		useAgentLayoutStore.setState({
			tab: "document",
			dockGeometry: { width: 900, height: 640, x: 0, y: 0 },
		});
	});
	const renderDock = () => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				disconnect() {}
			},
		);
		useAgentLayoutStore.setState({ tab: "document" });
		return render(
			<MemoryRouter initialEntries={["/projects?projectId=project-1&documentId=doc-1"]}>
				<ProjectAgentDock />
				<LocationProbe />
				<button>背景文档</button>
			</MemoryRouter>,
		);
	};
	it("collapses without destroying chat, and opens again from the bottom launcher", () => {
		renderDock();
		const chat = screen.getByText("当前聊天内容");
		expect(chat.closest("[hidden]")).toBeTruthy();
		expect(screen.getByRole("region", { name: "项目 Drami" })).toHaveClass("global-agent-surface");
		fireEvent.click(screen.getByRole("button", { name: "打开 Drami" }));
		expect(screen.getByRole("dialog", { name: "项目 Drami" })).toBeTruthy();
		expect(chat.closest("[hidden]")).toBeNull();
		fireEvent.pointerDown(screen.getByRole("button", { name: "背景文档" }));
		expect(chat.closest("[hidden]")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "展开 Drami" }));
		expect(screen.getByText("当前聊天内容")).toBe(chat);
	});
	it("keeps the background document selected when creating a session", async () => {
		agentApiMocks.createAgentSession.mockResolvedValue({ sessionId: "new-dock-session" });
		renderDock();
		fireEvent.click(screen.getByRole("button", { name: "新建会话" }));
		await waitFor(() =>
			expect(screen.getByTestId("location").dataset.path).toBe(
				"/projects?projectId=project-1&documentId=doc-1&agentSessionId=new-dock-session",
			),
		);
		expect(agentApiMocks.createAgentSession).toHaveBeenCalledWith("project-1", true);
	});
	it("supports keyboard resize and escape without removing the project", () => {
		renderDock();
		fireEvent.click(screen.getByRole("button", { name: "打开 Drami" }));
		fireEvent.keyDown(screen.getByRole("separator", { name: "调整 Drami 高度" }), {
			key: "ArrowUp",
		});
		expect(useAgentLayoutStore.getState().dockGeometry.height).toBe(656);
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog", { name: "项目 Drami" })).toBeNull();
		expect(screen.getByTestId("location").dataset.path).toContain("documentId=doc-1");
	});
});

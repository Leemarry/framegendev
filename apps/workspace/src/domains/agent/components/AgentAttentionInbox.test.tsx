import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentAttentionItem } from "@/api/types/agent";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";
import { AgentAttentionInbox } from "./AgentAttentionInbox";

const attentionMock: {
	items: AgentAttentionItem[];
	error: unknown;
	isLoading: boolean;
	refresh: ReturnType<typeof vi.fn>;
} = {
	items: [],
	error: null,
	isLoading: false,
	refresh: vi.fn(),
};

const sessionMock = vi.hoisted(() => ({ createAgentSession: vi.fn() }));

vi.mock("@/domains/agent/api/agent", () => ({
	createAgentSession: sessionMock.createAgentSession,
}));

vi.mock("@/domains/agent/lib/useAgentAttention", () => ({
	useAgentAttention: () => ({
		items: attentionMock.items,
		count: attentionMock.items.length,
		hasAttention: attentionMock.items.length > 0,
		error: attentionMock.error,
		isLoading: attentionMock.isLoading,
		refresh: attentionMock.refresh,
	}),
}));

vi.mock("@/domains/projects/api/projects", () => ({
	projectsKey: "/projects",
	getProjects: async () => ({
		workspaceDir: "/tmp/workspace",
		databasePath: "/tmp/workspace/app.db",
		projects: [
			{ id: "project-a", name: "雨夜木屋" },
			{ id: "project-b", name: "旧城故事" },
		],
	}),
}));

const LocationProbe = () => {
	const location = useLocation();
	return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
};

const renderInbox = () =>
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<MemoryRouter initialEntries={["/projects?projectId=project-b"]}>
				<Routes>
					<Route
						path="*"
						element={
							<>
								<AgentAttentionInbox />
								<LocationProbe />
							</>
						}
					/>
				</Routes>
			</MemoryRouter>
		</SWRConfig>,
	);

const item = (override: Partial<AgentAttentionItem> = {}): AgentAttentionItem => ({
	id: "selection:sel-1",
	kind: "generation_plan",
	projectId: "project-a",
	projectName: "雨夜木屋",
	title: "生成参数",
	detail: "第 3 集 · 5 个镜头",
	sessionId: "session-1",
	requestId: "",
	itemCount: 4,
	createdAt: new Date().toISOString(),
	...override,
});

describe("AgentAttentionInbox", () => {
	beforeEach(() => {
		attentionMock.items = [];
		attentionMock.error = null;
		attentionMock.isLoading = false;
		attentionMock.refresh.mockReset();
		useAgentLayoutStore.setState({
			attentionInboxOpen: false,
			tab: "document",
			attentionReturnTo: null,
		});
	});

	afterEach(() => {
		cleanup();
	});

	it("stays out of the way when there is nothing to confirm", () => {
		renderInbox();
		expect(screen.queryByText(/待确认/)).not.toBeInTheDocument();
	});

	// 点一下就被切走太突兀：用户点角标只是想看看是什么事，得先展开给他看。
	it("expands to show the single item instead of yanking the user away", () => {
		attentionMock.items = [item()];
		renderInbox();

		expect(screen.queryByText("生成参数")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /1 项待确认/ }));

		expect(screen.getByText("生成参数")).toBeInTheDocument();
		expect(screen.getByText(/去处理/)).toBeInTheDocument();
		// 只是展开，没有跳转，用户还在原来的会话里。
		expect(screen.getByTestId("location")).toHaveTextContent("/projects?projectId=project-b");
		expect(useAgentLayoutStore.getState().attentionReturnTo).toBeNull();
	});

	it("collapses again when the summary is clicked a second time", () => {
		attentionMock.items = [item()];
		renderInbox();

		const summary = screen.getByRole("button", { name: /1 项待确认/ });
		fireEvent.click(summary);
		expect(screen.getByText("生成参数")).toBeInTheDocument();

		fireEvent.click(summary);
		expect(screen.queryByText("生成参数")).not.toBeInTheDocument();
	});

	// 多条时正是用户说的「可以选择那个先处理」：点一下在聊天框上方浮出列表。
	it("floats the queue above the chat when several items are waiting", async () => {
		attentionMock.items = [
			item(),
			item({
				id: "approval:appr-1",
				kind: "document_tool_approval",
				projectId: "project-b",
				projectName: "旧城故事",
				title: "改写 3 处",
			}),
		];
		renderInbox();

		expect(screen.queryByText("生成参数")).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /2 项待确认/ }));

		expect(screen.getByText("生成参数")).toBeInTheDocument();
		expect(screen.getByText("改写 3 处")).toBeInTheDocument();
		// 展开是浮层：不跳转，也不把聊天内容挤下去。
		expect(screen.getByTestId("location")).toHaveTextContent("/projects?projectId=project-b");
	});

	it("takes over the chosen session and remembers where the user came from", async () => {
		attentionMock.items = [
			item(),
			item({
				id: "approval:appr-1",
				kind: "document_tool_approval",
				projectId: "project-b",
				projectName: "旧城故事",
				title: "改写 3 处",
				sessionId: "session-2",
			}),
		];
		useAgentLayoutStore.setState({ attentionInboxOpen: true });
		renderInbox();

		// 项目名要等列表回来，否则落点里存的会是裸 id。
		await waitFor(() => expect(screen.getByText("生成参数")).toBeInTheDocument());
		fireEvent.click(screen.getByText("生成参数"));

		expect(screen.getByTestId("location").textContent).toContain("project-a");
		await waitFor(() => {
			expect(useAgentLayoutStore.getState().attentionReturnTo).toMatchObject({
				projectId: "project-b",
				projectName: "旧城故事",
				path: "/projects?projectId=project-b",
				targetProjectName: "雨夜木屋",
			});
		});
	});

	it("shows the return button only while a takeover is in progress", () => {
		useAgentLayoutStore.setState({
			attentionReturnTo: {
				projectId: "project-b",
				projectName: "旧城故事",
				path: "/projects?projectId=project-b",
				targetProjectName: "雨夜木屋",
			},
		});
		renderInbox();

		expect(screen.getByText(/正在处理/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /返回 旧城故事/ }));

		expect(useAgentLayoutStore.getState().attentionReturnTo).toBeNull();
		expect(screen.getByTestId("location")).toHaveTextContent("/projects?projectId=project-b");
	});

	// 会话已经结束的确认点了也办不完，得先告诉用户要重新发起。
	it("warns that a restarted session has to be started again", () => {
		attentionMock.items = [
			item({ sessionEnded: true, sessionState: "paused" }),
			item({ id: "approval:appr-1", kind: "document_tool_approval", title: "改写 3 处" }),
		];
		useAgentLayoutStore.setState({ attentionInboxOpen: true });
		renderInbox();

		expect(screen.getByText(/该对话已暂停（应用重启过），需重新发起/)).toBeInTheDocument();
	});

	it("reopens an ended confirmation in a fresh session", async () => {
		attentionMock.items = [item({ sessionEnded: true, sessionState: "ended" })];
		sessionMock.createAgentSession.mockResolvedValue({ sessionId: "session-new" });
		useAgentLayoutStore.setState({ attentionInboxOpen: true });
		renderInbox();

		fireEvent.click(screen.getByRole("button", { name: /重新发起/ }));

		await waitFor(() =>
			expect(sessionMock.createAgentSession).toHaveBeenCalledWith("project-a", true),
		);
		await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("session-new"));
		expect(useAgentLayoutStore.getState().attentionReturnTo).toMatchObject({
			projectId: "project-b",
			path: "/projects?projectId=project-b",
			targetProjectName: "雨夜木屋",
		});
	});
});

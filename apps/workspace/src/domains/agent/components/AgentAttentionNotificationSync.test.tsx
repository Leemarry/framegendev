import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentAttentionItem } from "@/api/types/agent";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";
import { AgentAttentionNotificationSync } from "./AgentAttentionNotificationSync";

const attentionMock = vi.hoisted(() => ({
	items: [] as AgentAttentionItem[],
}));

const notificationMock = vi.hoisted(() => ({
	show: vi.fn<(item: AgentAttentionItem, onClick: () => void) => Promise<"shown" | "fallback">>(
		async () => "shown",
	),
}));

const toastMock = vi.hoisted(() => ({
	warning: vi.fn(),
}));

vi.mock("@/domains/agent/lib/useAgentAttention", () => ({
	useAgentAttention: () => ({
		items: attentionMock.items,
		count: attentionMock.items.length,
		hasAttention: attentionMock.items.length > 0,
		error: null,
		isLoading: false,
		refresh: vi.fn(),
	}),
}));

vi.mock("@/domains/agent/lib/permission-notifications", () => ({
	showAgentAttentionSystemNotification: notificationMock.show,
}));

vi.mock("@/hooks/useToast", () => ({
	useToast: () => toastMock,
}));

vi.mock("@/domains/projects/api/projects", () => ({
	projectsKey: "/projects",
	getProjects: async () => ({
		workspaceDir: "/tmp/workspace",
		databasePath: "/tmp/workspace/app.db",
		projects: [
			{ id: "project-a", name: "旧城故事" },
			{ id: "project-b", name: "娶错娘嫁错郎" },
		],
	}),
}));

const item = (patch: Partial<AgentAttentionItem> = {}): AgentAttentionItem => ({
	id: "selection:sel-1",
	kind: "selection",
	projectId: "project-b",
	projectName: "娶错娘嫁错郎",
	title: "生成参数",
	itemCount: 4,
	createdAt: new Date().toISOString(),
	...patch,
});

const LocationProbe = () => {
	const location = useLocation();
	return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
};

const syncTree = (search: string) => (
	<MemoryRouter initialEntries={[`/projects${search}`]}>
		<Routes>
			<Route
				path="*"
				element={
					<>
						<AgentAttentionNotificationSync />
						<LocationProbe />
					</>
				}
			/>
		</Routes>
	</MemoryRouter>
);

const renderSync = (search = "?projectId=project-a") => render(syncTree(search));

describe("AgentAttentionNotificationSync", () => {
	beforeEach(() => {
		attentionMock.items = [];
		notificationMock.show.mockClear();
		notificationMock.show.mockImplementation(async () => "shown");
		toastMock.warning.mockReset();
		useAgentLayoutStore.setState({ attentionInboxOpen: false, attentionReturnTo: null });
	});

	afterEach(() => {
		cleanup();
	});

	// 这条是用户真实问题的回归测试：他在项目 A 干活，项目 B 的表单在等他，
	// 原来的实现只靠角标，面板没打开就等于没有提醒。
	it("announces items that belong to another project", async () => {
		attentionMock.items = [item()];
		renderSync();

		await waitFor(() => expect(notificationMock.show).toHaveBeenCalledTimes(1));
		expect(notificationMock.show.mock.calls[0][0].projectName).toBe("娶错娘嫁错郎");
	});

	it("stays quiet for the project the user is already looking at", async () => {
		attentionMock.items = [item({ projectId: "project-a", id: "selection:sel-local" })];
		renderSync();

		// 当前项目自己的确认有会话内的卡片，重复提醒只会让人关掉提醒。
		await waitFor(() => expect(attentionMock.items).toHaveLength(1));
		expect(notificationMock.show).not.toHaveBeenCalled();
	});

	it("notifies each item only once", async () => {
		attentionMock.items = [item()];
		const { rerender } = renderSync();
		await waitFor(() => expect(notificationMock.show).toHaveBeenCalledTimes(1));

		rerender(syncTree("?projectId=project-a"));
		await waitFor(() => expect(notificationMock.show).toHaveBeenCalledTimes(1));
	});

	it("falls back to an in-app toast when the system notification is unavailable", async () => {
		notificationMock.show.mockImplementation(async () => "fallback");
		attentionMock.items = [item()];
		renderSync();

		await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1));
		const [message, options] = toastMock.warning.mock.calls[0];
		expect(message).toContain("娶错娘嫁错郎");
		expect(options.description).toBe("生成参数");

		// 点提示直接落到那条待确认的会话上，不再让用户先去别处再点一次。
		options.onClick();
		await waitFor(() => {
			expect(screen.getByTestId("location").textContent).toContain("project-b");
		});
		expect(useAgentLayoutStore.getState().attentionReturnTo).toMatchObject({
			projectId: "project-a",
			path: "/projects?projectId=project-a",
			targetProjectName: "娶错娘嫁错郎",
		});
	});
});

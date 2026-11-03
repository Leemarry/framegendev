import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createAgentEventSource,
	getAgentSessionStatus,
	type AgentRuntimeEvent,
} from "@/domains/agent/api/agent";
import { connectRemoteAgentRuntime } from "@/domains/agent/lib/remote-runtime";
import { useSopModeStore } from "@/domains/agent/lib/sop-mode";
import { selectAgentMessages, useAgentStore } from "@/domains/agent/stores";
import { pendingRootRunId } from "@/domains/agent/stores/constants";
import { useProjectStore } from "@/domains/projects/stores";
import { useDocumentsStore } from "@/domains/documents/stores";
import type { MarkdownDocument } from "@/domains/documents/stores";
import { createTextAnchor } from "@/domains/documents/lib/operations";
import {
	agentSessionStorageKey,
	closeAllResumedAgentEventStreams,
	closeResumedAgentEventStream,
	handleStreamingAgentEvent,
	resumeAgentSessionEventStream,
	runAgentPrompt,
} from "@/domains/agent/lib/controller";

vi.mock("@/domains/agent/api/agent", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/agent/api/agent")>();
	return {
		...actual,
		createAgentEventSource: vi.fn(),
		getAgentSessionStatus: vi.fn(),
	};
});

vi.mock("@/domains/agent/lib/remote-runtime", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/agent/lib/remote-runtime")>();
	return {
		...actual,
		connectRemoteAgentRuntime: vi.fn(),
	};
});

const testDocument: MarkdownDocument = {
	id: "doc-1",
	title: "测试文档",
	content: "",
	parentId: null,
	sortOrder: 0,
	version: 1,
	updatedAt: new Date().toISOString(),
	isDirty: false,
	comments: [],
	workbenchDraft: null,
};

const eventContext = () => ({
	anchorText: "",
	activeDocument: testDocument,
	getLatestDelta: () => "",
	isSelectionScoped: false,
	projectId: "project-1",
	setLatestDelta: () => {},
});

const acpEvent = (acp: NonNullable<Extract<AgentRuntimeEvent, { type: "agent.acp" }>["acp"]>) =>
	({
		id: "event-1",
		sessionId: "session-1",
		type: "agent.acp",
		message: "",
		createdAt: new Date().toISOString(),
		acp,
	}) satisfies AgentRuntimeEvent;

const pendingRequest = (requestId: string) => ({
	requestId,
	options: [{ optionId: "allow", kind: "allow_once", name: "Allow once" }],
	toolCall: { title: "写入 README" },
});

describe("agent controller", () => {
	it("accepts global session events despite a remembered project and rejects other sessions", () => {
		useProjectStore.setState({ activeProjectId: "previous-project" });
		useAgentStore.setState({
			sessionId: "global-session",
			isRunning: true,
			rootRunId: "global-run",
		});
		const event: AgentRuntimeEvent = {
			id: "global-event",
			sessionId: "other-session",
			runId: "global-run",
			type: "agent.run.failed",
			message: "Upstream model unavailable",
			createdAt: new Date().toISOString(),
		};
		handleStreamingAgentEvent(event, { ...eventContext(), projectId: null });
		expect(useAgentStore.getState().isRunning).toBe(true);
		handleStreamingAgentEvent(
			{ ...event, sessionId: "global-session" },
			{ ...eventContext(), projectId: null },
		);
		expect(useAgentStore.getState().isRunning).toBe(false);
	});

	it("resumes and closes global streams without a project id", () => {
		const source = { addEventListener: vi.fn(), removeEventListener: vi.fn(), close: vi.fn() };
		vi.mocked(createAgentEventSource).mockReturnValue(
			source as unknown as ReturnType<typeof createAgentEventSource>,
		);
		resumeAgentSessionEventStream("global-session", null);
		expect(createAgentEventSource).toHaveBeenCalledWith("global-session", null, undefined);
		closeResumedAgentEventStream("global-session", null);
		expect(source.close).toHaveBeenCalledOnce();
	});
	afterEach(() => {
		closeAllResumedAgentEventStreams();
		vi.useRealTimers();
		vi.mocked(createAgentEventSource).mockReset();
		vi.mocked(getAgentSessionStatus).mockReset();
		useAgentStore.getState().resetSession();
		useProjectStore.setState({ activeProjectId: null });
		useDocumentsStore.setState({
			activeDocumentId: "",
			documents: [],
			projectId: null,
			selection: null,
		});
	});

	it("scopes persisted session ids by project", () => {
		expect(agentSessionStorageKey("project-1")).toBe("mediago_drama_agent_session_project-1");
	});

	it("does not dispatch a comment with stale project or missing document context", async () => {
		vi.mocked(connectRemoteAgentRuntime).mockClear();
		useProjectStore.setState({ activeProjectId: "project-2" });
		useDocumentsStore.setState({ projectId: "project-1", documents: [testDocument] });
		await runAgentPrompt("comments", { projectId: "project-1", documentId: "doc-1" });
		useProjectStore.setState({ activeProjectId: "project-1" });
		await runAgentPrompt("comments", { projectId: "project-1", documentId: "missing" });
		expect(connectRemoteAgentRuntime).not.toHaveBeenCalled();
	});

	it.each(["completed", "failed", "cancelled"])(
		"keeps submitted and newly active comments open after a remote %s without an explicit resolution",
		async (outcome) => {
			const comment = {
				id: "comment-1",
				body: "Review this",
				anchorText: "line",
				anchor: createTextAnchor("line", "line"),
				resolved: false,
				createdAt: "2026-10-16",
			};
			const original = { ...testDocument, comments: [comment] };
			const other = { ...testDocument, id: "doc-2", comments: [{ ...comment, id: "comment-2" }] };
			useProjectStore.setState({ activeProjectId: "project-1" });
			useDocumentsStore.setState({
				projectId: "project-1",
				activeDocumentId: "doc-2",
				documents: [original, other],
			});
			const send = vi.fn(async () => {
				if (outcome === "failed") useAgentStore.getState().failRun("runtime failed");
				else if (outcome === "cancelled") useAgentStore.getState().cancelRun();
				else useAgentStore.getState().finishRun();
				return { accepted: true };
			});
			vi.mocked(connectRemoteAgentRuntime).mockResolvedValue({
				sessionId: "session-1",
				send,
				isClosed: () => false,
				close: vi.fn(),
			});
			await runAgentPrompt("", {
				projectId: "project-1",
				documentId: "doc-1",
				comments: [comment],
				taskPrompt: "按照评论修改",
			});
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					projectId: "project-1",
					document: expect.objectContaining({ id: "doc-1" }),
					comments: [comment],
				}),
			);
			expect(
				useDocumentsStore.getState().documents.map((document) => document.comments[0].resolved),
			).toEqual([false, false]);
		},
	);

	it("dedupes resumed event streams and closes them on demand", () => {
		const closeSpy = vi.fn();
		vi.mocked(createAgentEventSource).mockImplementation(
			() =>
				({
					addEventListener: vi.fn(),
					removeEventListener: vi.fn(),
					close: closeSpy,
					isClosed: () => false,
				}) as unknown as ReturnType<typeof createAgentEventSource>,
		);

		resumeAgentSessionEventStream("session-9", "project-9");
		resumeAgentSessionEventStream("session-9", "project-9");
		expect(createAgentEventSource).toHaveBeenCalledTimes(1);

		closeResumedAgentEventStream("session-9", "project-9");
		expect(closeSpy).toHaveBeenCalledTimes(1);

		resumeAgentSessionEventStream("session-9", "project-9");
		resumeAgentSessionEventStream("session-8", "project-9");
		expect(createAgentEventSource).toHaveBeenCalledTimes(3);

		closeAllResumedAgentEventStreams();
		expect(closeSpy).toHaveBeenCalledTimes(3);

		// The registry is empty again, so the same session can be resumed.
		resumeAgentSessionEventStream("session-9", "project-9");
		expect(createAgentEventSource).toHaveBeenCalledTimes(4);
	});

	it("removes pending permission dialogs when a permissionResolved event arrives", () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().addPermissionRequest(pendingRequest("permission-1"));

		handleStreamingAgentEvent(
			acpEvent({
				kind: "permissionResolved",
				status: "selected",
				permissionRequest: { requestId: "permission-1", options: [] },
			}),
			eventContext(),
		);

		expect(useAgentStore.getState().permissionRequests).toEqual([]);
	});

	it("records a visible activity when a permission request expires", () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().addPermissionRequest(pendingRequest("permission-1"));

		handleStreamingAgentEvent(
			acpEvent({
				kind: "permissionResolved",
				status: "expired",
				permissionRequest: { requestId: "permission-1", options: [] },
			}),
			eventContext(),
		);

		expect(useAgentStore.getState().permissionRequests).toEqual([]);
		expect(useAgentStore.getState().activity).toEqual(
			expect.arrayContaining([expect.objectContaining({ label: "权限请求超时" })]),
		);
	});

	it("reconciles stale replayed permission requests after replay completes", async () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.setState({ sessionId: "session-1" });
		// Replay re-added a request the backend already resolved.
		useAgentStore.getState().addPermissionRequest(pendingRequest("zombie-1"));
		useAgentStore.getState().addPermissionRequest(pendingRequest("permission-2"));
		vi.mocked(getAgentSessionStatus).mockResolvedValue({
			sessionId: "session-1",
			running: true,
			pendingPermissions: [pendingRequest("permission-2")],
		});

		handleStreamingAgentEvent(
			{
				id: "event-2",
				sessionId: "session-1",
				type: "agent.session.replay.completed",
				message: "",
				createdAt: new Date().toISOString(),
			},
			eventContext(),
		);

		expect(getAgentSessionStatus).toHaveBeenCalledWith("session-1", "project-1");
		await vi.waitFor(() => {
			expect(
				useAgentStore.getState().permissionRequests.map((request) => request.requestId),
			).toEqual(["permission-2"]);
		});
	});

	it("batches assistant deltas and flushes them before completion", () => {
		vi.useFakeTimers();
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().startRun("问题");
		const context = eventContext();

		handleStreamingAgentEvent(
			{
				id: "event-started",
				sessionId: "session-1",
				type: "agent.run.started",
				runId: "run-1",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);
		handleStreamingAgentEvent(
			{
				id: "event-delta-1",
				sessionId: "session-1",
				type: "agent.message.delta",
				runId: "run-1",
				delta: "你",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);
		handleStreamingAgentEvent(
			{
				id: "event-delta-2",
				sessionId: "session-1",
				type: "agent.message.delta",
				runId: "run-1",
				delta: "好",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);

		expect(
			selectAgentMessages(useAgentStore.getState()).some((message) => message.content === "你好"),
		).toBe(false);

		handleStreamingAgentEvent(
			{
				id: "event-completed",
				sessionId: "session-1",
				type: "agent.message.completed",
				runId: "run-1",
				content: "",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);

		expect(selectAgentMessages(useAgentStore.getState())).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					role: "assistant",
					content: "你好",
					status: "complete",
				}),
			]),
		);
	});

	it("buffers and completes assistant items independently by semantic identity", () => {
		vi.useFakeTimers();
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().startRun("问题");
		const context = eventContext();

		handleStreamingAgentEvent(
			{
				id: "event-started",
				sessionId: "session-1",
				type: "agent.run.started",
				runId: "run-1",
				turnId: "turn-1",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);
		handleStreamingAgentEvent(
			{
				id: "event-commentary-delta",
				sessionId: "session-1",
				type: "agent.message.delta",
				runId: "run-1",
				turnId: "turn-1",
				itemId: "commentary-1",
				phase: "commentary",
				delta: "正在检查",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);
		handleStreamingAgentEvent(
			{
				id: "event-answer-delta",
				sessionId: "session-1",
				type: "agent.message.delta",
				runId: "run-1",
				turnId: "turn-1",
				itemId: "answer-1",
				phase: "final_answer",
				delta: "已完成",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);
		handleStreamingAgentEvent(
			{
				id: "event-answer-completed",
				sessionId: "session-1",
				type: "agent.message.completed",
				runId: "run-1",
				turnId: "turn-1",
				itemId: "answer-1",
				phase: "final_answer",
				content: "已完成。",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);

		const assistantMessages = selectAgentMessages(useAgentStore.getState()).filter(
			(message) => message.role === "assistant" && message.kind === "message",
		);
		expect(assistantMessages).toEqual([
			expect.objectContaining({
				itemId: "commentary-1",
				turnId: "turn-1",
				phase: "commentary",
				content: "正在检查",
				status: "streaming",
			}),
			expect.objectContaining({
				itemId: "answer-1",
				turnId: "turn-1",
				phase: "final_answer",
				content: "已完成。",
				status: "complete",
			}),
		]);
	});

	it("keeps commentary and final buffers separate when legacy events omit item ids", () => {
		vi.useFakeTimers();
		useProjectStore.setState({ activeProjectId: "project-1" });
		useAgentStore.getState().startRun("问题");
		const context = eventContext();
		const send = (event: AgentRuntimeEvent) => handleStreamingAgentEvent(event, context);

		send({
			id: "event-commentary-delta",
			sessionId: "session-1",
			type: "agent.message.delta",
			runId: "run-1",
			phase: "commentary",
			delta: "检查中",
			message: "",
			createdAt: new Date().toISOString(),
		});
		send({
			id: "event-answer-delta",
			sessionId: "session-1",
			type: "agent.message.delta",
			runId: "run-1",
			phase: "final_answer",
			delta: "完成",
			message: "",
			createdAt: new Date().toISOString(),
		});
		send({
			id: "event-answer-completed",
			sessionId: "session-1",
			type: "agent.message.completed",
			runId: "run-1",
			phase: "final_answer",
			content: "完成。",
			message: "",
			createdAt: new Date().toISOString(),
		});

		const assistantMessages = selectAgentMessages(useAgentStore.getState()).filter(
			(message) => message.role === "assistant" && message.kind === "message",
		);
		expect(assistantMessages).toEqual([
			expect.objectContaining({
				phase: "commentary",
				content: "检查中",
				status: "streaming",
			}),
			expect.objectContaining({
				phase: "final_answer",
				content: "完成。",
				status: "complete",
			}),
		]);
	});

	it("re-binds a hydrated pending-root run so resumed live events are not stranded", () => {
		vi.useFakeTimers();
		useProjectStore.setState({ activeProjectId: "project-1" });
		// A transcript hydrate during a live run (e.g. resume/reconnect): the backend
		// chat state carries no runId, so the store collapses onto the placeholder.
		useAgentStore.getState().hydrateAgentChatState(
			[
				{
					id: "user-1",
					role: "user",
					content: "重构这个函数",
					kind: "message",
					createdAt: "2026-06-27T00:00:00.000Z",
					status: "complete",
				},
			],
			[],
			{ sessionId: "session-1", running: true },
		);
		expect(useAgentStore.getState().rootRunId).toBe(pendingRootRunId);

		const context = eventContext();
		handleStreamingAgentEvent(
			{
				id: "event-delta",
				sessionId: "session-1",
				type: "agent.message.delta",
				runId: "run-real",
				delta: "好的",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);

		// The placeholder is re-bound synchronously, so the live run id owns the
		// active conversation rather than stranding updates under a second run.
		expect(useAgentStore.getState().rootRunId).toBe("run-real");

		handleStreamingAgentEvent(
			{
				id: "event-completed",
				sessionId: "session-1",
				type: "agent.message.completed",
				runId: "run-real",
				content: "好的，我来重构。",
				message: "",
				createdAt: new Date().toISOString(),
			},
			context,
		);

		expect(selectAgentMessages(useAgentStore.getState())).toEqual([
			expect.objectContaining({ role: "user", content: "重构这个函数" }),
			expect.objectContaining({ role: "assistant", content: "好的，我来重构。" }),
		]);
		expect(Object.keys(useAgentStore.getState().conversations)).toEqual(["run-real"]);
	});

	it("restores the user turn from the backend echo when the transcript lost it", () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		// A hydrate during the first send can leave the run's conversation without
		// the optimistic user bubble. The streamed echo has to rebuild it.
		useAgentStore.getState().hydrateAgentChatState([], [], {
			sessionId: "session-1",
			rootRunId: "run-1",
			running: true,
			conversations: {
				"run-1": {
					runId: "run-1",
					status: "running",
					messages: [],
					streamingMessageId: null,
					children: [],
					createdAt: "2026-11-02T00:00:00.000Z",
					updatedAt: "2026-11-02T00:00:00.000Z",
				},
			},
		});
		const context = eventContext();
		const echo = (id: string) =>
			({
				id,
				sessionId: "session-1",
				type: "agent.user.message",
				runId: "run-1",
				message: "第一次发送",
				createdAt: new Date().toISOString(),
			}) satisfies AgentRuntimeEvent;

		handleStreamingAgentEvent(echo("event-user-1"), context);
		expect(selectAgentMessages(useAgentStore.getState())).toEqual([
			expect.objectContaining({ role: "user", content: "第一次发送" }),
		]);

		// Replays and repeated echoes must never duplicate the bubble.
		handleStreamingAgentEvent(echo("event-user-2"), context);
		expect(
			selectAgentMessages(useAgentStore.getState()).filter((message) => message.role === "user"),
		).toHaveLength(1);
	});

	it("keeps mentioned reference titles in the runtime prompt", async () => {
		useProjectStore.setState({ activeProjectId: "project-1" });
		useDocumentsStore.setState({
			activeDocumentId: testDocument.id,
			documents: [testDocument],
			projectId: "project-1",
		});
		const send = vi.fn(async () => {
			useAgentStore.getState().finishRun();
			return { accepted: true };
		});
		vi.mocked(connectRemoteAgentRuntime).mockResolvedValue({
			sessionId: "session-1",
			send,
			isClosed: () => false,
			close: vi.fn(),
		});

		await runAgentPrompt("这个文档讲了什么", {
			references: [
				{
					kind: "asset",
					documentId: "asset-1",
					assetId: "asset-1",
					assetKind: "text",
					mimeType: "text/plain",
					title: "完美世界.txt",
					category: "reference",
					url: "/api/v1/projects/project-1/assets/asset-1/content",
				},
			],
		});

		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				prompt: "@完美世界.txt 这个文档讲了什么",
			}),
		);
	});

	it("sends SOP instructions on later turns while preserving the user-facing text", async () => {
		useProjectStore.setState({ activeProjectId: "project-sop" });
		useDocumentsStore.setState({
			activeDocumentId: testDocument.id,
			documents: [testDocument],
			projectId: "project-sop",
		});
		useAgentStore.setState({ runtimeMode: "remote" });
		useSopModeStore.getState().setMode("project-sop:draft", true);
		const send = vi.fn(async () => {
			useAgentStore.getState().finishRun();
			return { accepted: true };
		});
		vi.mocked(connectRemoteAgentRuntime).mockResolvedValue({
			sessionId: "session-sop",
			send,
			isClosed: () => false,
			close: vi.fn(),
		});
		await runAgentPrompt("写角色", { sopMode: true, displayPrompt: "写角色" });
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({
				prompt: expect.stringContaining("`load_skill` 装载 `sop`"),
				displayPrompt: "写角色",
			}),
		);
		expect(useSopModeStore.getState().modes["project-sop:session-sop"]).toBe(true);
		expect(useSopModeStore.getState().modes["project-sop:draft"]).toBeUndefined();
		await runAgentPrompt("继续分镜", { sopMode: true, displayPrompt: "继续分镜" });
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({
				prompt: expect.stringContaining("`load_skill` 装载 `sop`"),
				displayPrompt: "继续分镜",
			}),
		);
		await runAgentPrompt("普通问题", { sopMode: false, displayPrompt: "普通问题" });
		expect(send).toHaveBeenLastCalledWith(
			expect.objectContaining({ prompt: "普通问题", displayPrompt: "普通问题" }),
		);
		useSopModeStore.setState({ modes: {} });
	});
});

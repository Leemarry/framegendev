import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentMessage } from "@/domains/agent/stores";
import {
	AgentGenerationBatchProgress,
	generationBatchIdFromToolMessage,
} from "./AgentGenerationBatchProgress";

const mocks = vi.hoisted(() => ({
	getGenerationBatchTasks: vi.fn(),
	cancelGenerationBatch: vi.fn(),
	resumeGenerationBatch: vi.fn(),
}));

vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return {
		...actual,
		getGenerationBatchTasks: mocks.getGenerationBatchTasks,
		cancelGenerationBatch: mocks.cancelGenerationBatch,
		resumeGenerationBatch: mocks.resumeGenerationBatch,
	};
});

const message = (overrides: Partial<AgentMessage> = {}): AgentMessage =>
	({
		id: "message-1",
		role: "assistant",
		content: "",
		metadata: { toolName: "mcp__mediago__generate_media_batch" },
		...overrides,
	}) as AgentMessage;

beforeEach(() => {
	mocks.getGenerationBatchTasks.mockReset();
	mocks.cancelGenerationBatch.mockReset();
	mocks.resumeGenerationBatch.mockReset();
	mocks.getGenerationBatchTasks.mockResolvedValue({
		id: "generation-batch-9a53455af308ee13",
		status: "running",
		total: 2,
		queued: 0,
		optimizing: 0,
		active: 1,
		completed: 1,
		failed: 0,
		items: [
			{ id: "scene-characters", index: 0, status: "completed", taskId: "generation-1" },
			{ id: "scene-scenes", index: 1, status: "submitted", taskId: "generation-2" },
		],
		tasks: [
			{
				id: "generation-1",
				batchId: "generation-batch-9a53455af308ee13",
				batchIndex: 0,
				kind: "image",
				status: "completed",
				assetTitle: "陈六角色合成板",
				documentId: "doc-characters",
			},
			{
				id: "generation-2",
				batchId: "generation-batch-9a53455af308ee13",
				batchIndex: 1,
				kind: "image",
				status: "running",
				assetTitle: "放榜台空景",
				documentId: "doc-scenes",
			},
		],
	});
});

afterEach(cleanup);

describe("AgentGenerationBatchProgress", () => {
	it("lists every batch item across documents and shows live progress", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<AgentGenerationBatchProgress batchId="generation-batch-9a53455af308ee13" />
			</SWRConfig>,
		);

		expect(await screen.findByText("批量生成 · 2 项")).toBeVisible();
		expect(screen.getByText("1 项生成中，完成一张通知一张。")).toBeVisible();
		expect(screen.getByText("陈六角色合成板")).toBeVisible();
		expect(screen.getByText("放榜台空景")).toBeVisible();
		expect(screen.getAllByText("已完成").length).toBeGreaterThan(0);
		expect(screen.getAllByText("生成中").length).toBeGreaterThan(0);
	});

	it("shows queued and optimizing items before any task exists", async () => {
		mocks.getGenerationBatchTasks.mockResolvedValue({
			id: "generation-batch-queued",
			status: "running",
			total: 2,
			queued: 1,
			optimizing: 1,
			active: 0,
			completed: 0,
			failed: 0,
			items: [
				{ id: "scene-a", index: 0, status: "queued" },
				{ id: "scene-b", index: 1, status: "optimizing" },
			],
			tasks: [],
		});

		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<AgentGenerationBatchProgress batchId="generation-batch-queued" />
			</SWRConfig>,
		);

		// 受理后还没有任何 task：进度卡必须仍能逐项说明「排队中 / 优化中」。
		expect(await screen.findByText("排队 1 项，优化/提交 1 项，完成一张通知一张。")).toBeVisible();
		expect(screen.getByText("排队中")).toBeVisible();
		expect(screen.getByText("优化中")).toBeVisible();
	});

	it("cancels the queued remainder from the progress card", async () => {
		mocks.getGenerationBatchTasks.mockResolvedValue({
			id: "generation-batch-queued",
			status: "running",
			total: 2,
			queued: 2,
			optimizing: 0,
			active: 0,
			completed: 0,
			failed: 0,
			items: [
				{ id: "scene-a", index: 0, status: "queued" },
				{ id: "scene-b", index: 1, status: "queued" },
			],
			tasks: [],
		});
		mocks.cancelGenerationBatch.mockResolvedValue({
			id: "generation-batch-queued",
			status: "canceled",
			total: 2,
			queued: 0,
			optimizing: 0,
			active: 0,
			completed: 0,
			failed: 2,
			items: [
				{ id: "scene-a", index: 0, status: "canceled" },
				{ id: "scene-b", index: 1, status: "canceled" },
			],
			tasks: [],
		});

		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<AgentGenerationBatchProgress batchId="generation-batch-queued" />
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "取消剩余" }));

		expect(mocks.cancelGenerationBatch).toHaveBeenCalledWith("generation-batch-queued");
		expect(await screen.findAllByText("已取消")).not.toHaveLength(0);
	});

	it("lets the user resume a batch paused after restart", async () => {
		const paused = {
			id: "generation-batch-paused",
			status: "paused",
			total: 1,
			queued: 1,
			optimizing: 0,
			active: 0,
			completed: 0,
			failed: 0,
			items: [{ id: "scene-a", index: 0, status: "queued" }],
			tasks: [],
		};
		mocks.getGenerationBatchTasks.mockResolvedValue(paused);
		mocks.resumeGenerationBatch.mockResolvedValue({ ...paused, status: "running" });
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<AgentGenerationBatchProgress batchId={paused.id} />
			</SWRConfig>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "继续生成" }));
		expect(mocks.resumeGenerationBatch).toHaveBeenCalledWith(paused.id);
	});

	it("does not render another tool's output as a generation batch", () => {
		expect(
			generationBatchIdFromToolMessage(
				message({ metadata: { toolName: "mcp__mediago__read_document" } }),
			),
		).toBeNull();
		expect(
			generationBatchIdFromToolMessage(
				message({
					metadata: {
						toolName: "mcp__mediago__generate_media_batch",
						outputJson: { id: "generation-batch-abc123", status: "submitted" },
					},
				}),
			),
		).toBe("generation-batch-abc123");
	});
});

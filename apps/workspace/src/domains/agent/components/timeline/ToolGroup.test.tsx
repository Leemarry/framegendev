import { cleanup, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentMessage } from "@/domains/agent/stores";
import { ToolGroup } from "./ToolGroup";

const mocks = vi.hoisted(() => ({
	getGenerationBatchTasks: vi.fn(),
}));

vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return { ...actual, getGenerationBatchTasks: mocks.getGenerationBatchTasks };
});

const batchMessage: AgentMessage = {
	id: "tool-message-1",
	role: "assistant",
	content: "",
	kind: "tool",
	status: "complete",
	metadata: {
		toolName: "mcp__mediago__generate_media_batch",
		status: "completed",
		outputJson: { id: "generation-batch-toolgroup", status: "submitted" },
	},
};

beforeEach(() => {
	mocks.getGenerationBatchTasks.mockReset();
	mocks.getGenerationBatchTasks.mockResolvedValue({
		id: "generation-batch-toolgroup",
		status: "running",
		total: 1,
		queued: 0,
		optimizing: 0,
		active: 1,
		completed: 0,
		failed: 0,
		items: [{ id: "scene-1", index: 0, status: "submitted", taskId: "generation-toolgroup-1" }],
		tasks: [
			{
				id: "generation-toolgroup-1",
				batchId: "generation-batch-toolgroup",
				batchIndex: 0,
				kind: "image",
				status: "running",
				assetTitle: "陈六角色合成板",
			},
		],
	});
});

afterEach(cleanup);

describe("ToolGroup generation batch progress", () => {
	it("renders the batch progress card under an expanded tool group", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<ToolGroup messages={[batchMessage]} />
			</SWRConfig>,
		);

		expect(await screen.findByText("批量生成 · 1 项")).toBeVisible();
		expect(screen.getByText("陈六角色合成板")).toBeVisible();
	});
});

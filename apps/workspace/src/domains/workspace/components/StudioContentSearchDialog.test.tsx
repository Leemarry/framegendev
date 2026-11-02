import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerationConversation, GenerationTask } from "@/domains/generation/api/generation";
import { getGenerationConversations, getGenerationLogs } from "@/domains/generation/api/generation";
import { StudioContentSearchDialog } from "./StudioContentSearchDialog";

vi.mock("@/domains/generation/api/generation", async (original) => ({
	...(await original<object>()),
	getGenerationConversations: vi.fn(),
	getGenerationLogs: vi.fn(),
}));

const conversation = (id: string, kind: GenerationConversation["kind"], title: string) =>
	({
		id,
		kind,
		title,
		taskCount: 2,
		createdAt: "2026-10-29T00:00:00Z",
		updatedAt: "2026-10-30T00:00:00Z",
	}) as GenerationConversation;

const task = (id: string, kind: GenerationTask["kind"], prompt: string, sessionId?: string) =>
	({
		id,
		kind,
		prompt,
		sessionId,
		assets: [],
		createdAt: "2026-10-31T00:00:00Z",
		updatedAt: "2026-10-31T00:00:00Z",
	}) as unknown as GenerationTask;

const renderDialog = (onOpenConversation: (kind: string, id: string) => void) =>
	render(
		<SWRConfig
			value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}
		>
			<StudioContentSearchDialog
				open
				onOpenChange={vi.fn()}
				onOpenConversation={onOpenConversation as never}
			/>
		</SWRConfig>,
	);

describe("StudioContentSearchDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(getGenerationConversations).mockImplementation(async (kind) => {
			const conversations =
				kind === "video"
					? [conversation("s-video", "video", "H3 8步横屏验证")]
					: kind === "image"
						? [conversation("s-image", "image", "项目·图片")]
						: [];
			return { conversations, sessions: conversations } as never;
		});
		vi.mocked(getGenerationLogs).mockResolvedValue({
			tasks: [
				task("t-1", "image", "赛博朋克雨夜街景，冷调霓虹", "s-image"),
				task("t-2", "video", "文档章节里生成的分镜", "doc-42:block-7"),
			],
		} as never);
	});
	afterEach(cleanup);

	it("searches 创作会话 by title and opens the conversation", async () => {
		const onOpenConversation = vi.fn();
		renderDialog(onOpenConversation);

		fireEvent.change(screen.getByPlaceholderText("搜索创作会话和生成记录"), {
			target: { value: "横屏" },
		});

		await waitFor(() => expect(screen.getByText("生成会话")).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: /H3 8步横屏验证/ }));

		expect(onOpenConversation).toHaveBeenCalledWith("video", "s-video");
	});

	it("searches 生成记录 by prompt and opens the owning conversation", async () => {
		const onOpenConversation = vi.fn();
		renderDialog(onOpenConversation);

		fireEvent.change(screen.getByPlaceholderText("搜索创作会话和生成记录"), {
			target: { value: "赛博朋克" },
		});

		await waitFor(() => expect(screen.getByText("生成记录")).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: /赛博朋克雨夜街景/ }));

		expect(onOpenConversation).toHaveBeenCalledWith("image", "s-image");
	});

	it("falls back to the kind tab when a record belongs to no conversation", async () => {
		const onOpenConversation = vi.fn();
		renderDialog(onOpenConversation);

		fireEvent.change(screen.getByPlaceholderText("搜索创作会话和生成记录"), {
			target: { value: "文档章节" },
		});

		await waitFor(() => expect(screen.getByText("生成记录")).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: /文档章节里生成的分镜/ }));

		expect(onOpenConversation).toHaveBeenCalledWith("video", "");
	});

	it("never returns project documents", async () => {
		renderDialog(vi.fn());

		fireEvent.change(screen.getByPlaceholderText("搜索创作会话和生成记录"), {
			target: { value: "H3" },
		});

		await waitFor(() => expect(screen.getByText("生成会话")).toBeTruthy());
		expect(screen.queryByText(/文档标题/)).toBeNull();
		expect(screen.queryByText("最近文档")).toBeNull();
	});
});

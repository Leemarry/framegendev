import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PromptOptimizationHistory } from "./PromptOptimizationHistory";
import { createSectionGenerationPrompt } from "@/domains/documents/lib/section-generation-prompt";

const mocks = vi.hoisted(() => ({ list: vi.fn(), confirm: vi.fn() }));
vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return { ...actual, listPromptOptimizationHistory: mocks.list };
});
vi.mock("@/shared/components/callable/ConfirmDialog", () => ({ confirmDialog: mocks.confirm }));

const scope = {
	kind: "video" as const,
	projectId: "project-a",
	documentId: "doc-a",
	sectionId: "section-a",
};
const snapshot = {
	id: "opt-1",
	sectionTitle: "镜01",
	originalMarkdown: "## 镜01\n\n景别：近景\n动作：放表",
	optimizedMarkdown: "## 镜01\n\n景别：近景\n动作：缓缓放表\n@[顾晚](mention://person)",
	model: "模型 A",
	createdAt: "2026-10-31T08:00:00Z",
};

describe("PromptOptimizationHistory", () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("loads this section and applies an existing version without a model call", async () => {
		expect(createSectionGenerationPrompt(snapshot.originalMarkdown)).toBe("景别：近景\n动作：放表");
		mocks.list.mockResolvedValue([snapshot]);
		const onApply = vi.fn();
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<PromptOptimizationHistory
					scope={scope}
					initialPrompt={"景别：近景\n动作：放表"}
					currentPrompt={"景别：近景\n动作：放表"}
					onApply={onApply}
				/>
			</SWRConfig>,
		);
		fireEvent.click(screen.getByRole("button", { name: "提示词优化历史" }));
		await screen.findByText("模型 A");
		expect(mocks.list).toHaveBeenCalledWith(scope);
		fireEvent.click(screen.getByRole("button", { name: "应用优化结果" }));
		expect(mocks.confirm).not.toHaveBeenCalled();
		expect(onApply).toHaveBeenCalledWith("景别：近景\n动作：缓缓放表\n@[顾晚](mention://person)");
	});

	it("does not replace manual edits without confirmation", async () => {
		mocks.list.mockResolvedValue([snapshot]);
		const onApply = vi.fn();
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<PromptOptimizationHistory
					scope={scope}
					initialPrompt={"景别：近景\n动作：放表"}
					currentPrompt="我手动修改的内容"
					onApply={onApply}
				/>
			</SWRConfig>,
		);
		fireEvent.click(screen.getByRole("button", { name: "提示词优化历史" }));
		await screen.findByText("模型 A");
		fireEvent.click(screen.getByRole("button", { name: "应用优化结果" }));
		expect(mocks.confirm).toHaveBeenCalled();
		expect(onApply).not.toHaveBeenCalled();
	});

	it("preserves an optimization's own Markdown heading", async () => {
		mocks.list.mockResolvedValue([{ ...snapshot, optimizedMarkdown: "## 画面风格\n保留角色设计" }]);
		const onApply = vi.fn();
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<PromptOptimizationHistory
					scope={scope}
					initialPrompt={"景别：近景\n动作：放表"}
					currentPrompt={"景别：近景\n动作：放表"}
					onApply={onApply}
				/>
			</SWRConfig>,
		);
		fireEvent.click(screen.getByRole("button", { name: "提示词优化历史" }));
		await screen.findByText("模型 A");
		fireEvent.click(screen.getByRole("button", { name: "应用优化结果" }));
		expect(onApply).toHaveBeenCalledWith("## 画面风格\n保留角色设计");
	});
});

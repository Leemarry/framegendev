import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PromptOptimizeInput } from "@/domains/generation/hooks/usePromptOptimize";
import { WorkflowTextRewriteDialog } from "./WorkflowTextRewriteDialog";

type HookOptions = {
	buildUserPrompt: (input: PromptOptimizeInput) => string;
	onOptimized: (value: string) => void;
};

const rewriteMock = vi.hoisted(() => ({
	cancel: vi.fn(),
	lastPrompt: "",
	optimize: vi.fn(),
	options: undefined as HookOptions | undefined,
}));

vi.mock("@/domains/generation/hooks/usePromptOptimize", () => ({
	usePromptOptimize: (options: HookOptions) => {
		rewriteMock.options = options;
		return {
			cancel: rewriteMock.cancel,
			canOptimize: true,
			error: null,
			isOptimizing: false,
			optimize: rewriteMock.optimize,
		};
	},
}));

describe("WorkflowTextRewriteDialog", () => {
	beforeEach(() => {
		rewriteMock.cancel.mockReset();
		rewriteMock.lastPrompt = "";
		rewriteMock.optimize.mockReset();
		rewriteMock.optimize.mockImplementation(async (input: PromptOptimizeInput) => {
			rewriteMock.lastPrompt = rewriteMock.options?.buildUserPrompt(input) ?? "";
			rewriteMock.options?.onOptimized("改写后的正文");
			return "改写后的正文";
		});
	});

	it("previews a rewrite before applying it", async () => {
		const onApply = vi.fn();
		render(
			<WorkflowTextRewriteDialog open value="原文内容" onOpenChange={vi.fn()} onApply={onApply} />,
		);

		fireEvent.click(screen.getByRole("button", { name: "开始改写" }));

		expect(await screen.findByText("改写后的正文")).toBeTruthy();
		expect(rewriteMock.lastPrompt).toContain("原文内容");
		expect(rewriteMock.lastPrompt).toContain("润色");
		expect(onApply).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "应用改写" }));
		expect(onApply).toHaveBeenCalledWith("改写后的正文");
	});
});

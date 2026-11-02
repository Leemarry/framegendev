import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerationCancelTaskButton } from "./GenerationCancelTaskButton";

const cancelMocks = vi.hoisted(() => ({
	cancelGenerationTask: vi.fn(async (id: string) => ({ id, status: "canceled" })),
}));
const toastMocks = vi.hoisted(() => ({
	error: vi.fn(),
	info: vi.fn(),
	success: vi.fn(),
	warning: vi.fn(),
}));

vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return {
		...actual,
		cancelGenerationTask: cancelMocks.cancelGenerationTask,
	};
});

vi.mock("@/hooks/useToast", () => ({
	useToast: () => toastMocks,
}));

describe("GenerationCancelTaskButton", () => {
	beforeEach(() => {
		cancelMocks.cancelGenerationTask.mockClear();
	});

	afterEach(() => {
		cleanup();
	});

	it("点击才取消，并且只取消这一条任务", async () => {
		render(<GenerationCancelTaskButton taskId="task-hung" />);
		expect(cancelMocks.cancelGenerationTask).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: /取消生成：task-hung/ }));

		await waitFor(() => {
			expect(cancelMocks.cancelGenerationTask).toHaveBeenCalledWith("task-hung");
		});
		expect(cancelMocks.cancelGenerationTask).toHaveBeenCalledTimes(1);
	});

	it("乐观占位没有服务端任务，不渲染按钮", () => {
		const { container: localPlaceholder } = render(
			<GenerationCancelTaskButton taskId="local:resource-1" />,
		);
		expect(localPlaceholder.querySelector("button")).toBeNull();

		const { container: batchPlaceholder } = render(
			<GenerationCancelTaskButton taskId="batch:batch-1:item-1" />,
		);
		expect(batchPlaceholder.querySelector("button")).toBeNull();
	});

	// 用户的核心要求：切角色只是换个地方看，不能顺手把上一条任务取消掉。
	it("切换任务或卸载都不会取消上一条任务", async () => {
		const { rerender, unmount } = render(<GenerationCancelTaskButton taskId="task-a" />);
		rerender(<GenerationCancelTaskButton taskId="task-b" />);
		unmount();

		await Promise.resolve();
		expect(cancelMocks.cancelGenerationTask).not.toHaveBeenCalled();
	});
});

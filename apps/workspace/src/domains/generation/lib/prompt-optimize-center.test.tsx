import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PromptOptimizeRunContext } from "@/domains/generation/lib/prompt-optimize-runner";

const { runPromptOptimize } = vi.hoisted(() => ({ runPromptOptimize: vi.fn() }));

vi.mock("@/domains/generation/lib/prompt-optimize-runner", () => ({
	runPromptOptimize: (...args: unknown[]) => runPromptOptimize(...args),
}));

import {
	cancelPromptOptimizeTask,
	promptOptimizeFirstTokenTimeoutMs,
	startPromptOptimizeTask,
	type PromptOptimizeTask,
} from "@/domains/generation/lib/prompt-optimize-center";

const context = { promptKind: "image" } as PromptOptimizeRunContext;

const deferred = <T,>() => {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((next) => {
		resolve = next;
	});
	return { promise, resolve };
};

describe("prompt optimize center", () => {
	afterEach(() => {
		cleanup();
		runPromptOptimize.mockReset();
	});

	it("keeps running after the panel that started it unmounts", async () => {
		const run = deferred<{ cancelled: boolean; unchanged: boolean; prompt: string | null }>();
		let signal: AbortSignal | undefined;
		runPromptOptimize.mockImplementation(async (_context, _input, handlers) => {
			signal = handlers.signal;
			return run.promise;
		});

		const started = startPromptOptimizeTask({
			context,
			scopeKey: "project:image:optimize",
			target: {
				currentPrompt: "旧提示词",
				key: "image:section_character",
				referenceName: "自定义参考",
				referencePrompt: "",
				title: "主角",
			},
		});

		// 模拟用户切到下一个角色：发起优化的面板被卸载。
		const { unmount } = render(<div />);
		unmount();

		expect(signal?.aborted).toBe(false);

		run.resolve({ cancelled: false, prompt: "优化后的提示词", unchanged: false });
		await expect(started).resolves.toMatchObject({
			prompt: "优化后的提示词",
			status: "done",
		});
		expect(signal?.aborted).toBe(false);
	});

	it("only aborts when the user explicitly cancels that task", async () => {
		const run = deferred<{ cancelled: boolean; unchanged: boolean; prompt: string | null }>();
		let signal: AbortSignal | undefined;
		runPromptOptimize.mockImplementation(async (_context, _input, handlers) => {
			signal = handlers.signal;
			handlers.signal.addEventListener("abort", () =>
				run.resolve({ cancelled: true, prompt: null, unchanged: false }),
			);
			return run.promise;
		});

		const started = startPromptOptimizeTask({
			context,
			scopeKey: "project:image:optimize",
			target: {
				currentPrompt: "旧提示词",
				key: "image:section_two",
				referenceName: "自定义参考",
				referencePrompt: "",
				title: "配角",
			},
		});

		cancelPromptOptimizeTask("image:section_two");

		expect(signal?.aborted).toBe(true);
		const task = (await started) as PromptOptimizeTask;
		expect(task.status).toBe("cancelled");
	});

	it("fails instead of hanging when the upstream never returns anything", async () => {
		vi.useFakeTimers();
		try {
			runPromptOptimize.mockImplementation(
				async (_context, _input, handlers) =>
					new Promise((resolve) => {
						handlers.signal?.addEventListener("abort", () =>
							resolve({ cancelled: true, prompt: null, unchanged: false }),
						);
					}),
			);

			const started = startPromptOptimizeTask({
				context,
				scopeKey: "project:image:optimize",
				target: {
					currentPrompt: "旧提示词",
					key: "image:section_three",
					referenceName: "自定义参考",
					referencePrompt: "",
					title: "配角",
				},
			});

			await vi.advanceTimersByTimeAsync(promptOptimizeFirstTokenTimeoutMs + 1);

			const task = (await started) as PromptOptimizeTask;
			// 额度不足时上游常常既不报错也不返回，必须由本地判定失败，不能一直显示优化中。
			expect(task.status).toBe("error");
			expect(task.error).toContain("没有开始返回内容");
		} finally {
			vi.useRealTimers();
		}
	});
});

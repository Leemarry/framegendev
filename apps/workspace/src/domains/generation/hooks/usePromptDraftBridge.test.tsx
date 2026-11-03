import { act, renderHook } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { usePromptDraftBridge } from "./usePromptDraftBridge";

/**
 * 用真实的 `useState` 托住「输入框状态」，才能验证两个方向各自只写一次。
 * 之前这里是两个互相镜像的 effect，`setPrompt` 一改，镜像 effect 又把旧值写回
 * 草稿，草稿再写回输入框——两边都变，就永远收敛不了。
 */
const useBridge = ({
	draft,
	onDraftChange,
	initialPrompt,
}: {
	draft?: string;
	onDraftChange?: (prompt: string) => void;
	initialPrompt: string;
}) => {
	const [prompt, setPrompt] = React.useState(initialPrompt);
	const commitPrompt = usePromptDraftBridge({ draft, onDraftChange, prompt, setPrompt });

	return { commitPrompt, prompt };
};

describe("usePromptDraftBridge", () => {
	it("从未把输入框的当前值镜像回草稿", () => {
		const onDraftChange = vi.fn();
		const { rerender } = renderHook(
			({ draft }: { draft?: string }) =>
				useBridge({ draft, initialPrompt: "原提示词", onDraftChange }),
			{ initialProps: { draft: undefined as string | undefined } },
		);

		rerender({ draft: "优化后的提示词" });

		expect(onDraftChange).not.toHaveBeenCalled();
	});

	it("外部写入草稿时落到输入框，且只落一次", () => {
		const onDraftChange = vi.fn();
		const { result, rerender } = renderHook(
			({ draft }: { draft?: string }) =>
				useBridge({ draft, initialPrompt: "原提示词", onDraftChange }),
			{ initialProps: { draft: "原提示词" } },
		);
		expect(result.current.prompt).toBe("原提示词");

		rerender({ draft: "优化后的提示词" });
		expect(result.current.prompt).toBe("优化后的提示词");

		// 再渲染几轮（草稿与输入框已经相等）不应该被改回去——这正是原来那条
		// 回声音效把输入框越写越乱的地方。
		rerender({ draft: "优化后的提示词" });
		rerender({ draft: "优化后的提示词" });
		expect(result.current.prompt).toBe("优化后的提示词");
		expect(onDraftChange).not.toHaveBeenCalled();
	});

	it("主动改动同时写输入框和草稿", () => {
		const onDraftChange = vi.fn();
		const { result } = renderHook(() =>
			useBridge({ draft: undefined, initialPrompt: "原提示词", onDraftChange }),
		);

		act(() => result.current.commitPrompt("原提示词，补一个空格"));
		expect(result.current.prompt).toBe("原提示词，补一个空格");
		expect(onDraftChange).toHaveBeenCalledTimes(1);
		expect(onDraftChange).toHaveBeenCalledWith("原提示词，补一个空格");
	});

	it("函数式改动基于当前输入框的值", () => {
		const onDraftChange = vi.fn();
		const { result } = renderHook(() =>
			useBridge({ draft: undefined, initialPrompt: "第一行", onDraftChange }),
		);

		act(() => result.current.commitPrompt((current) => `${current}\n第二行`));
		expect(result.current.prompt).toBe("第一行\n第二行");
		expect(onDraftChange).toHaveBeenCalledWith("第一行\n第二行");
	});

	it("草稿与输入框相同时不做任何写入", () => {
		const onDraftChange = vi.fn();
		const { result, rerender } = renderHook(
			({ draft }: { draft?: string }) =>
				useBridge({ draft, initialPrompt: "同一份", onDraftChange }),
			{ initialProps: { draft: "同一份" } },
		);

		rerender({ draft: "同一份" });
		expect(result.current.prompt).toBe("同一份");
		expect(onDraftChange).not.toHaveBeenCalled();
	});
});

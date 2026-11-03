import type React from "react";
import { useCallback, useEffect } from "react";

export interface UsePromptDraftBridgeOptions {
	/**
	 * 外部写入的草稿：某个角色在别处（优化任务、生成历史）被写过的提示词。
	 * `undefined` 表示这个角色还没有草稿，输入框仍以自己的状态为准。
	 */
	draft?: string;
	/** 主动改动（输入、插提示词库、套用历史……）时同时写回草稿。 */
	onDraftChange?: (prompt: string) => void;
	/** 当前输入框里的提示词。 */
	prompt: string;
	setPrompt: (next: React.SetStateAction<string>) => void;
}

/**
 * 输入框与「角色草稿」之间的单向桥。
 *
 * 这里只允许两个方向各写一次：
 * - **主动改动 → 草稿**：走 {@link commitPrompt}，一次同时更新输入框和草稿；
 * - **草稿 → 输入框**：草稿被外部写入时（优化任务在后台跑完、套用了历史），
 *   只落到输入框。
 *
 * **禁止再把输入框镜像回草稿。** 两条 effect 互相镜像时，两边的依赖里都含有
 * 对方写出来的值：只要有一次不一致（优化稿和原提示词本来就不一样），它们就会
 * 在同一帧里各写一次、永远收敛不了。表现是输入框每 60~100ms 在「优化稿」和
 * 「原提示词」之间整段换一次，肉眼看是持续闪动，且字打不进去。
 *
 * 所以不变量是：**这个桥永远不把输入框的当前值当成草稿的更新**——草稿只由用户
 * 动作或外部系统写入。
 */
export const usePromptDraftBridge = ({
	draft,
	onDraftChange,
	prompt,
	setPrompt,
}: UsePromptDraftBridgeOptions) => {
	const commitPrompt = useCallback(
		(next: React.SetStateAction<string>) => {
			const resolved = typeof next === "function" ? next(prompt) : next;
			setPrompt(resolved);
			onDraftChange?.(resolved);
		},
		[onDraftChange, prompt, setPrompt],
	);

	useEffect(() => {
		if (draft === undefined) return;
		if (draft === prompt) return;
		setPrompt(draft);
	}, [draft, prompt, setPrompt]);

	return commitPrompt;
};

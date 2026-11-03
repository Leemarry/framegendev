import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AgentMessage } from "@/domains/agent/stores";

interface SopModeState {
	modes: Record<string, boolean>;
	setMode: (key: string, enabled: boolean) => void;
	moveDraft: (draftKey: string, sessionKey: string) => void;
}

export const useSopModeStore = create<SopModeState>()(
	persist(
		(set) => ({
			modes: {},
			setMode: (key, enabled) => set((state) => ({ modes: { ...state.modes, [key]: enabled } })),
			moveDraft: (draftKey, sessionKey) =>
				set((state) => {
					if (!(draftKey in state.modes)) return state;
					const modes = { ...state.modes };
					if (!(sessionKey in modes)) modes[sessionKey] = modes[draftKey];
					delete modes[draftKey];
					return { modes };
				}),
		}),
		{
			name: "agent-sop-mode.v1",
			storage: createJSONStorage(() => localStorage),
			partialize: (state) => ({ modes: state.modes }),
			merge: (persisted, current) => {
				const stored = (persisted as Partial<SopModeState> | undefined)?.modes;
				const modes: Record<string, boolean> = {};
				if (stored && typeof stored === "object" && !Array.isArray(stored)) {
					for (const [key, value] of Object.entries(stored)) {
						if (typeof value === "boolean") modes[key] = value;
					}
				}
				return { ...current, modes };
			},
		},
	),
);

export const promptWithSopMode = (prompt: string) =>
	`当前会话已开启 SOP 模式。新建任务先按当前技能包完成必要的选择与澄清，再调用 MCP \`load_skill\` 装载 \`sop\`，在写业务成果前按该技能确定目标、执行和验收；续作先加载技能并核对已有任务和成果。加载失败时明确说明，不能假称已启用；仅询问状态时只报告，不擅自执行或新建任务。\n\n${prompt}`;

export const hasLoadedSop = (messages: readonly AgentMessage[]) =>
	messages.some((message) => {
		if (message.kind !== "tool" || message.metadata?.status !== "completed") return false;
		if (!/load_skill/i.test(message.metadata.toolName ?? message.title ?? "")) return false;
		return (
			isSopSkillResult(message.metadata.outputJson) ||
			(message.metadata.outputBlocks ?? []).some((block) => isSopSkillResult(block.text))
		);
	});

export const hasLoadedSopInLatestTurn = (messages: readonly AgentMessage[]) => {
	let lastUser = -1;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		if (messages[index]?.role === "user") {
			lastUser = index;
			break;
		}
	}
	return hasLoadedSop(messages.slice(lastUser + 1));
};

const isSopSkillResult = (value: unknown, depth = 0): boolean => {
	if (depth > 4 || value == null) return false;
	if (typeof value === "string") {
		try {
			return isSopSkillResult(JSON.parse(value), depth + 1);
		} catch {
			return false;
		}
	}
	if (Array.isArray(value)) return value.some((item) => isSopSkillResult(item, depth + 1));
	if (typeof value !== "object") return false;
	const result = value as Record<string, unknown>;
	if (result.isError === true) return false;
	if (result.name === "sop" && typeof result.content === "string" && result.content.trim()) {
		return true;
	}
	return [result.result, result.structuredContent, result.content, result.text].some((item) =>
		isSopSkillResult(item, depth + 1),
	);
};

import { afterEach, describe, expect, it } from "vitest";
import type { AgentMessage } from "@/domains/agent/stores";
import { composerDraftKey } from "./composer-drafts";
import {
	hasLoadedSop,
	hasLoadedSopInLatestTurn,
	promptWithSopMode,
	useSopModeStore,
} from "./sop-mode";

const toolMessage = (output: unknown, status = "completed"): AgentMessage => ({
	id: "tool-1",
	role: "assistant",
	kind: "tool",
	content: "",
	metadata: { toolName: "mcp__drama__load_skill", status, outputJson: output },
});

describe("SOP session mode", () => {
	afterEach(() => {
		useSopModeStore.setState({ modes: {} });
		localStorage.removeItem("agent-sop-mode.v1");
	});

	it("moves the first draft choice to its new session and keeps other sessions isolated", async () => {
		const draft = composerDraftKey("project-1", null);
		const first = composerDraftKey("project-1", "session-1");
		const other = composerDraftKey("project-1", "session-2");
		useSopModeStore.getState().setMode(draft, true);
		useSopModeStore.getState().moveDraft(draft, first);
		expect(useSopModeStore.getState().modes).toEqual({ [first]: true });
		expect(useSopModeStore.getState().modes[other]).toBeUndefined();
		await useSopModeStore.persist.rehydrate();
		expect(useSopModeStore.getState().modes[first]).toBe(true);
		useSopModeStore.getState().setMode(first, false);
		await useSopModeStore.persist.rehydrate();
		expect(useSopModeStore.getState().modes[first]).toBe(false);
	});

	it("recognizes only a successfully returned SOP skill", () => {
		const sop = { name: "sop", packId: "builtin", content: "SOP rules" };
		expect(hasLoadedSop([toolMessage(sop)])).toBe(true);
		expect(hasLoadedSop([toolMessage({ content: [{ text: JSON.stringify(sop) }] })])).toBe(true);
		expect(hasLoadedSop([toolMessage(sop, "failed")])).toBe(false);
		expect(hasLoadedSop([toolMessage({ isError: true, ...sop })])).toBe(false);
		expect(hasLoadedSop([toolMessage({ name: "drama-pipeline", content: "load sop" })])).toBe(
			false,
		);
		const user: AgentMessage = { id: "user", role: "user", kind: "message", content: "next" };
		expect(hasLoadedSopInLatestTurn([toolMessage(sop), user])).toBe(false);
		expect(hasLoadedSopInLatestTurn([user, toolMessage(sop)])).toBe(true);
	});

	it("adds session instructions without modifying the user's text", () => {
		const prompt = promptWithSopMode("继续写角色");
		expect(prompt).toContain("`load_skill` 装载 `sop`");
		expect(prompt).toContain("先按当前技能包完成必要的选择与澄清");
		expect(prompt).toContain("仅询问状态时只报告");
		expect(prompt.endsWith("继续写角色")).toBe(true);
	});
});

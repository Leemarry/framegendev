import { describe, expect, it } from "vitest";
import type { AgentMessage } from "@/domains/agent/stores";
import { getToolCallDetails } from "./ToolCallCard";

describe("load_skill source display", () => {
	it("shows the returned package without interpreting its name", () => {
		const message: AgentMessage = {
			id: "1",
			role: "assistant",
			kind: "tool",
			content: "",
			status: "complete",
			metadata: {
				toolName: "mcp__mediago_drama__load_skill: screenplay-writer",
				outputJson: { name: "screenplay-writer", packId: "my-custom-pro-max", content: "writer" },
			},
		};
		expect(getToolCallDetails(message).title).toContain("技能包：my-custom-pro-max");
	});

	it("does not guess a source for older messages", () => {
		const message: AgentMessage = {
			id: "2",
			role: "assistant",
			kind: "tool",
			content: "",
			status: "complete",
			metadata: {
				toolName: "mcp__mediago_drama__load_skill: screenplay-writer",
				outputJson: { name: "screenplay-writer", content: "old" },
			},
		};
		expect(getToolCallDetails(message).title).not.toContain("技能包：");
	});

	it("keeps provenance visible when a recorded tool output is truncated", () => {
		const message: AgentMessage = {
			id: "3",
			role: "assistant",
			kind: "tool",
			content: "",
			status: "complete",
			metadata: {
				toolName: "mcp__mediago_drama__load_skill",
				outputBlocks: [
					{ type: "text", text: '{"name":"writer","packId":"custom-kit","content":"truncated' },
				],
			},
		};
		expect(getToolCallDetails(message).title).toContain("技能包：custom-kit");
	});
});

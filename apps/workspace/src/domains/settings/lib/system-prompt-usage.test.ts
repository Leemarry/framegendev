import { describe, expect, it } from "vitest";
import { registeredSystemPromptUsageIds, systemPromptUsageFor } from "./system-prompt-usage";

// 与 packages/instructions 的官方资产清单保持一致（official_test.go 同源）。
const officialPromptTemplateIds = [
	"AGENTS",
	"TOOLS",
	"DOCUMENT_RULES",
	"PROMPT_OPTIMIZE",
	"VIDEO_PROMPT_OPTIMIZE",
	"DIRECTOR_PLANNER",
	"TEXT_REWRITE",
	"CAPTION_TRANSLATION",
	"NLE_EDIT_ASSISTANT",
	"STORYBOARD_CONTINUITY_FIX",
	"STORYBOARD_OPTIMIZE",
	"TEXT_UTILITY",
	"AGENT_FINAL_MESSAGE",
	"AGENT_PERSONA",
	"SESSION_TITLE",
	"SYSTEM_PROMPT_DOCTOR",
	"STYLE_REVERSE",
];

describe("system-prompt-usage", () => {
	it("每条官方提示词都登记了「用在哪里」的说明", () => {
		expect(registeredSystemPromptUsageIds).toEqual([...officialPromptTemplateIds].sort());
	});

	it("说明里既有入口也有触发动作，不留空话", () => {
		for (const id of officialPromptTemplateIds) {
			const usage = systemPromptUsageFor(id);
			expect(usage.summary.length, id).toBeGreaterThan(6);
			expect(usage.scene.length, id).toBeGreaterThan(4);
			expect(usage.trigger.length, id).toBeGreaterThan(4);
			expect(usage.effect.length, id).toBeGreaterThan(4);
			expect(usage.callout.length, id).toBeGreaterThan(2);
		}
	});

	it("后台自动生效的提示词会被标出来，用户不用去找入口", () => {
		const automatic = officialPromptTemplateIds.filter((id) => systemPromptUsageFor(id).automatic);
		expect(automatic).toEqual([
			"DOCUMENT_RULES",
			"TEXT_UTILITY",
			"AGENT_FINAL_MESSAGE",
			"AGENT_PERSONA",
			"SESSION_TITLE",
		]);
	});

	it("未登记的提示词回落到保守说明，而不是空白", () => {
		const usage = systemPromptUsageFor("SOMETHING_NEW");
		expect(usage.summary).toContain("后台自动生效");
		expect(usage.effect.length).toBeGreaterThan(4);
	});
});

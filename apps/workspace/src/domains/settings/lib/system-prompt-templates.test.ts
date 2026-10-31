import { describe, expect, it } from "vitest";
import type { PromptTemplate } from "@/domains/settings/api/prompt-templates";
import { resolveSystemPromptText } from "./system-prompt-templates";

const template = (overrides: Partial<PromptTemplate>): PromptTemplate => ({
	content: "",
	id: "PROMPT_OPTIMIZE",
	name: "提示词优化助手",
	source: "official",
	...overrides,
});

describe("resolveSystemPromptText", () => {
	it("未加载模板时回落到内置默认文本", () => {
		expect(resolveSystemPromptText(undefined, "PROMPT_OPTIMIZE", "默认")).toBe("默认");
	});

	it("模板不存在时回落到内置默认文本", () => {
		expect(resolveSystemPromptText([template({ id: "TEXT_REWRITE" })], "PROMPT_OPTIMIZE", "默认")) //
			.toBe("默认");
	});

	it("内容为空时回落到内置默认文本", () => {
		expect(
			resolveSystemPromptText([template({ content: "   \n  " })], "PROMPT_OPTIMIZE", "默认"),
		).toBe("默认");
	});

	it("有用户内容时使用服务端内容并去掉首尾空白", () => {
		expect(
			resolveSystemPromptText([template({ content: "\n自定义内容\n" })], "PROMPT_OPTIMIZE", "默认"),
		).toBe("自定义内容");
	});
});

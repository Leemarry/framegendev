import { describe, expect, it } from "vitest";
import type { CustomModel } from "../api/custom-providers";
import {
	aggregateModelKindLabel,
	inferAggregateModels,
	inferCustomModel,
	isUnsupportedAggregateModel,
	modelIdTokens,
} from "./custom-provider-inference";

/**
 * 后端 `custom.Definition.Validate` 的约束，这里复制一份做断言。
 *
 * 复制是有意的：测试要独立于实现，断言的目标是「保存能通过」，不是「实现和自己一致」。
 * 若后端规则变化，这些断言会先失败，提醒同步。
 */
const assertSatisfiesBackendRules = (model: CustomModel) => {
	if (model.protocol === "openai-images") {
		expect(model.kind).toBe("image");
		expect(model.generation || model.editing).toBe(true);
		expect(model.streaming).toBe(false);
		expect(model.tools).toBe(false);
		expect(model.vision).toBe(false);
		if (model.editing) {
			expect(model.maxReferenceImages ?? 0).toBeGreaterThanOrEqual(1);
			expect(model.maxReferenceImages ?? 0).toBeLessThanOrEqual(16);
		}
		for (const format of model.outputFormats ?? []) {
			expect(["png", "jpeg", "webp"]).toContain(format);
		}
		return;
	}
	expect(model.kind).toBe("text");
	expect(model.generation).toBe(false);
	expect(model.editing).toBe(false);
};

describe("modelIdTokens", () => {
	it("按非字母数字切分并小写", () => {
		expect(modelIdTokens("gpt-image-1")).toEqual(["gpt", "image", "1"]);
		expect(modelIdTokens("Flux_Kontext/Pro")).toEqual(["flux", "kontext", "pro"]);
	});
});

describe("isUnsupportedAggregateModel", () => {
	it("过滤掉向量、语音、审核这类非生成模型", () => {
		expect(isUnsupportedAggregateModel("text-embedding-3-large")).toBe(true);
		expect(isUnsupportedAggregateModel("tts-1")).toBe(true);
		expect(isUnsupportedAggregateModel("whisper-1")).toBe(true);
		expect(isUnsupportedAggregateModel("omni-moderation-latest")).toBe(true);
	});

	it("保留正常生成模型", () => {
		expect(isUnsupportedAggregateModel("gpt-4o-mini")).toBe(false);
		expect(isUnsupportedAggregateModel("gpt-image-1")).toBe(false);
	});
});

describe("inferCustomModel", () => {
	it("普通文本模型按所选协议判为文本", () => {
		const model = inferCustomModel("gpt-4o-mini", "GPT-4o mini", "openai-completions");
		expect(model.kind).toBe("text");
		expect(model.protocol).toBe("openai-completions");
		expect(model.streaming).toBe(true);
		expect(model.vision).toBe(true);
		assertSatisfiesBackendRules(model);
	});

	it("anthropic 协议下保持用户所选协议", () => {
		const model = inferCustomModel("claude-3-5-sonnet", "Claude", "anthropic-messages");
		expect(model.protocol).toBe("anthropic-messages");
		assertSatisfiesBackendRules(model);
	});

	it("名字里带 image 的判为图片生成模型", () => {
		const model = inferCustomModel("gpt-image-1", "gpt-image-1", "openai-completions");
		expect(model.kind).toBe("image");
		expect(model.protocol).toBe("openai-images");
		expect(model.generation).toBe(true);
		assertSatisfiesBackendRules(model);
	});

	it("flux kontext 判为可改图", () => {
		const model = inferCustomModel("flux-kontext-pro", "FLUX Kontext Pro", "openai-completions");
		expect(model.kind).toBe("image");
		expect(model.editing).toBe(true);
		expect(model.maxReferenceImages).toBe(1);
		assertSatisfiesBackendRules(model);
	});

	it("选中图片协议时，即便模型名不像图片也按图片处理", () => {
		const model = inferCustomModel("some-model-x", "Some Model", "openai-images");
		expect(model.kind).toBe("image");
		assertSatisfiesBackendRules(model);
	});

	it("视频模型不会被误判成图片", () => {
		const model = inferCustomModel("kling-video-v1", "Kling Video", "openai-completions");
		expect(model.kind).toBe("text");
		assertSatisfiesBackendRules(model);
	});

	it("显示名为空时回退到 id", () => {
		expect(inferCustomModel("m1", "", "openai-completions").name).toBe("m1");
	});
});

describe("inferAggregateModels", () => {
	it("过滤不可用模型并报告跳过的 id", () => {
		const result = inferAggregateModels(
			[
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "text-embedding-3-small", name: "Embedding" },
				{ id: "dall-e-3", name: "DALL·E 3" },
			],
			"openai-completions",
		);
		expect(result.models.map((m) => m.id)).toEqual(["gpt-4o", "dall-e-3"]);
		expect(result.skipped).toEqual(["text-embedding-3-small"]);
	});

	it("每个模型都满足后端校验规则", () => {
		const result = inferAggregateModels(
			[
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "gpt-image-1", name: "gpt-image-1" },
				{ id: "flux-kontext-pro", name: "FLUX Kontext" },
				{ id: "seedream-3", name: "Seedream" },
				{ id: "claude-sonnet-4", name: "Claude" },
			],
			"openai-completions",
		);
		expect(result.models).toHaveLength(5);
		for (const model of result.models) assertSatisfiesBackendRules(model);
	});

	it("同一协议下重复的模型 id 只保留一条", () => {
		const result = inferAggregateModels(
			[
				{ id: "gpt-4o", name: "GPT-4o" },
				{ id: "gpt-4o", name: "GPT-4o" },
			],
			"openai-completions",
		);
		expect(result.models).toHaveLength(1);
	});

	it("忽略空白 id", () => {
		const result = inferAggregateModels(
			[
				{ id: "   ", name: "blank" },
				{ id: "gpt-4o", name: "GPT-4o" },
			],
			"openai-completions",
		);
		expect(result.models).toHaveLength(1);
	});
});

describe("aggregateModelKindLabel", () => {
	it("区分文本、图片与可改图", () => {
		expect(aggregateModelKindLabel(inferCustomModel("gpt-4o", "", "openai-completions"))).toBe(
			"文本",
		);
		expect(aggregateModelKindLabel(inferCustomModel("dall-e-3", "", "openai-completions"))).toBe(
			"图片",
		);
		expect(
			aggregateModelKindLabel(inferCustomModel("flux-kontext-pro", "", "openai-completions")),
		).toBe("图片 · 可改图");
	});
});

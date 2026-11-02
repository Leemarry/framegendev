import { afterEach, describe, expect, it } from "vitest";
import type { GenerationModelsResponse } from "@/domains/generation/api/generation";
import {
	lastUsedCodexModelId,
	rememberLastUsedModelRouteId,
} from "@/domains/generation/lib/last-used-model";
import { defaultPromptOptimizeModelOption, promptOptimizeModelOptions } from "./usePromptOptimize";

const textRoute = (
	id: string,
	provider: string,
	label: string,
	model: string,
	versionId: string,
) => ({
	configured: true,
	familyId: versionId,
	id,
	kind: "text" as const,
	label,
	model,
	params: [],
	provider,
	status: "available" as const,
	versionId,
});

const version = (id: string, label: string) => ({
	familyId: id,
	id,
	kind: "text" as const,
	label,
});

// 真实场景：官方 DeepSeek 和中转 kittyapi 各提供一个 deepseek 模型。
// 自定义供应商的 route.label 是模型名（custom.Definition.Route 里 Label: m.Name），
// 所以供应商名绝不能从 route.label 推，否则左栏会出现两个都叫 deepseek 的分组。
const twoDeepSeeks: GenerationModelsResponse = {
	families: [
		{ id: "deepseek-text", kind: "text", label: "DeepSeek" },
		{ id: "kitty-text", kind: "text", label: "kittyapi · deepseek-v4.1-flash" },
	],
	providers: [
		{ id: "deepseek", label: "DeepSeek", providerType: "official" },
		{ id: "custom-kittyapi", label: "kittyapi", providerType: "aggregator" },
	],
	routes: [
		textRoute(
			"official.flash",
			"deepseek",
			"DeepSeek official",
			"deepseek-v4-flash",
			"deepseek-text",
		),
		textRoute(
			"custom-kittyapi-flash",
			"custom-kittyapi",
			"deepseek-v4.1-flash",
			"deepseek-v4.1-flash",
			"kitty-text",
		),
	],
	versions: [
		version("deepseek-text", "DeepSeek V4 Flash Text"),
		version("kitty-text", "deepseek-v4.1-flash"),
	],
	models: [],
} as unknown as GenerationModelsResponse;

describe("promptOptimizeModelOptions provider naming", () => {
	it("separates the official provider from a relay serving a similar model", () => {
		const options = promptOptimizeModelOptions(twoDeepSeeks);

		expect(options.map((option) => option.providerName)).toEqual(["DeepSeek", "kittyapi"]);
		expect(options.map((option) => option.providerType)).toEqual(["official", "aggregator"]);
		expect(options.map((option) => option.label)).toEqual([
			"DeepSeek V4 Flash Text · DeepSeek",
			"deepseek-v4.1-flash · kittyapi",
		]);
	});

	it("falls back to the built-in provider label when the catalog omits providers", () => {
		const options = promptOptimizeModelOptions({ ...twoDeepSeeks, providers: [] });

		// deepseek 有内置中文名可回退；自定义供应商退回 id 去掉 custom- 前缀，
		// 绝不能退回 route.label（那是模型名）。
		expect(options[0].providerName).toBe("DeepSeek");
		expect(options[1].providerName).toBe("kittyapi");
	});

	it("compacts a relay whose stored name is a bare URL", () => {
		// 真实数据里自定义供应商的名字常常整串是地址，只留主机名，否则左栏会被 URL 撑满。
		const options = promptOptimizeModelOptions({
			...twoDeepSeeks,
			providers: [
				{ id: "deepseek", label: "DeepSeek", providerType: "official" },
				{
					id: "custom-kittyapi",
					label: "https://cdn.kittyapi.xyz",
					providerType: "aggregator",
				},
			],
		});

		expect(options[1].providerName).toBe("cdn.kittyapi.xyz");
	});

	it("skips unconfigured and non-text routes", () => {
		const options = promptOptimizeModelOptions({
			...twoDeepSeeks,
			routes: [
				...twoDeepSeeks.routes,
				{ ...textRoute("off", "deepseek", "off", "off", "deepseek-text"), configured: false },
				{
					...textRoute("img", "deepseek", "img", "img", "deepseek-text"),
					kind: "image",
				},
			] as unknown as GenerationModelsResponse["routes"],
		});

		expect(options.map((option) => option.id)).toEqual(["official.flash", "custom-kittyapi-flash"]);
	});
});

describe("defaultPromptOptimizeModelOption", () => {
	const options = promptOptimizeModelOptions(twoDeepSeeks);

	afterEach(() => {
		window.localStorage.clear();
	});

	it("keeps the model the user optimized with last time, even when Codex is available", () => {
		rememberLastUsedModelRouteId("prompt-optimize", "custom-kittyapi-flash");

		expect(defaultPromptOptimizeModelOption(options, true)?.id).toBe("custom-kittyapi-flash");
	});

	it("defaults to Codex when the user last chose Codex", () => {
		rememberLastUsedModelRouteId("prompt-optimize", lastUsedCodexModelId);

		expect(defaultPromptOptimizeModelOption(options, true)).toBeNull();
		// Codex 不可用时退回目录里的默认文本模型，而不是无解。
		expect(defaultPromptOptimizeModelOption(options, false)?.id).toBe("official.flash");
	});

	it("falls back to the catalog heuristic before the user has ever chosen", () => {
		expect(defaultPromptOptimizeModelOption(options, true)).toBeNull();
		expect(defaultPromptOptimizeModelOption(options, false)?.id).toBe("official.flash");
	});

	it("ignores a remembered model that left the catalog", () => {
		rememberLastUsedModelRouteId("prompt-optimize", "route-removed");

		expect(defaultPromptOptimizeModelOption(options, true)?.id).toBe("official.flash");
	});
});

describe("local Agent catalog", () => {
	const emptyCatalog: GenerationModelsResponse = {
		families: [],
		versions: [],
		routes: [],
		models: [],
		providers: [],
	};
	it.each(["dsh", "codebuddy"])("offers only the installed %s Agent", (id) => {
		const options = promptOptimizeModelOptions(emptyCatalog, [
			{ id, name: `Detected ${id}`, models: [{ id: "relay/runtime-model", name: "Live model" }] },
		]);
		expect(options).toHaveLength(1);
		expect(options[0].route.id).toBe(`local-agent/${id}/relay/runtime-model`);
		expect(options[0].route.model).toBe("relay/runtime-model");
		expect(options[0].providerName).toBe(`Detected ${id}`);
	});
	it("has no local entries before installation and discovers the next refresh", () => {
		expect(promptOptimizeModelOptions(emptyCatalog, [])).toHaveLength(0);
		expect(
			promptOptimizeModelOptions(emptyCatalog, [
				{ id: "codebuddy", name: "WorkBuddy account", models: [{ id: "hy4", name: "Hy4" }] },
			]),
		).toHaveLength(1);
	});
});

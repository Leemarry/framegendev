import { expect, it } from "vitest";
import type { GenerationModelsResponse } from "@/domains/generation/api/generation";
import { rememberedImageBatchSettings } from "./remembered-batch-settings";

const catalog: GenerationModelsResponse = {
	models: [],
	providers: [],
	families: [{ id: "f", kind: "image", label: "Image" }],
	versions: [
		{
			id: "v",
			familyId: "f",
			kind: "image",
			label: "V1",
			canonicalModel: "m",
			capabilities: { async: false, supportsReferenceUrls: true },
		},
	],
	routes: [
		{
			id: "r",
			familyId: "f",
			versionId: "v",
			kind: "image",
			label: "Image",
			configured: true,
			status: "available",
			model: "m",
			provider: "openai",
			adapter: "test",
			async: false,
			docUrl: "",
			supportsReferenceUrls: true,
			params: [],
		},
	],
};
it("uses the exact remembered model and rebuilds request references", () => {
	const settings = rememberedImageBatchSettings(catalog, { routeId: "r" }, []);
	expect(settings?.route.id).toBe("r");
	expect(settings?.referenceAssetIds).toBeUndefined();
});
it("never falls back to an available model or silently drops a missing prompt pack", () => {
	expect(rememberedImageBatchSettings(catalog, { routeId: "removed" }, [])).toBeNull();
	expect(
		rememberedImageBatchSettings(
			catalog,
			{ routeId: "r", usePromptSupplement: true, promptSupplementItemIds: ["missing"] },
			[],
		),
	).toBeNull();
	expect(
		rememberedImageBatchSettings(
			catalog,
			{ routeId: "r", usePromptOptimization: true, promptOptimizeRouteId: "removed" },
			[],
		),
	).toBeNull();
	expect(
		rememberedImageBatchSettings(
			{ ...catalog, routes: catalog.routes.map((route) => ({ ...route, configured: false })) },
			{ routeId: "r" },
			[],
		),
	).toBeNull();
});

it("sends only append content when optimization is disabled", () => {
	const promptItems = [
		{ id: "style", name: "风格", prompt: "原样风格", categoryLabel: "风格" },
		{ id: "layout", name: "版式", prompt: "原样版式", categoryLabel: "版式" },
	];
	const settings = rememberedImageBatchSettings(
		catalog,
		{
			routeId: "r",
			usePromptOptimization: false,
			promptOptimizeDirect: true,
			promptOptimizeItemId: "style",
			usePromptSupplement: true,
			promptSupplementItemIds: ["layout"],
			promptSupplementText: "补充原文",
		},
		promptItems,
	);
	expect(settings?.promptOptimization).toBeUndefined();
	expect(settings?.promptSupplements).toEqual([
		{ referenceId: "layout", referenceName: "版式", referencePrompt: "原样版式" },
		{ referenceName: "补充内容", referencePrompt: "补充原文" },
	]);
	expect(
		rememberedImageBatchSettings(
			catalog,
			{
				routeId: "r",
				promptOptimizeDirect: true,
				promptOptimizeItemId: "missing",
			},
			promptItems,
		)?.promptOptimization,
	).toBeUndefined();
});

it("restores an inline supplement for direct remembered generation", () => {
	const settings = rememberedImageBatchSettings(
		catalog,
		{
			routeId: "r",
			usePromptSupplement: true,
			promptSupplementInlineItems: [{ referenceName: "附加", referencePrompt: "附加原文" }],
		},
		[],
	);
	expect(settings?.promptSupplements).toEqual([
		{ referenceName: "附加", referencePrompt: "附加原文" },
	]);
});

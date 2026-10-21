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

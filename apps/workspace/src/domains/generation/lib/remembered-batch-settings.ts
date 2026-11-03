import { isConfiguredRoute } from "@/domains/generation/hooks/generationCatalog";
import type { GenerationModelsResponse } from "@/domains/generation/api/generation";
import { batchGenerationSettingsFromValue } from "@/domains/generation/components/BatchGenerationSettingsDialog";
import { generationSettingsValueForSubmit } from "@/domains/generation/components/generationSettingsValue";
import type { PromptInsertItem } from "@/domains/generation/components/PromptSlashCommand";
import {
	useBatchGenerationSettingsPreferenceStore,
	type BatchGenerationStoredSettings,
} from "@/domains/generation/stores/batch-generation-settings";

// Automatic submission must validate the remembered route and pack IDs before
// normalization: the interactive form's fallback route is not user consent.
export const rememberedImageBatchSettings = (
	catalog: GenerationModelsResponse,
	stored: BatchGenerationStoredSettings,
	promptItems: PromptInsertItem[],
) => {
	if (
		stored.usePromptOptimization &&
		!catalog.routes.some(
			(route) =>
				route.id === stored.promptOptimizeRouteId &&
				route.kind === "text" &&
				isConfiguredRoute(route),
		)
	)
		return null;
	const ids = new Set(promptItems.map((item) => item.id));
	if (
		stored.usePromptOptimization &&
		(stored.promptOptimizeItemId
			? !ids.has(stored.promptOptimizeItemId)
			: !stored.promptOptimizeInlinePrompt)
	)
		return null;
	if (
		stored.usePromptSupplement &&
		((!stored.promptSupplementItemIds?.length && !stored.promptSupplementInlineItems?.length) ||
			stored.promptSupplementItemIds?.some((id) => !ids.has(id)))
	)
		return null;
	const value = generationSettingsValueForSubmit(
		catalog,
		{
			kind: "image",
			routeId: stored.routeId,
			params: stored.params,
			promptSupplementText: stored.promptSupplementText,
			promptOptimization: {
				enabled: stored.usePromptOptimization === true,
				instructions: stored.promptOptimizeInstructions,
				referenceId: stored.promptOptimizeItemId,
				referenceName: stored.promptOptimizeInlineName,
				referencePrompt: stored.promptOptimizeInlinePrompt,
				routeId: stored.promptOptimizeRouteId,
			},
			promptSupplements: stored.usePromptSupplement
				? [
						...(stored.promptSupplementItemIds ?? []).map((referenceId) => ({ referenceId })),
						...(stored.promptSupplementInlineItems ?? []),
					]
				: [],
			referenceAssetIds: [],
		},
		promptItems,
	);
	const settings = value ? batchGenerationSettingsFromValue(catalog, value) : null;
	return settings
		? { ...settings, concurrency: useBatchGenerationSettingsPreferenceStore.getState().concurrency }
		: null;
};

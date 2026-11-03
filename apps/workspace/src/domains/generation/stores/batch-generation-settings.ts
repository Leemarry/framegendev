import type { GenerationKind } from "@/domains/generation/api/generation";
import {
	generationPreferenceCategories,
	type GenerationPreferenceCategory,
} from "@/domains/generation/lib/generation-preference-category";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { immer } from "zustand/middleware/immer";

export type BatchGenerationDialogKind = Extract<GenerationKind, "image" | "video">;

export interface BatchGenerationStoredSettings {
	familyId?: string;
	params?: Record<string, unknown>;
	promptOptimizeItemId?: string;
	promptOptimizeInstructions?: string;
	promptOptimizeRouteId?: string;
	promptOptimizeDirect?: boolean;
	promptOptimizeInlineName?: string;
	promptOptimizeInlinePrompt?: string;
	promptSupplementItemIds?: string[];
	promptSupplementInlineItems?: { referenceName: string; referencePrompt: string }[];
	promptSupplementText?: string;
	routeId?: string;
	usePromptOptimization?: boolean;
	usePromptSupplement?: boolean;
	versionId?: string;
}

export type BatchGenerationStoredSettingsMap = Partial<
	Record<BatchGenerationDialogKind, BatchGenerationStoredSettings>
>;

export type BatchGenerationStoredSettingsByCategory = Partial<
	Record<GenerationPreferenceCategory, BatchGenerationStoredSettingsMap>
>;

interface BatchGenerationSettingsPreferenceState {
	concurrency: number;
	setConcurrency: (value: number) => void;
	settingsByCategory: BatchGenerationStoredSettingsByCategory;
	settingsByKind: BatchGenerationStoredSettingsMap;
	setCategorySettings: (
		category: GenerationPreferenceCategory,
		kind: BatchGenerationDialogKind,
		settings: BatchGenerationStoredSettings,
	) => void;
	setSettings: (kind: BatchGenerationDialogKind, settings: BatchGenerationStoredSettings) => void;
}

export const batchGenerationSettingsStorageKey = "generation.batch-settings.v1";

export const batchGenerationPromptOptimizationDefaultEnabled = false;
export const batchGenerationPromptSupplementDefaultEnabled = false;

export const batchGenerationPromptOptimizationEnabled = (
	settings: BatchGenerationStoredSettings | null | undefined,
) =>
	typeof settings?.usePromptOptimization === "boolean"
		? settings.usePromptOptimization
		: batchGenerationPromptOptimizationDefaultEnabled;

export const batchGenerationPromptSupplementEnabled = (
	settings: BatchGenerationStoredSettings | null | undefined,
) =>
	typeof settings?.usePromptSupplement === "boolean"
		? settings.usePromptSupplement
		: batchGenerationPromptSupplementDefaultEnabled;

export const useBatchGenerationSettingsPreferenceStore =
	create<BatchGenerationSettingsPreferenceState>()(
		persist(
			immer((set) => ({
				concurrency: 3,
				setConcurrency: (value) =>
					set((state) => {
						state.concurrency = Number.isFinite(value)
							? Math.max(1, Math.min(50, Math.floor(value)))
							: 3;
					}),
				settingsByCategory: readLegacyBatchGenerationSettingsByCategory(),
				settingsByKind: readLegacyBatchGenerationSettings(),
				setCategorySettings: (category, kind, settings) =>
					set((state) => {
						state.settingsByCategory[category] = {
							...state.settingsByCategory[category],
							[kind]: batchGenerationStoredSettingsForPersistence(settings),
						};
					}),
				setSettings: (kind, settings) =>
					set((state) => {
						state.settingsByKind[kind] = batchGenerationStoredSettingsForPersistence(settings);
					}),
			})),
			{
				name: batchGenerationSettingsStorageKey,
				storage: createJSONStorage(() => localStorage),
				version: 2,
				migrate: (persisted) => persisted,
				partialize: (state) => ({
					concurrency: state.concurrency,
					settingsByCategory: state.settingsByCategory,
					settingsByKind: state.settingsByKind,
				}),
				merge: (persisted, current) => {
					const state =
						(persisted as
							| Partial<
									Pick<
										BatchGenerationSettingsPreferenceState,
										"settingsByCategory" | "settingsByKind" | "concurrency"
									>
							  >
							| undefined) ?? {};
					const settingsByKind = normalizeBatchGenerationStoredSettingsMap(state.settingsByKind);
					const fallbackByKind = hasBatchGenerationStoredSettings(settingsByKind)
						? settingsByKind
						: current.settingsByKind;
					const settingsByCategory = seedBatchGenerationStoredSettingsByCategory(
						normalizeBatchGenerationStoredSettingsByCategory(state.settingsByCategory),
						fallbackByKind,
					);
					return {
						...current,
						concurrency:
							typeof state.concurrency === "number" &&
							Number.isInteger(state.concurrency) &&
							state.concurrency >= 1 &&
							state.concurrency <= 50
								? state.concurrency
								: 3,
						settingsByCategory: hasBatchGenerationStoredSettingsByCategory(settingsByCategory)
							? settingsByCategory
							: current.settingsByCategory,
						settingsByKind: hasBatchGenerationStoredSettings(settingsByKind)
							? settingsByKind
							: current.settingsByKind,
					};
				},
			},
		),
	);

function readLegacyBatchGenerationSettings(): BatchGenerationStoredSettingsMap {
	if (typeof localStorage === "undefined") return {};
	try {
		const rawValue = localStorage.getItem(batchGenerationSettingsStorageKey);
		if (!rawValue) return {};
		const parsed = JSON.parse(rawValue) as unknown;
		if (!isRecord(parsed) || "state" in parsed) return {};
		return normalizeBatchGenerationStoredSettingsMap(parsed);
	} catch {
		return {};
	}
}

/** 旧版按生成类型保存的设置提升为“通用设置”，再在每个资源类型首次使用时各复制一份。 */
function readLegacyBatchGenerationSettingsByCategory(): BatchGenerationStoredSettingsByCategory {
	return seedBatchGenerationStoredSettingsByCategory({}, readLegacyBatchGenerationSettings());
}

function normalizeBatchGenerationStoredSettingsMap(
	value: unknown,
): BatchGenerationStoredSettingsMap {
	if (!isRecord(value)) return {};
	return {
		image: normalizeBatchGenerationStoredSettings(value.image) ?? undefined,
		video: normalizeBatchGenerationStoredSettings(value.video) ?? undefined,
	};
}

function normalizeBatchGenerationStoredSettingsByCategory(
	value: unknown,
): BatchGenerationStoredSettingsByCategory {
	if (!isRecord(value)) return {};
	const byCategory: BatchGenerationStoredSettingsByCategory = {};
	for (const category of generationPreferenceCategories) {
		const settings = normalizeBatchGenerationStoredSettingsMap(value[category]);
		if (hasBatchGenerationStoredSettings(settings)) byCategory[category] = settings;
	}
	return byCategory;
}

function seedBatchGenerationStoredSettingsByCategory(
	byCategory: BatchGenerationStoredSettingsByCategory,
	settingsByKind: BatchGenerationStoredSettingsMap,
): BatchGenerationStoredSettingsByCategory {
	if (!hasBatchGenerationStoredSettings(settingsByKind)) return byCategory;
	const seeded: BatchGenerationStoredSettingsByCategory = { ...byCategory };
	for (const category of generationPreferenceCategories) {
		if (!seeded[category]) {
			seeded[category] = structuredClone(settingsByKind);
		}
	}
	return seeded;
}

function hasBatchGenerationStoredSettings(settings: BatchGenerationStoredSettingsMap) {
	return Boolean(settings.image || settings.video);
}

function hasBatchGenerationStoredSettingsByCategory(
	settings: BatchGenerationStoredSettingsByCategory,
) {
	return generationPreferenceCategories.some((category) =>
		hasBatchGenerationStoredSettings(settings[category] ?? {}),
	);
}

export function normalizeBatchGenerationStoredSettings(
	value: unknown,
): BatchGenerationStoredSettings | null {
	if (!isRecord(value)) return null;

	return compactBatchGenerationStoredSettings({
		familyId: stringValue(value.familyId),
		params: isRecord(value.params) ? { ...value.params } : undefined,
		promptOptimizeItemId: stringValue(value.promptOptimizeItemId),
		promptOptimizeInstructions: stringValue(value.promptOptimizeInstructions),
		promptOptimizeRouteId: stringValue(value.promptOptimizeRouteId),
		promptOptimizeDirect:
			typeof value.promptOptimizeDirect === "boolean" ? value.promptOptimizeDirect : undefined,
		promptOptimizeInlineName: stringValue(value.promptOptimizeInlineName),
		promptOptimizeInlinePrompt: stringValue(value.promptOptimizeInlinePrompt),
		promptSupplementItemIds: promptSupplementItemIdsValue(value),
		promptSupplementInlineItems: promptSupplementInlineItemsValue(
			value.promptSupplementInlineItems,
		),
		promptSupplementText:
			typeof value.promptSupplementText === "string" ? value.promptSupplementText : undefined,
		routeId: stringValue(value.routeId),
		usePromptOptimization:
			typeof value.usePromptOptimization === "boolean" ? value.usePromptOptimization : undefined,
		usePromptSupplement:
			typeof value.usePromptSupplement === "boolean" ? value.usePromptSupplement : undefined,
		versionId: stringValue(value.versionId),
	});
}

// Media references remain request-scoped; explicitly selected library text is a
// saved preference because it has no stable prompt-pack id to restore.
export const batchGenerationStoredSettingsForPersistence = (
	settings: BatchGenerationStoredSettings,
): BatchGenerationStoredSettings => normalizeBatchGenerationStoredSettings(settings) ?? {};

function compactBatchGenerationStoredSettings(
	settings: BatchGenerationStoredSettings,
): BatchGenerationStoredSettings {
	const next: BatchGenerationStoredSettings = {};
	const familyId = stringValue(settings.familyId);
	const promptOptimizeItemId = stringValue(settings.promptOptimizeItemId);
	const promptOptimizeInstructions = stringValue(settings.promptOptimizeInstructions);
	const promptOptimizeRouteId = stringValue(settings.promptOptimizeRouteId);
	const promptSupplementItemIds = promptSupplementItemIdsValue({
		promptSupplementItemIds: settings.promptSupplementItemIds,
	});
	const routeId = stringValue(settings.routeId);
	const versionId = stringValue(settings.versionId);
	if (familyId) next.familyId = familyId;
	if (settings.params && Object.keys(settings.params).length > 0)
		next.params = { ...settings.params };
	if (promptOptimizeItemId) next.promptOptimizeItemId = promptOptimizeItemId;
	if (promptOptimizeInstructions) next.promptOptimizeInstructions = promptOptimizeInstructions;
	if (promptOptimizeRouteId) next.promptOptimizeRouteId = promptOptimizeRouteId;
	if (typeof settings.promptOptimizeDirect === "boolean")
		next.promptOptimizeDirect = settings.promptOptimizeDirect;
	if (settings.promptOptimizeInlineName)
		next.promptOptimizeInlineName = settings.promptOptimizeInlineName;
	if (settings.promptOptimizeInlinePrompt)
		next.promptOptimizeInlinePrompt = settings.promptOptimizeInlinePrompt;
	if (promptSupplementItemIds) next.promptSupplementItemIds = promptSupplementItemIds;
	const inlineItems = promptSupplementInlineItemsValue(settings.promptSupplementInlineItems);
	if (inlineItems) next.promptSupplementInlineItems = inlineItems;
	if (settings.promptSupplementText) next.promptSupplementText = settings.promptSupplementText;
	if (routeId) next.routeId = routeId;
	if (typeof settings.usePromptOptimization === "boolean") {
		next.usePromptOptimization = settings.usePromptOptimization;
	}
	if (typeof settings.usePromptSupplement === "boolean") {
		next.usePromptSupplement = settings.usePromptSupplement;
	}
	if (versionId) next.versionId = versionId;
	return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown) {
	return typeof value === "string" ? value.trim() : undefined;
}

function promptSupplementItemIdsValue(value: Record<string, unknown>): string[] | undefined {
	const candidates = Array.isArray(value.promptSupplementItemIds)
		? value.promptSupplementItemIds
		: [];
	// promptSupplementItemId is the legacy single-value field written before multi-select.
	const ids = [
		...new Set(
			[...candidates, value.promptSupplementItemId]
				.map(stringValue)
				.filter((id): id is string => Boolean(id)),
		),
	];
	return ids.length > 0 ? ids : undefined;
}

function promptSupplementInlineItemsValue(value: unknown) {
	if (!Array.isArray(value)) return undefined;
	const items = value.flatMap((item) => {
		if (!isRecord(item)) return [];
		const referencePrompt = stringValue(item.referencePrompt);
		if (!referencePrompt) return [];
		return [{ referenceName: stringValue(item.referenceName) || "提示词库", referencePrompt }];
	});
	return items.length ? items : undefined;
}

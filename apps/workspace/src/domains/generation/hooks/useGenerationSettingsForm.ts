import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "@/shared/lib/toast";
import type {
	GenerationFamily,
	GenerationModelsResponse,
	GenerationRoute,
	GenerationVersion,
} from "@/domains/generation/api/generation";
import {
	batchGenerationStoredSettingsFromValue,
	type GenerationSettingsKind,
	type GenerationSettingsValue,
	generationSettingsValueForSubmit,
	normalizeGenerationSettingsValue,
	resolveGenerationSettingsValue,
} from "@/domains/generation/components/generationSettingsValue";
import { resolveGenerationRouteParamControls } from "@/domains/generation/components/generationRouteParamControls";
import type { PromptInsertItem } from "@/domains/generation/components/PromptSlashCommand";
import { useGenerationCountControl } from "@/domains/generation/components/useGenerationCountControl";
import {
	findConfiguredGenerationRoute,
	findUsableGenerationRoute,
	isConfiguredRoute,
	maxReferenceUrlsForRoute,
	preferredRoute,
} from "@/domains/generation/hooks/generationCatalog";
import {
	defaultPromptOptimizeModelOption,
	promptOptimizeModelOptions as listPromptOptimizeModelOptions,
	type PromptOptimizeModelOption,
} from "@/domains/generation/hooks/usePromptOptimize";
import { useGenerationWorkspace } from "@/domains/generation/hooks/useGenerationWorkspace";
import { useCodexTextAvailability } from "@/domains/generation/hooks/useCodexTextAvailability";
import {
	batchGenerationPromptSupplementEnabled,
	useBatchGenerationSettingsPreferenceStore,
} from "@/domains/generation/stores/batch-generation-settings";
import type { GenerationPreferenceCategory } from "@/domains/generation/lib/generation-preference-category";
import {
	defaultPromptPackId,
	rememberPromptPackId,
} from "@/domains/generation/lib/last-used-model";
import {
	generationPresetPayloadVersion,
	generationPresetRestoreFromPayload,
	normalizeGenerationPresetName,
	type GenerationPresetPayload,
	type GenerationPresetView,
} from "@/domains/generation/lib/generation-presets";
import {
	deleteGenerationPresetRequest,
	generationPresetListKey,
	listGenerationPresets,
	putGenerationPreset,
} from "@/domains/generation/api/generation-presets";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { uploadMediaAsset } from "@/domains/workspace/api/media";

export interface UseGenerationSettingsFormOptions {
	defaultValue?: unknown;
	kind: GenerationSettingsKind;
	onValueChange?: (value: GenerationSettingsValue) => void;
	persist?: boolean;
	preferenceCategory?: GenerationPreferenceCategory;
	projectId?: string;
	uploadIdPrefix?: string;
}

export interface GenerationSettingsFormController {
	catalog: GenerationModelsResponse;
	codexAvailable: boolean;
	deleteGenerationPreset: (id: string) => Promise<void>;
	error: string | null;
	canSaveGenerationPreset: boolean;
	generationCountControl: ReturnType<typeof useGenerationCountControl>["generationCountControl"];
	generationPresets: GenerationPresetView[];
	hasAvailableRoute: boolean;
	hasConfiguredRoutesForKind: boolean;
	hasLiveCatalog: boolean;
	imageReferenceAssets: MediaAsset[];
	isBusy: boolean;
	isReady: boolean;
	isUploadingReference: boolean;
	isValid: boolean;
	maxReferenceImages?: number;
	mutateMediaAssets: () => void | Promise<unknown>;
	promptInsertItems: PromptInsertItem[];
	promptOptimizationInstructions: string;
	promptOptimizationModelOptions: PromptOptimizeModelOption[];
	promptSupplementEnabled: boolean;
	referenceDialogOpen: boolean;
	referenceInputId: string;
	routeParamControls: ReturnType<typeof resolveGenerationRouteParamControls>;
	saveGenerationPreset: (name: string) => Promise<void>;
	selectedFamily: GenerationFamily;
	selectedPromptOptimizationItem: PromptInsertItem | null;
	selectedPromptOptimizationModel: PromptOptimizeModelOption | null;
	selectedPromptSupplementItems: PromptInsertItem[];
	selectedReferenceAssets: MediaAsset[];
	selectedRoute: GenerationRoute;
	selectedVersion: GenerationVersion;
	supportsReferenceImages: boolean;
	value: GenerationSettingsValue;
	visibleFamilies: GenerationFamily[];
	visibleFamilyRoutes: GenerationRoute[];
	visibleVersions: GenerationVersion[];
	applyGenerationPreset: (id: string) => void;
	setPromptOptimizationEnabled: (enabled: boolean) => void;
	setPromptOptimizationInstructions: (instructions: string) => void;
	setPromptOptimizationItemId: (id: string | null) => void;
	setPromptOptimizationRouteId: (id: string) => void;
	setPromptSupplementEnabled: (enabled: boolean) => void;
	setReferenceDialogOpen: (open: boolean) => void;
	togglePromptSupplementItem: (id: string) => void;
	toggleReferenceAsset: (asset: MediaAsset) => void;
	updateFamily: (familyId: string) => void;
	updateModelRoute: (versionId: string, routeId: string) => void;
	updateParam: (name: string, value: unknown) => void;
	updateParams: (patch: Record<string, unknown>) => void;
	uploadReferenceAsset: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
}

export const useGenerationSettingsForm = ({
	defaultValue,
	kind,
	onValueChange,
	persist = true,
	preferenceCategory,
	projectId,
	uploadIdPrefix = "generation-settings",
}: UseGenerationSettingsFormOptions): GenerationSettingsFormController => {
	const codexAvailable = useCodexTextAvailability();
	const storedSettings = useBatchGenerationSettingsPreferenceStore((state) =>
		preferenceCategory
			? (state.settingsByCategory[preferenceCategory]?.[kind] ?? null)
			: (state.settingsByKind[kind] ?? null),
	);
	const setStoredSettings = useBatchGenerationSettingsPreferenceStore((state) => state.setSettings);
	const setCategoryStoredSettings = useBatchGenerationSettingsPreferenceStore(
		(state) => state.setCategorySettings,
	);
	const workspace = useGenerationWorkspace({
		initialKind: kind,
		initialPrompt: "",
		modelPreferenceScopeId: projectId,
		persistModelSelection: false,
		projectId,
		projectStyleOnly: true,
		uploadIdPrefix,
		useRawPrompt: true,
	});
	const promptItemsLoaded = workspace.hasLoadedPromptInsertItems;
	const promptItemsForNormalization = promptItemsLoaded
		? workspace.promptReferenceItems
		: undefined;
	const [value, setValue] = useState<GenerationSettingsValue>(() =>
		emptyGenerationSettingsValue(kind),
	);
	const { data: presetData, mutate: mutatePresets } = useSWR(
		projectId ? generationPresetListKey(projectId, kind) : null,
		() => listGenerationPresets(projectId ?? "", kind),
		{ revalidateOnFocus: false },
	);
	const presetRecords = useMemo(() => presetData ?? [], [presetData]);
	const valueRef = useRef(value);
	const onValueChangeRef = useRef(onValueChange);
	const initializedKeyRef = useRef("");
	const [initializedKey, setInitializedKey] = useState("");
	const routeParamsRef = useRef<Record<string, Record<string, unknown>>>({});
	const [promptSupplementEnabled, setPromptSupplementEnabledState] = useState(false);
	const promptSupplementEnabledRef = useRef(false);
	const [promptSupplementDraftItemIds, setPromptSupplementDraftItemIds] = useState<string[]>([]);
	const promptSupplementDraftItemIdsRef = useRef<string[]>([]);
	const [promptOptimizationDraftItemId, setPromptOptimizationDraftItemId] = useState<string | null>(
		null,
	);
	const promptOptimizationDraftItemIdRef = useRef<string | null>(null);
	const promptOptimizationDraftItemClearedRef = useRef(false);
	const [promptOptimizationDraftRouteId, setPromptOptimizationDraftRouteId] = useState("");
	const promptOptimizationDraftRouteIdRef = useRef("");
	const promptOptimizationDraftRouteClearedRef = useRef(false);
	const [promptOptimizationInstructions, setPromptOptimizationInstructionsState] = useState("");
	const promptOptimizationInstructionsRef = useRef("");
	const [referenceDialogOpen, setReferenceDialogOpen] = useState(false);
	const [isUploadingReference, setIsUploadingReference] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const defaultValueKey = stableValueKey(defaultValue);
	const initializationKey = `${kind}:${defaultValueKey}`;

	useEffect(() => {
		onValueChangeRef.current = onValueChange;
	}, [onValueChange]);
	const commitValue = useCallback((next: GenerationSettingsValue, notify = true) => {
		const changed = !sameGenerationSettingsValue(valueRef.current, next);
		if (next.routeId) routeParamsRef.current[next.routeId] = { ...next.params };
		valueRef.current = next;
		setValue((current) => (sameGenerationSettingsValue(current, next) ? current : next));
		if (notify && changed) onValueChangeRef.current?.(next);
	}, []);

	useEffect(() => {
		if (
			!workspace.hasLiveCatalog ||
			!workspace.hasSettledGenerationPreferences ||
			!workspace.hasSettledPromptInsertItems
		) {
			return;
		}
		const optimizationOptions = listPromptOptimizeModelOptions(workspace.catalog);
		const preferredOptimizationModel = defaultPromptOptimizeModelOption(
			optimizationOptions,
			codexAvailable,
		);

		if (initializedKeyRef.current !== initializationKey) {
			let next = resolveGenerationSettingsValue({
				catalog: workspace.catalog,
				contextValue: defaultValue,
				generationPreference: workspace.generationPreferences,
				kind,
				promptItems: promptItemsForNormalization,
				storedSettings,
			});
			const contextRouteId = recordString(defaultValue, "routeId");
			const usesContextValue = Boolean(contextRouteId && contextRouteId === next.routeId);
			const supplementEnabled = usesContextValue
				? recordArray(defaultValue, "promptSupplements").length > 0
				: batchGenerationPromptSupplementEnabled(storedSettings);
			const supplementDraftItemIds = normalizePromptSupplementDraftItemIds(
				usesContextValue
					? promptSupplementDraftItemIdsFromValue(defaultValue)
					: (storedSettings?.promptSupplementItemIds ?? []),
				workspace.promptReferenceItems,
				promptItemsLoaded,
			);
			const optimizationDraftItemId = resolvePromptOptimizationDraftItemId(
				usesContextValue
					? recordNestedString(defaultValue, "promptOptimization", "referenceId")
					: (storedSettings?.promptOptimizeItemId ?? ""),
				workspace.promptReferenceItems,
				promptItemsLoaded,
			);
			const optimizationDraftRouteId = resolvePromptOptimizationDraftRouteId(
				usesContextValue
					? recordNestedString(defaultValue, "promptOptimization", "routeId")
					: (storedSettings?.promptOptimizeRouteId ?? ""),
				optimizationOptions,
				preferredOptimizationModel,
				codexAvailable,
			);
			const optimizationEnabled = usesContextValue
				? recordNestedBoolean(defaultValue, "promptOptimization", "enabled")
				: storedSettings?.usePromptOptimization === true;
			const optimizationDraftItem = workspace.promptReferenceItems.find(
				(item) => item.id === optimizationDraftItemId,
			);
			const optimizationDraftModel = optimizationOptions.find(
				(option) => option.id === optimizationDraftRouteId,
			);
			const optimizationInstructions = usesContextValue
				? recordNestedString(defaultValue, "promptOptimization", "instructions")
				: (storedSettings?.promptOptimizeInstructions ?? "");

			promptSupplementEnabledRef.current = supplementEnabled;
			setPromptSupplementEnabledState(supplementEnabled);
			promptSupplementDraftItemIdsRef.current = supplementDraftItemIds;
			setPromptSupplementDraftItemIds(supplementDraftItemIds);
			promptOptimizationDraftItemIdRef.current = optimizationDraftItemId;
			promptOptimizationDraftItemClearedRef.current = false;
			setPromptOptimizationDraftItemId(optimizationDraftItemId);
			promptOptimizationDraftRouteIdRef.current = optimizationDraftRouteId;
			promptOptimizationDraftRouteClearedRef.current = false;
			setPromptOptimizationDraftRouteId(optimizationDraftRouteId);
			promptOptimizationInstructionsRef.current = optimizationInstructions;
			setPromptOptimizationInstructionsState(optimizationInstructions);
			next = {
				...next,
				promptOptimization: optimizationEnabled
					? promptOptimizationValue(
							optimizationDraftItem,
							optimizationDraftModel,
							codexAvailable,
							optimizationInstructions,
						)
					: { enabled: false },
				promptSupplements: supplementEnabled
					? promptSupplementValues(supplementDraftItemIds, workspace.promptReferenceItems)
					: [],
			};
			initializedKeyRef.current = initializationKey;
			setInitializedKey(initializationKey);
			commitValue(next);
			return;
		}

		const current = valueRef.current;
		const supplementDraftItemIds = normalizePromptSupplementDraftItemIds(
			promptSupplementDraftItemIdsRef.current,
			workspace.promptReferenceItems,
			promptItemsLoaded,
		);
		const optimizationDraftItemId = promptOptimizationDraftItemClearedRef.current
			? null
			: resolvePromptOptimizationDraftItemId(
					promptOptimizationDraftItemIdRef.current ?? "",
					workspace.promptReferenceItems,
					promptItemsLoaded,
				);
		const optimizationDraftRouteId = promptOptimizationDraftRouteClearedRef.current
			? ""
			: resolvePromptOptimizationDraftRouteId(
					promptOptimizationDraftRouteIdRef.current,
					optimizationOptions,
					preferredOptimizationModel,
					codexAvailable,
				);
		if (!sameStringList(promptSupplementDraftItemIdsRef.current, supplementDraftItemIds)) {
			promptSupplementDraftItemIdsRef.current = supplementDraftItemIds;
			setPromptSupplementDraftItemIds(supplementDraftItemIds);
		}
		if (promptOptimizationDraftItemIdRef.current !== optimizationDraftItemId) {
			promptOptimizationDraftItemIdRef.current = optimizationDraftItemId;
			setPromptOptimizationDraftItemId(optimizationDraftItemId);
		}
		if (promptOptimizationDraftRouteIdRef.current !== optimizationDraftRouteId) {
			promptOptimizationDraftRouteIdRef.current = optimizationDraftRouteId;
			setPromptOptimizationDraftRouteId(optimizationDraftRouteId);
		}
		const optimizationDraftItem = workspace.promptReferenceItems.find(
			(item) => item.id === optimizationDraftItemId,
		);
		const optimizationDraftModel = optimizationOptions.find(
			(option) => option.id === optimizationDraftRouteId,
		);
		const normalized = normalizeGenerationSettingsValue(
			workspace.catalog,
			kind,
			current,
			promptItemsForNormalization,
		);
		const next: GenerationSettingsValue = {
			...normalized,
			promptOptimization: current.promptOptimization.enabled
				? promptOptimizationValue(
						optimizationDraftItem,
						optimizationDraftModel,
						codexAvailable,
						promptOptimizationInstructionsRef.current,
					)
				: { enabled: false },
			promptSupplements: promptSupplementEnabledRef.current
				? promptSupplementValues(supplementDraftItemIds, workspace.promptReferenceItems)
				: [],
		};
		commitValue(next);
	}, [
		commitValue,
		codexAvailable,
		defaultValue,
		initializationKey,
		kind,
		promptItemsLoaded,
		promptItemsForNormalization,
		storedSettings,
		workspace.catalog,
		workspace.generationPreferences,
		workspace.hasLiveCatalog,
		workspace.hasSettledGenerationPreferences,
		workspace.hasSettledPromptInsertItems,
		workspace.promptReferenceItems,
	]);

	const selectedRoute = useMemo(
		() =>
			workspace.catalog.routes.find((route) => route.id === value.routeId) ??
			workspace.selectedRoute,
		[value.routeId, workspace.catalog.routes, workspace.selectedRoute],
	);
	const selectedFamily = useMemo(
		() =>
			workspace.catalog.families.find((family) => family.id === selectedRoute.familyId) ??
			workspace.selectedFamily,
		[selectedRoute.familyId, workspace.catalog.families, workspace.selectedFamily],
	);
	const selectedVersion = useMemo(
		() =>
			workspace.catalog.versions.find((version) => version.id === selectedRoute.versionId) ??
			workspace.selectedVersion,
		[selectedRoute.versionId, workspace.catalog.versions, workspace.selectedVersion],
	);
	const hasAvailableRoute =
		workspace.hasLiveCatalog &&
		Boolean(value.routeId) &&
		selectedRoute.id === value.routeId &&
		selectedRoute.kind === kind &&
		isConfiguredRoute(selectedRoute);
	const hasConfiguredRoutesForKind =
		workspace.hasLiveCatalog &&
		workspace.catalog.routes.some((route) => route.kind === kind && isConfiguredRoute(route));

	useEffect(() => {
		if (
			!persist ||
			initializedKey !== initializationKey ||
			!workspace.hasSettledGenerationPreferences ||
			!workspace.hasSettledPromptInsertItems ||
			!hasAvailableRoute
		) {
			return;
		}
		const stored = {
			...batchGenerationStoredSettingsFromValue(workspace.catalog, value),
			promptOptimizeInstructions: promptOptimizationInstructions || undefined,
			promptOptimizeItemId: promptOptimizationDraftItemId ?? undefined,
			promptOptimizeRouteId: promptOptimizationDraftRouteId || undefined,
			promptSupplementItemIds:
				promptSupplementDraftItemIds.length > 0 ? promptSupplementDraftItemIds : undefined,
			usePromptOptimization: value.promptOptimization.enabled,
			usePromptSupplement: promptSupplementEnabled,
		};
		if (preferenceCategory) {
			setCategoryStoredSettings(preferenceCategory, kind, stored);
		} else {
			setStoredSettings(kind, stored);
		}
	}, [
		hasAvailableRoute,
		initializationKey,
		initializedKey,
		kind,
		persist,
		preferenceCategory,
		promptOptimizationDraftItemId,
		promptOptimizationDraftRouteId,
		promptOptimizationInstructions,
		promptSupplementDraftItemIds,
		promptSupplementEnabled,
		setCategoryStoredSettings,
		setStoredSettings,
		value,
		workspace.catalog,
		workspace.hasSettledGenerationPreferences,
		workspace.hasSettledPromptInsertItems,
	]);
	const visibleFamilies = useMemo(
		() =>
			workspace.catalog.families.filter(
				(family) =>
					family.kind === kind &&
					workspace.catalog.routes.some(
						(route) => route.familyId === family.id && isConfiguredRoute(route),
					),
			),
		[kind, workspace.catalog.families, workspace.catalog.routes],
	);
	const visibleFamilyRoutes = useMemo(
		() =>
			workspace.catalog.routes.filter(
				(route) => route.familyId === selectedFamily.id && isConfiguredRoute(route),
			),
		[selectedFamily.id, workspace.catalog.routes],
	);
	const visibleVersions = useMemo(
		() =>
			workspace.catalog.versions.filter(
				(version) =>
					version.familyId === selectedFamily.id &&
					visibleFamilyRoutes.some((route) => route.versionId === version.id),
			),
		[selectedFamily.id, visibleFamilyRoutes, workspace.catalog.versions],
	);
	const routeParamControls = useMemo(
		() =>
			resolveGenerationRouteParamControls(selectedRoute, value.params, {
				referenceCount: value.referenceAssetIds.length,
			}),
		[selectedRoute, value.params, value.referenceAssetIds.length],
	);

	const updateParam = useCallback(
		(name: string, paramValue: unknown) => {
			const next = normalizeGenerationSettingsValue(
				workspace.catalog,
				kind,
				{
					...valueRef.current,
					params: { ...valueRef.current.params, [name]: paramValue },
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[commitValue, kind, promptItemsForNormalization, workspace.catalog],
	);

	// 视频设置里的一个开关会同时改两个值（开关位 + 参数值），必须一次提交，
	// 否则连续两次 updateParam 会拿同一个旧快照互相覆盖。
	const updateParams = useCallback(
		(patch: Record<string, unknown>) => {
			const next = normalizeGenerationSettingsValue(
				workspace.catalog,
				kind,
				{
					...valueRef.current,
					params: { ...valueRef.current.params, ...patch },
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[commitValue, kind, promptItemsForNormalization, workspace.catalog],
	);
	const { generationCountControl } = useGenerationCountControl({
		hasConfiguredRoutesForKind,
		onParamChange: updateParam,
		params: routeParamControls.countGroupParams,
		selectedParams: value.params,
	});

	const updateModelRoute = useCallback(
		(versionId: string, routeId: string) => {
			const route = workspace.catalog.routes.find(
				(item) =>
					item.id === routeId &&
					item.versionId === versionId &&
					item.kind === kind &&
					isConfiguredRoute(item),
			);
			if (!route) return;
			const next = normalizeGenerationSettingsValue(
				workspace.catalog,
				kind,
				{
					...valueRef.current,
					params: routeParamsRef.current[route.id] ?? {},
					routeId: route.id,
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[commitValue, kind, promptItemsForNormalization, workspace.catalog],
	);
	const updateFamily = useCallback(
		(familyId: string) => {
			const route = preferredRoute(
				workspace.catalog.routes.filter(
					(item) => item.familyId === familyId && item.kind === kind && isConfiguredRoute(item),
				),
				kind,
			);
			if (route) updateModelRoute(route.versionId, route.id);
		},
		[kind, updateModelRoute, workspace.catalog.routes],
	);
	const generationPresets = useMemo<GenerationPresetView[]>(
		() =>
			presetRecords.map((preset) => {
				const restore = generationPresetRestoreFromPayload(preset.payload);
				return {
					available: Boolean(
						findUsableGenerationRoute(
							workspace.catalog.routes,
							kind,
							restore.routeId,
							value.routeId,
						),
					),
					id: preset.id,
					name: preset.name,
				};
			}),
		[kind, presetRecords, value.routeId, workspace.catalog.routes],
	);
	const applyGenerationPreset = useCallback(
		(id: string) => {
			const preset = presetRecords.find((item) => item.id === id);
			if (!preset) return;
			const restore = generationPresetRestoreFromPayload(preset.payload);
			const route = findUsableGenerationRoute(
				workspace.catalog.routes,
				kind,
				restore.routeId,
				valueRef.current.routeId,
			);
			if (!route) {
				toast.error("预设的模型已不可用，请重新选择模型后再保存一条");
				return;
			}
			setPromptSupplementEnabledState(restore.promptSupplement.enabled);
			setPromptSupplementDraftItemIds(restore.promptSupplement.itemIds);
			setPromptOptimizationDraftItemId(restore.promptOptimization.itemId);
			setPromptOptimizationDraftRouteId(restore.promptOptimization.routeId);
			commitValue(
				normalizeGenerationSettingsValue(
					workspace.catalog,
					kind,
					{
						...valueRef.current,
						params: restore.params,
						promptOptimization: {
							...valueRef.current.promptOptimization,
							enabled: restore.promptOptimization.enabled,
							routeId: restore.promptOptimization.routeId || undefined,
						},
						routeId: route.id,
					},
					promptItemsForNormalization,
				),
			);
			toast.success(`已应用预设「${preset.name}」`);
		},
		[commitValue, kind, presetRecords, promptItemsForNormalization, workspace.catalog],
	);
	const saveGenerationPreset = useCallback(
		async (name: string) => {
			if (!projectId) throw new Error("当前没有可保存预设的项目");
			const route = findConfiguredGenerationRoute(
				workspace.catalog.routes,
				kind,
				valueRef.current.routeId,
			);
			if (!route) throw new Error("当前模型不可用，无法保存预设");
			const payload: GenerationPresetPayload = {
				familyId: route.familyId,
				params: valueRef.current.params,
				promptOptimization: {
					enabled: valueRef.current.promptOptimization.enabled,
					itemId: promptOptimizationDraftItemId ?? undefined,
					routeId: promptOptimizationDraftRouteId || undefined,
				},
				promptSupplement: {
					enabled: promptSupplementEnabledRef.current,
					itemIds: promptSupplementDraftItemIdsRef.current,
				},
				routeId: route.id,
				version: generationPresetPayloadVersion,
				versionId: route.versionId,
			};
			const presetName = normalizeGenerationPresetName(name);
			await putGenerationPreset(projectId, {
				kind,
				name: presetName,
				payload,
			});
			await mutatePresets();
			toast.success(`已保存预设「${presetName}」`);
		},
		[
			kind,
			mutatePresets,
			projectId,
			promptOptimizationDraftItemId,
			promptOptimizationDraftRouteId,
			workspace.catalog.routes,
		],
	);
	const deleteGenerationPreset = useCallback(
		async (id: string) => {
			if (!projectId) return;
			await deleteGenerationPresetRequest(projectId, id);
			await mutatePresets();
			toast.success("已删除预设");
		},
		[mutatePresets, projectId],
	);

	const promptOptimizationModelOptions = useMemo(
		() => (workspace.hasLiveCatalog ? listPromptOptimizeModelOptions(workspace.catalog) : []),
		[workspace.catalog, workspace.hasLiveCatalog],
	);
	const preferredPromptOptimizationModel = useMemo(
		() => defaultPromptOptimizeModelOption(promptOptimizationModelOptions, codexAvailable),
		[codexAvailable, promptOptimizationModelOptions],
	);
	const selectedPromptOptimizationModel =
		promptOptimizationModelOptions.find((option) => option.id === promptOptimizationDraftRouteId) ??
		null;
	const selectedPromptOptimizationItem =
		workspace.promptReferenceItems.find((item) => item.id === promptOptimizationDraftItemId) ??
		null;
	const selectedPromptSupplementItems = useMemo(
		() =>
			promptSupplementDraftItemIds
				.map((id) => workspace.promptReferenceItems.find((item) => item.id === id))
				.filter((item): item is PromptInsertItem => Boolean(item)),
		[promptSupplementDraftItemIds, workspace.promptReferenceItems],
	);

	const setPromptSupplementEnabled = useCallback(
		(enabled: boolean) => {
			promptSupplementEnabledRef.current = enabled;
			setPromptSupplementEnabledState(enabled);
			commitValue({
				...valueRef.current,
				promptSupplements: enabled
					? promptSupplementValues(
							promptSupplementDraftItemIdsRef.current,
							workspace.promptReferenceItems,
						)
					: [],
			});
		},
		[commitValue, workspace.promptReferenceItems],
	);
	const togglePromptSupplementItem = useCallback(
		(id: string) => {
			const item = workspace.promptReferenceItems.find((candidate) => candidate.id === id);
			if (!item) return;
			const selected = promptSupplementDraftItemIdsRef.current.includes(item.id);
			const nextDraftItemIds = selected
				? promptSupplementDraftItemIdsRef.current.filter((itemId) => itemId !== item.id)
				: [...promptSupplementDraftItemIdsRef.current, item.id];
			promptSupplementDraftItemIdsRef.current = nextDraftItemIds;
			setPromptSupplementDraftItemIds(nextDraftItemIds);
			promptSupplementEnabledRef.current = true;
			setPromptSupplementEnabledState(true);
			commitValue({
				...valueRef.current,
				promptSupplements: promptSupplementValues(nextDraftItemIds, workspace.promptReferenceItems),
			});
		},
		[commitValue, workspace.promptReferenceItems],
	);

	const setPromptOptimizationEnabled = useCallback(
		(enabled: boolean) => {
			if (!enabled) {
				commitValue({ ...valueRef.current, promptOptimization: { enabled: false } });
				return;
			}
			const itemId = promptOptimizationDraftItemClearedRef.current
				? null
				: resolvePromptOptimizationDraftItemId(
						promptOptimizationDraftItemIdRef.current ?? "",
						workspace.promptReferenceItems,
						promptItemsLoaded,
					);
			const routeId = promptOptimizationDraftRouteClearedRef.current
				? ""
				: resolvePromptOptimizationDraftRouteId(
						promptOptimizationDraftRouteIdRef.current,
						promptOptimizationModelOptions,
						preferredPromptOptimizationModel,
						codexAvailable,
					);
			promptOptimizationDraftItemIdRef.current = itemId;
			setPromptOptimizationDraftItemId(itemId);
			promptOptimizationDraftRouteIdRef.current = routeId;
			setPromptOptimizationDraftRouteId(routeId);
			const item = workspace.promptReferenceItems.find((candidate) => candidate.id === itemId);
			const model = promptOptimizationModelOptions.find((option) => option.id === routeId);
			commitValue({
				...valueRef.current,
				promptOptimization: promptOptimizationValue(
					item,
					model,
					codexAvailable,
					promptOptimizationInstructionsRef.current,
				),
			});
		},
		[
			commitValue,
			codexAvailable,
			promptItemsLoaded,
			preferredPromptOptimizationModel,
			promptOptimizationModelOptions,
			workspace.promptReferenceItems,
		],
	);
	const setPromptOptimizationItemId = useCallback(
		(id: string | null) => {
			promptOptimizationDraftItemIdRef.current = id;
			promptOptimizationDraftItemClearedRef.current = id === null;
			if (id) rememberPromptPackId(id);
			setPromptOptimizationDraftItemId(id);
			if (!valueRef.current.promptOptimization.enabled) return;
			const item = id
				? (workspace.promptReferenceItems.find((candidate) => candidate.id === id) ?? null)
				: null;
			const model =
				promptOptimizationModelOptions.find(
					(option) => option.id === promptOptimizationDraftRouteIdRef.current,
				) ?? null;
			commitValue({
				...valueRef.current,
				promptOptimization: promptOptimizationValue(
					item,
					model,
					codexAvailable,
					promptOptimizationInstructionsRef.current,
				),
			});
		},
		[commitValue, codexAvailable, promptOptimizationModelOptions, workspace.promptReferenceItems],
	);
	const setPromptOptimizationRouteId = useCallback(
		(id: string) => {
			promptOptimizationDraftRouteIdRef.current = id;
			promptOptimizationDraftRouteClearedRef.current = !id.trim();
			setPromptOptimizationDraftRouteId(id);
			if (!valueRef.current.promptOptimization.enabled) return;
			const item =
				workspace.promptReferenceItems.find(
					(candidate) => candidate.id === promptOptimizationDraftItemIdRef.current,
				) ?? null;
			const model = promptOptimizationModelOptions.find((option) => option.id === id) ?? null;
			commitValue({
				...valueRef.current,
				promptOptimization: promptOptimizationValue(
					item,
					model,
					codexAvailable,
					promptOptimizationInstructionsRef.current,
				),
			});
		},
		[commitValue, codexAvailable, promptOptimizationModelOptions, workspace.promptReferenceItems],
	);
	// 优化要求是自由文本：刷新输入即提交，清空后不再随请求发出。
	const setPromptOptimizationInstructions = useCallback(
		(instructions: string) => {
			promptOptimizationInstructionsRef.current = instructions;
			setPromptOptimizationInstructionsState(instructions);
			if (!valueRef.current.promptOptimization.enabled) return;
			const trimmed = instructions.trim();
			const promptOptimization = { ...valueRef.current.promptOptimization };
			if (trimmed) {
				promptOptimization.instructions = trimmed;
			} else {
				delete promptOptimization.instructions;
			}
			commitValue({ ...valueRef.current, promptOptimization });
		},
		[commitValue],
	);

	const supportsReferenceImages =
		kind === "image" && hasAvailableRoute && selectedRoute.supportsReferenceUrls;
	const imageReferenceAssets = useMemo(
		() => workspace.mediaAssets.filter((asset) => asset.kind === "image"),
		[workspace.mediaAssets],
	);
	const selectedReferenceAssets = useMemo(
		() => imageReferenceAssets.filter((asset) => value.referenceAssetIds.includes(asset.id)),
		[imageReferenceAssets, value.referenceAssetIds],
	);
	const maxReferenceImages = supportsReferenceImages
		? maxReferenceUrlsForRoute(selectedRoute)
		: undefined;
	const toggleReferenceAsset = useCallback(
		(asset: MediaAsset) => {
			if (!supportsReferenceImages || asset.kind !== "image") return;
			const current = valueRef.current;
			const selected = current.referenceAssetIds.includes(asset.id);
			if (
				!selected &&
				maxReferenceImages &&
				current.referenceAssetIds.length >= maxReferenceImages
			) {
				setError(`当前模型最多支持 ${maxReferenceImages} 个参考素材。`);
				return;
			}
			setError(null);
			const next = normalizeGenerationSettingsValue(
				workspace.catalog,
				kind,
				{
					...current,
					referenceAssetIds: selected
						? current.referenceAssetIds.filter((id) => id !== asset.id)
						: [...current.referenceAssetIds, asset.id],
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[
			commitValue,
			kind,
			maxReferenceImages,
			promptItemsForNormalization,
			supportsReferenceImages,
			workspace.catalog,
		],
	);
	const uploadReferenceAsset = useCallback(
		async (event: React.ChangeEvent<HTMLInputElement>) => {
			const file = event.target.files?.[0];
			event.target.value = "";
			if (!file || !supportsReferenceImages) return;
			setIsUploadingReference(true);
			setError(null);
			try {
				const asset = await uploadMediaAsset(file, projectId);
				await workspace.mutateMediaAssets();
				if (asset.kind === "image") toggleReferenceAsset(asset);
			} catch (caught) {
				setError(caught instanceof Error ? caught.message : "素材上传失败。");
			} finally {
				setIsUploadingReference(false);
			}
		},
		[projectId, supportsReferenceImages, toggleReferenceAsset, workspace.mutateMediaAssets],
	);

	const isReady =
		workspace.hasLiveCatalog &&
		workspace.hasSettledGenerationPreferences &&
		workspace.hasSettledPromptInsertItems &&
		initializedKey === initializationKey;
	const submitValue = isReady
		? generationSettingsValueForSubmit(workspace.catalog, value, promptItemsForNormalization)
		: null;
	const isBusy = !isReady || isUploadingReference;
	const isValid =
		isReady &&
		hasAvailableRoute &&
		Boolean(submitValue) &&
		Boolean(submitValue && sameGenerationSettingsValue(value, submitValue)) &&
		(!promptSupplementEnabled || Boolean(submitValue?.promptSupplements.length));

	return {
		catalog: workspace.catalog,
		codexAvailable,
		canSaveGenerationPreset: Boolean(projectId) && Boolean(value.routeId) && hasAvailableRoute,
		applyGenerationPreset,
		deleteGenerationPreset,
		error,
		generationCountControl,
		generationPresets,
		hasAvailableRoute,
		hasConfiguredRoutesForKind,
		hasLiveCatalog: workspace.hasLiveCatalog,
		imageReferenceAssets,
		isBusy,
		isReady,
		isUploadingReference,
		isValid,
		maxReferenceImages,
		mutateMediaAssets: workspace.mutateMediaAssets,
		promptInsertItems: workspace.promptReferenceItems,
		promptOptimizationInstructions,
		promptOptimizationModelOptions,
		promptSupplementEnabled,
		referenceDialogOpen,
		referenceInputId: `${uploadIdPrefix}-reference-upload`,
		routeParamControls,
		saveGenerationPreset,
		selectedFamily,
		selectedPromptOptimizationItem,
		selectedPromptOptimizationModel,
		selectedPromptSupplementItems,
		selectedReferenceAssets,
		selectedRoute,
		selectedVersion,
		supportsReferenceImages,
		value,
		visibleFamilies,
		visibleFamilyRoutes,
		visibleVersions,
		setPromptOptimizationEnabled,
		setPromptOptimizationInstructions,
		setPromptOptimizationItemId,
		setPromptOptimizationRouteId,
		setPromptSupplementEnabled,
		setReferenceDialogOpen,
		togglePromptSupplementItem,
		toggleReferenceAsset,
		updateFamily,
		updateModelRoute,
		updateParam,
		updateParams,
		uploadReferenceAsset,
	};
};

const emptyGenerationSettingsValue = (kind: GenerationSettingsKind): GenerationSettingsValue => ({
	kind,
	label: "",
	params: {},
	promptOptimization: { enabled: false },
	promptSupplements: [],
	referenceAssetIds: [],
	routeId: "",
});

const promptOptimizationValue = (
	item: PromptInsertItem | null | undefined,
	model: PromptOptimizeModelOption | null | undefined,
	codexAvailable: boolean,
	instructions?: string,
) => ({
	enabled: true,
	...(!model && codexAvailable ? { executor: "codex" as const } : {}),
	...(instructions?.trim() ? { instructions: instructions.trim() } : {}),
	...(model ? { label: model.route.label.trim() || model.route.id, routeId: model.route.id } : {}),
	...(item
		? {
				referenceId: item.id,
				referenceName: item.name.trim(),
				referencePrompt: item.prompt.trim(),
			}
		: {}),
});

const normalizePromptSupplementDraftItemIds = (
	itemIds: readonly string[],
	promptItems: readonly PromptInsertItem[],
	promptItemsReady: boolean,
) => {
	const normalizedItemIds = [...new Set(itemIds.map((id) => id.trim()).filter(Boolean))];
	if (!promptItemsReady) return normalizedItemIds;
	const availableItemIds = new Set(promptItems.map((item) => item.id));
	return normalizedItemIds.filter((id) => availableItemIds.has(id));
};

const resolvePromptOptimizationDraftItemId = (
	itemId: string,
	promptItems: readonly PromptInsertItem[],
	promptItemsReady: boolean,
) => {
	const normalizedItemId = itemId.trim();
	if (!promptItemsReady) return normalizedItemId || null;
	if (normalizedItemId && promptItems.some((item) => item.id === normalizedItemId)) {
		return normalizedItemId;
	}
	return defaultPromptPackId(promptItems) || promptItems[0]?.id || null;
};

const resolvePromptOptimizationDraftRouteId = (
	routeId: string,
	modelOptions: readonly PromptOptimizeModelOption[],
	preferredModel: PromptOptimizeModelOption | null,
	codexAvailable: boolean,
) => {
	const normalizedRouteId = routeId.trim();
	if (normalizedRouteId && modelOptions.some((option) => option.id === normalizedRouteId)) {
		return normalizedRouteId;
	}
	if (preferredModel) return preferredModel.id;
	// preferredModel 为 null 有两种含义：上次选的是 Codex，或目录里根本没有文本模型。
	return codexAvailable ? "" : (modelOptions[0]?.id ?? "");
};

const promptSupplementValues = (
	itemIds: readonly string[],
	promptItems: readonly PromptInsertItem[],
) => {
	const promptItemsById = new Map(promptItems.map((item) => [item.id, item]));
	return itemIds.flatMap((id) => {
		const item = promptItemsById.get(id);
		const referencePrompt = item?.prompt.trim() ?? "";
		if (!item) return [];
		return [
			{
				referenceId: item.id,
				referenceName: item.name.trim(),
				referencePrompt,
			},
		];
	});
};

const promptSupplementDraftItemIdsFromValue = (value: unknown) =>
	recordArray(value, "promptSupplements")
		.map((item) => recordString(item, "referenceId"))
		.filter(Boolean);

const sameStringList = (left: readonly string[], right: readonly string[]) =>
	left.length === right.length && left.every((item, index) => item === right[index]);

const stableValueKey = (value: unknown) => {
	try {
		return JSON.stringify(value) ?? "";
	} catch {
		return "";
	}
};

const sameGenerationSettingsValue = (
	left: GenerationSettingsValue,
	right: GenerationSettingsValue,
) => stableValueKey(left) === stableValueKey(right);

const recordValue = (value: unknown): Record<string, unknown> | null =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;

const recordString = (value: unknown, key: string) => {
	const candidate = recordValue(value)?.[key];
	return typeof candidate === "string" ? candidate.trim() : "";
};

const recordArray = (value: unknown, key: string) => {
	const candidate = recordValue(value)?.[key];
	return Array.isArray(candidate) ? candidate : [];
};

const recordNestedString = (value: unknown, parentKey: string, key: string) =>
	recordString(recordValue(value)?.[parentKey], key);

const recordNestedBoolean = (value: unknown, parentKey: string, key: string) =>
	recordValue(recordValue(value)?.[parentKey])?.[key] === true;

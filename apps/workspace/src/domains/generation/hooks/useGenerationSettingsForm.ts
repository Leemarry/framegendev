import { useLocalTextAgents } from "@/domains/generation/hooks/useLocalTextAgents";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { getProjectConfig, projectConfigKey } from "@/domains/projects/api/projects";
import { toast } from "@/shared/lib/toast";
import type {
	GenerationFamily,
	GenerationModelsResponse,
	GenerationRoute,
	GenerationVersion,
} from "@/domains/generation/api/generation";
import {
	batchGenerationStoredSettingsFromValue,
	type GenerationPromptSupplementValue,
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
	projectId?: string;
	setProjectStyle: (selection: GenerationSettingsValue["projectStyle"]) => void;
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
	setPromptSupplementText: (text: string) => void;
	/** 从「提示词库」选中的提示词作为内联补充项加入（不依赖本地预设 id）。 */
	addPromptSupplementFromLibrary: (item: { id: string; name: string; prompt: string }) => void;
	/** 从「提示词库」选中一条作为优化参考（内联正文，不传 referenceId）。 */
	setPromptOptimizationFromLibrary: (item: { id: string; name: string; prompt: string }) => void;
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
	const { agents: localAgents, isLoading: localAgentsLoading } = useLocalTextAgents();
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
	const settingsCatalog = useMemo(() => {
		const localRoutes = listPromptOptimizeModelOptions(workspace.catalog, localAgents)
			.filter((option) => option.id.startsWith("local-agent/"))
			.map((option) => option.route);
		return localRoutes.length
			? { ...workspace.catalog, routes: [...workspace.catalog.routes, ...localRoutes] }
			: workspace.catalog;
	}, [workspace.catalog, localAgents]);
	const promptItemsLoaded = workspace.hasLoadedPromptInsertItems;
	const promptItemsForNormalization = promptItemsLoaded
		? workspace.promptReferenceItems
		: undefined;
	const [value, setValue] = useState<GenerationSettingsValue>(() =>
		emptyGenerationSettingsValue(kind),
	);
	const { data: projectConfig } = useSWR(
		projectId && kind === "image" ? projectConfigKey(projectId) : null,
		() => getProjectConfig(projectId ?? ""),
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
	// 提示词库条目以正文快照保存，不依赖技能包条目 id。
	const [promptSupplementInlineItems, setPromptSupplementInlineItems] = useState<
		PromptInsertItem[]
	>([]);
	const promptSupplementInlineItemsRef = useRef<PromptInsertItem[]>([]);
	const [promptOptimizationInlineItem, setPromptOptimizationInlineItem] =
		useState<PromptInsertItem | null>(null);
	const promptOptimizationInlineItemRef = useRef<PromptInsertItem | null>(null);
	const [referenceDialogOpen, setReferenceDialogOpen] = useState(false);
	const [isUploadingReference, setIsUploadingReference] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const defaultValueKey = stableValueKey(defaultValue);
	const initializationKey = `${kind}:${projectId ?? ""}:${defaultValueKey}`;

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
			localAgentsLoading ||
			!workspace.hasLiveCatalog ||
			!workspace.hasSettledGenerationPreferences ||
			!workspace.hasSettledPromptInsertItems
		) {
			return;
		}
		const optimizationOptions = listPromptOptimizeModelOptions(workspace.catalog, localAgents);
		const preferredOptimizationModel = defaultPromptOptimizeModelOption(
			optimizationOptions,
			codexAvailable,
		);

		if (initializedKeyRef.current !== initializationKey) {
			let next = resolveGenerationSettingsValue({
				catalog: settingsCatalog,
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
			const inlineSupplements = (
				usesContextValue
					? recordArray(defaultValue, "promptSupplements")
							.filter((item) => !recordString(item, "referenceId"))
							.map((item) => ({
								referenceName: recordString(item, "referenceName"),
								referencePrompt: recordString(item, "referencePrompt"),
							}))
					: (storedSettings?.promptSupplementInlineItems ?? [])
			)
				.filter((item) => item.referencePrompt)
				.map((item, index) => ({
					id: `inline-supplement-${index}`,
					name: item.referenceName || "提示词库",
					prompt: item.referencePrompt,
					categoryLabel: "提示词库",
					sourceLabel: "提示词库",
				}));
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
			const inlinePrompt = usesContextValue
				? recordNestedString(defaultValue, "promptOptimization", "referencePrompt")
				: (storedSettings?.promptOptimizeInlinePrompt ?? "");
			const inlineName = usesContextValue
				? recordNestedString(defaultValue, "promptOptimization", "referenceName")
				: (storedSettings?.promptOptimizeInlineName ?? "");
			const inlineItem =
				inlinePrompt &&
				!(usesContextValue
					? recordNestedString(defaultValue, "promptOptimization", "referenceId")
					: storedSettings?.promptOptimizeItemId)
					? {
							id: "",
							name: inlineName || "提示词库",
							prompt: inlinePrompt,
							categoryLabel: "提示词库",
							sourceLabel: "提示词库",
						}
					: null;

			promptSupplementEnabledRef.current = supplementEnabled;
			setPromptSupplementEnabledState(supplementEnabled);
			promptSupplementDraftItemIdsRef.current = supplementDraftItemIds;
			setPromptSupplementDraftItemIds(supplementDraftItemIds);
			promptOptimizationDraftItemIdRef.current = inlineItem ? null : optimizationDraftItemId;
			promptOptimizationDraftItemClearedRef.current = Boolean(inlineItem);
			setPromptOptimizationDraftItemId(inlineItem ? null : optimizationDraftItemId);
			promptOptimizationDraftRouteIdRef.current = optimizationDraftRouteId;
			promptOptimizationDraftRouteClearedRef.current = false;
			setPromptOptimizationDraftRouteId(optimizationDraftRouteId);
			promptOptimizationInstructionsRef.current = optimizationInstructions;
			setPromptOptimizationInstructionsState(optimizationInstructions);
			promptSupplementInlineItemsRef.current = inlineSupplements;
			setPromptSupplementInlineItems(inlineSupplements);
			promptOptimizationInlineItemRef.current = inlineItem;
			setPromptOptimizationInlineItem(inlineItem);
			next = {
				...next,
				...(kind === "image" && projectId
					? { projectStyle: next.projectStyle ?? { mode: "current" } }
					: {}),
				promptOptimization: optimizationEnabled
					? promptOptimizationValue(
							inlineItem ?? optimizationDraftItem,
							optimizationDraftModel,
							codexAvailable,
							optimizationInstructions,
						)
					: { enabled: false },
				promptSupplements: supplementEnabled
					? [
							...promptSupplementValues(supplementDraftItemIds, workspace.promptReferenceItems),
							...promptSupplementInlineValues(inlineSupplements),
						]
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
			settingsCatalog,
			kind,
			current,
			promptItemsForNormalization,
		);
		const next: GenerationSettingsValue = {
			...normalized,
			promptOptimization: current.promptOptimization.enabled
				? promptOptimizationValue(
						promptOptimizationInlineItemRef.current ?? optimizationDraftItem,
						optimizationDraftModel,
						codexAvailable,
						promptOptimizationInstructionsRef.current,
					)
				: { enabled: false },
			promptSupplements: promptSupplementEnabledRef.current
				? [
						...promptSupplementValues(supplementDraftItemIds, workspace.promptReferenceItems),
						...promptSupplementInlineValues(promptSupplementInlineItemsRef.current),
					]
				: [],
		};
		commitValue(next);
	}, [
		commitValue,
		codexAvailable,
		defaultValue,
		initializationKey,
		kind,
		projectId,
		promptItemsLoaded,
		promptItemsForNormalization,
		storedSettings,
		workspace.catalog,
		settingsCatalog,
		workspace.generationPreferences,
		workspace.hasLiveCatalog,
		localAgents,
		localAgentsLoading,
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
			promptOptimizeDirect: false,
			promptOptimizeInlineName: promptOptimizationInlineItem?.name,
			promptOptimizeInlinePrompt: promptOptimizationInlineItem?.prompt,
			promptSupplementItemIds:
				promptSupplementDraftItemIds.length > 0 ? promptSupplementDraftItemIds : undefined,
			promptSupplementInlineItems: promptSupplementInlineValues(promptSupplementInlineItems),
			promptSupplementText: value.promptSupplementText,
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
		promptOptimizationInlineItem,
		promptSupplementDraftItemIds,
		promptSupplementInlineItems,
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
				settingsCatalog,
				kind,
				{
					...valueRef.current,
					params: { ...valueRef.current.params, [name]: paramValue },
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[commitValue, kind, promptItemsForNormalization, settingsCatalog],
	);

	// 视频设置里的一个开关会同时改两个值（开关位 + 参数值），必须一次提交，
	// 否则连续两次 updateParam 会拿同一个旧快照互相覆盖。
	const updateParams = useCallback(
		(patch: Record<string, unknown>) => {
			const next = normalizeGenerationSettingsValue(
				settingsCatalog,
				kind,
				{
					...valueRef.current,
					params: { ...valueRef.current.params, ...patch },
				},
				promptItemsForNormalization,
			);
			commitValue(next);
		},
		[commitValue, kind, promptItemsForNormalization, settingsCatalog],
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
				settingsCatalog,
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
		[commitValue, kind, promptItemsForNormalization, workspace.catalog, settingsCatalog],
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
			promptSupplementEnabledRef.current = restore.promptSupplement.enabled;
			promptSupplementDraftItemIdsRef.current = restore.promptSupplement.itemIds;
			promptOptimizationDraftItemIdRef.current = restore.promptOptimization.itemId;
			promptOptimizationDraftItemClearedRef.current = !restore.promptOptimization.itemId;
			promptOptimizationDraftRouteIdRef.current = restore.promptOptimization.routeId;
			const inlineItem = restore.promptOptimization.referencePrompt
				? {
						id: "",
						name: restore.promptOptimization.referenceName || "提示词库",
						prompt: restore.promptOptimization.referencePrompt,
						categoryLabel: "提示词库",
						sourceLabel: "提示词库",
					}
				: null;
			promptOptimizationInlineItemRef.current = inlineItem;
			setPromptOptimizationInlineItem(inlineItem);
			setPromptOptimizationDraftItemId(restore.promptOptimization.itemId);
			setPromptOptimizationDraftRouteId(restore.promptOptimization.routeId);
			commitValue(
				normalizeGenerationSettingsValue(
					settingsCatalog,
					kind,
					{
						...valueRef.current,
						params: restore.params,
						promptSupplementText: restore.promptSupplement.text,
						promptOptimization: {
							enabled: restore.promptOptimization.enabled,
							referenceId: restore.promptOptimization.itemId || undefined,
							referenceName: restore.promptOptimization.referenceName,
							referencePrompt: restore.promptOptimization.referencePrompt,
							routeId: restore.promptOptimization.routeId || undefined,
						},
						routeId: route.id,
					},
					promptItemsForNormalization,
				),
			);
			toast.success(`已应用预设「${preset.name}」`);
		},
		[
			commitValue,
			kind,
			presetRecords,
			promptItemsForNormalization,
			workspace.catalog,
			settingsCatalog,
		],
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
					...(promptOptimizationInlineItemRef.current
						? {
								referenceName: promptOptimizationInlineItemRef.current.name,
								referencePrompt: promptOptimizationInlineItemRef.current.prompt,
							}
						: {}),
					routeId: promptOptimizationDraftRouteId || undefined,
				},
				promptSupplement: {
					enabled: promptSupplementEnabledRef.current,
					itemIds: promptSupplementDraftItemIdsRef.current,
					text: valueRef.current.promptSupplementText,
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
		() =>
			workspace.hasLiveCatalog
				? listPromptOptimizeModelOptions(workspace.catalog, localAgents)
				: [],
		[workspace.catalog, workspace.hasLiveCatalog, localAgents],
	);
	const preferredPromptOptimizationModel = useMemo(
		() => defaultPromptOptimizeModelOption(promptOptimizationModelOptions, codexAvailable),
		[codexAvailable, promptOptimizationModelOptions],
	);
	const selectedPromptOptimizationModel =
		promptOptimizationModelOptions.find((option) => option.id === promptOptimizationDraftRouteId) ??
		null;
	const selectedPromptOptimizationItem =
		promptOptimizationInlineItem ??
		workspace.promptReferenceItems.find((item) => item.id === promptOptimizationDraftItemId) ??
		null;
	const selectedPromptSupplementItems = useMemo(
		() => [
			...promptSupplementDraftItemIds
				.map((id) => workspace.promptReferenceItems.find((item) => item.id === id))
				.filter((item): item is PromptInsertItem => Boolean(item)),
			...promptSupplementInlineItems,
		],
		[promptSupplementDraftItemIds, promptSupplementInlineItems, workspace.promptReferenceItems],
	);

	const setPromptSupplementEnabled = useCallback(
		(enabled: boolean) => {
			promptSupplementEnabledRef.current = enabled;
			setPromptSupplementEnabledState(enabled);
			commitValue({
				...valueRef.current,
				promptSupplements: enabled
					? [
							...promptSupplementValues(
								promptSupplementDraftItemIdsRef.current,
								workspace.promptReferenceItems,
							),
							...promptSupplementInlineValues(promptSupplementInlineItemsRef.current),
						]
					: [],
			});
		},
		[commitValue, workspace.promptReferenceItems],
	);
	const togglePromptSupplementItem = useCallback(
		(id: string) => {
			const inlineItem = promptSupplementInlineItemsRef.current.find((item) => item.id === id);
			if (inlineItem) {
				const nextInlineItems = promptSupplementInlineItemsRef.current.filter(
					(item) => item.id !== id,
				);
				promptSupplementInlineItemsRef.current = nextInlineItems;
				setPromptSupplementInlineItems(nextInlineItems);
				commitValue({
					...valueRef.current,
					promptSupplements: [
						...promptSupplementValues(
							promptSupplementDraftItemIdsRef.current,
							workspace.promptReferenceItems,
						),
						...promptSupplementInlineValues(nextInlineItems),
					],
				});
				return;
			}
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
				promptSupplements: [
					...promptSupplementValues(nextDraftItemIds, workspace.promptReferenceItems),
					...promptSupplementInlineValues(promptSupplementInlineItemsRef.current),
				],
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
			const item =
				promptOptimizationInlineItemRef.current ??
				workspace.promptReferenceItems.find((candidate) => candidate.id === itemId);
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
			promptOptimizationInlineItemRef.current = null;
			setPromptOptimizationInlineItem(null);
			promptOptimizationDraftItemIdRef.current = id;
			promptOptimizationDraftItemClearedRef.current = id === null;
			if (id) rememberPromptPackId(id);
			setPromptOptimizationDraftItemId(id);
			const item = id
				? (workspace.promptReferenceItems.find((candidate) => candidate.id === id) ?? null)
				: null;
			if (!valueRef.current.promptOptimization.enabled) return;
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

	// 从「提示词库」选中的提示词以内联正文加入，不依赖本地预设 id。
	const addPromptSupplementFromLibrary = useCallback(
		(input: { id: string; name: string; prompt: string }) => {
			const promptText = input.prompt.trim();
			if (!promptText) return;
			if (
				promptSupplementInlineItemsRef.current.some((item) => item.prompt.trim() === promptText)
			) {
				return;
			}
			const inlineItem: PromptInsertItem = {
				categoryLabel: "提示词库",
				id: `library:${input.id}`,
				name: input.name.trim() || "提示词库",
				prompt: promptText,
				sourceLabel: "提示词库",
			};
			const nextInlineItems = [...promptSupplementInlineItemsRef.current, inlineItem];
			promptSupplementInlineItemsRef.current = nextInlineItems;
			setPromptSupplementInlineItems(nextInlineItems);
			promptSupplementEnabledRef.current = true;
			setPromptSupplementEnabledState(true);
			commitValue({
				...valueRef.current,
				promptSupplements: [
					...promptSupplementValues(
						promptSupplementDraftItemIdsRef.current,
						workspace.promptReferenceItems,
					),
					...promptSupplementInlineValues(nextInlineItems),
				],
			});
		},
		[commitValue, workspace.promptReferenceItems],
	);
	const setPromptOptimizationFromLibrary = useCallback(
		(input: { id: string; name: string; prompt: string }) => {
			const promptText = input.prompt.trim();
			if (!promptText) return;
			const inlineItem: PromptInsertItem = {
				categoryLabel: "提示词库",
				// 内联正文：故意不传预设 id，避免服务端按 id 解析失败。
				id: "",
				name: input.name.trim() || "提示词库",
				prompt: promptText,
				sourceLabel: "提示词库",
			};
			promptOptimizationInlineItemRef.current = inlineItem;
			setPromptOptimizationInlineItem(inlineItem);
			promptOptimizationDraftItemIdRef.current = null;
			promptOptimizationDraftItemClearedRef.current = true;
			setPromptOptimizationDraftItemId(null);
			const model =
				promptOptimizationModelOptions.find(
					(option) => option.id === promptOptimizationDraftRouteIdRef.current,
				) ?? preferredPromptOptimizationModel;
			if (model && !promptOptimizationDraftRouteIdRef.current) {
				promptOptimizationDraftRouteIdRef.current = model.id;
				setPromptOptimizationDraftRouteId(model.id);
			}
			if (!valueRef.current.promptOptimization.enabled) return;
			commitValue({
				...valueRef.current,
				promptOptimization: promptOptimizationValue(
					inlineItem,
					model,
					codexAvailable,
					promptOptimizationInstructionsRef.current,
				),
			});
		},
		[codexAvailable, commitValue, preferredPromptOptimizationModel, promptOptimizationModelOptions],
	);
	const setPromptSupplementText = useCallback(
		(text: string) => {
			const next = { ...valueRef.current };
			if (text) next.promptSupplementText = text;
			else delete next.promptSupplementText;
			commitValue(next);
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
				settingsCatalog,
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
			settingsCatalog,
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
		? generationSettingsValueForSubmit(settingsCatalog, value, promptItemsForNormalization)
		: null;
	const isBusy = !isReady || isUploadingReference;
	const isValid =
		isReady &&
		hasAvailableRoute &&
		(!projectId ||
			kind !== "image" ||
			value.projectStyle?.mode === "none" ||
			projectConfig?.projectStyleSupported === true) &&
		Boolean(submitValue) &&
		Boolean(submitValue && sameGenerationSettingsValue(value, submitValue)) &&
		(!promptSupplementEnabled ||
			Boolean(submitValue?.promptSupplements.length) ||
			Boolean(submitValue?.promptSupplementText?.trim()));

	return {
		catalog: settingsCatalog,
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
		projectId,
		setProjectStyle: (selection) => commitValue({ ...valueRef.current, projectStyle: selection }),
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
		setPromptSupplementText,
		addPromptSupplementFromLibrary,
		setPromptOptimizationFromLibrary,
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
				...(item.id.trim() ? { referenceId: item.id } : {}),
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

const promptSupplementInlineValues = (
	items: readonly PromptInsertItem[],
): GenerationPromptSupplementValue[] =>
	items
		.map((item) => ({
			referenceName: item.name.trim(),
			referencePrompt: item.prompt.trim(),
		}))
		.filter((item) => item.referencePrompt);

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

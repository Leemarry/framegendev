import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	GenerationModelsResponse,
	GenerationRoute,
} from "@/domains/generation/api/generation";
import type { PromptInsertItem } from "@/domains/generation/components/PromptSlashCommand";
import type { MediaAsset } from "@/domains/workspace/api/media";
import {
	batchGenerationSettingsStorageKey,
	useBatchGenerationSettingsPreferenceStore,
} from "@/domains/generation/stores/batch-generation-settings";
import { useGenerationSettingsForm } from "./useGenerationSettingsForm";
import { batchGenerationSettingsFromValue } from "@/domains/generation/components/BatchGenerationSettingsDialog";
import { rememberedImageBatchSettings } from "@/domains/generation/lib/remembered-batch-settings";

const workspaceMock = vi.hoisted(() => ({
	current: {} as Record<string, unknown>,
	useGenerationWorkspace: vi.fn(),
}));
const localAgentsMock = vi.hoisted(() => ({
	agents: [] as { id: string; name: string; models: { id: string; name: string }[] }[],
}));
vi.mock("@/domains/generation/hooks/useLocalTextAgents", () => ({
	useLocalTextAgents: () => ({ agents: localAgentsMock.agents, isLoading: false }),
}));
const presetApi = vi.hoisted(() => ({
	deleteGenerationPresetRequest: vi.fn(),
	listGenerationPresets: vi.fn(),
	putGenerationPreset: vi.fn(),
}));

vi.mock("@/domains/generation/hooks/useGenerationWorkspace", () => ({
	useGenerationWorkspace: workspaceMock.useGenerationWorkspace,
}));
vi.mock("@/domains/projects/api/projects", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/projects/api/projects")>()),
	getProjectConfig: async () => ({ projectStyleSupported: true }),
}));
vi.mock("@/domains/generation/api/generation-presets", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/generation/api/generation-presets")>()),
	deleteGenerationPresetRequest: presetApi.deleteGenerationPresetRequest,
	listGenerationPresets: presetApi.listGenerationPresets,
	putGenerationPreset: presetApi.putGenerationPreset,
}));

const promptItems: PromptInsertItem[] = [
	{
		categoryLabel: "风格",
		id: "pack-style",
		name: "二维动画",
		prompt: "干净的二维动画线条",
	},
	{
		categoryLabel: "镜头",
		id: "pack-camera",
		name: "推进镜头",
		prompt: "缓慢推进镜头",
	},
	{
		categoryLabel: "优化",
		id: "pack-optimize",
		name: "电影感优化",
		prompt: "增强镜头语言与光影层次",
	},
];

const imageAsset: MediaAsset = {
	createdAt: "2026-07-15T00:00:00.000Z",
	filename: "reference.png",
	id: "asset-image",
	kind: "image",
	mimeType: "image/png",
	sizeBytes: 1024,
	updatedAt: "2026-07-15T00:00:00.000Z",
	url: "/api/v1/media-assets/asset-image/content",
};

describe("useGenerationSettingsForm", () => {
	afterEach(cleanup);

	beforeEach(() => {
		localAgentsMock.agents = [];
		localStorage.removeItem(batchGenerationSettingsStorageKey);
		useBatchGenerationSettingsPreferenceStore.setState({ settingsByKind: {} });
		workspaceMock.current = workspaceValue();
		workspaceMock.useGenerationWorkspace.mockImplementation(() => workspaceMock.current);
		workspaceMock.useGenerationWorkspace.mockClear();
		presetApi.deleteGenerationPresetRequest.mockReset();
		presetApi.listGenerationPresets.mockReset();
		presetApi.putGenerationPreset.mockReset();
		presetApi.listGenerationPresets.mockResolvedValue([]);
		presetApi.putGenerationPreset.mockResolvedValue({});
	});

	it("accepts and restores a local agent model in batch settings", async () => {
		localAgentsMock.agents = [
			{ id: "codebuddy", name: "CodeBuddy", models: [{ id: "hy3", name: "Hy3" }] },
		];
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			routeId: "route-reference",
			usePromptOptimization: true,
			promptOptimizeItemId: "pack-optimize",
			promptOptimizeRouteId: "local-agent/codebuddy/hy3",
		});
		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		expect(result.current.isValid).toBe(true);
		expect(
			batchGenerationSettingsFromValue(result.current.catalog, result.current.value)
				?.promptOptimization,
		).toMatchObject({
			routeId: "local-agent/codebuddy/hy3",
			model: "hy3",
		});
		const stored = useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image;
		expect(
			stored &&
				rememberedImageBatchSettings(result.current.catalog, stored, promptItems)
					?.promptOptimization,
		).toMatchObject({
			routeId: "local-agent/codebuddy/hy3",
			model: "hy3",
		});
	});

	it("restores_last_settings_for_kind", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			familyId: "family-image",
			params: { n: 2, ratio: "3:4", resolution: "1k", style: "anime" },
			promptOptimizeItemId: "pack-optimize",
			promptOptimizeRouteId: "route-text",
			promptSupplementItemIds: ["pack-style", "pack-camera"],
			routeId: "route-reference",
			usePromptOptimization: true,
			usePromptSupplement: true,
			versionId: "version-image",
		});

		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));

		await waitFor(() => expect(result.current.isReady).toBe(true));
		expect(result.current.value).toMatchObject({
			params: { n: 2, ratio: "3:4", resolution: "1k", style: "anime" },
			promptOptimization: {
				enabled: true,
				referenceId: "pack-optimize",
				routeId: "route-text",
			},
			routeId: "route-reference",
		});
		expect(result.current.selectedPromptSupplementItems.map((item) => item.id)).toEqual([
			"pack-style",
			"pack-camera",
		]);
	});

	it("explicit_task_defaults_win_over_saved_preferences", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			params: { style: "realistic" },
			routeId: "route-reference",
		});

		const { result } = renderHook(() =>
			useGenerationSettingsForm({
				defaultValue: {
					params: { style: "anime" },
					referenceAssetIds: ["asset-image"],
					routeId: "route-second",
				},
				kind: "image",
			}),
		);

		await waitFor(() => expect(result.current.value.routeId).toBe("route-second"));
		expect(result.current.value.params.style).toBe("anime");
		expect(result.current.value.referenceAssetIds).toEqual(["asset-image"]);
	});

	it("preserves_current_edits_after_catalog_refresh", async () => {
		const { result, rerender } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		act(() => result.current.updateParam("style", "anime"));
		expect(result.current.value.params.style).toBe("anime");

		workspaceMock.current = {
			...workspaceMock.current,
			catalog: {
				...catalog,
				routes: catalog.routes.map((route) => ({ ...route })),
			},
		};
		rerender();

		await waitFor(() => expect(result.current.value.params.style).toBe("anime"));
	});

	it("prunes_deleted_prompt_pack_ids_after_catalog_load", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			promptSupplementItemIds: ["pack-deleted", "pack-camera"],
			routeId: "route-reference",
			usePromptSupplement: true,
		});
		const { result, rerender } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));

		await waitFor(() =>
			expect(result.current.selectedPromptSupplementItems.map((item) => item.id)).toEqual([
				"pack-camera",
			]),
		);
		const customStylePack: PromptInsertItem = {
			categoryLabel: "风格",
			id: "pack-user-style",
			name: "用户新风格",
			prompt: "用户新增的风格提示词",
		};
		workspaceMock.current = {
			...workspaceMock.current,
			promptReferenceItems: [...promptItems, customStylePack],
		};
		rerender();

		act(() => result.current.togglePromptSupplementItem("pack-user-style"));
		expect(result.current.value.promptSupplements).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					referenceId: "pack-user-style",
					referenceName: "用户新风格",
				}),
			]),
		);
	});

	it("clears_references_for_routes_without_reference_support", async () => {
		const { result } = renderHook(() =>
			useGenerationSettingsForm({
				defaultValue: {
					referenceAssetIds: ["asset-image"],
					routeId: "route-reference",
				},
				kind: "image",
			}),
		);
		await waitFor(() => expect(result.current.value.referenceAssetIds).toEqual(["asset-image"]));

		act(() => result.current.updateModelRoute("version-image", "route-no-reference"));

		expect(result.current.supportsReferenceImages).toBe(false);
		expect(result.current.value.referenceAssetIds).toEqual([]);
	});

	it("disables_4k_and_normalizes_to_2k_after_adding_a_reference", async () => {
		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		act(() => result.current.updateParam("resolution", "4k"));
		expect(result.current.value.params.resolution).toBe("4k");
		expect(
			result.current.routeParamControls.imageSpec?.resolutionOptions.find(
				(option) => option.value === "4k",
			)?.disabled,
		).toBe(false);

		act(() => result.current.toggleReferenceAsset(imageAsset));

		expect(result.current.value.referenceAssetIds).toEqual(["asset-image"]);
		expect(result.current.value.params.resolution).toBe("2k");
		expect(
			result.current.routeParamControls.imageSpec?.resolutionOptions.find(
				(option) => option.value === "4k",
			)?.disabled,
		).toBe(true);
	});

	it("reports_invalid_until_enabled_prompt_features_are_complete", async () => {
		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		expect(result.current.isValid).toBe(true);

		act(() => result.current.setPromptSupplementEnabled(true));
		expect(result.current.isValid).toBe(false);
		act(() => result.current.togglePromptSupplementItem("pack-style"));
		expect(result.current.isValid).toBe(true);

		act(() => result.current.setPromptOptimizationEnabled(true));
		expect(result.current.isValid).toBe(true);
		act(() => result.current.setPromptOptimizationItemId(null));
		expect(result.current.isValid).toBe(false);
		act(() => result.current.setPromptOptimizationItemId("pack-optimize"));
		expect(result.current.isValid).toBe(true);
		act(() => result.current.setPromptOptimizationRouteId(""));
		expect(result.current.isValid).toBe(false);
	});

	it("retains the optimization selection without sending it when disabled", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			promptOptimizeItemId: "pack-optimize",
			promptOptimizeRouteId: "route-text",
			promptSupplementItemIds: ["pack-style", "pack-camera"],
			routeId: "route-reference",
			usePromptOptimization: true,
			usePromptSupplement: true,
		});
		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		act(() => {
			result.current.setPromptSupplementEnabled(false);
			result.current.setPromptOptimizationEnabled(false);
		});

		expect(result.current.value.promptSupplements).toEqual([]);
		expect(result.current.value.promptOptimization).toEqual({ enabled: false });
		expect(result.current.selectedPromptSupplementItems.map((item) => item.id)).toEqual([
			"pack-style",
			"pack-camera",
		]);
		expect(result.current.selectedPromptOptimizationItem?.id).toBe("pack-optimize");
		expect(result.current.selectedPromptOptimizationModel?.id).toBe("route-text");
		await waitFor(() =>
			expect(
				useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image,
			).toMatchObject({
				promptOptimizeItemId: "pack-optimize",
				promptOptimizeDirect: false,
				promptOptimizeRouteId: "route-text",
				promptSupplementItemIds: ["pack-style", "pack-camera"],
				usePromptOptimization: false,
				usePromptSupplement: false,
			}),
		);

		act(() => {
			result.current.setPromptSupplementEnabled(true);
			result.current.setPromptOptimizationEnabled(true);
		});

		expect(result.current.value.promptSupplements.map((item) => item.referenceId)).toEqual([
			"pack-style",
			"pack-camera",
		]);
		expect(result.current.value.promptOptimization).toMatchObject({
			enabled: true,
			referenceId: "pack-optimize",
			routeId: "route-text",
		});
	});

	it("restores disabled stored prompt ids as visible inactive drafts", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			promptOptimizeItemId: "pack-optimize",
			promptOptimizeRouteId: "route-text",
			promptSupplementItemIds: ["pack-style"],
			routeId: "route-reference",
			usePromptOptimization: false,
			usePromptSupplement: false,
		});

		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		expect(result.current.promptSupplementEnabled).toBe(false);
		expect(result.current.value.promptSupplements).toEqual([]);
		expect(result.current.value.promptOptimization).toEqual({ enabled: false });
		expect(result.current.selectedPromptSupplementItems.map((item) => item.id)).toEqual([
			"pack-style",
		]);
		expect(result.current.selectedPromptOptimizationItem?.id).toBe("pack-optimize");
		expect(result.current.selectedPromptOptimizationModel?.id).toBe("route-text");
	});

	it("keeps an old direct prompt selection inactive after reopening", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			routeId: "route-reference",
			usePromptOptimization: false,
			promptOptimizeDirect: true,
			promptOptimizeItemId: "pack-optimize",
		});
		const { result, unmount } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		expect(result.current.value.promptOptimization).toEqual({ enabled: false });
		unmount();
		const reopened = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(reopened.result.current.isReady).toBe(true));
		expect(reopened.result.current.value.promptOptimization).toEqual({ enabled: false });
		expect(reopened.result.current.selectedPromptOptimizationItem?.id).toBe("pack-optimize");
	});

	it("retains a library prompt when optimization is switched off and reopened", async () => {
		const { result, unmount } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		act(() => result.current.setPromptOptimizationEnabled(true));
		act(() =>
			result.current.setPromptOptimizationFromLibrary({
				id: "library",
				name: "自定义",
				prompt: "原文内容",
			}),
		);
		act(() => result.current.setPromptOptimizationEnabled(false));
		expect(result.current.value.promptOptimization).toEqual({ enabled: false });
		await waitFor(() =>
			expect(
				useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image,
			).toMatchObject({ promptOptimizeDirect: false, promptOptimizeInlinePrompt: "原文内容" }),
		);
		unmount();
		const reopened = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(reopened.result.current.isReady).toBe(true));
		expect(reopened.result.current.value.promptOptimization).toEqual({ enabled: false });
		expect(reopened.result.current.selectedPromptOptimizationItem?.prompt).toBe("原文内容");
		act(() => reopened.result.current.setPromptOptimizationEnabled(true));
		expect(reopened.result.current.value.promptOptimization).toMatchObject({
			enabled: true,
			referencePrompt: "原文内容",
		});
	});

	it("retains library supplements when saved settings are reopened", async () => {
		const { result, unmount } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		act(() =>
			result.current.addPromptSupplementFromLibrary({
				id: "library",
				name: "附加",
				prompt: "附加原文",
			}),
		);
		await waitFor(() =>
			expect(
				useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image,
			).toMatchObject({
				usePromptSupplement: true,
				promptSupplementInlineItems: [{ referenceName: "附加", referencePrompt: "附加原文" }],
			}),
		);
		unmount();
		const reopened = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(reopened.result.current.isReady).toBe(true));
		expect(reopened.result.current.value.promptSupplements).toEqual([
			{ referenceName: "附加", referencePrompt: "附加原文" },
		]);
	});

	it("persists free-form append text independently of both toggles", async () => {
		const { result, unmount } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));
		act(() => result.current.setPromptSupplementText("补充原文"));
		await waitFor(() =>
			expect(
				useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image,
			).toMatchObject({
				promptSupplementText: "补充原文",
				usePromptSupplement: false,
				usePromptOptimization: false,
			}),
		);
		unmount();
		const reopened = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(reopened.result.current.isReady).toBe(true));
		expect(reopened.result.current.value.promptSupplementText).toBe("补充原文");
		expect(reopened.result.current.isValid).toBe(true);
	});

	it("never_requests_standalone_style_presets", async () => {
		const { result } = renderHook(() =>
			useGenerationSettingsForm({ kind: "image", projectId: "project-a" }),
		);
		await waitFor(() => expect(result.current.isReady).toBe(true));

		expect(workspaceMock.useGenerationWorkspace).toHaveBeenCalledWith(
			expect.objectContaining({
				modelPreferenceScopeId: "project-a",
				persistModelSelection: false,
				projectId: "project-a",
				projectStyleOnly: true,
				useRawPrompt: true,
			}),
		);
		expect(workspaceMock.useGenerationWorkspace.mock.calls[0]?.[0]).not.toHaveProperty(
			"stylePresets",
		);
		expect(result.current.selectedRoute.params.some((param) => param.name === "style")).toBe(true);
	});

	it("waits_for_generation_preferences_before_resolving_the_initial_route", async () => {
		workspaceMock.current = {
			...workspaceMock.current,
			generationPreferences: undefined,
			hasSettledGenerationPreferences: false,
		};
		const onValueChange = vi.fn();
		const { result, rerender } = renderHook(() =>
			useGenerationSettingsForm({ kind: "image", onValueChange, projectId: "project-a" }),
		);

		expect(result.current.isReady).toBe(false);
		expect(result.current.value.routeId).toBe("");
		expect(onValueChange).not.toHaveBeenCalled();

		workspaceMock.current = {
			...workspaceMock.current,
			generationPreferences: {
				familyIds: { image: "family-image" },
				routeIds: { "version-image": "route-second" },
				routeParams: { "route-second": { n: 2, ratio: "3:4", resolution: "1k" } },
				scopeId: "project-a",
				stylePresetId: "",
				versionIds: { "family-image": "version-image" },
			},
			hasSettledGenerationPreferences: true,
		};
		rerender();

		await waitFor(() => expect(result.current.isReady).toBe(true));
		expect(result.current.value).toMatchObject({
			params: { n: 2, ratio: "3:4", resolution: "1k" },
			routeId: "route-second",
		});
	});

	it("does_not_overwrite_saved_settings_when_no_route_is_available", async () => {
		const savedSettings = {
			params: { n: 2, ratio: "3:4" },
			promptSupplementItemIds: ["pack-style"],
			routeId: "route-reference",
			usePromptSupplement: false,
		};
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", savedSettings);
		const unavailableCatalog = {
			...catalog,
			routes: catalog.routes.map((route) =>
				route.kind === "image"
					? { ...route, configured: false, status: "unavailable" as const }
					: route,
			),
		};
		workspaceMock.current = {
			...workspaceMock.current,
			catalog: unavailableCatalog,
			hasConfiguredRoutesForKind: false,
			selectedRoute: unavailableCatalog.routes[0],
		};

		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		expect(result.current.hasAvailableRoute).toBe(false);
		expect(useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image).toEqual(
			savedSettings,
		);
	});

	it("settles_after_prompt_pack_failures_without_pruning_inactive_saved_ids", async () => {
		const savedSettings = {
			promptOptimizeItemId: "pack-optimize",
			promptOptimizeRouteId: "route-text",
			promptSupplementItemIds: ["pack-style", "pack-camera"],
			routeId: "route-reference",
			usePromptOptimization: false,
			usePromptSupplement: false,
		};
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", savedSettings);
		expect(useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image).toEqual(
			savedSettings,
		);
		workspaceMock.current = {
			...workspaceMock.current,
			hasLoadedPromptInsertItems: false,
			hasSettledPromptInsertItems: true,
			promptReferenceItems: [],
		};

		const { result } = renderHook(() => useGenerationSettingsForm({ kind: "image" }));
		await waitFor(() => expect(result.current.isReady).toBe(true));

		expect({
			hasAvailableRoute: result.current.hasAvailableRoute,
			isValid: result.current.isValid,
			promptOptimization: result.current.value.promptOptimization,
			promptSupplementEnabled: result.current.promptSupplementEnabled,
			routeId: result.current.value.routeId,
		}).toEqual({
			hasAvailableRoute: true,
			isValid: true,
			promptOptimization: { enabled: false },
			promptSupplementEnabled: false,
			routeId: "route-reference",
		});
		expect(result.current.value.promptSupplements).toEqual([]);
		expect(result.current.value.promptOptimization).toEqual({ enabled: false });
		await waitFor(() =>
			expect(
				useBatchGenerationSettingsPreferenceStore.getState().settingsByKind.image,
			).toMatchObject(savedSettings),
		);
	});

	it("becomes_invalid_while_live_prompt_snapshots_are_being_refreshed", async () => {
		useBatchGenerationSettingsPreferenceStore.getState().setSettings("image", {
			promptSupplementItemIds: ["pack-style"],
			routeId: "route-reference",
			usePromptSupplement: true,
		});
		const validityHistory: boolean[] = [];
		const { result, rerender } = renderHook(() => {
			const controller = useGenerationSettingsForm({ kind: "image" });
			useEffect(() => {
				validityHistory.push(controller.isValid);
			}, [controller.isValid]);
			return controller;
		});
		await waitFor(() => expect(result.current.isValid).toBe(true));
		validityHistory.length = 0;

		workspaceMock.current = {
			...workspaceMock.current,
			promptReferenceItems: promptItems.map((item) =>
				item.id === "pack-style" ? { ...item, prompt: "更新后的二维动画线条" } : item,
			),
		};
		rerender();

		await waitFor(() =>
			expect(result.current.value.promptSupplements[0]?.referencePrompt).toBe(
				"更新后的二维动画线条",
			),
		);
		expect(validityHistory).toContain(false);
		expect(validityHistory.at(-1)).toBe(true);
	});

	it("does_not_reimport_legacy_local_presets_when_the_server_list_is_empty", async () => {
		localStorage.setItem(
			"mediago.generation-presets.image",
			JSON.stringify([
				{
					id: "legacy-preset",
					name: "旧预设",
					params: {},
					routeId: "custom-gy-7c87ffa995a0b924b397b0fc",
				},
			]),
		);

		const { result } = renderHook(() =>
			useGenerationSettingsForm({ kind: "image", projectId: "project-reimport-check" }),
		);
		await waitFor(() =>
			expect(presetApi.listGenerationPresets).toHaveBeenCalledWith(
				"project-reimport-check",
				"image",
			),
		);
		await waitFor(() => expect(result.current.isReady).toBe(true));

		expect(presetApi.putGenerationPreset).not.toHaveBeenCalled();
		localStorage.removeItem("mediago.generation-presets.image");
	});
});

const workspaceValue = () => ({
	catalog,
	generationPreferences: null,
	hasConfiguredRoutesForKind: true,
	hasLiveCatalog: true,
	hasLoadedPromptInsertItems: true,
	hasSettledGenerationPreferences: true,
	hasSettledPromptInsertItems: true,
	isUploadingAsset: false,
	mediaAssets: [imageAsset],
	mutateMediaAssets: vi.fn(),
	promptReferenceItems: promptItems,
	selectedFamily: catalog.families[0],
	selectedParams: {},
	selectedRoute: catalog.routes[0],
	selectedVersion: catalog.versions[0],
});

const catalog: GenerationModelsResponse = {
	families: [
		{ id: "family-image", kind: "image", label: "图片模型" },
		{ id: "family-text", kind: "text", label: "文本模型" },
	],
	versions: [
		{
			canonicalModel: "image-model",
			capabilities: { async: false, supportsReferenceUrls: true },
			familyId: "family-image",
			id: "version-image",
			kind: "image",
			label: "图片 V1",
		},
		{
			canonicalModel: "text-model",
			capabilities: { async: false, supportsReferenceUrls: false },
			familyId: "family-text",
			id: "version-text",
			kind: "text",
			label: "文本 V1",
		},
	],
	routes: [
		imageRoute("route-reference", "参考图路由", true),
		imageRoute("route-second", "任务默认路由", true),
		imageRoute("route-no-reference", "无参考图路由", false),
		{
			adapter: "test.text",
			async: false,
			configured: true,
			docUrl: "",
			familyId: "family-text",
			id: "route-text",
			kind: "text",
			label: "文本优化路由",
			model: "text-model",
			params: [],
			provider: "openai",
			status: "available",
			supportsReferenceUrls: false,
			versionId: "version-text",
		},
	],
	models: [],
	providers: [{ id: "openai", label: "OpenAI", providerType: "official" }],
};

function imageRoute(id: string, label: string, supportsReferenceUrls: boolean): GenerationRoute {
	return {
		adapter: "test.image",
		async: false,
		configured: true,
		docUrl: "",
		familyId: "family-image",
		id,
		kind: "image",
		label,
		maxReferenceUrls: 2,
		model: "image-model",
		paramCombos: [
			{
				allowed: [
					["16:9", "2k"],
					["16:9", "4k"],
					["3:4", "1k"],
				],
				params: ["ratio", "resolution"],
			},
		],
		paramGroups: [
			{ id: "size", label: "画面", params: ["ratio", "resolution"] },
			{ id: "count", label: "张数", params: ["n"] },
			{ id: "other", label: "其他", params: ["style"] },
		],
		params: [
			{
				default: "16:9",
				label: "比例",
				name: "ratio",
				options: [
					{ label: "16:9", value: "16:9" },
					{ label: "3:4", value: "3:4" },
				],
				type: "select",
			},
			{
				default: "2k",
				label: "清晰度",
				name: "resolution",
				options: [
					{ label: "高清 1K", value: "1k" },
					{ label: "高清 2K", value: "2k" },
					{ label: "超清 4K", value: "4k", requiresNoReferenceUrls: true },
				],
				type: "select",
			},
			{ default: 1, label: "张数", max: 4, min: 1, name: "n", type: "number" },
			{
				default: "realistic",
				label: "模型风格参数",
				name: "style",
				options: [
					{ label: "写实", value: "realistic" },
					{ label: "动漫", value: "anime" },
				],
				type: "select",
			},
		],
		provider: "openai",
		status: "available",
		supportsReferenceUrls,
		versionId: "version-image",
	};
}

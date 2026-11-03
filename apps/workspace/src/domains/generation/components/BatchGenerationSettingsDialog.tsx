import { Check, Sparkles } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type {
	GenerationFamily,
	GenerationModelsResponse,
	GenerationPromptOptimizationRequest,
	GenerationRoute,
	GenerationVersion,
} from "@/domains/generation/api/generation";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import {
	generationSettingsValueForSubmit,
	generationSettingsRequestValue,
	type GenerationPromptSupplementValue,
	type GenerationSettingsValue,
} from "@/domains/generation/components/generationSettingsValue";
import { useGenerationSettingsForm } from "@/domains/generation/hooks/useGenerationSettingsForm";
import type { GenerationPreferenceCategory } from "@/domains/generation/lib/generation-preference-category";
import type { BatchGenerationDialogKind } from "@/domains/generation/stores/batch-generation-settings";
import { useBatchGenerationSettingsPreferenceStore } from "@/domains/generation/stores/batch-generation-settings";
import { Badge } from "@/shared/components/ui/badge";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import { GenerationSettingsForm } from "./GenerationSettingsForm";

export interface BatchGenerationSettings {
	concurrency?: number;
	family: GenerationFamily;
	params: Record<string, unknown>;
	promptOptimization?: GenerationPromptOptimizationRequest;
	promptSupplements?: GenerationPromptSupplementValue[];
	projectStyle?: GenerationSettingsValue["projectStyle"];
	referenceAssetIds?: string[];
	route: GenerationRoute;
	version: GenerationVersion;
}

export type BatchGenerationPromptSupplement = GenerationPromptSupplementValue;

export const batchGenerationConfirmButtonLabel = (optimizePrompt: boolean) =>
	optimizePrompt ? "优化并生成" : "生成";

export const BatchGenerationSettingsDialog: React.FC<{
	imageSpecPromptId?: string;
	kind: BatchGenerationDialogKind;
	onConfirm: (settings: BatchGenerationSettings) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	preferenceCategory?: GenerationPreferenceCategory;
	projectId?: string;
	selectedCount: number;
	settingsOnly?: boolean;
}> = ({
	imageSpecPromptId,
	kind,
	onConfirm,
	onOpenChange,
	open,
	preferenceCategory,
	projectId,
	selectedCount,
	settingsOnly,
}) => (
	// 五个设置分区叠起来远超 620px；高度卡太死会让「追加提示词」正好断在页脚上沿，
	// 看着像内容丢了。抬高上限让整份表单尽量一次看完，宽一点也让标签和控件同行。
	<GenerationModalShell
		open={open}
		title={`批量生成${kind === "image" ? "图片" : "视频"}设置`}
		titleAside={
			<Badge variant="secondary" className="shrink-0">
				已选 {selectedCount} 项
			</Badge>
		}
		titleId={`batch-generation-settings-${kind}-title`}
		contentClassName="h-[min(92vh,860px)] max-w-4xl"
		contentLayerClassName="max-w-4xl"
		onOpenChange={onOpenChange}
	>
		{open ? (
			<BatchGenerationSettingsDialogContent
				imageSpecPromptId={imageSpecPromptId}
				kind={kind}
				preferenceCategory={preferenceCategory}
				projectId={projectId}
				selectedCount={selectedCount}
				settingsOnly={settingsOnly}
				onConfirm={onConfirm}
				onOpenChange={onOpenChange}
			/>
		) : null}
	</GenerationModalShell>
);

const BatchGenerationSettingsDialogContent: React.FC<{
	imageSpecPromptId?: string;
	kind: BatchGenerationDialogKind;
	onConfirm: (settings: BatchGenerationSettings) => void;
	onOpenChange: (open: boolean) => void;
	preferenceCategory?: GenerationPreferenceCategory;
	projectId?: string;
	selectedCount: number;
	settingsOnly?: boolean;
}> = ({
	imageSpecPromptId,
	kind,
	onConfirm,
	onOpenChange,
	preferenceCategory,
	projectId,
	selectedCount,
	settingsOnly,
}) => {
	const controller = useGenerationSettingsForm({
		kind,
		persist: true,
		preferenceCategory,
		projectId,
		uploadIdPrefix: `batch-generation-settings-${kind}`,
	});
	// 出图规范只在某类型第一次配置时作为默认值；已有保存设置时不再自动增删，
	// 否则同一份设置从不同入口打开会出现「一会 2 个、一会 3 个」。
	const [hadStoredSettings] = useState(() => {
		const state = useBatchGenerationSettingsPreferenceStore.getState();
		return preferenceCategory
			? Boolean(state.settingsByCategory[preferenceCategory]?.[kind])
			: Boolean(state.settingsByKind[kind]);
	});
	// 按文档类别默认勾选对应的出图规范提示词，用户仍可在弹窗里取消或换成别的条目。
	const appliedImageSpecRef = useRef(false);
	useEffect(() => {
		if (!imageSpecPromptId || hadStoredSettings || appliedImageSpecRef.current) return;
		if (!controller.promptInsertItems.some((item) => item.id === imageSpecPromptId)) return;
		appliedImageSpecRef.current = true;
		if (controller.selectedPromptSupplementItems.some((item) => item.id === imageSpecPromptId)) {
			return;
		}
		controller.setPromptSupplementEnabled(true);
		controller.togglePromptSupplementItem(imageSpecPromptId);
	}, [controller, hadStoredSettings, imageSpecPromptId]);
	const optimizePrompt = controller.value.promptOptimization.enabled;
	const concurrency = useBatchGenerationSettingsPreferenceStore((state) => state.concurrency);
	const setConcurrency = useBatchGenerationSettingsPreferenceStore((state) => state.setConcurrency);
	const confirmDisabled =
		(!settingsOnly && selectedCount === 0) || controller.isBusy || !controller.isValid;

	const confirm = () => {
		const value = generationSettingsValueForSubmit(
			controller.catalog,
			controller.value,
			controller.promptInsertItems,
		);
		if (!value || !controller.isValid) return;

		const settings = batchGenerationSettingsFromValue(controller.catalog, value);
		if (settings) onConfirm({ ...settings, concurrency });
	};

	return (
		<div className="flex h-full min-h-0 flex-col bg-card">
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
				<GenerationSettingsForm controller={controller} />
			</div>

			<footer className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					{settingsOnly ? (
						<p className="text-xs text-muted-foreground">保存设置，供下次批量生成使用。</p>
					) : null}
					<label
						className="flex items-center gap-2 text-xs text-muted-foreground"
						title="每个批次同时处理的任务上限"
					>
						批次并发
						<input
							aria-label="最大并发数"
							className="h-8 w-16 rounded-sm border border-input bg-background px-2 text-sm text-foreground"
							type="number"
							min={1}
							max={50}
							value={concurrency}
							onChange={(event) => setConcurrency(Number(event.target.value))}
						/>
					</label>
				</div>
				<div className="flex justify-end gap-2">
					<DialogDismissButton
						type="button"
						variant="outline"
						size="sm"
						className="h-8 rounded-sm"
						onClick={() => onOpenChange(false)}
					>
						取消
					</DialogDismissButton>
					<DialogDismissButton
						type="button"
						size="sm"
						className="h-8 rounded-sm"
						disabled={confirmDisabled}
						onClick={confirm}
					>
						{optimizePrompt ? <Sparkles className="size-4" /> : <Check className="size-4" />}
						{settingsOnly ? "保存设置" : batchGenerationConfirmButtonLabel(optimizePrompt)}
					</DialogDismissButton>
				</div>
			</footer>
		</div>
	);
};

export const batchGenerationSettingsFromValue = (
	catalog: GenerationModelsResponse,
	value: GenerationSettingsValue,
): BatchGenerationSettings | null => {
	const route = catalog.routes.find((item) => item.id === value.routeId);
	const family = route ? catalog.families.find((item) => item.id === route.familyId) : undefined;
	const version = route ? catalog.versions.find((item) => item.id === route.versionId) : undefined;
	if (!route || !family || !version) return null;

	let promptOptimization: GenerationPromptOptimizationRequest | undefined;
	if (value.promptOptimization.enabled) {
		const optimizationRoute = catalog.routes.find(
			(item) => item.id === value.promptOptimization.routeId,
		);
		const referenceId = value.promptOptimization.referenceId?.trim();
		const referencePrompt = value.promptOptimization.referencePrompt?.trim() ?? "";
		const instructions = value.promptOptimization.instructions?.trim() ?? "";
		const usesCodex = value.promptOptimization.executor === "codex";
		if (
			(!optimizationRoute && !usesCodex) ||
			(value.kind !== "video" && !referenceId && !referencePrompt)
		)
			return null;
		promptOptimization = {
			targetKind: value.kind,
			...(usesCodex ? { executor: "codex" as const } : {}),
			...(instructions ? { instructions } : {}),
			model: optimizationRoute?.model,
			referenceId,
			referenceName: value.promptOptimization.referenceName,
			referencePrompt,
			routeId: optimizationRoute?.id,
		};
	}

	const supplements = generationSettingsRequestValue(value).promptSupplements;
	return {
		family,
		params: value.params,
		promptOptimization,
		promptSupplements: supplements.length > 0 ? supplements : undefined,
		projectStyle: value.projectStyle,
		referenceAssetIds: value.referenceAssetIds.length > 0 ? value.referenceAssetIds : undefined,
		route,
		version,
	};
};

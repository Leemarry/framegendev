import { Crosshair } from "lucide-react";
import type React from "react";
import useSWR from "swr";
import { generationModelsKey, getGenerationModels } from "../../api/generation";
import {
	deleteGenerationPresetRequest,
	generationPresetListKey,
	listGenerationPresets,
	putGenerationPreset,
} from "../../api/generation-presets";
import {
	findConfiguredGenerationRoute,
	findUsableGenerationRoute,
} from "@/domains/generation/hooks/generationCatalog";
import {
	generationPresetPayloadVersion,
	generationPresetRestoreFromPayload,
	normalizeGenerationPresetName,
} from "../../lib/generation-presets";
import { getNodeCapability } from "../../lib/workflow-node-capabilities";
import type { WorkflowGraph, WorkflowNode } from "../../lib/workflow-schema-v4";
import { GenerationModelSelect } from "../GenerationModelSelect";
import { GenerationPresetPicker } from "../GenerationPresetPicker";
import { configWithModel, WorkflowNodeParamFields } from "./WorkflowNodeSettings";
import { Button } from "@/shared/components/ui/button";

type WorkflowConfig = NonNullable<WorkflowNode["data"]["config"]>;

export interface WorkflowRunStepConfigProps {
	graph: WorkflowGraph;
	/** 把某一步选中的模型/参数写回画布节点；运行时使用同一份节点配置。 */
	onConfigChange: (nodeId: string, config: WorkflowConfig) => void;
	/** 定位到画布节点，方便查看提示词和连线。 */
	onFocus: (nodeId: string) => void;
	projectId?: string;
}

/**
 * 运行前的步骤配置：列出所有可生成的节点，逐步选择模型并调整该模型的参数。
 *
 * 官方 `flowRun.panel.configure` 是“展开步骤选模型与生成设置”；这里不复制模型
 * 目录，直接复用画布节点同一套 `GenerationModelSelect` / `WorkflowNodeParamFields`，
 * 保证运行配置和节点面板看到的选项一致。
 */
export function WorkflowRunStepConfig({
	graph,
	onConfigChange,
	onFocus,
	projectId,
}: WorkflowRunStepConfigProps) {
	const steps = graph.nodes.flatMap((node) => {
		const kind = getNodeCapability(node.type).settingsKind;
		return kind ? [{ kind, node }] : [];
	});

	if (!steps.length) {
		return (
			<p className="mt-2 rounded border border-border p-2 text-xs text-muted-foreground">
				画布还没有可配置的生成步骤。
			</p>
		);
	}

	return (
		<section aria-label="配置步骤" className="mt-2 rounded border border-border p-2 text-xs">
			<p className="mb-2 text-muted-foreground">
				展开步骤选择模型与生成设置；未选模型的文字节点也要先配置。
			</p>
			<div className="max-h-64 space-y-2 overflow-auto">
				{steps.map(({ kind, node }, index) => {
					const config = node.data.config ?? {};
					const presetKind = kind === "image" || kind === "video" ? kind : null;
					return (
						<details key={node.id} className="rounded border border-border bg-background">
							<summary className="flex cursor-pointer items-center justify-between gap-2 px-2 py-1.5">
								<span className="min-w-0 truncate">
									{index + 1}. {node.data.label}
								</span>
								<span className="shrink-0 text-muted-foreground">
									{config.modelId ? "已配置模型" : "未选模型"}
								</span>
							</summary>
							<div className="grid gap-2 border-t border-border p-2">
								{presetKind ? (
									<WorkflowStepPresetPicker
										config={config}
										kind={presetKind}
										nodeId={node.id}
										onConfigChange={onConfigChange}
										projectId={projectId}
									/>
								) : null}
								<GenerationModelSelect
									kind={kind}
									value={config.modelId}
									ariaLabel={`步骤 ${index + 1} 模型`}
									onChange={(option) => onConfigChange(node.id, configWithModel(config, option))}
								/>
								<WorkflowNodeParamFields
									kind={kind}
									config={config}
									onChange={(next) => onConfigChange(node.id, next)}
								/>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									className="w-full"
									onClick={() => onFocus(node.id)}
								>
									<Crosshair className="size-3.5" />
									定位节点
								</Button>
							</div>
						</details>
					);
				})}
			</div>
		</section>
	);
}

/** 画布步骤的预设入口：预设跟着项目走，写入节点配置的模型与参数。 */
const WorkflowStepPresetPicker: React.FC<{
	config: WorkflowConfig;
	kind: "image" | "video";
	nodeId: string;
	onConfigChange: (nodeId: string, config: WorkflowConfig) => void;
	projectId?: string;
}> = ({ config, kind, nodeId, onConfigChange, projectId }) => {
	const { data, mutate } = useSWR(
		projectId ? generationPresetListKey(projectId, kind) : null,
		() => listGenerationPresets(projectId ?? "", kind),
		{ revalidateOnFocus: false },
	);
	const { data: catalog } = useSWR(generationModelsKey, getGenerationModels, {
		revalidateOnFocus: false,
	});
	const routes = catalog?.routes ?? [];
	const presetRows = (data ?? []).map((preset) => {
		const restore = generationPresetRestoreFromPayload(preset.payload);
		const route = findUsableGenerationRoute(routes, kind, restore.routeId, config.modelId ?? "");
		return {
			available: Boolean(route),
			id: preset.id,
			name: preset.name,
			restore,
			route,
		};
	});
	const canSave = Boolean(
		projectId && findConfiguredGenerationRoute(routes, kind, config.modelId ?? ""),
	);
	return (
		<GenerationPresetPicker
			canSave={canSave}
			presets={presetRows}
			onApply={(id) => {
				const preset = presetRows.find((item) => item.id === id);
				if (!preset?.route) return;
				onConfigChange(nodeId, {
					...config,
					modelId: preset.route.id,
					params: { ...config.params, ...preset.restore.params },
				});
			}}
			onDelete={async (id) => {
				if (!projectId) return;
				await deleteGenerationPresetRequest(projectId, id);
				await mutate();
			}}
			onSave={async (name) => {
				if (!projectId) throw new Error("当前没有可保存预设的项目");
				const route = findConfiguredGenerationRoute(routes, kind, config.modelId ?? "");
				if (!route) throw new Error("当前模型不可用，无法保存预设");
				await putGenerationPreset(projectId, {
					kind,
					name: normalizeGenerationPresetName(name),
					payload: {
						familyId: route.familyId,
						params: config.params ?? {},
						routeId: route.id,
						version: generationPresetPayloadVersion,
						versionId: route.versionId,
					},
				});
				await mutate();
			}}
		/>
	);
};

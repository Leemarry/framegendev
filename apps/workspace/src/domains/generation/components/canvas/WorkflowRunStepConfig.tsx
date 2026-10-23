import { Crosshair } from "lucide-react";
import { useState } from "react";
import {
	deleteGenerationPreset,
	readGenerationPresets,
	saveGenerationPreset,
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
}: WorkflowRunStepConfigProps) {
	const [presetRevision, setPresetRevision] = useState(0);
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
		<section
			aria-label="配置步骤"
			data-preset-revision={presetRevision}
			className="mt-2 rounded border border-border p-2 text-xs"
		>
			<p className="mb-2 text-muted-foreground">
				展开步骤选择模型与生成设置；未选模型的文字节点也要先配置。
			</p>
			<div className="max-h-64 space-y-2 overflow-auto">
				{steps.map(({ kind, node }, index) => {
					const config = node.data.config ?? {};
					const presetKind = kind === "image" || kind === "video" ? kind : null;
					const presets = presetKind ? readGenerationPresets(presetKind) : [];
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
									<GenerationPresetPicker
										canSave={Boolean(config.modelId)}
										presets={presets.map((preset) => ({ ...preset, available: true }))}
										onApply={(id) => {
											const preset = presets.find((item) => item.id === id);
											if (!preset) return;
											onConfigChange(node.id, {
												...config,
												modelId: preset.routeId,
												params: { ...preset.params },
											});
										}}
										onDelete={(id) => {
											deleteGenerationPreset(presetKind, id);
											setPresetRevision((value) => value + 1);
										}}
										onSave={(name) => {
											saveGenerationPreset(
												presetKind,
												name,
												config.modelId ?? "",
												config.params ?? {},
											);
											setPresetRevision((value) => value + 1);
										}}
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

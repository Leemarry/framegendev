import { Maximize, SlidersHorizontal, WandSparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
	type GenerationKind,
	generationModelsKey,
	getGenerationModels,
} from "../../api/generation";
import { generationKindCopyOf } from "../../lib/generation-kind-copy";
import { generationOptionParamNames } from "../../lib/workflow-generation-options";
import { findWorkflowNodeRoute } from "../../lib/workflow-node-generation";
import type { WorkflowEdge, WorkflowNode } from "../../lib/workflow-schema-v4";
import {
	GenerationComposerPanel,
	generationComposerPromptInputClassName,
} from "../GenerationComposerPanel";
import { GenerationModelSelect, generationModelOptions } from "../GenerationModelSelect";
import { PromptEditor } from "../PromptEditor";
import { WorkflowGenerationSettings } from "./WorkflowGenerationSettings";
import { WorkflowTextRewriteDialog } from "./WorkflowTextRewriteDialog";
import { configWithModel, WorkflowNodeParamFields } from "./WorkflowNodeSettings";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { apiResourceURL } from "@/shared/lib/api-base";

/** 一条引用对应的节点输出；undefined 表示上游还没有输出。 */
type ReferenceOutput = NonNullable<WorkflowNode["data"]["outputs"]>[string] | undefined;

/** 面板引用条上的一条引用，由节点视图按连线算好后传入。 */
export interface WorkflowNodeReference {
	edge: WorkflowEdge;
	label: string;
	output?: ReferenceOutput;
}

export type WorkflowPromptPanelConfig = NonNullable<WorkflowNode["data"]["config"]>;

/**
 * 画布节点底部「生成提示词」面板。
 *
 * 对应官方 `nodeSkeleton` 的 `bottomSlot` + `promptCard`：引用条、提示词输入、
 * 模型与参数、生成按钮。文本 / 图片生成 / 视频生成 / 音频生成共用这一份，
 * 差异全部来自能力表派生的 `kind`，视图里不再按节点类型分支。
 *
 * 外壳复用生成弹窗同一套 `GenerationComposerPanel`，两处不再各写一套表单。
 */
export function WorkflowNodePromptPanel({
	node,
	kind,
	config,
	prompt,
	references,
	generationLocked,
	imageCount,
	onConfigChange,
	onPromptChange,
	onDisconnect,
	onGenerate,
	onExpandPrompt,
	projectId,
}: {
	node: WorkflowNode;
	kind: GenerationKind;
	config: WorkflowPromptPanelConfig;
	/** 当前生效的提示词：文本节点取自输出，其余取自配置。 */
	prompt: string;
	references: WorkflowNodeReference[];
	generationLocked: boolean;
	/** 已连接的图片数量，决定视频生成模式。 */
	imageCount: number;
	onConfigChange: (config: WorkflowPromptPanelConfig) => void;
	onPromptChange: (value: string) => void;
	onDisconnect: (edgeId: string) => void;
	onGenerate: () => void;
	onExpandPrompt: () => void;
	projectId?: string | null;
}) {
	const catalog = useSWR(generationModelsKey, getGenerationModels);
	const [rewriteOpen, setRewriteOpen] = useState(false);
	/**
	 * 文本节点的「对 AI 说的话」和「节点里已有的正文」是两件事。
	 *
	 * 文本节点的正文就是 `config.prompt`（生成结果），如果输入框也绑它，
	 * 用户看到的就是「自己刚生成的段落」而不是「下一句话该怎么说」。
	 * 所以这里留一份只属于输入框的草稿：发出去时把草稿当作请求内容，
	 * 生成结果回填到 `config.prompt`，草稿清空。
	 */
	const [draft, setDraft] = useState("");
	const isTextKind = kind === "text";
	const composerValue = isTextKind ? draft : prompt;
	const composerChange = isTextKind ? setDraft : onPromptChange;
	/** 文本节点看草稿能不能提交；其他节点仍看各自的提示词。 */
	const composerReady = Boolean((isTextKind ? draft : prompt).trim());
	const copy = generationKindCopyOf(kind);
	const route = findWorkflowNodeRoute(catalog.data, kind, config.modelId);
	const available = useMemo(
		() => generationModelOptions(catalog.data, kind).filter((option) => !option.unavailableReason),
		[catalog.data, kind],
	);
	const generating = node.data.status === "generating";
	const canSubmit = composerReady && Boolean(config.modelId) && !generating;
	// 比例/分辨率/画幅/时长由 `WorkflowGenerationOptionFields` 接管，视频模式是画布概念，
	// 参数下拉里都不再重复。
	const excludedParams = generationOptionParamNames;
	const hint = !available.length
		? `还没有可用的${copy.kindLabel}模型，先在「设置 → 生成模型」里添加后再回来生成。`
		: undefined;

	return (
		<div
			data-node-panel=""
			className="nodrag nopan nowheel absolute left-1/2 top-full z-20 mt-3 w-[660px] max-w-[80vw] -translate-x-1/2"
			onPointerDown={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (!canSubmit || generationLocked) return;
					if (isTextKind && draft.trim()) {
						/*
						 * 草稿就是这次要发给 AI 的内容，写进配置供生成请求读取；
						 * **不清空输入框** —— 用户多半要在这句上继续改（「再详细一点」「换成夏天」），
						 * 清空等于逼他重打一遍。
						 */
						onPromptChange(draft);
					}
					onGenerate();
				}}
			>
				<GenerationComposerPanel
					cardClassName="shadow-md"
					canSubmit={canSubmit && !generationLocked}
					error={node.data.status === "failed" ? (node.data.error ?? "上一次生成失败") : hint}
					errorTone={node.data.status === "failed" ? "error" : "warning"}
					isSubmitting={generating}
					promptInput={
						<div className="relative">
							<PromptEditor
								value={composerValue}
								onChange={composerChange}
								placeholder={
									isTextKind
										? "写下你想讲的故事、场景或角色设定。例如：一个来自未来的机器人，在城市屋顶看星星。"
										: promptPlaceholderOf(kind)
								}
								className={generationComposerPromptInputClassName}
							/>
							<div className="absolute right-0.5 top-0.5 flex items-center gap-0.5">
								{kind === "text" ? (
									<Button
										type="button"
										variant="ghost"
										size="sm"
										aria-label="AI 改写"
										title="AI 改写"
										className="size-7 p-0 text-muted-foreground hover:text-foreground"
										onClick={() => setRewriteOpen(true)}
									>
										<WandSparkles className="size-3.5" />
									</Button>
								) : null}
								<Button
									type="button"
									variant="ghost"
									size="sm"
									aria-label="展开编辑提示词"
									title="展开编辑提示词"
									className="size-7 p-0 text-muted-foreground hover:text-foreground"
									onClick={onExpandPrompt}
								>
									<Maximize className="size-3.5" />
								</Button>
							</div>
						</div>
					}
					promptExtras={
						references.length ? (
							<WorkflowNodeReferenceStrip
								references={references}
								disabled={generationLocked || generating}
								onRemove={onDisconnect}
							/>
						) : null
					}
					leftControls={
						<GenerationModelSelect
							kind={kind}
							value={config.modelId}
							disabled={generationLocked || generating}
							onChange={(option) => onConfigChange(configWithModel(config, option))}
						/>
					}
					rightControls={
						<>
							{kind === "image" || kind === "video" ? (
								<WorkflowGenerationSettings
									kind={kind}
									config={config}
									route={route}
									imageCount={imageCount}
									disabled={generationLocked || generating}
									onChange={onConfigChange}
								/>
							) : null}
							<Popover>
								<PopoverTrigger asChild>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										aria-label="生成参数"
										title="生成参数"
										className="h-[var(--generation-control-height)] gap-1 px-2 text-muted-foreground hover:text-foreground"
									>
										<SlidersHorizontal className="size-3.5" />
										<span>参数</span>
									</Button>
								</PopoverTrigger>
								<PopoverContent
									side="top"
									align="end"
									aria-label="生成参数"
									className="grid w-64 gap-2"
									onPointerDown={(event) => event.stopPropagation()}
								>
									<WorkflowNodeParamFields
										kind={kind}
										config={config}
										onChange={onConfigChange}
										exclude={excludedParams}
									/>
								</PopoverContent>
							</Popover>
						</>
					}
					submitLabel={copy.submitLabel}
					submitTone={kind}
				/>
			</form>
			{kind === "text" ? (
				<WorkflowTextRewriteDialog
					open={rewriteOpen}
					onOpenChange={setRewriteOpen}
					value={prompt}
					modelId={config.modelId}
					projectId={projectId}
					catalog={catalog.data}
					onApply={onPromptChange}
				/>
			) : null}
		</div>
	);
}

const promptPlaceholderOf = (kind: GenerationKind) => {
	switch (kind) {
		case "image":
			return "描述画面内容、风格与镜头…";
		case "video":
			return "描述镜头运动、主体动作与场景…";
		case "audio":
			return "输入要朗读的台词，或描述音色与情绪…";
		default:
			return "输入提示词，生成结果会写回节点…";
	}
};

/**
 * 引用条：官方 `promptCard` 顶部的 `referenceItem`。
 * 缩略图 + 序号 + 删除按钮，序号与视频首尾帧顺序一致。
 */
function WorkflowNodeReferenceStrip({
	references,
	disabled,
	onRemove,
}: {
	references: WorkflowNodeReference[];
	disabled?: boolean;
	onRemove: (edgeId: string) => void;
}) {
	return (
		<div className="flex gap-2 overflow-x-auto pb-1" aria-label="引用素材">
			{references.map(({ edge, label, output }, index) => {
				const url =
					output && typeof output.value === "string" ? apiResourceURL(output.value) : undefined;
				return (
					<div
						key={edge.id}
						className="relative size-16 shrink-0 overflow-hidden rounded-md border border-border bg-muted"
						title={label}
					>
						{url && output?.dataType === "IMAGE" ? (
							<img src={url} alt={label} className="size-full object-cover" />
						) : (
							<span className="flex size-full items-center justify-center px-1 text-center text-[10px] leading-tight text-muted-foreground">
								{label}
							</span>
						)}
						<span className="pointer-events-none absolute bottom-0 left-0 rounded-tr-sm bg-background/85 px-1 text-[10px] font-medium text-foreground">
							{index + 1}
						</span>
						<button
							type="button"
							aria-label={`删除引用 ${index + 1}`}
							disabled={disabled}
							className="absolute right-0.5 top-0.5 flex size-5 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-sm transition-colors hover:bg-destructive hover:text-destructive-foreground disabled:opacity-40"
							onClick={() => onRemove(edge.id)}
						>
							<X className="size-3" />
						</button>
					</div>
				);
			})}
		</div>
	);
}

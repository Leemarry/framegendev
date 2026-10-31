import { Loader2, WandSparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
	type PromptOptimizeInput,
	usePromptOptimize,
} from "@/domains/generation/hooks/usePromptOptimize";
import { type GenerationModelsResponse } from "@/domains/generation/api/generation";
import { findWorkflowNodeRoute } from "@/domains/generation/lib/workflow-node-generation";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import {
	textRewriteTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";

type RewriteMode = "polish" | "concise" | "expand";

const rewriteModeCopy: Record<RewriteMode, { label: string; instruction: string }> = {
	polish: { label: "润色", instruction: "保持原意，让语句更通顺、自然、有表现力" },
	concise: { label: "精简", instruction: "保持原意，删除重复和冗余，使表达更紧凑" },
	expand: { label: "扩写", instruction: "保持原意和事实，补充必要的细节与衔接，使内容更完整" },
};

const textRewriteSystemInstruction = [
	"你是文本编辑助手，负责在不改变事实和原意的前提下改写文本。",
	"严格保留原文的人物、专有名词、事实和语气，不添加原文没有提供的信息。",
	"只输出改写后的正文，不要解释、标题、寒暄、Markdown 代码块或思考过程。",
].join("\n");

const buildTextRewritePrompt = (value: string, mode: RewriteMode, extra: string) => {
	const instruction = rewriteModeCopy[mode].instruction;
	const extraInstruction = extra.trim();
	return [
		`请按「${rewriteModeCopy[mode].label}」方式改写下面的文本。`,
		`改写要求：${instruction}`,
		extraInstruction ? `补充要求：${extraInstruction}` : "",
		"",
		"原文：",
		value.trim(),
		"",
		"只输出改写后的正文，不要任何解释或额外内容。",
	]
		.filter((line) => line !== "")
		.join("\n");
};

export function WorkflowTextRewriteDialog({
	catalog,
	modelId,
	onApply,
	onOpenChange,
	open,
	projectId,
	value,
}: {
	catalog?: GenerationModelsResponse;
	modelId?: string;
	onApply: (value: string) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	projectId?: string | null;
	value: string;
}) {
	const [mode, setMode] = useState<RewriteMode>("polish");
	const [extra, setExtra] = useState("");
	const [preview, setPreview] = useState("");
	const route = findWorkflowNodeRoute(catalog, "text", modelId);
	const buildUserPrompt = useMemo(
		() => (input: PromptOptimizeInput) => buildTextRewritePrompt(input.currentPrompt, mode, extra),
		[mode, extra],
	);
	const systemInstruction = useSystemPromptText(
		textRewriteTemplateId,
		textRewriteSystemInstruction,
	);
	const { canOptimize, error, isOptimizing, optimize, cancel } = usePromptOptimize({
		buildUserPrompt,
		catalog,
		onOptimized: setPreview,
		projectId,
		route: route ?? null,
		systemInstruction,
	});

	useEffect(() => {
		if (!open) return;
		setPreview("");
		setExtra("");
		setMode("polish");
	}, [open]);

	useEffect(() => () => cancel(), [cancel]);

	const startRewrite = async () => {
		setPreview("");
		await optimize({
			currentPrompt: value,
			referenceName: "文本节点",
			referencePrompt: "",
		});
	};

	const close = () => {
		cancel();
		onOpenChange(false);
	};

	const apply = () => {
		const next = preview.trim();
		if (!next) return;
		onApply(next);
		close();
	};

	return (
		<GenerationModalShell
			open={open}
			onOpenChange={(next) => {
				if (!next) close();
				else onOpenChange(true);
			}}
			title="AI 改写文本"
			titleId="workflow-text-rewrite"
			contentClassName="max-w-5xl"
		>
			<div className="flex h-full flex-col">
				<div className="grid min-h-0 flex-1 gap-4 overflow-auto p-4 md:grid-cols-2">
					<section className="flex min-h-0 flex-col gap-2">
						<h3 className="text-xs font-medium text-muted-foreground">原文</h3>
						<div className="min-h-48 flex-1 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm">
							{value.trim() || "当前文本为空。"}
						</div>
					</section>
					<section className="flex min-h-0 flex-col gap-2">
						<h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
							改写预览
							{isOptimizing ? <span className="text-[10px]">生成中…</span> : null}
						</h3>
						<div
							data-testid="workflow-text-rewrite-preview"
							className="min-h-48 flex-1 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-3 text-sm"
						>
							{preview ? (
								preview
							) : (
								<span className="text-muted-foreground">改写结果会显示在这里。</span>
							)}
						</div>
					</section>
				</div>
				<div className="shrink-0 border-t border-border p-3">
					{!canOptimize ? (
						<p role="alert" className="mb-2 text-xs text-warning-foreground">
							没有可用的文本模型，请先在设置中配置文本模型。
						</p>
					) : null}
					{error ? (
						<p role="alert" className="mb-2 text-xs text-error-foreground">
							{error}
						</p>
					) : null}
					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label="改写方式"
							className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
							value={mode}
							onChange={(event) => setMode(event.target.value as RewriteMode)}
						>
							{Object.entries(rewriteModeCopy).map(([key, copy]) => (
								<option key={key} value={key}>
									{copy.label}
								</option>
							))}
						</select>
						<Input
							aria-label="补充要求"
							className="h-9 w-52"
							placeholder="补充要求（可选）"
							value={extra}
							onChange={(event) => setExtra(event.target.value)}
						/>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={isOptimizing || !value.trim() || !canOptimize}
							onClick={() => void startRewrite()}
						>
							{isOptimizing ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<WandSparkles className="size-4" />
							)}
							{isOptimizing ? "改写中…" : preview ? "重新改写" : "开始改写"}
						</Button>
						<div className="flex-1" />
						<Button type="button" variant="ghost" size="sm" onClick={close}>
							取消
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={!preview.trim() || isOptimizing}
							onClick={apply}
						>
							应用改写
						</Button>
					</div>
				</div>
			</div>
		</GenerationModalShell>
	);
}

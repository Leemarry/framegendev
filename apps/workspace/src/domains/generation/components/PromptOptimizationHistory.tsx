import { Check, History, Loader2 } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
	createSectionGenerationPrompt,
	stripLeadingSectionHeadingLine,
} from "@/domains/documents/lib/section-generation-prompt";
import {
	listPromptOptimizationHistory,
	promptOptimizationHistoryKey,
	type PromptOptimizationHistoryScope,
} from "@/domains/generation/api/generation";
import { GenerationDialogShell } from "@/domains/generation/components/GenerationDialogShell";
import { generationComposerToolbarButtonClassName } from "@/domains/generation/components/GenerationComposerPanel";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import { Button } from "@/shared/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/components/ui/tabs";
import { cn } from "@/shared/lib/utils";

export const PromptOptimizationHistory: React.FC<{
	scope: PromptOptimizationHistoryScope;
	currentPrompt: string;
	initialPrompt: string;
	onApply: (prompt: string) => void;
}> = ({ scope, currentPrompt, initialPrompt, onApply }) => {
	const [open, setOpen] = useState(false);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const key = open ? promptOptimizationHistoryKey(scope) : null;
	const { data, error, isLoading, mutate } = useSWR(key, () =>
		listPromptOptimizationHistory(scope),
	);
	const selected = useMemo(
		() => data?.find((item) => item.id === selectedId) ?? data?.[0],
		[data, selectedId],
	);
	const sectionScoped = Boolean(scope.projectId && scope.documentId && scope.sectionId);
	const result = selected
		? sectionScoped
			? snapshotPromptBody(selected.optimizedMarkdown, selected.sectionTitle)
			: selected.optimizedMarkdown
		: "";
	const sourceChanged = Boolean(
		selected &&
		sectionScoped &&
		createSectionGenerationPrompt(selected.originalMarkdown) !== initialPrompt.trim(),
	);
	const source =
		selected?.sourcePrompt ||
		(selected ? snapshotPromptBody(selected.originalMarkdown, selected.sectionTitle) : "");
	const apply = () => {
		if (!selected || !result.trim()) return;
		const applyResult = () => {
			onApply(result);
			setOpen(false);
		};
		if (
			(currentPrompt.trim() !== initialPrompt.trim() && currentPrompt.trim() !== result.trim()) ||
			sourceChanged
		) {
			void confirmDialog({
				title: "应用历史提示词？",
				description: sourceChanged
					? "此版本基于较早的原文，应用会替换当前输入框内容。"
					: "当前输入框已有修改，应用历史版本会替换当前内容。",
				confirmLabel: "应用历史版本",
				variant: "default",
				onConfirm: applyResult,
			});
			return;
		}
		applyResult();
	};
	return (
		<>
			<Button
				type="button"
				variant="outline"
				size="sm"
				aria-label="提示词优化历史"
				title="提示词优化历史"
				className={generationComposerToolbarButtonClassName()}
				onClick={() => setOpen(true)}
			>
				<History className="size-4" />
				<span>历史</span>
			</Button>
			<GenerationDialogShell
				open={open}
				onOpenChange={setOpen}
				title="提示词优化历史"
				titleId="prompt-optimization-history"
				className="max-w-5xl"
				bodyClassName="min-h-0 p-0"
				footer={
					<>
						<Button type="button" variant="outline" onClick={() => setOpen(false)}>
							关闭
						</Button>
						<Button type="button" disabled={!selected || !result.trim()} onClick={apply}>
							<Check className="size-4" />
							应用优化结果
						</Button>
					</>
				}
			>
				{isLoading ? (
					<div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin" />
						加载中
					</div>
				) : error ? (
					<div className="p-6 text-sm text-destructive">
						读取历史失败{" "}
						<Button type="button" variant="ghost" onClick={() => void mutate()}>
							重试
						</Button>
					</div>
				) : !data?.length ? (
					<p className="p-6 text-sm text-muted-foreground">暂无优化记录</p>
				) : (
					<div className="grid h-[min(60vh,38rem)] min-h-0 grid-rows-[minmax(8rem,35%)_minmax(0,1fr)] md:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-1">
						<div
							role="list"
							aria-label="历史版本"
							className="min-h-0 overflow-y-auto border-b border-border md:border-b-0 md:border-r"
						>
							{data.map((item) => (
								<button
									key={item.id}
									type="button"
									onClick={() => setSelectedId(item.id)}
									aria-pressed={selected?.id === item.id}
									className={cn(
										"flex w-full flex-col gap-1 border-b border-border px-4 py-3 text-left text-xs hover:bg-muted",
										selected?.id === item.id && "bg-muted",
									)}
								>
									<span className="font-semibold text-foreground">
										{formatHistoryTime(item.createdAt)}
									</span>
									<span className="truncate text-muted-foreground">
										{[item.model, item.referenceName].filter(Boolean).join(" · ") || "提示词优化"}
									</span>
								</button>
							))}
						</div>
						<div className="min-h-0 overflow-y-auto p-4">
							<Tabs defaultValue="result">
								<TabsList>
									<TabsTrigger value="result">优化结果</TabsTrigger>
									<TabsTrigger value="source">
										{selected?.sourcePrompt ? "优化前输入" : "文档原文"}
									</TabsTrigger>
								</TabsList>
								<TabsContent value="result">
									<pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-foreground">
										{result}
									</pre>
								</TabsContent>
								<TabsContent value="source">
									<pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-foreground">
										{source}
									</pre>
								</TabsContent>
							</Tabs>
						</div>
					</div>
				)}
			</GenerationDialogShell>
		</>
	);
};

const formatHistoryTime = (value: string) => {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
};

const snapshotPromptBody = (markdown: string, sectionTitle?: string) => {
	const firstLine =
		markdown
			.split("\n")
			.find((line) => line.trim())
			?.trim() ?? "";
	const heading = /^#{1,6}\s+(.+?)\s*#*$/u.exec(firstLine)?.[1]?.trim();
	return heading && sectionTitle?.trim() === heading
		? stripLeadingSectionHeadingLine(markdown).trim()
		: markdown;
};

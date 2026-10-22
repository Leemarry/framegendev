import { Button } from "@/shared/components/ui/button";
import {
	sectionAutomationStageLabel,
	sectionAutomationStages,
} from "@/domains/documents/lib/automation-stages";
import type { SectionAutomationRun } from "@/domains/generation/lib/section-automation-run";

// 一册文档的自动化运行摘要：只读展示「哪个环节走到哪一步」，重跑按钮只提交失败项。
// 状态全部来自既有任务与已选用资产，不新增接口、不写文档。
export const DocumentAutomationRunSummary = ({
	run,
	onRetryFailed,
	disabled,
}: {
	run: SectionAutomationRun;
	onRetryFailed?: (sectionIds: string[]) => void;
	disabled?: boolean;
}) => {
	if (run.total === 0) return null;
	const percent = Math.round(run.progress * 100);
	const counts = sectionAutomationStages
		.map((stage) => ({ stage, count: run.counts[stage] }))
		.filter(({ count }) => count > 0);
	return (
		<section
			aria-label="本册自动化进度"
			className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
		>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<span className="font-medium text-foreground">
					{run.outputKind === "image" ? "出图进度" : "出片段进度"}
				</span>
				<span>
					{run.settled}/{run.total} 已到终态（{percent}%）
				</span>
				<span className="flex flex-wrap gap-x-3 gap-y-1">
					{counts.map(({ stage, count }) => (
						<span key={stage} data-automation-stage={stage}>
							{sectionAutomationStageLabel[stage]} {count}
						</span>
					))}
				</span>
			</div>
			{run.activeBatchId && (
				<p className="mt-1 font-mono text-[11px] opacity-70">最近批次 {run.activeBatchId}</p>
			)}
			{run.retryableSectionIds.length > 0 && onRetryFailed && (
				<Button
					size="sm"
					variant="outline"
					className="mt-2"
					disabled={disabled}
					onClick={() => onRetryFailed(run.retryableSectionIds)}
				>
					重跑失败章节 {run.retryableSectionIds.length}
				</Button>
			)}
		</section>
	);
};

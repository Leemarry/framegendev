import { Check, Sparkles } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import type { useDocumentGeneration } from "@/domains/documents/hooks/useDocumentGeneration";

export const DocumentBatchToolbar = ({
	controller,
	onGenerate,
}: {
	controller: ReturnType<typeof useDocumentGeneration>;
	onGenerate: () => void;
}) => {
	const { state, eligible } = controller;
	const checked = state.checked.filter((id) => eligible.includes(id));
	// 生成中的段落会离开 eligible，但仍属于本次选择：计数继续显示，
	// 避免点完「批量生成」后角标突然掉成 0。
	const pendingChecked = state.checked.filter(
		(id) => !eligible.includes(id) && controller.statusFor(id)?.kind === "pending",
	);
	const selectedCount = checked.length + pendingChecked.length;
	const locked = state.submitting || state.uncertain;
	const allChecked = eligible.length > 0 && eligible.every((id) => state.checked.includes(id));
	return (
		<div role="group" aria-label="文档批量生成" className="document-batch-actions">
			<Button
				type="button"
				variant="outline"
				size="sm"
				aria-pressed={allChecked}
				disabled={locked || !eligible.length}
				onClick={() => controller.patch({ checked: allChecked ? [] : eligible })}
				className="document-select-all"
			>
				<span className="document-select-indicator">
					{allChecked && <Check className="size-3.5" />}
				</span>
				全选
			</Button>
			<Button
				type="button"
				size="sm"
				disabled={locked || !checked.length}
				onClick={() => {
					onGenerate();
					void controller.start(checked);
				}}
				className="document-batch-button"
			>
				<Sparkles className="size-4" />
				{state.submitting ? "正在提交…" : "批量生成"}
				{selectedCount > 0 && <span className="document-batch-count">{selectedCount}</span>}
			</Button>
		</div>
	);
};

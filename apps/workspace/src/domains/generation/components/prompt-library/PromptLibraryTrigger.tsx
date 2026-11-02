import { Library } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { generationComposerToolbarButtonClassName } from "@/domains/generation/components/GenerationComposerPanel";
import { cn } from "@/shared/lib/utils";
import { PromptLibraryDialog } from "./PromptLibraryDialog";
import type { PromptLibraryEntry } from "./types";

export interface PromptLibraryTriggerProps {
	/** 选中提示词后插入到当前提示词文本。 */
	onInsert: (prompt: string, entry?: PromptLibraryEntry) => void;
	className?: string;
}

/**
 * 生成提示词区的「提示词库」入口：一个与「优化提示词 / 参考图」同款的工具栏按钮，
 * 点击打开提示词库弹窗，选中后把提示词文本回调给上层插入。
 */
export const PromptLibraryTrigger: React.FC<PromptLibraryTriggerProps> = ({
	onInsert,
	className,
}) => {
	const [open, setOpen] = useState(false);

	return (
		<>
			<Button
				type="button"
				variant="outline"
				size="sm"
				aria-label="打开提示词库"
				title="提示词库"
				className={cn(generationComposerToolbarButtonClassName(), className)}
				onClick={() => setOpen(true)}
			>
				<Library className="size-4 text-primary" />
				<span>提示词库</span>
			</Button>
			<PromptLibraryDialog open={open} onOpenChange={setOpen} onInsert={onInsert} />
		</>
	);
};

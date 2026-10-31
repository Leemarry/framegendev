/**
 * 「已关联分镜」标记。节点下方输入框和导演台内 AI 面板共用同一个组件，
 * 让人能看见 AI 实际读取的是哪一段分镜。
 */

import { FileText } from "lucide-react";

import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import { cn } from "@/shared/lib/utils";

export const DirectorStoryboardChip = ({
	storyboard,
	variant = "canvas",
	className,
}: {
	storyboard?: Pick<MarkdownSectionContext, "headingText" | "plainText" | "markdown"> | null;
	variant?: "canvas" | "stage";
	className?: string;
}) => {
	if (!storyboard) return null;
	const heading = storyboard.headingText.trim() || "当前分镜片段";
	const characters = (storyboard.plainText || storyboard.markdown).trim().length;

	return (
		<div
			className={cn(
				"flex min-w-0 items-center gap-1.5 text-[11px]",
				variant === "stage"
					? "ds-storyboard-chip"
					: "rounded-md bg-muted px-2 py-1 text-muted-foreground",
				className,
			)}
			title={`${heading} · 约 ${characters} 字`}
		>
			<FileText className="size-3.5 shrink-0" aria-hidden="true" />
			<span className="shrink-0 font-medium">已关联分镜</span>
			<span className="min-w-0 truncate">{heading}</span>
		</div>
	);
};

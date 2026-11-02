import { Loader2, Square } from "lucide-react";
import type React from "react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import { useCancelGenerationTask } from "@/domains/generation/hooks/useCancelGenerationTask";

/**
 * 「取消生成」按钮：生成中唯一合法的停止入口。
 *
 * 它是纯用户操作——没被点击就什么都不做。切换角色、关闭弹窗、换段落都不会
 * 触发取消，那些只是换个地方看，不是放弃这次生成。
 */
export const GenerationCancelTaskButton: React.FC<{
	taskId?: string | null;
	/** 卡片里的占位按钮用 xs，弹窗主区域用 sm。 */
	size?: "xs" | "sm";
	className?: string;
	label?: string;
}> = ({ taskId, size = "sm", className, label = "取消生成" }) => {
	const id = cancelableGenerationTaskId(taskId);
	const { cancel, isCanceling } = useCancelGenerationTask();
	if (!id) return null;
	const canceling = isCanceling(id);

	return (
		<Button
			type="button"
			variant="outline"
			size={size === "xs" ? "sm" : "default"}
			disabled={canceling}
			aria-label={canceling ? "正在取消生成" : `${label}：${id}`}
			title="停止等待这次生成"
			className={cn(
				size === "xs" ? "h-6 gap-1 px-1.5 text-2xs" : "h-7",
				"shrink-0 text-muted-foreground hover:text-foreground",
				className,
			)}
			onClick={(event) => {
				// 按钮常挂在可点击的卡片/占位里，点击必须只作用于取消本身。
				event.preventDefault();
				event.stopPropagation();
				void cancel(id);
			}}
		>
			{canceling ? (
				<Loader2 className={cn("animate-spin", size === "xs" ? "size-3" : "size-3.5")} />
			) : (
				<Square className={cn(size === "xs" ? "size-3" : "size-3.5")} />
			)}
			<span>{canceling ? "取消中" : label}</span>
		</Button>
	);
};

/** 乐观占位（local: / batch: / optimistic:）没有服务端任务，取消无从谈起。 */
const placeholderTaskIdPattern = /^(?:local|optimistic|batch)[:-]/;

export const cancelableGenerationTaskId = (raw?: string | null) => {
	const id = raw?.trim() ?? "";
	if (!id || placeholderTaskIdPattern.test(id)) return "";
	return id;
};

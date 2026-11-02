import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";

export const PromptFlowHelp = () => (
	<Popover>
		<PopoverTrigger asChild>
			<button
				type="button"
				aria-label="查看提示词处理流程"
				title="查看提示词处理流程"
				className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<CircleHelp className="size-3.5" />
			</button>
		</PopoverTrigger>
		<PopoverContent
			side="top"
			align="start"
			className="w-72 max-w-[calc(100vw-2rem)] space-y-2 text-xs leading-relaxed"
		>
			<p className="font-semibold">提示词处理顺序</p>
			<p>开启优化时，优化模型根据所选优化提示词改写原始提示词；关闭时直接使用原始提示词。</p>
			<p>所选追加提示词和补充内容在改写之后原样拼接，不交给优化模型，最后一起发送给生成模型。</p>
			<p>追加提示词可以多选；补充内容独立生效。生成模型会同时看到这些内容。</p>
		</PopoverContent>
	</Popover>
);

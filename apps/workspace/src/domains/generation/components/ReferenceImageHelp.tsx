import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";

export const ReferenceImageHelp = () => (
	<Popover>
		<PopoverTrigger asChild>
			<button
				type="button"
				aria-label="参考图使用说明"
				title="参考图使用说明"
				className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<CircleHelp className="size-3.5" />
			</button>
		</PopoverTrigger>
		<PopoverContent
			side="top"
			align="start"
			className="w-80 max-w-[calc(100vw-2rem)] space-y-2 text-xs leading-relaxed"
		>
			<p className="font-semibold">参考图的作用</p>
			<p>
				所选图片会随生成请求发送给支持参考图的模型。模型可能参考人物长相、服装、构图和画风；实际效果取决于模型和提示词，不能保证完全一致。
			</p>
			<p>
				想保持同一角色时，可选择该角色的定稿图并在提示词中说明要保留的特征。批量生成不同角色时，请注意批次共用的参考图可能影响每个角色。
			</p>
			<p>
				如果只想统一画风，可先从满意的图片反推风格文字，不添加人物参考图；直接发送人物图片仍可能影响新角色的长相。
			</p>
		</PopoverContent>
	</Popover>
);

import { ChevronUp } from "lucide-react";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";
import type { GenerationRoute } from "../../api/generation";
import { resolveGenerationOptionFields } from "../../lib/workflow-generation-options";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import { RatioShape, WorkflowGenerationOptionFields } from "./WorkflowGenerationOptionFields";
import { WorkflowVideoSettings } from "./WorkflowVideoSettings";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

/**
 * 生成节点的「时长 / 分辨率 / 画幅 / 比例」下拉，对应官方 `generationSettings.vue`：
 * 底部一个按钮显示当前值（`16:9 · 1080p · 5秒`），点开是完整设置面板。
 * 图片生成与视频生成共用，视频多出生成模式与音频开关。
 */
export function WorkflowGenerationSettings({
	kind,
	config,
	route,
	imageCount,
	onChange,
	disabled,
}: {
	kind: "image" | "video";
	config: Config;
	route?: Pick<GenerationRoute, "params" | "paramCombos">;
	/** 已连接的图片数量，决定视频生成模式。 */
	imageCount: number;
	onChange: (config: Config) => void;
	disabled?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const fields = resolveGenerationOptionFields({
		kind,
		route,
		values: (config.params ?? {}) as Record<string, unknown>,
	});
	const ratio = fields.find((field) => field.id === "ratio");
	// 官方摘要顺序是「比例 · 分辨率 · 秒数」。
	const valueOf = (id: "ratio" | "resolution" | "duration") => {
		const value = fields.find((field) => field.id === id)?.value ?? "";
		if (id === "duration" && /^\d+(\.\d+)?$/.test(value)) return `${value}秒`;
		return value;
	};
	const summary = (["ratio", "resolution", "duration"] as const)
		.map(valueOf)
		.filter(Boolean)
		.join(" · ");

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					disabled={disabled}
					aria-label="生成设置"
					title="时长 / 分辨率 / 画幅 / 比例"
					className={cn(
						"nodrag flex h-[var(--generation-control-height)] min-w-0 max-w-56 items-center gap-1.5 rounded-[var(--generation-control-radius)] bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none transition-colors hover:bg-ide-list-hover disabled:cursor-not-allowed disabled:opacity-50",
						open && "bg-ide-list-active text-ide-list-active-foreground",
					)}
				>
					{ratio ? <RatioShape value={ratio.value} /> : null}
					<span className="min-w-0 truncate">{summary || "生成设置"}</span>
					<ChevronUp className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="end"
				aria-label="生成设置"
				className="w-[320px] space-y-3 p-3.5"
				onPointerDown={(event) => event.stopPropagation()}
				onWheel={(event) => event.stopPropagation()}
			>
				{kind === "video" ? (
					<WorkflowVideoSettings
						config={config}
						route={route}
						imageCount={imageCount}
						disabled={disabled}
						onChange={onChange}
					/>
				) : null}
				<WorkflowGenerationOptionFields
					kind={kind}
					config={config}
					route={route}
					disabled={disabled}
					onChange={onChange}
				/>
			</PopoverContent>
		</Popover>
	);
}

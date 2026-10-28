import { useState } from "react";
import { ChevronUp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";
import type { GenerationRoute } from "../../api/generation";
import { resolveGenerationOptionFields } from "../../lib/workflow-generation-options";
import { resolveWorkflowModelParams } from "../../lib/workflow-model-params";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import { RatioShape } from "../RatioShape";
import { VideoGenerationSettings } from "../video-settings/VideoGenerationSettings";
import { WorkflowGenerationOptionFields } from "./WorkflowGenerationOptionFields";
import { WorkflowVideoSettings } from "./WorkflowVideoSettings";

type Config = NonNullable<WorkflowNode["data"]["config"]>;
type RouteParams = Pick<GenerationRoute, "params" | "paramCombos">;

/**
 * 生成节点的底部设置行，对应官方 `generationSettings.vue`：
 * 一个按钮显示当前值，点开是完整设置面板。
 *
 * 视频走 `VideoGenerationSettings`（比例/分辨率/时长/音频 + 生成模式），
 * 图片仍用这里的分支。两者共用同一套「底部摘要 + 弹层」外观。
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
	route?: RouteParams;
	/** 已连接的图片数量，决定视频生成模式。 */
	imageCount: number;
	onChange: (config: Config) => void;
	disabled?: boolean;
}) {
	if (kind === "video") {
		return (
			<VideoGenerationSettings
				params={route?.params ?? []}
				values={(config.params ?? {}) as Record<string, unknown>}
				disabled={disabled}
				onChange={(patch) =>
					// 中转会按比例/分辨率联动收窄选项，写入前统一过一次声明解析。
					onChange({
						...config,
						params: resolveWorkflowModelParams(route, {
							...config.params,
							...patch,
						}).params,
					})
				}
			>
				<WorkflowVideoSettings
					config={config}
					route={route}
					imageCount={imageCount}
					disabled={disabled}
					onChange={onChange}
				/>
			</VideoGenerationSettings>
		);
	}

	return (
		<ImageGenerationSettings
			config={config}
			route={route}
			disabled={disabled}
			onChange={onChange}
		/>
	);
}

function ImageGenerationSettings({
	config,
	route,
	onChange,
	disabled,
}: {
	config: Config;
	route?: RouteParams;
	onChange: (config: Config) => void;
	disabled?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const fields = resolveGenerationOptionFields({
		kind: "image",
		route,
		values: (config.params ?? {}) as Record<string, unknown>,
	});
	const ratio = fields.find((field) => field.id === "ratio");
	const summary = (["ratio", "resolution"] as const)
		.map((id) => fields.find((field) => field.id === id)?.value ?? "")
		.filter(Boolean)
		.join(" · ");

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					disabled={disabled}
					aria-label="生成设置"
					title="画幅 / 比例"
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
				<WorkflowGenerationOptionFields
					kind="image"
					config={config}
					route={route}
					disabled={disabled}
					onChange={onChange}
				/>
			</PopoverContent>
		</Popover>
	);
}

import { cn } from "@/shared/lib/utils";
import { RatioShape } from "../RatioShape";
import type { GenerationRoute } from "../../api/generation";
import {
	resolveGenerationOptionFields,
	type GenerationOptionField,
} from "../../lib/workflow-generation-options";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import { resolveWorkflowModelParams } from "../../lib/workflow-model-params";
import { ParamSuggestionInput } from "../ParamSuggestionInput";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

const kindLabels = { image: "图片", video: "视频" } as const;

/**
 * 生成节点的「时长 / 分辨率 / 画幅 / 比例」四项，图片与视频生成共用。
 * 官方对应 `videoGenerationNode` / `imageGenerationNode` 的 `generationSettings.vue`，
 * 因此按官方的竖排分区渲染：每项一个标签 + 控件，比例是 5 列图形按钮。
 */
export function WorkflowGenerationOptionFields({
	kind,
	config,
	route,
	onChange,
	disabled,
	className,
}: {
	kind: "image" | "video";
	config: Config;
	route?: Pick<GenerationRoute, "params" | "paramCombos">;
	onChange: (config: Config) => void;
	disabled?: boolean;
	className?: string;
}) {
	const fields = resolveGenerationOptionFields({
		kind,
		route,
		values: (config.params ?? {}) as Record<string, unknown>,
	});
	const setParam = (name: string, value: string) =>
		onChange({
			...config,
			params: {
				...config.params,
				...resolveWorkflowModelParams(route, { ...config.params, [name]: value }).params,
			},
		});

	return (
		<div className={cn("grid gap-3", className)}>
			{fields.map((field) => (
				<Field
					key={field.id}
					field={field}
					label={`${kindLabels[kind]}${field.label}`}
					disabled={Boolean(disabled) || field.disabled}
					onChange={(value) => setParam(field.paramName, value)}
				/>
			))}
		</div>
	);
}

function Field({
	field,
	label,
	disabled,
	onChange,
}: {
	field: GenerationOptionField;
	label: string;
	disabled: boolean;
	onChange: (value: string) => void;
}) {
	const unavailable = field.options.length === 0;

	return (
		<div className="min-w-0">
			<div className="mb-1.5 text-[11px] font-medium text-muted-foreground">{field.label}</div>
			{field.allowCustom ? (
				<ParamSuggestionInput
					param={{ name: field.paramName, label, options: field.options }}
					value={field.value}
					disabled={disabled}
					onChange={onChange}
					className="h-8 text-xs"
				/>
			) : field.id === "ratio" && !unavailable ? (
				<div role="group" aria-label="比例" className="grid grid-cols-5 gap-1.5">
					{field.options.map((option) => {
						const active = option.value === field.value;
						return (
							<button
								key={option.value}
								type="button"
								aria-label={`比例 ${option.value}`}
								aria-pressed={active}
								disabled={disabled}
								className={cn(
									"flex flex-col items-center justify-center gap-1.5 rounded-md border border-border bg-muted/40 py-2 text-[11px] text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
									active && "border-foreground/60 bg-muted text-foreground",
								)}
								onClick={() => onChange(option.value)}
							>
								<RatioShape value={option.value} />
								<span>{option.value}</span>
							</button>
						);
					})}
				</div>
			) : (
				<select
					aria-label={label}
					className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
					value={field.value}
					disabled={disabled || unavailable}
					onChange={(event) => onChange(event.target.value)}
				>
					{unavailable ? (
						<option value="">{field.hint ?? "未声明"}</option>
					) : (
						field.options.map((option) => (
							<option key={option.value} value={option.value}>
								{option.label}
							</option>
						))
					)}
				</select>
			)}
			{field.hint && !unavailable ? (
				<p className="mt-1 text-[10px] leading-tight text-muted-foreground">{field.hint}</p>
			) : null}
		</div>
	);
}

/** 画幅比例图形，实现放在共享组件里，避免每个使用方各画一份。 */
export { RatioShape } from "../RatioShape";

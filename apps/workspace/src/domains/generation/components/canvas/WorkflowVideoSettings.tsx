import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { ChevronUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { GenerationParam, GenerationRoute } from "../../api/generation";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import {
	isWorkflowVideoFrameMode,
	preferredWorkflowVideoMode,
	workflowVideoModeLabels,
	workflowVideoModeLimits,
	type WorkflowVideoMode,
} from "../../lib/workflow-video-frames";
import { cn } from "@/shared/lib/utils";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

/** Frame-capable modes available for the selected route, in display order. */
const ALL_MODES: WorkflowVideoMode[] = [
	"text",
	"singleImage",
	"startEndRequired",
	"endFrameOptional",
	"startFrameOptional",
	"mixed",
];

const paramsByName = (params: GenerationParam[]) =>
	Object.fromEntries(params.map((param) => [param.name, param])) as Record<string, GenerationParam>;

const optionsOf = (param?: GenerationParam) => param?.options ?? [];

/**
 * Video generation settings, ported from Toonflow `videoGenerationNode`'s
 * `generationSettings.vue`: generation mode, duration, resolution, aspect
 * ratio and audio toggle, driven by the real route capability rather than a
 * hardcoded list.
 */
export function WorkflowVideoSettings({
	config,
	route,
	imageCount,
	onChange,
	disabled,
}: {
	config: Config;
	route?: Pick<GenerationRoute, "params">;
	/** Connected image sources; drives the automatic mode switch. */
	imageCount: number;
	onChange: (config: Config) => void;
	disabled?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const params = paramsByName(route?.params ?? []);
	const paramValue = (name: string) => {
		const value = config.params?.[name];
		return value === undefined ? params[name]?.default : value;
	};
	const setParam = (name: string, value: unknown) =>
		onChange({ ...config, params: { ...config.params, [name]: value } });

	const mode = (config.params?.videoMode as WorkflowVideoMode | undefined) ?? "text";
	// Frame modes are a canvas-level concept that maps onto reference-image
	// ordering, so they are always offered; the route only decides whether it
	// can accept references at all.
	const modes = useMemo(() => (route ? ALL_MODES : (["text"] as WorkflowVideoMode[])), [route]);

	const ratioParam = params.aspectRatio ?? params.ratio;
	const resolutionParam = params.resolution;
	const durationParam = params.duration;
	const audioParam = params.generateAudio;
	const ratios = optionsOf(ratioParam);
	const resolutions = optionsOf(resolutionParam);
	const durations = optionsOf(durationParam);

	const ratio = String(paramValue(ratioParam?.name ?? "") ?? "");
	const resolution = String(paramValue("resolution") ?? "");
	const duration = String(paramValue("duration") ?? "");

	const summary = [ratio, resolution, duration ? `${duration}秒` : ""].filter(Boolean).join(" · ");
	const limit = workflowVideoModeLimits[mode];
	const modeHint = !isWorkflowVideoFrameMode(mode)
		? undefined
		: limit && imageCount < limit.min
			? `该模式需要至少 ${limit.min} 张图片，请连接图片节点`
			: mode === "startFrameOptional"
				? "仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧"
				: "图片引用按顺序作为首帧、尾帧";

	// Keep the selected mode compatible with the connected image count.
	const compatibleMode = useMemo(() => {
		const selectedLimit = workflowVideoModeLimits[mode];
		if (!selectedLimit) return mode;
		if (imageCount >= selectedLimit.min && imageCount <= selectedLimit.max) return mode;
		return preferredWorkflowVideoMode(imageCount, modes);
	}, [imageCount, mode, modes]);
	// Auto-switch persists, so generation always uses the mode shown.
	useEffect(() => {
		if (compatibleMode !== mode) setParam("videoMode", compatibleMode);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [compatibleMode, mode]);

	return (
		<div className="space-y-1">
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<button
						type="button"
						disabled={disabled}
						aria-label="视频生成设置"
						className={cn(
							"nodrag flex w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-2 py-1.5 text-xs text-muted-foreground",
							disabled && "cursor-not-allowed opacity-50",
						)}
					>
						<span className="flex items-center gap-1.5 truncate">
							<RatioShape value={ratio} />
							<span className="truncate">{summary || "生成设置"}</span>
						</span>
						<ChevronUp className="size-3.5 shrink-0" />
					</button>
				</PopoverTrigger>
				<PopoverContent
					align="start"
					className="w-[320px] space-y-3 p-3.5"
					onPointerDown={(event) => event.stopPropagation()}
					onWheel={(event) => event.stopPropagation()}
				>
					<Field label="生成模式">
						<select
							aria-label="视频生成模式"
							className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
							value={compatibleMode}
							disabled={disabled}
							onChange={(event) => setParam("videoMode", event.target.value)}
						>
							{modes.map((item) => (
								<option key={item} value={item}>
									{workflowVideoModeLabels[item]}
								</option>
							))}
						</select>
					</Field>

					{(durations.length > 0 || resolutions.length > 0) && (
						<div className="flex gap-3">
							{durations.length > 0 && (
								<Field label="时长" className="flex-1">
									<select
										aria-label="视频时长"
										className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
										value={duration}
										disabled={disabled}
										onChange={(event) => setParam("duration", event.target.value)}
									>
										{durations.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label || `${option.value}秒`}
											</option>
										))}
									</select>
								</Field>
							)}
							{resolutions.length > 0 && (
								<Field label="分辨率" className="flex-1">
									<select
										aria-label="视频分辨率"
										className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
										value={resolution}
										disabled={disabled}
										onChange={(event) => setParam("resolution", event.target.value)}
									>
										{resolutions.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label || option.value}
											</option>
										))}
									</select>
								</Field>
							)}
						</div>
					)}

					{ratios.length > 0 && (
						<Field label="通用比例">
							<div role="group" aria-label="视频比例" className="grid grid-cols-5 gap-2">
								{ratios.map((option) => (
									<button
										key={option.value}
										type="button"
										aria-label={`比例 ${option.value}`}
										aria-pressed={ratio === option.value}
										disabled={disabled}
										className={cn(
											"flex h-[60px] flex-col items-center justify-center gap-2 rounded-md border border-border bg-muted/40 text-xs text-muted-foreground",
											ratio === option.value && "border-foreground/60 bg-muted text-foreground",
										)}
										onClick={() => setParam(ratioParam?.name ?? "aspectRatio", option.value)}
									>
										<RatioShape value={option.value} />
										<span>{option.value}</span>
									</button>
								))}
							</div>
						</Field>
					)}

					{audioParam && (
						<label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
							<span>生成音频</span>
							<input
								type="checkbox"
								aria-label="生成音频"
								className="size-4 accent-primary"
								disabled={disabled}
								checked={paramValue("generateAudio") === true}
								onChange={(event) => setParam("generateAudio", event.target.checked)}
							/>
						</label>
					)}
				</PopoverContent>
			</Popover>
			{modeHint && (
				<p className="px-1 text-[11px] leading-tight text-muted-foreground">{modeHint}</p>
			)}
		</div>
	);
}

function Field({
	label,
	className,
	children,
}: {
	label: string;
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<div className={cn("space-y-1.5", className)}>
			<div className="text-[11px] font-medium text-muted-foreground">{label}</div>
			{children}
		</div>
	);
}

/** Small aspect-ratio glyph matching Toonflow's selector buttons. */
function RatioShape({ value }: { value: string }) {
	const [width = 1, height = 1] = value.split(":").map(Number);
	const w = Number.isFinite(width) && width > 0 ? width : 1;
	const h = Number.isFinite(height) && height > 0 ? height : 1;
	return (
		<span
			aria-hidden="true"
			className="inline-block shrink-0 rounded-[2px] border border-current"
			style={{
				width: `${16 * Math.min(w / h, 1)}px`,
				height: `${16 * Math.min(h / w, 1)}px`,
			}}
		/>
	);
}

import { useEffect } from "react";
import type { GenerationParam, GenerationRoute } from "../../api/generation";
import {
	isWorkflowVideoFrameMode,
	resolveWorkflowVideoMode,
	workflowVideoModes,
	workflowVideoModeLabels,
	workflowVideoModeLimits,
} from "../../lib/workflow-video-frames";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

const paramsByName = (params: GenerationParam[]) =>
	Object.fromEntries(params.map((param) => [param.name, param])) as Record<string, GenerationParam>;

/**
 * Video generation settings, ported from Toonflow `videoGenerationNode`'s
 * `generationSettings.vue`: generation mode, audio toggle and the frame
 * mapping hint. 时长/分辨率/比例 由 `WorkflowGenerationOptionFields` 统一渲染。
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
	const params = paramsByName(route?.params ?? []);
	const setParam = (name: string, value: unknown) =>
		onChange({ ...config, params: { ...config.params, [name]: value } });

	const modes = workflowVideoModes(route?.params ?? []);
	const mode = resolveWorkflowVideoMode(route?.params ?? [], config.params?.videoMode, imageCount);
	const audioParam = params.generateAudio;

	const limit = mode ? workflowVideoModeLimits[mode] : undefined;
	const modeHint =
		!mode || !isWorkflowVideoFrameMode(mode)
			? undefined
			: limit && imageCount < limit.min
				? `该模式需要至少 ${limit.min} 张图片，请连接图片节点`
				: mode === "startFrameOptional"
					? "仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧"
					: "图片引用按顺序作为首帧、尾帧";

	// Auto-switch persists, so generation always uses the mode shown.
	useEffect(() => {
		if (mode && mode !== config.params?.videoMode) setParam("videoMode", mode);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [mode, config.params?.videoMode]);

	return (
		<div className="flex flex-wrap items-start gap-x-4 gap-y-2">
			{modes.length > 0 ? (
				<div className="min-w-0">
					<div className="mb-1 text-[11px] font-medium text-muted-foreground">生成模式</div>
					<select
						aria-label="视频生成模式"
						className="h-7 max-w-40 rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground disabled:cursor-not-allowed disabled:opacity-50"
						value={mode}
						disabled={disabled}
						onChange={(event) => setParam("videoMode", event.target.value)}
					>
						{modes.map((item) => (
							<option key={item} value={item}>
								{params.videoMode?.options?.find((option) => option.value === item)?.label ??
									workflowVideoModeLabels[item]}
							</option>
						))}
					</select>
				</div>
			) : null}

			{audioParam ? (
				<label className="flex items-center gap-1.5 pt-4 text-[11px] text-muted-foreground">
					<input
						type="checkbox"
						aria-label="生成音频"
						className="size-3.5 accent-primary"
						disabled={disabled}
						checked={(config.params?.generateAudio ?? audioParam.default) === true}
						onChange={(event) => setParam("generateAudio", event.target.checked)}
					/>
					<span>生成音频</span>
				</label>
			) : null}

			{modeHint ? (
				<p className="basis-full text-[10px] leading-tight text-muted-foreground">{modeHint}</p>
			) : null}
		</div>
	);
}

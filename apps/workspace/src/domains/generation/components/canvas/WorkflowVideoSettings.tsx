import { useEffect } from "react";
import type { GenerationRoute } from "../../api/generation";
import {
	isWorkflowVideoFrameMode,
	resolveWorkflowVideoMode,
	workflowVideoModeLimits,
} from "../../lib/workflow-video-frames";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";

type Config = NonNullable<WorkflowNode["data"]["config"]>;

/**
 * 视频节点的「生成模式」与首尾帧提示。时长/分辨率/比例/音频由
 * `VideoGenerationSettings` 统一渲染，这里不再重复提供音频勾选框。
 */
export function WorkflowVideoSettings({
	config,
	route,
	imageCount,
	onChange,
}: {
	config: Config;
	route?: Pick<GenerationRoute, "params">;
	/** Connected image sources; drives the automatic mode switch. */
	imageCount: number;
	onChange: (config: Config) => void;
	disabled?: boolean;
}) {
	const setParam = (name: string, value: unknown) =>
		onChange({ ...config, params: { ...config.params, [name]: value } });

	const mode = resolveWorkflowVideoMode(route?.params ?? [], config.params?.videoMode, imageCount);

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
			{/* 生成模式的可选项统一由共享的 VideoGenerationFields 渲染，
			    这里只保留「按引用顺序取首/尾帧」的提示，避免出现两个生成模式。 */}

			{modeHint ? (
				<p className="basis-full text-[10px] leading-tight text-muted-foreground">{modeHint}</p>
			) : null}
		</div>
	);
}

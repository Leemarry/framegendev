import { useState } from "react";
import { HelpCircle, Power } from "lucide-react";
import type { GenerationParam } from "../../api/generation";
import { cn } from "@/shared/lib/utils";
import { ParamSuggestionInput } from "../ParamSuggestionInput";
import { RatioShape } from "../RatioShape";
import {
	audioSwitchParam,
	durationSwitchParam,
	findRatioParam,
	isAudioEnabled,
	isDurationEnabled,
	paramValue,
	toggleAudio,
	toggleDuration,
	usesDurationSlider,
} from "./video-param-state";

/**
 * 视频生成设置的字段区，画布节点、聊天与批量弹窗共用。
 *
 * 所有可选项都来自路由声明（中转实际返回或用户在配置里写明的能力），
 * 这里不认识任何厂商：可灵、即梦、Sora 走的是同一段代码。
 */
export function VideoGenerationFields({
	params,
	values,
	onChange,
	disabled,
	className,
}: {
	params: readonly GenerationParam[];
	values: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
	disabled?: boolean;
	className?: string;
}) {
	const ratio = findRatioParam(params);
	const size = params.find((param) => param.name === "size");
	const resolution = params.find((param) => param.name === "resolution");
	const duration = params.find((param) => param.name === "duration");
	const audio = params.find((param) => param.name === "generateAudio");
	const videoMode = params.find((param) => param.name === "videoMode");

	// 开关要「点一下立刻换色」：上层若这一拍还没把值回传（画布会重建 config），
	// 也不能表现成点了没反应。值仍然照常抛给上层参与请求。
	const [switchOverrides, setSwitchOverrides] = useState<Record<string, boolean>>({});
	const durationEnabled = switchOverrides[durationSwitchParam] ?? isDurationEnabled(values);
	const audioEnabled = switchOverrides[audioSwitchParam] ?? isAudioEnabled(values);
	const setSwitch = (name: string, enabled: boolean, patch: Record<string, unknown>) => {
		setSwitchOverrides((current) => ({ ...current, [name]: enabled }));
		onChange(patch);
	};

	if (!ratio && !size && !resolution && !duration && !audio && !videoMode) return null;

	return (
		<div className={cn("grid gap-3", className)}>
			{videoMode ? (
				<div className="min-w-0">
					<div className={fieldLabelClassName}>{videoMode.label || "生成模式"}</div>
					<div
						role="group"
						aria-label={videoMode.label || "生成模式"}
						className="flex flex-wrap gap-1.5"
					>
						{(videoMode.options ?? []).map((option) => {
							const active = option.value === String(paramValue(videoMode, values));
							return (
								<button
									key={option.value}
									type="button"
									aria-label={`生成模式 ${option.label || option.value}`}
									aria-pressed={active}
									disabled={disabled}
									className={cn(optionClassName, active && optionActiveClassName)}
									onClick={() => onChange({ [videoMode.name]: option.value })}
								>
									<span>{option.label || option.value}</span>
								</button>
							);
						})}
					</div>
				</div>
			) : null}
			{ratio ? (
				<div className="min-w-0">
					<div className={fieldLabelClassName}>比例</div>
					{ratio.allowCustom && (ratio.options?.length ?? 0) === 0 ? (
						<ParamSuggestionInput
							param={{ name: ratio.name, label: "比例", options: [] }}
							value={String(paramValue(ratio, values))}
							disabled={disabled}
							onChange={(value) => onChange({ [ratio.name]: value })}
							className="h-8 text-xs"
						/>
					) : (
						<div role="group" aria-label="比例" className="grid grid-cols-5 gap-1.5">
							{(ratio.options ?? []).map((option) => {
								const active = option.value === String(paramValue(ratio, values));
								return (
									<button
										key={option.value}
										type="button"
										aria-label={`比例 ${option.label || option.value}`}
										aria-pressed={active}
										disabled={disabled}
										className={cn(optionClassName, active && optionActiveClassName)}
										onClick={() => onChange({ [ratio.name]: option.value })}
									>
										<RatioShape value={option.value} />
										<span>{option.label || option.value}</span>
									</button>
								);
							})}
						</div>
					)}
				</div>
			) : null}

			{size && (size.options?.length ?? 0) > 0 ? (
				<div className="min-w-0">
					<div className={fieldLabelClassName}>{size.label || "尺寸"}</div>
					<div role="group" aria-label={size.label || "尺寸"} className="flex flex-wrap gap-1.5">
						{(size.options ?? []).map((option) => {
							const active = option.value === String(paramValue(size, values));
							return (
								<button
									key={option.value}
									type="button"
									aria-label={`${size.label || "尺寸"} ${option.label || option.value}`}
									aria-pressed={active}
									disabled={disabled}
									className={cn(
										optionClassName,
										"min-w-16 flex-1",
										active && optionActiveClassName,
									)}
									onClick={() => onChange({ [size.name]: option.value })}
								>
									<span>{option.label || option.value}</span>
								</button>
							);
						})}
					</div>
				</div>
			) : null}

			{resolution ? (
				<div className="min-w-0">
					<div className={fieldLabelClassName}>清晰度</div>
					<div role="group" aria-label="清晰度" className="flex gap-1.5">
						{(resolution.options ?? []).map((option) => {
							const active = option.value === String(paramValue(resolution, values));
							return (
								<button
									key={option.value}
									type="button"
									aria-label={`清晰度 ${option.label || option.value}`}
									aria-pressed={active}
									disabled={disabled}
									className={cn(optionClassName, "flex-1", active && optionActiveClassName)}
									onClick={() => onChange({ [resolution.name]: option.value })}
								>
									<span>{(option.label || option.value).toUpperCase()}</span>
								</button>
							);
						})}
					</div>
				</div>
			) : null}

			{duration ? (
				<div className="flex min-w-0 items-center gap-2">
					<SwitchToggle
						label="视频时长"
						enabled={durationEnabled}
						disabled={disabled}
						onToggle={(enabled) =>
							setSwitch(durationSwitchParam, enabled, toggleDuration(values, enabled))
						}
					/>
					<div className={cn("flex min-w-0 flex-1 items-center", !durationEnabled && "opacity-50")}>
						<DurationControl
							param={duration}
							value={paramValue(duration, values)}
							disabled={disabled || !durationEnabled}
							onChange={(value) => onChange({ [duration.name]: value })}
						/>
					</div>
				</div>
			) : null}

			{audio ? (
				<div className="min-w-0">
					<div className="flex min-w-0 items-center gap-2">
						<SwitchToggle
							label={audio.label || "生成音频"}
							enabled={audioEnabled}
							disabled={disabled}
							onToggle={(enabled) =>
								setSwitch(audioSwitchParam, enabled, toggleAudio(values, enabled))
							}
							hint="关掉这里表示不发送音频参数（按上游默认处理），不等于静音。"
						/>
						<div
							className={cn(
								"grid min-w-0 flex-1 grid-cols-2 gap-1.5",
								!audioEnabled && "opacity-50",
							)}
						>
							{[
								{ label: "开启", value: true },
								{ label: "关闭", value: false },
							].map((option) => {
								const active = audioEnabled && (values.generateAudio ?? true) === option.value;
								return (
									<button
										key={option.label}
										type="button"
										aria-label={`生成音频 ${option.label}`}
										aria-pressed={active}
										disabled={disabled || !audioEnabled}
										className={cn(optionClassName, active && optionActiveClassName)}
										onClick={() => onChange({ [audio.name]: option.value })}
									>
										{option.label}
									</button>
								);
							})}
						</div>
					</div>
					{!audioEnabled ? (
						<p className={hintClassName}>不传音频参数，按上游默认处理（不等于静音）</p>
					) : null}
				</div>
			) : null}
		</div>
	);
}

const fieldLabelClassName = "mb-1.5 text-[11px] font-medium text-muted-foreground";
const hintClassName = "mt-1 text-[10px] leading-tight text-muted-foreground";
const optionClassName =
	"flex min-w-0 flex-col items-center justify-center gap-1 rounded-md border border-border bg-muted/40 px-1 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const optionActiveClassName = "border-foreground/60 bg-muted text-foreground";

/** 参数名前面的小电源图标 + 名字，与右侧控件同处一行、水平对齐。 */
function SwitchToggle({
	label,
	enabled,
	disabled,
	onToggle,
	hint,
}: {
	label: string;
	enabled: boolean;
	disabled?: boolean;
	onToggle: (enabled: boolean) => void;
	hint?: string;
}) {
	return (
		<span className="flex shrink-0 items-center gap-1">
			<button
				type="button"
				aria-label={`${enabled ? "关闭" : "开启"}${label}`}
				aria-pressed={enabled}
				title={hint ?? (enabled ? `关闭${label}` : `开启${label}`)}
				disabled={disabled}
				className={cn(
					"flex size-4 shrink-0 items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
					enabled && "bg-success-surface text-success-foreground hover:bg-success-surface",
				)}
				onClick={() => onToggle(!enabled)}
			>
				<Power className="size-3" aria-hidden="true" />
			</button>
			<span className="text-[11px] font-medium text-muted-foreground">{label}</span>
			{hint ? (
				<span className="inline-flex shrink-0" title={hint}>
					<HelpCircle className="size-3 text-muted-foreground/70" aria-hidden="true" />
				</span>
			) : null}
		</span>
	);
}

/**
 * 时长控件：滑块 + 右侧数值框（`5 s`）。
 *
 * 只有上游给出可用区间时才画滑块——声明的是离散值就用这些值当档位，
 * 一个区间都没有、值也不是数字时才退化成按钮组，绝不凭空编一个范围。
 */
function DurationControl({
	param,
	value,
	disabled,
	onChange,
}: {
	param: GenerationParam;
	value: unknown;
	disabled?: boolean;
	onChange: (value: string | number) => void;
}) {
	// 数字框要允许「打到一半」的中间态（想输 12 时先出现 1），
	// 所以编辑期间存草稿，失焦或回车才落成真实值。
	const [draft, setDraft] = useState<string | null>(null);
	const declared = (param.options ?? [])
		.map((option) => Number(option.value))
		.filter((option) => Number.isFinite(option));
	const numeric = [...new Set(declared)].sort((left, right) => left - right);

	const range = usesDurationSlider(param)
		? {
				min: param.min as number,
				max: param.max as number,
				step: param.step && param.step > 0 ? param.step : 1,
			}
		: numeric.length >= 2
			? { min: numeric[0], max: numeric[numeric.length - 1], step: smallestStep(numeric) }
			: null;

	if (!range) {
		return (
			<div role="group" aria-label="视频时长" className="grid grid-cols-4 gap-1.5">
				{(param.options ?? []).map((option) => {
					const active = option.value === String(value);
					return (
						<button
							key={option.value}
							type="button"
							aria-label={`视频时长 ${option.label || option.value}`}
							aria-pressed={active}
							disabled={disabled}
							className={cn(optionClassName, active && optionActiveClassName)}
							onClick={() => onChange(option.value)}
						>
							{option.label || `${option.value}s`}
						</button>
					);
				})}
			</div>
		);
	}

	const current = Number(value);
	const clamped = Number.isFinite(current)
		? Math.min(Math.max(current, range.min), range.max)
		: numeric.length > 0
			? numeric[0]
			: range.min;

	/** 把输入框里的字符串收敛成合法值：取最近的可选档位，再夹到区间内。 */
	const commitDraft = (raw: string) => {
		setDraft(null);
		const parsed = Number(raw);
		if (raw.trim() === "" || !Number.isFinite(parsed)) return;
		const stepped = numeric.length > 0 ? nearest(numeric, parsed) : parsed;
		const next = Math.min(Math.max(stepped, range.min), range.max);
		if (next !== clamped) onChange(next);
	};

	return (
		<div className="flex items-center gap-2">
			<input
				type="range"
				aria-label="视频时长"
				className="h-1 min-w-0 flex-1 accent-primary"
				min={range.min}
				max={range.max}
				step={range.step}
				value={clamped}
				disabled={disabled}
				onChange={(event) => {
					const next = Number(event.target.value);
					onChange(numeric.length > 0 ? nearest(numeric, next) : next);
				}}
			/>
			{/* 数字框：浏览器自带的上下小箭头就是逐格调节（一次 = 一个 step），
			    不用再去拖滑条。箭头默认只在悬停时出现且很窄，这里让它常显并撑宽一点。 */}
			<span
				className={cn(
					"flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-border bg-muted/40 pl-1 pr-0.5",
					"text-[11px] tabular-nums text-foreground transition-colors",
					"focus-within:border-foreground/30",
					disabled && "opacity-50",
				)}
			>
				<input
					type="number"
					aria-label="视频时长秒数"
					className={cn(
						"w-8 min-w-0 bg-transparent text-right text-[11px] tabular-nums text-foreground outline-none",
						"disabled:cursor-not-allowed",
						"[&::-webkit-inner-spin-button]:h-5 [&::-webkit-inner-spin-button]:w-3 [&::-webkit-inner-spin-button]:cursor-pointer [&::-webkit-inner-spin-button]:opacity-100",
						"[&::-webkit-outer-spin-button]:opacity-100",
					)}
					min={range.min}
					max={range.max}
					step={range.step}
					value={draft ?? String(clamped)}
					disabled={disabled}
					onChange={(event) => {
						const raw = event.target.value;
						setDraft(raw);
						// 先按草稿显示；只要已经是一个合法的整档，就即时同步给上层，
						// 让右侧滑条和按钮小箭头的点击都立刻有反馈。
						const parsed = Number(raw);
						if (raw.trim() === "" || !Number.isFinite(parsed)) return;
						const stepped = numeric.length > 0 ? nearest(numeric, parsed) : parsed;
						if (stepped < range.min || stepped > range.max) return;
						if (stepped !== clamped) onChange(stepped);
					}}
					onBlur={(event) => commitDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							commitDraft(event.currentTarget.value);
						}
					}}
				/>
				<span className="text-muted-foreground">s</span>
			</span>
		</div>
	);
}

const smallestStep = (values: number[]) => {
	const gaps = values
		.slice(1)
		.map((value, index) => value - values[index])
		.filter((gap) => gap > 0);
	return gaps.length > 0 ? Math.min(...gaps) : 1;
};

const nearest = (values: number[], target: number) =>
	values.reduce((best, value) =>
		Math.abs(value - target) < Math.abs(best - target) ? value : best,
	);

import { ChevronUp, Volume2, VolumeX } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { GenerationParam } from "../../api/generation";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";
import { RatioShape } from "../RatioShape";
import { VideoGenerationFields } from "./VideoGenerationFields";
import { findRatioParam, paramValue, resolveVideoSummary } from "./video-param-state";

/**
 * 视频生成设置的统一组件：底部一行摘要（`16:9 · 1080p · 5秒 · 有声`），
 * 点开是比例 / 分辨率 / 时长 / 音频面板。
 *
 * 画布节点、聊天生成面板和批量弹窗都用这一份，避免三处各写一套开关逻辑。
 * `children` 用来插入不属于「参数」的模型级控件（例如画布的生成模式）。
 */
export function VideoGenerationSettings({
	params,
	values,
	onChange,
	disabled,
	children,
	className,
	triggerClassName,
}: {
	params: readonly GenerationParam[];
	values: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
	disabled?: boolean;
	children?: ReactNode;
	className?: string;
	triggerClassName?: string;
}) {
	const [open, setOpen] = useState(false);
	const summary = resolveVideoSummary(params, values);
	const ratio = findRatioParam(params);
	const ratioValue = ratio ? String(paramValue(ratio, values)) : "";

	return (
		<Popover open={open} onOpenChange={setOpen} modal={false}>
			<PopoverTrigger asChild>
				<button
					type="button"
					disabled={disabled}
					aria-label="生成设置"
					title="比例 / 分辨率 / 时长 / 音频"
					className={cn(
						"nodrag flex h-[var(--generation-control-height)] min-w-0 max-w-56 items-center gap-1.5 rounded-[var(--generation-control-radius)] bg-muted px-[var(--generation-control-padding-x)] text-2xs font-semibold text-foreground shadow-none transition-colors hover:bg-ide-list-hover disabled:cursor-not-allowed disabled:opacity-50",
						open && "bg-ide-list-active text-ide-list-active-foreground",
						triggerClassName,
					)}
				>
					{ratioValue ? <RatioShape value={ratioValue} /> : null}
					<span className="min-w-0 truncate">
						{summary.length === 0
							? "生成设置"
							: summary.map((token, index) => (
									<span key={token.id}>
										{index > 0 ? " · " : ""}
										{token.id === "audio" ? (
											// 音频只给图标，和参考图一致；未发送时置灰，避免被读成「静音」。
											<span
												className={cn(
													"inline-flex align-middle",
													token.muted ? "text-muted-foreground" : undefined,
												)}
												title={token.text}
											>
												{token.text === "静音" || token.muted ? (
													<VolumeX className="size-3.5" aria-hidden="true" />
												) : (
													<Volume2 className="size-3.5" aria-hidden="true" />
												)}
												<span className="sr-only">{token.text}</span>
											</span>
										) : (
											<span className={token.muted ? "text-muted-foreground" : undefined}>
												{token.text}
											</span>
										)}
									</span>
								))}
					</span>
					<ChevronUp className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="end"
				aria-label="生成设置"
				className={cn("w-[320px] space-y-3 p-3.5", className)}
				onPointerDown={(event) => event.stopPropagation()}
				onWheel={(event) => event.stopPropagation()}
				// 面板常在 Dialog 里；点开关时焦点被 Dialog 抢走会触发 focus-out 关闭，
				// 这里挡掉焦点移出，保证「点开关只切开关状态，不收面板」。
				onFocusOutside={(event) => event.preventDefault()}
			>
				{children}
				<VideoGenerationFields
					params={params}
					values={values}
					onChange={onChange}
					disabled={disabled}
				/>
			</PopoverContent>
		</Popover>
	);
}

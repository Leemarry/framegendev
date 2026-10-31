import { ChevronUp, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
	const triggerRef = useRef<HTMLButtonElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const summary = resolveVideoSummary(params, values);
	const ratio = findRatioParam(params);
	const ratioValue = ratio ? String(paramValue(ratio, values)) : "";

	// 点面板以外的任何地方都要收起。
	//
	// Radix 自带的 pointerdown-outside 挂在 document 捕获阶段，一旦上游
	// （画布、富文本、代码块工具栏）先一步 stopPropagation，这条监听就再也收不到，
	// 表现成"只能点某个固定位置才关得掉"。这里在 window 捕获阶段补一道兜底：
	// 落点既不在面板里、也不在触发按钮上，就关。
	useEffect(() => {
		if (!open) return;
		const closeOnOutsidePointer = (event: PointerEvent) => {
			const target = event.target;
			if (!(target instanceof Node)) {
				setOpen(false);
				return;
			}
			if (contentRef.current?.contains(target)) return;
			if (triggerRef.current?.contains(target)) return;
			// 面板里若嵌了二级浮层（下拉、取色等），点它属于面板内部操作，不该收面板。
			if (target instanceof Element && target.closest("[data-radix-popper-content-wrapper]")) {
				return;
			}
			setOpen(false);
		};
		window.addEventListener("pointerdown", closeOnOutsidePointer, true);
		return () => window.removeEventListener("pointerdown", closeOnOutsidePointer, true);
	}, [open]);

	return (
		<Popover open={open} onOpenChange={setOpen} modal={false}>
			<PopoverTrigger asChild>
				<button
					ref={triggerRef}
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
				ref={contentRef}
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
